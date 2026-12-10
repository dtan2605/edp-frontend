import { useI18n, type Key } from '../i18n'
import type { EffectDetail, EffectProposal } from './commands/interpret'
import type { AiGate, Why } from './ProposalList'

/** Lý do một đề xuất hiệu ứng không áp được (null = áp được). Khóa theo ảnh không có người như lệnh vùng (spec GĐ1d10 mục 5). */
export function effectWhy(p: EffectProposal, gate: AiGate): Why | null {
  if (p.full) return 'effectLimit'
  if (p.noop) return 'atLimit'
  if (p.needsPerson) {
    if (gate.ai === 'idle' || gate.ai === 'loading') return 'pending'
    if (gate.ai === 'failed') return 'unavailable'
    if (gate.noPerson) return 'noPerson'
  }
  return null
}

export interface EffectRow {
  p: EffectProposal
  why: Why | null
}

const num = (v: number) => String(Math.round(v))

interface Props {
  rows: EffectRow[]
  off: Set<string>
  setOff: (update: (cur: Set<string>) => Set<string>) => void
  idBase: string
}

/** Đề xuất hiệu ứng ánh sáng (GĐ1d10 Task 6): mỗi dòng một hộp chọn, tiêu đề (thêm, bỏ, chỉnh) và các chi tiết; không sửa số ở đây. */
export function EffectProposalList({ rows, off, setOff, idBase }: Props) {
  const { t } = useI18n()
  const detail = (d: EffectDetail): string => {
    switch (d.k) {
      case 'color':
        return t(`editor.fx.cmd.c.${d.name}` as Key)
      case 'dir':
        return t(`editor.fx.cmd.dir.${d.name}` as Key)
      case 'intensity':
        return t('editor.fx.cmd.intensity', { from: num(d.from), to: num(d.to) })
      case 'small':
        return t('editor.fx.cmd.small')
      case 'area':
        return t('editor.fx.cmd.area', { area: t(`editor.scope.${d.area}` as Key) })
    }
  }

  return (
    <ul className="command-list">
      {rows.map(({ p, why }) => {
        const usable = why === null
        const rid = `${idBase}-${p.id.replace(':', '-')}`
        const name = t(`editor.fx.preset.${p.presetId}` as Key)
        const text = [t(`editor.fx.cmd.${p.op}` as Key, { name }), ...p.details.map(detail)].join(' · ')
        return (
          <li key={p.id} className={usable ? '' : 'is-off'}>
            <label htmlFor={rid}>
              <input
                id={rid}
                type="checkbox"
                checked={usable && !off.has(p.id)}
                disabled={!usable}
                onChange={(e) =>
                  setOff((cur) => {
                    const next = new Set(cur)
                    if (e.target.checked) next.delete(p.id)
                    else next.add(p.id)
                    return next
                  })
                }
              />
              {text}
            </label>
            {p.src ? <span className={`src-tag src-${p.src}`}>{t(p.src === 'ai' ? 'ai.src.ai' : 'ai.src.local')}</span> : null}
            {p.reason ? <span className="field-hint ai-reason">{p.reason}</span> : null}
            {usable ? null : <span className="field-hint">{t(`editor.cmd.why.${why}` as Key)}</span>}
          </li>
        )
      })}
    </ul>
  )
}
