import { useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { HSL_BANDS, HSL_PROPS, hslBandModified, hslId, type ControlId, type HslBand, type Recipe } from './recipeEdit'

/** Màu minh họa của 8 ô (cố định, chỉ để nhận biết; tên dải luôn hiện bằng chữ). */
export const CHIP_COLOR: Record<HslBand, string> = {
  red: '#e5484d',
  orange: '#f76b15',
  yellow: '#f5d90a',
  green: '#30a46c',
  aqua: '#12a594',
  blue: '#0091ff',
  purple: '#8e4ec6',
  magenta: '#e93d82',
}

interface Props {
  recipe: Recipe
  disabled?: boolean
  /** Dựng một thanh kéo của `ControlsPanel` (cùng cách nối với kéo, lưu, đặt lại). */
  renderSlider: (id: ControlId, label: string) => ReactNode
}

/**
 * HSL (spec GĐ1d6c2a mục 4.2): hàng 8 ô màu là nhóm radio (mũi tên chuyển dải); dải đang chọn hiện 3 thanh Hue, Saturation, Luminance.
 * Ô có dấu chấm khi dải có giá trị khác 0; tên dải đang chọn luôn hiện bằng chữ.
 */
export function HslPicker({ recipe, disabled, renderSlider }: Props) {
  const { t } = useI18n()
  const [band, setBand] = useState<HslBand>('red')
  const bandName = t(`editor.hsl.band.${band}`)
  return (
    <div className="hsl">
      <div className="hsl-chips" role="radiogroup" aria-label={t('editor.hsl.bands')}>
        {HSL_BANDS.map((b) => (
          <label key={b} className={`hsl-chip${b === band ? ' is-selected' : ''}`} title={t(`editor.hsl.band.${b}`)}>
            <input type="radio" name="hsl-band" value={b} checked={b === band} disabled={disabled} onChange={() => setBand(b)} />
            <span className="hsl-swatch" style={{ background: CHIP_COLOR[b] }} aria-hidden="true" />
            <span className="visually-hidden">{t(`editor.hsl.band.${b}`)}</span>
            {hslBandModified(recipe, b) ? <span className="hsl-dot" aria-hidden="true" data-band={b} /> : null}
          </label>
        ))}
      </div>
      <p className="hsl-band-name" aria-live="polite">
        {bandName}
      </p>
      {HSL_PROPS.map((p) => renderSlider(hslId(band, p), t(`editor.hsl.${p}`, { band: bandName })))}
    </div>
  )
}
