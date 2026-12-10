import { useEffect, useId, useState } from 'react'
import { clampControl, type SliderSpec } from './recipeEdit'

interface Props {
  spec: SliderSpec
  label: string
  value: number
  disabled?: boolean
  /** Hiện giá trị (mặc định theo `digits`). */
  format?: (v: number) => string
  /** Đang kéo (mỗi lần giá trị đổi trong cử chỉ). */
  onDrag: (v: number) => void
  /** Hết cử chỉ kéo (thả chuột, thả phím, mất focus). */
  onCommit: () => void
  /** Đặt một lần (nhập số). */
  onSet: (v: number) => void
  /** Nhấp đúp về mặc định. */
  onReset: () => void
}

/**
 * Thanh kéo của Editor (spec GĐ1d6c1 mục 4.1): kéo, ô số, phím mũi tên (±1 bước; Shift ±10 bước, theo `<input type="range">` của trình duyệt), nhấp đúp về mặc định,
 * nhãn và `aria-valuetext`. Kéo gửi `onDrag` rồi `onCommit`; ô số và nhấp đúp là một lần đặt.
 */
export function Slider({ spec, label, value, disabled, format, onDrag, onCommit, onSet, onReset }: Props) {
  const id = useId()
  const shown = format ? format(value) : value.toFixed(spec.digits)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setText(shown)
  }, [shown, editing])

  const commitText = () => {
    setEditing(false)
    const n = Number(text.replace(',', '.'))
    if (text.trim() === '' || !Number.isFinite(n)) {
      setText(shown)
      return
    }
    const v = clampControl(spec, n)
    setText(v.toFixed(spec.digits))
    if (v !== value) onSet(v)
  }

  return (
    <div className="slider">
      <label className="slider-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="slider-range"
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        disabled={disabled}
        aria-valuetext={shown}
        onChange={(e) => onDrag(clampControl(spec, Number(e.target.value)))}
        onPointerUp={onCommit}
        onPointerCancel={onCommit}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') onCommit()
        }}
        onBlur={onCommit}
        onDoubleClick={onReset}
      />
      <input
        className="slider-number"
        type="text"
        inputMode="decimal"
        aria-label={`${label} (${spec.min} … ${spec.max})`}
        value={text}
        disabled={disabled}
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commitText}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commitText()
          }
          if (e.key === 'Escape') {
            setEditing(false)
            setText(shown)
          }
        }}
      />
    </div>
  )
}
