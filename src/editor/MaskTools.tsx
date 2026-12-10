import { useI18n } from '../i18n'
import type { Recipe } from './recipeEdit'
import { BRUSH_HARDNESS_SPEC, BRUSH_SIZE_SPEC, SNAP_SPEC, getInvert, getMaskValue, getStrokes, MASK_SPECS, strokeLimit, type MaskKey, type StrokeMode, type Target } from './regions'
import { Slider } from './Slider'
import type { BrushSettings } from './useBrushSettings'

interface Props {
  recipe: Recipe
  target: Target
  settings: BrushSettings
  onSettings: (patch: Partial<BrushSettings>) => void
  painting: boolean
  onPaint: (on: boolean) => void
  /** Chưa chỉnh được (mặt nạ AI đang tải). */
  disabled?: boolean
  onMaskDrag: (key: MaskKey, v: number) => void
  onMaskCommit: () => void
  onMaskSet: (key: MaskKey, v: number) => void
  onMaskReset: (key: MaskKey) => void
  onInvert: (on: boolean) => void
  onClear: () => void
}

const MODES: StrokeMode[] = ['add', 'erase']
const noop = () => {}

/**
 * Mục Mask của bảng vùng (spec GĐ1d6c3b mục 6): Paint (bật cọ), Add/Erase, Size, Hardness, Feather, Expand, Invert, Clear strokes.
 * Cài đặt cọ không nằm trong Recipe (nhớ theo trình duyệt); Feather, Expand, Invert và nét nằm trong lớp của đích.
 */
export function MaskTools({ recipe, target, settings, onSettings, painting, onPaint, disabled, onMaskDrag, onMaskCommit, onMaskSet, onMaskReset, onInvert, onClear }: Props) {
  const { t } = useI18n()
  const strokes = getStrokes(recipe, target).length
  const limit = strokeLimit(recipe, target)
  const invert = getInvert(recipe, target)
  const slider = (key: MaskKey, label: string) => (
    <Slider key={key} spec={MASK_SPECS[key]} label={label} value={getMaskValue(recipe, target, key)} disabled={disabled} onDrag={(v) => onMaskDrag(key, v)} onCommit={onMaskCommit} onSet={(v) => onMaskSet(key, v)} onReset={() => onMaskReset(key)} />
  )
  return (
    <fieldset className="mask-tools" disabled={disabled}>
      <legend>{t('editor.mask')}</legend>
      <button type="button" className="button mask-paint" aria-pressed={painting} onClick={() => onPaint(!painting)}>
        {t('editor.mask.paint')}
      </button>
      <div className="choices" role="radiogroup" aria-label={t('editor.mask.mode')}>
        {MODES.map((m) => (
          <label key={m} className="choice">
            <input type="radio" name="brush-mode" value={m} checked={settings.mode === m} onChange={() => onSettings({ mode: m })} />
            {t(`editor.mask.${m}`)}
          </label>
        ))}
      </div>
      <Slider spec={BRUSH_SIZE_SPEC} label={t('editor.mask.size')} value={settings.size} onDrag={(v) => onSettings({ size: v })} onCommit={noop} onSet={(v) => onSettings({ size: v })} onReset={() => onSettings({ size: BRUSH_SIZE_SPEC.def })} />
      <Slider spec={BRUSH_HARDNESS_SPEC} label={t('editor.mask.hardness')} value={settings.hardness} onDrag={(v) => onSettings({ hardness: v })} onCommit={noop} onSet={(v) => onSettings({ hardness: v })} onReset={() => onSettings({ hardness: BRUSH_HARDNESS_SPEC.def })} />
      <div className="region-actions">
        <button type="button" className="button" aria-pressed={settings.smart} title={t('editor.mask.smartHint')} onClick={() => onSettings({ smart: !settings.smart })}>
          {t('editor.mask.smart')}
        </button>
      </div>
      {settings.smart ? (
        <Slider spec={SNAP_SPEC} label={t('editor.mask.sensitivity')} value={settings.sensitivity} onDrag={(v) => onSettings({ sensitivity: v })} onCommit={noop} onSet={(v) => onSettings({ sensitivity: v })} onReset={() => onSettings({ sensitivity: SNAP_SPEC.def })} />
      ) : null}
      {painting ? <p className="field-hint">{t('editor.mask.hint')}</p> : null}
      {limit.full ? (
        <p className="field-hint" role="status">
          {t('editor.mask.limit')}
        </p>
      ) : null}
      {slider('feather', t('editor.mask.feather'))}
      {slider('expand', t('editor.mask.expand'))}
      <div className="region-actions">
        <button type="button" className="button" aria-pressed={invert} onClick={() => onInvert(!invert)}>
          {t('editor.mask.invert')}
        </button>
        <button type="button" className="button" disabled={strokes === 0} onClick={onClear}>
          {t('editor.mask.clear')}
        </button>
      </div>
    </fieldset>
  )
}
