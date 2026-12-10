import { ArrowLeftRight, RotateCcw, RotateCw } from 'lucide-react'
import { useId } from 'react'
import { useI18n, type Key } from '../../i18n'
import type { Recipe, SliderSpec } from '../recipeEdit'
import { Slider } from '../Slider'
import { applyAspect, ASPECT_GROUPS, aspectKey, aspectRatio, fitCrop, outputSize, readGeometry, rotateSteps, type AspectId, type AspectState, type Geometry, MAX_ANGLE } from './geometry'

/** Thanh nghiêng: −45…+45, bước 0,1 (spec GĐ1d22 mục 4). */
const ANGLE_SPEC: SliderSpec = { min: -MAX_ANGLE, max: MAX_ANGLE, step: 0.1, def: 0, digits: 1 }

interface Props {
  recipe: Recipe
  /** Kích thước ảnh gốc (điểm ảnh); 0 khi chưa biết thì khóa thẻ. */
  width: number
  height: number
  aspect: AspectState
  onAspect: (a: AspectState) => void
  /** Đặt khung và nghiêng: `drag` trong cử chỉ (thả là `onCommit`), `set` là một bước Undo. `null` là về toàn khung, 0°. */
  onGeo: (g: Geometry | null, mode: 'drag' | 'set') => void
  onCommit: () => void
}

/**
 * Thẻ Cắt ảnh (spec GĐ1d22 mục 4, điều chỉnh mục 7): tỷ lệ (ô chọn có nhóm), xoay 90°, chỉnh nghiêng, đặt lại, kích thước xuất. Mọi thay đổi đi qua Recipe (Undo, tự lưu).
 */
export function CropPanel({ recipe, width, height, aspect, onAspect, onGeo, onCommit }: Props) {
  const { t } = useI18n()
  const name = useId()
  const known = width > 0 && height > 0
  const g = readGeometry(recipe)
  const [ow, oh] = known ? outputSize(g, width, height) : [0, 0]

  // tên tỷ lệ: Free và Original theo ngôn ngữ; các tỷ lệ số kèm mô tả đã dịch
  const optionText = (id: AspectId) => (id === 'free' ? t('crop.aspect.free') : id === 'original' ? t('crop.aspect.original') : t(aspectKey(id) as Key))

  // đặt tỷ lệ: đổi lựa chọn và đặt khung lớn nhất đúng tỷ lệ ở giữa (không đổi Recipe khi chọn Free)
  const pick = (next: AspectState) => {
    onAspect(next)
    const r = aspectRatio(next, g, width, height)
    if (r !== null) onGeo(applyAspect(g, r, width, height), 'set')
  }

  return (
    <div className="crop-panel">
      <div className="crop-aspect-field">
        <label className="field-label" htmlFor={`${name}-aspect`}>
          {t('crop.aspect')}
        </label>
        <select
          id={`${name}-aspect`}
          className="crop-select"
          disabled={!known}
          value={aspect.id}
          onChange={(e) => pick({ id: e.target.value as AspectId, swapped: aspect.swapped })}
        >
          {ASPECT_GROUPS.map(({ group, ids }) => {
            const options = ids.map((id) => (
              <option key={id} value={id}>
                {optionText(id)}
              </option>
            ))
            return group ? (
              <optgroup key={group} label={t(`crop.group.${group}` as Key)}>
                {options}
              </optgroup>
            ) : (
              options
            )
          })}
        </select>
      </div>

      <div className="crop-row">
        <button type="button" className="button" disabled={!known || aspect.id === 'free'} aria-label={t('crop.swap')} title={t('crop.swap')} onClick={() => pick({ id: aspect.id, swapped: !aspect.swapped })}>
          <ArrowLeftRight aria-hidden="true" size={16} />
        </button>
        <button type="button" className="button" disabled={!known} aria-label={t('crop.rotateLeft')} title={t('crop.rotateLeft')} onClick={() => onGeo(rotateSteps(g, 3, width, height), 'set')}>
          <RotateCcw aria-hidden="true" size={16} />
          <span className="btn-label">{t('crop.rotateLeft')}</span>
        </button>
        <button type="button" className="button" disabled={!known} aria-label={t('crop.rotateRight')} title={t('crop.rotateRight')} onClick={() => onGeo(rotateSteps(g, 1, width, height), 'set')}>
          <RotateCw aria-hidden="true" size={16} />
          <span className="btn-label">{t('crop.rotateRight')}</span>
        </button>
      </div>

      <Slider
        spec={ANGLE_SPEC}
        label={t('crop.straighten')}
        value={g.angle}
        disabled={!known}
        format={(v) => t('crop.angleValue', { angle: v.toFixed(1) })}
        onDrag={(v) => onGeo(fitCrop({ ...g, angle: v }, width, height), 'drag')}
        onCommit={onCommit}
        onSet={(v) => onGeo(fitCrop({ ...g, angle: v }, width, height), 'set')}
        onReset={() => onGeo(fitCrop({ ...g, angle: 0 }, width, height), 'set')}
      />

      <div className="crop-row">
        <button
          type="button"
          className="button"
          disabled={!known}
          onClick={() => {
            onAspect({ id: 'original', swapped: false })
            onGeo(null, 'set')
          }}
        >
          {t('crop.reset')}
        </button>
      </div>

      <p className="crop-output" role="status" aria-live="polite">
        {known ? t('crop.output', { w: ow, h: oh }) : '—'}
      </p>
      <p className="field-hint">{t('crop.hint')}</p>
    </div>
  )
}
