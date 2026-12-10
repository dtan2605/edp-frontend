import { Link } from 'react-router'
import { useI18n, type Key } from '../i18n'

const STEPS: Array<{ n: 1 | 2 | 3 | 4; key: Key }> = [
  { n: 1, key: 'workflow.step1' },
  { n: 2, key: 'workflow.step2' },
  { n: 3, key: 'workflow.step3' },
  { n: 4, key: 'workflow.step4' },
]

/** Đích của một bước: đường dẫn nếu bấm được, hoặc lý do (khóa dịch) nếu chưa bấm được. */
export type StepTarget = { to: string } | { reason: Key }
export type Steps = Partial<Record<1 | 2 | 3 | 4, StepTarget>>

const DEFAULTS: Record<1 | 2 | 3 | 4, StepTarget> = {
  1: { to: '/library' },
  2: { reason: 'workflow.openPhoto' },
  3: { reason: 'workflow.openPhoto' },
  4: { reason: 'workflow.openPhoto' },
}

/**
 * Thanh quy trình 4 bước (spec d6a mục 4.3, d6b mục 4.1). Bước hiện tại có `aria-current`; bước bấm được là liên kết; bước chưa đủ điều kiện mờ,
 * `aria-disabled`, kèm lý do bằng chữ. Đây là nơi duy nhất điều hướng giữa các bước.
 */
export function WorkflowBar({ current, steps }: { current: 1 | 2 | 3 | 4; steps?: Steps }) {
  const { t } = useI18n()
  return (
    <nav aria-label={t('workflow.label')} className="workflow">
      <ol>
        {STEPS.map((s) => {
          const isCurrent = s.n === current
          const target = steps?.[s.n] ?? DEFAULTS[s.n]
          const linked = !isCurrent && 'to' in target
          return (
            <li key={s.n} className={`workflow-step${isCurrent ? ' is-current' : ''}${isCurrent || linked ? '' : ' is-disabled'}`}>
              <span className="workflow-number" aria-hidden="true">
                {s.n}
              </span>
              {isCurrent ? (
                <span aria-current="step" className="workflow-label">
                  {t(s.key)}
                </span>
              ) : 'to' in target ? (
                <Link to={target.to} className="workflow-label workflow-link">
                  {t(s.key)}
                </Link>
              ) : (
                <span aria-disabled="true" className="workflow-label">
                  {t(s.key)}
                  <span className="workflow-soon">{t(target.reason)}</span>
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Bước theo ngữ cảnh một ảnh `ready`: ② luôn bấm được; ③ và ④ khi ảnh đã có Recipe (revision ≥ 1). Chưa có ảnh thì chỉ ① (mặc định). */
export function stepsForImage(image: { id: string; status: string; revision: number } | null): Steps {
  if (!image || image.status !== 'ready') return {}
  const id = encodeURIComponent(image.id)
  const has = image.revision >= 1
  return {
    2: { to: `/images/${id}/theme` },
    3: has ? { to: `/images/${id}/result` } : { reason: 'workflow.needTheme' },
    4: has ? { to: `/export?image=${id}` } : { reason: 'workflow.needTheme' },
  }
}
