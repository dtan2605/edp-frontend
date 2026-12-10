import { useRef } from 'react'
import { useI18n } from '../i18n'
import { effectNumber, findEffect, setEffectField } from './effectsEdit'
import type { FxEdit } from './EffectCard'
import { pointToAngle, pointToPercent } from './effectHandleMath'
import type { Recipe } from './recipeEdit'

/**
 * Núm kéo trên ảnh (Task 5b; GĐ1d10b thêm `rays`): tâm của hiệu ứng `radial`, `flare` hoặc `rays` đang được chọn (`shape.x`, `shape.y`). Kéo là `drag`, thả là `onCommit` (một bước Undo), như các thanh.
 * Đặt trong khung phóng thu (`.editor-zoom`), nên tọa độ theo phần trăm của chính ảnh. Bổ sung cho thanh X và Y, không thay thế.
 */
export function EffectPositionHandle({ recipe, selected, onEdit, onCommit }: { recipe: Recipe; selected: string | null; onEdit: FxEdit; onCommit: () => void }) {
  const { t } = useI18n()
  const dragging = useRef<number | null>(null)
  const fx = selected ? findEffect(recipe, selected) : null
  if (!fx || (fx.type !== 'radial' && fx.type !== 'flare' && fx.type !== 'rays')) return null
  const id = String(fx.id)
  const x = effectNumber(fx, 'shape.x')
  const y = effectNumber(fx, 'shape.y')
  const label = t('editor.fx.handle.center')

  // khung là `.editor-zoom` (cha trực tiếp của núm): tọa độ chuột đổi sang phần trăm của ảnh, đúng cả khi đã phóng
  const apply = (ev: React.PointerEvent<HTMLButtonElement>, mode: 'drag' | 'set') => {
    const frame = ev.currentTarget.parentElement
    if (!frame) return
    const p = pointToPercent(ev.clientX, ev.clientY, frame.getBoundingClientRect())
    onEdit((r) => setEffectField(setEffectField(r, id, 'shape.x', p.x), id, 'shape.y', p.y), mode)
  }

  return (
    <button
      type="button"
      className="fx-handle"
      aria-label={label}
      title={label}
      style={{ left: `${x}%`, top: `${y}%` }}
      onPointerDown={(ev) => {
        // không để khung ảnh dịch chuyển hay phóng khi bấm núm
        ev.stopPropagation()
        if (ev.button !== 0) return
        dragging.current = ev.pointerId
        ev.currentTarget.setPointerCapture?.(ev.pointerId)
        apply(ev, 'drag')
      }}
      onPointerMove={(ev) => {
        if (dragging.current === ev.pointerId) apply(ev, 'drag')
      }}
      onPointerUp={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
      onPointerCancel={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
      onDoubleClick={(ev) => ev.stopPropagation()}
    />
  )
}

/**
 * Núm xoay hướng ánh sáng (`shape.angle`) đặt trên thẻ loại rim, halo, linear. Chuột là phần bổ sung: mọi giá trị vẫn chỉnh được bằng thanh Angle,
 * nên núm ẩn khỏi trình đọc màn hình (`aria-hidden`).
 */
export function AngleKnob({ value, disabled, onDrag, onCommit }: { value: number; disabled?: boolean; onDrag: (angle: number) => void; onCommit: () => void }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement | null>(null)
  const dragging = useRef<number | null>(null)
  const apply = (ev: { clientX: number; clientY: number }) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    onDrag(pointToAngle(ev.clientX, ev.clientY, rect.left + rect.width / 2, rect.top + rect.height / 2))
  }
  return (
    <div
      ref={ref}
      className="fx-knob"
      aria-hidden="true"
      title={t('editor.fx.handle.angle')}
      style={{ transform: `rotate(${value}deg)`, pointerEvents: disabled ? 'none' : undefined }}
      onPointerDown={(ev) => {
        if (disabled || ev.button !== 0) return
        dragging.current = ev.pointerId
        ev.currentTarget.setPointerCapture?.(ev.pointerId)
        apply(ev)
      }}
      onPointerMove={(ev) => {
        if (dragging.current === ev.pointerId) apply(ev)
      }}
      onPointerUp={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
      onPointerCancel={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
    >
      <span className="fx-knob-needle" />
    </div>
  )
}
