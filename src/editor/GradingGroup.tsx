import { useRef, type ReactNode } from 'react'
import { useI18n, type Key } from '../i18n'
import { discBackground, hueSatToPoint, markerColor, pointToHueSat } from './gradeDisc'
import { getControl, GRADE_PROPS, gradeId, GRADE_WHEELS, type ControlId, type GradeWheel, type Recipe } from './recipeEdit'

/** Cạnh đĩa chọn màu (điểm ảnh CSS; đề xuất của trợ lý, spec GĐ1d6c2b mục 3.1). */
export const DISC_SIZE = 128

export type EditMode = 'drag' | 'set'

interface Props {
  recipe: Recipe
  disabled?: boolean
  /** Dựng một thanh kéo của `ControlsPanel` (cùng cách nối với kéo, lưu, đặt lại). */
  renderSlider: (id: ControlId, label: string) => ReactNode
  /** Sửa nhiều điều khiển một lúc (đĩa màu đặt hue và saturation cùng lúc). `drag` là bản tạm khi kéo, `set` là một lần đặt. */
  onEditMany: (updates: Array<[ControlId, number]>, mode: EditMode) => void
  /** Hết cử chỉ kéo đĩa. */
  onCommit: () => void
  onResetWheel: (wheel: GradeWheel) => void
  onResetAll: () => void
}

/**
 * Color grading (spec GĐ1d6c2b mục 3.1): ba bánh xe Shadows, Midtones, Highlights (đĩa chọn màu + ba thanh Hue, Saturation, Luminance + Reset) và hai thanh
 * Blending, Balance. Đĩa chỉ là phần bổ sung bằng chuột (`aria-hidden`); mọi giá trị chỉnh được bằng thanh có nhãn.
 */
export function GradingGroup({ recipe, disabled, renderSlider, onEditMany, onCommit, onResetWheel, onResetAll }: Props) {
  const { t } = useI18n()
  return (
    <div className="grading">
      {GRADE_WHEELS.map((w) => (
        <WheelCard key={w} wheel={w} recipe={recipe} disabled={disabled} renderSlider={renderSlider} onEditMany={onEditMany} onCommit={onCommit} onReset={() => onResetWheel(w)} />
      ))}
      {renderSlider('gradeBlending', t('editor.grade.blending'))}
      {renderSlider('gradeBalance', t('editor.grade.balance'))}
      <div className="region-actions">
        <button type="button" className="button" disabled={disabled} onClick={onResetAll}>
          {t('editor.grade.resetAll')}
        </button>
      </div>
    </div>
  )
}

interface CardProps extends Pick<Props, 'recipe' | 'disabled' | 'renderSlider' | 'onEditMany' | 'onCommit'> {
  wheel: GradeWheel
  onReset: () => void
}

function WheelCard({ wheel, recipe, disabled, renderSlider, onEditMany, onCommit, onReset }: CardProps) {
  const { t } = useI18n()
  const name = t(`editor.grade.${wheel}` as Key)
  const hueId = gradeId(wheel, 'hue')
  const satId = gradeId(wheel, 'sat')
  const hue = getControl(recipe, hueId)
  const sat = getControl(recipe, satId)
  const ref = useRef<HTMLDivElement | null>(null)
  const dragging = useRef<number | null>(null)
  const latestHue = useRef(hue)
  latestHue.current = hue

  const point = (e: { clientX: number; clientY: number }) => {
    const r = ref.current ? ref.current.getBoundingClientRect() : { left: 0, top: 0, width: 0 }
    const k = r.width > 0 ? DISC_SIZE / r.width : 1
    return pointToHueSat((e.clientX - r.left) * k, (e.clientY - ((r as DOMRect).top ?? 0)) * k, DISC_SIZE, latestHue.current)
  }
  const apply = (e: { clientX: number; clientY: number }, mode: EditMode) => {
    const hs = point(e)
    latestHue.current = hs.hue
    onEditMany(
      [
        [hueId, hs.hue],
        [satId, hs.sat],
      ],
      mode,
    )
  }
  const dot = hueSatToPoint(hue, sat, DISC_SIZE)
  return (
    <fieldset className="grade-wheel" disabled={disabled} data-wheel={wheel}>
      <legend>{name}</legend>
      <div
        ref={ref}
        className="grade-disc"
        aria-hidden="true"
        title={t('editor.grade.discHint')}
        style={{ width: DISC_SIZE, height: DISC_SIZE, background: discBackground() }}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return
          dragging.current = e.pointerId
          e.currentTarget.setPointerCapture?.(e.pointerId)
          apply(e, 'drag')
        }}
        onPointerMove={(e) => {
          if (dragging.current === e.pointerId) apply(e, 'drag')
        }}
        onPointerUp={(e) => {
          if (dragging.current !== e.pointerId) return
          dragging.current = null
          onCommit()
        }}
        onPointerCancel={(e) => {
          if (dragging.current !== e.pointerId) return
          dragging.current = null
          onCommit()
        }}
        onDoubleClick={() =>
          onEditMany(
            [
              [hueId, 0],
              [satId, 0],
            ],
            'set',
          )
        }
      >
        <span className="grade-marker" data-marker={wheel} style={{ left: dot.x, top: dot.y, background: markerColor(hue, sat) }} />
      </div>
      {GRADE_PROPS.map((p) => renderSlider(gradeId(wheel, p), t(`editor.grade.${p}` as Key, { wheel: name })))}
      <button type="button" className="button" onClick={onReset}>
        {t('editor.grade.resetWheel', { wheel: name })}
      </button>
    </fieldset>
  )
}
