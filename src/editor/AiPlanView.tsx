import type { AiPlanResult } from '../api/aiEdit'
import { useI18n, type Key } from '../i18n'
import en from '../i18n/en.json'
import type { HslBand } from './recipeEdit'

/** Kết quả `ai-plan` (GĐ1d18): hiểu là, AI thấy, thay đổi, kết quả kiểm, cảnh báo vùng, phần không áp được. Nút Apply/Cancel do khung cha đặt. */

const GLYPH = { pass: '✓', fixed: '↻', fail: '✗' } as const
const HSL_KEY = /^hsl-(red|orange|yellow|green|aqua|blue|purple|magenta)-(hue|sat|lum)$/

/** Semantic names of object masks present in a Recipe-like JSON value. */
export const objectMaskSemantics = (recipe: unknown): string[] => {
  if (recipe === null || typeof recipe !== 'object') return []
  const layers = (recipe as { layers?: unknown }).layers
  if (!Array.isArray(layers)) return []
  return layers.flatMap((layer) => {
    if (layer === null || typeof layer !== 'object') return []
    const mask = (layer as { mask?: unknown }).mask
    if (mask === null || typeof mask !== 'object') return []
    const type = (mask as { type?: unknown }).type
    const semantic = (mask as { semantic?: unknown }).semantic
    return type === 'object' && typeof semantic === 'string' && semantic.trim() !== '' ? [semantic] : []
  })
}

/** Số đo cho người xem: làm tròn 3 chữ số thập phân; `null` (vùng quá nhỏ) hiện gạch. */
export const fmtNum = (v: number | null): string => (v === null || !Number.isFinite(v) ? '—' : String(Number(v.toFixed(3))))

export function AiPlanView({ plan }: { plan: AiPlanResult }) {
  const { t } = useI18n()
  const scopeName = (s: string) => t(`editor.scope.${s}` as Key)
  const keyName = (k: string): string => {
    const hsl = HSL_KEY.exec(k)
    if (hsl) return t(`editor.hsl.${hsl[2]}` as Key, { band: t(`editor.hsl.band.${hsl[1] as HslBand}` as Key) })
    if (k === 'temp') return t('editor.region.temp')
    const key = `editor.control.${k}`
    return key in en ? t(key as Key) : k
  }
  const fxName = (w: string): string => {
    const key = `editor.fx.preset.${w}`
    return key in en ? t(key as Key) : w
  }
  const metricName = (m: string): string => {
    const key = `ai.metric.${m}`
    return key in en ? t(key as Key) : m
  }
  const sceneLine = plan.scene
    ? [plan.scene.scene, plan.scene.time_of_day, plan.scene.main_light, plan.scene.subject, plan.scene.background, plan.scene.mood].filter((s) => s.trim() !== '').join(' · ')
    : ''
  const notApplied = [...plan.unsupported, ...plan.skipped]
  const objectMasks = objectMaskSemantics(plan.recipe_after)
  // cụm của chính câu lệnh này nếu máy chủ gửi; lớp object khác trong Recipe không tính
  const maskNames = plan.object_mask ? [plan.object_mask] : objectMasks
  const hasMaskTiming = Object.prototype.hasOwnProperty.call(plan.timings, 'mask_cache_hit')
  const maskFailed = hasMaskTiming && plan.unsupported.some((item) => /object mask|sam3/i.test(item))

  return (
    <>
      {plan.understood !== '' ? (
        <p>
          <strong>{t('ai.understood')}:</strong> {plan.understood}
        </p>
      ) : null}
      {sceneLine !== '' ? (
        <p>
          <strong>{t('ai.seen')}:</strong> {sceneLine}
        </p>
      ) : null}
      {hasMaskTiming && maskNames.length > 0 && !maskFailed ? (
        <p className="ai-mask-status ai-mask-status-success" data-testid="object-mask-status" aria-live="polite">
          {t(plan.timings.mask_cache_hit === 1 ? 'ai.mask.reused' : 'ai.mask.generated', { name: maskNames.join(', ') })}
        </p>
      ) : null}
      {maskFailed ? (
        <p className="ai-mask-status ai-mask-status-failed" data-testid="object-mask-status" role="alert">
          {t('ai.mask.failed')}
        </p>
      ) : null}
      {plan.neutral ? null : (
        <>
          <p className="command-title">{t('ai.changes')}</p>
          {plan.sliders.length + plan.effects.length === 0 ? <p className="field-hint">{t('ai.noChanges')}</p> : null}
          {plan.sliders.length > 0 || plan.effects.length > 0 ? (
            <ul className="command-list">
              {plan.sliders.map((s, i) => (
                <li key={`s-${i}`} className={s.applied ? '' : 'is-off'}>
                  {scopeName(s.scope)}: {keyName(s.key)} {fmtNum(s.from)} → {fmtNum(s.to)}
                  {s.reason !== '' ? <span className="field-hint ai-reason"> {s.reason}</span> : null}
                </li>
              ))}
              {plan.effects.map((e, i) => (
                <li key={`e-${i}`}>
                  {t(`editor.fx.cmd.${e.op}` as Key, { name: fxName(e.what) })}
                  {e.reason !== '' ? <span className="field-hint ai-reason"> {e.reason}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {plan.checks.length > 0 ? (
            <>
              <p className="command-title">{t('ai.checks')}</p>
              <ul className="command-list">
                {plan.checks.map((c, i) => (
                  <li key={`c-${i}`} className={`check check-${c.outcome}`}>
                    <span aria-hidden="true">{GLYPH[c.outcome]}</span> {scopeName(c.region)} · {metricName(c.metric)}: {fmtNum(c.before)} → {fmtNum(c.after)}{' '}
                    <span className="field-hint">{t(`ai.check.${c.outcome}` as Key)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {plan.outside_warning ? <p className="field-hint">{plan.outside_warning}</p> : null}
        </>
      )}
      {notApplied.length > 0 ? (
        <div>
          <p className="command-title">{t('ai.notApplied')}</p>
          <ul className="command-list">
            {notApplied.map((u, i) => (
              <li key={`${i}-${u}`}>{u}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}
