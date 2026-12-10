import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { addPoint, getCurve, isIdentity, MAX_POINTS, movePoint, removePoint, sampleCurve, type Point } from './curve'
import type { Recipe } from './recipeEdit'

/** Cạnh khung vẽ đường cong (điểm ảnh CSS; đề xuất của trợ lý, spec GĐ1d6c2b mục 3.2). */
export const PLOT = 240
const STEP = 0.01
const STEP_BIG = 0.05

interface Props {
  recipe: Recipe
  disabled?: boolean
  /** Đặt đường cong (`null` = đường chéo): `drag` là bản tạm khi kéo, `set` là một lần đặt. */
  onCurve: (points: Point[] | null, mode: 'drag' | 'set') => void
  /** Hết cử chỉ kéo điểm. */
  onCommit: () => void
}

const fmt = (v: number) => v.toFixed(2)

/**
 * Trình sửa đường cong (spec GĐ1d6c2b mục 3.2): khung vuông có lưới và đường chéo; nhấn vào chỗ trống thêm điểm, kéo điểm để đổi, nhấp đúp hoặc Delete xóa điểm giữa;
 * mỗi điểm là một nút `slider` dùng được bằng phím mũi tên (0,01; Shift 0,05); ô Input và Output cho điểm đang chọn; Reset curve về đường chéo.
 */
