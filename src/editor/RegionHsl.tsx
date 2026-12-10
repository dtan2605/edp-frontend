import { useState } from 'react'
import { useI18n } from '../i18n'
import { CHIP_COLOR } from './HslPicker'
import { HSL_BANDS, HSL_PROPS, type HslBand, type Recipe } from './recipeEdit'
import { getRegionValue, regionHslBandModified, regionHslKey, regionSpec, type RegionKey, type Target } from './regions'
import { Slider } from './Slider'
import { useGroupState } from './useGroupState'

interface Props {
  recipe: Recipe
  target: Target
  disabled?: boolean
  onDrag: (key: RegionKey, v: number) => void
  onCommit: () => void
  onSet: (key: RegionKey, v: number) => void
  onReset: (key: RegionKey) => void
}

/**
 * HSL của một vùng (spec GĐ1d6c3c mục 3.4): nhóm thu gọn được (nhớ theo trình duyệt); hàng 8 ô màu là nhóm radio, dải đang chọn hiện ba thanh Hue, Saturation, Luminance
 * (−100…+100). Ô có dấu chấm khi dải của lớp khác 0. Cùng giao diện với HSL toàn cục nhưng đọc và ghi `adjust.hsl` của lớp vùng.
 */
export function RegionHsl({ recipe, target, disabled, onDrag, onCommit, onSet, onReset }: Props) {
  const { t } = useI18n()
  const [groups, setGroup] = useGroupState()
  const [band, setBand] = useState<HslBand>('orange')
  const bandName = t(`editor.hsl.band.${band}`)
  const anyModified = HSL_BANDS.some((b) => regionHslBandModified(recipe, target, b))
  return (
    <details open={groups.regionHsl} className="control-group region-hsl" data-group="regionHsl">
      <summary
        onClick={(e) => {
          e.preventDefault()
          setGroup('regionHsl', !groups.regionHsl)
        }}
      >
        {t('editor.group.hsl')}
        {anyModified ? (
          <>
            <span className="group-dot" aria-hidden="true" />
            <span className="visually-hidden">{t('editor.hasChanges')}</span>
          </>
        ) : null}
      </summary>
      <div className="hsl">
        <div className="hsl-chips" role="radiogroup" aria-label={t('editor.hsl.bands')}>
          {HSL_BANDS.map((b) => (
            <label key={b} className={`hsl-chip${b === band ? ' is-selected' : ''}`} title={t(`editor.hsl.band.${b}`)}>
              <input type="radio" name="region-hsl-band" value={b} checked={b === band} disabled={disabled} onChange={() => setBand(b)} />
              <span className="hsl-swatch" style={{ background: CHIP_COLOR[b] }} aria-hidden="true" />
              <span className="visually-hidden">{t(`editor.hsl.band.${b}`)}</span>
              {regionHslBandModified(recipe, target, b) ? <span className="hsl-dot" aria-hidden="true" data-band={b} /> : null}
            </label>
          ))}
        </div>
        <p className="hsl-band-name" aria-live="polite">
          {bandName}
        </p>
        {HSL_PROPS.map((p) => {
          const key = regionHslKey(band, p)
          return (
            <Slider
              key={key}
              spec={regionSpec(key)}
              label={t(`editor.hsl.${p}`, { band: bandName })}
              value={getRegionValue(recipe, target, key)}
              disabled={disabled}
              onDrag={(v) => onDrag(key, v)}
              onCommit={onCommit}
              onSet={(v) => onSet(key, v)}
              onReset={() => onReset(key)}
            />
          )
        })}
      </div>
    </details>
  )
}