export function CurveEditor({ recipe, disabled, onCurve, onCommit }: Props) {
  const { t } = useI18n()
  const points = getCurve(recipe)
  const [sel, setSel] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const plot = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ id: number; index: number } | null>(null)
  const latest = useRef({ points, onCurve, onCommit })
  latest.current = { points, onCurve, onCommit }

  // điểm đang chọn không còn tồn tại (Undo, Reset): bỏ chọn
  useEffect(() => {
    if (sel !== null && sel >= points.length) setSel(null)
  }, [sel, points.length])

  const toXY = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = plot.current ? plot.current.getBoundingClientRect() : { left: 0, top: 0, width: PLOT, height: PLOT }
    const w = r.width > 0 ? r.width : PLOT
    const h = r.height > 0 ? r.height : PLOT
    return [(e.clientX - r.left) / w, 1 - (e.clientY - r.top) / h]
  }

  const onPlotDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    const [x, y] = toXY(e)
    const r = addPoint(latest.current.points, x, y)
    if (r.index < 0) {
      setFull(r.points.length >= MAX_POINTS)
      return
    }
    setFull(false)
    setSel(r.index)
    drag.current = { id: e.pointerId, index: r.index }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    onCurve(r.points, 'drag')
  }
  const onHandleDown = (e: React.PointerEvent<HTMLButtonElement>, index: number) => {
    if (disabled || e.button !== 0) return
    e.stopPropagation()
    setSel(index)
    drag.current = { id: e.pointerId, index }
    plot.current?.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const [x, y] = toXY(e)
    latest.current.onCurve(movePoint(latest.current.points, d.index, x, y), 'drag')
  }
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    latest.current.onCommit()
  }

  const remove = (i: number) => {
    const next = removePoint(points, i)
    if (next === points) return
    setSel(null)
    setFull(false)
    onCurve(next, 'set')
  }
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.shiftKey ? STEP_BIG : STEP
    const [x, y] = points[i]
    let next: Point[] | null = null
    if (e.key === 'ArrowLeft') next = movePoint(points, i, x - step, y)
    else if (e.key === 'ArrowRight') next = movePoint(points, i, x + step, y)
    else if (e.key === 'ArrowUp') next = movePoint(points, i, x, y + step)
    else if (e.key === 'ArrowDown') next = movePoint(points, i, x, y - step)
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      remove(i)
      return
    } else return
    e.preventDefault()
    onCurve(next, 'set')
  }

  const path = sampleCurve(points)
    .map((p, k) => `${k === 0 ? 'M' : 'L'}${(p[0] * PLOT).toFixed(1)} ${((1 - Math.min(1, Math.max(0, p[1]))) * PLOT).toFixed(1)}`)
    .join(' ')
  const selected = sel !== null && sel < points.length ? sel : null
  const interior = selected !== null && selected > 0 && selected < points.length - 1

  return (
    <fieldset className="curve-editor" disabled={disabled} data-curve="">
      <legend>{t('editor.curve')}</legend>
      <div
        ref={plot}
        className="curve-plot"
        role="group"
        aria-label={t('editor.curve.graph')}
        style={{ width: PLOT, height: PLOT }}
        onPointerDown={onPlotDown}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <svg width={PLOT} height={PLOT} viewBox={`0 0 ${PLOT} ${PLOT}`} aria-hidden="true">
          {[1, 2, 3].map((k) => (
            <g key={k} className="curve-grid">
              <line x1={(k * PLOT) / 4} y1="0" x2={(k * PLOT) / 4} y2={PLOT} />
              <line x1="0" y1={(k * PLOT) / 4} x2={PLOT} y2={(k * PLOT) / 4} />
            </g>
          ))}
          <line className="curve-diagonal" x1="0" y1={PLOT} x2={PLOT} y2="0" />
          <path className="curve-line" d={path} fill="none" />
        </svg>
        {points.map((p, i) => (
          <button
            key={i}
            type="button"
            role="slider"
            className={`curve-handle${i === selected ? ' is-selected' : ''}`}
            data-point={i}
            style={{ left: p[0] * PLOT, top: (1 - p[1]) * PLOT }}
            aria-label={t('editor.curve.point', { n: i + 1, m: points.length })}
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={Number(p[1].toFixed(2))}
            aria-valuetext={t('editor.curve.valuetext', { x: fmt(p[0]), y: fmt(p[1]) })}
            onPointerDown={(e) => onHandleDown(e, i)}
            onFocus={() => setSel(i)}
            onKeyDown={(e) => onKey(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              remove(i)
            }}
          />
        ))}
      </div>
      <p className="field-hint">{t('editor.curve.hint')}</p>
      {full ? (
        <p className="field-hint" role="status">
          {t('editor.curve.max')}
        </p>
      ) : null}
      {selected !== null ? (
        <div className="curve-fields">
          <NumberField label={t('editor.curve.input')} value={points[selected][0]} readOnly={!interior} onSet={(v) => onCurve(movePoint(points, selected, v, points[selected][1]), 'set')} />
          <NumberField label={t('editor.curve.output')} value={points[selected][1]} onSet={(v) => onCurve(movePoint(points, selected, points[selected][0], v), 'set')} />
        </div>
      ) : null}
      <div className="region-actions">
        <button type="button" className="button" disabled={!interior} onClick={() => selected !== null && remove(selected)}>
          {t('editor.curve.delete')}
        </button>
        <button type="button" className="button" disabled={isIdentity(points)} onClick={() => onCurve(null, 'set')}>
          {t('editor.curve.reset')}
        </button>
      </div>
    </fieldset>
  )
}

function NumberField({ label, value, readOnly, onSet }: { label: string; value: number; readOnly?: boolean; onSet: (v: number) => void }) {
  const [text, setText] = useState(fmt(value))
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setText(fmt(value))
  }, [value, editing])
  const commit = () => {
    setEditing(false)
    const n = Number(text.replace(',', '.'))
    if (text.trim() === '' || !Number.isFinite(n)) {
      setText(fmt(value))
      return
    }
    const v = Math.min(1, Math.max(0, n))
    setText(fmt(v))
    if (Math.abs(v - value) > 1e-9) onSet(v)
  }
  return (
    <label className="curve-field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        readOnly={readOnly}
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
          if (e.key === 'Escape') {
            setEditing(false)
            setText(fmt(value))
          }
        }}
      />
    </label>
  )
}
