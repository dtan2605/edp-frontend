import { useCallback, useState } from 'react'
import { BRUSH_HARDNESS_SPEC, BRUSH_SIZE_SPEC, SNAP_SPEC, type StrokeMode } from './regions'

export interface BrushSettings {
  mode: StrokeMode
  /** Cỡ cọ: phần trăm cạnh dài ảnh. */
  size: number
  hardness: number
  /** Cọ thông minh (cắt nét theo biên vật thể khi thả chuột) và độ nhạy của nó. */
  smart: boolean
  sensitivity: number
}

const KEY = 'edp.editor.brush'
export const DEFAULT_BRUSH: BrushSettings = { mode: 'add', size: BRUSH_SIZE_SPEC.def, hardness: BRUSH_HARDNESS_SPEC.def, smart: true, sensitivity: SNAP_SPEC.def }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function read(): BrushSettings {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_BRUSH }
    const o = JSON.parse(raw) as Record<string, unknown>
    return {
      mode: o.mode === 'erase' ? 'erase' : 'add',
      size: finite(o.size) ? Math.min(BRUSH_SIZE_SPEC.max, Math.max(BRUSH_SIZE_SPEC.min, o.size)) : DEFAULT_BRUSH.size,
      hardness: finite(o.hardness) ? Math.min(BRUSH_HARDNESS_SPEC.max, Math.max(BRUSH_HARDNESS_SPEC.min, o.hardness)) : DEFAULT_BRUSH.hardness,
      smart: o.smart === false ? false : true,
      sensitivity: finite(o.sensitivity) ? Math.min(SNAP_SPEC.max, Math.max(SNAP_SPEC.min, Math.round(o.sensitivity))) : DEFAULT_BRUSH.sensitivity,
    }
  } catch {
    return { ...DEFAULT_BRUSH }
  }
}

/** Cài đặt cọ (Add hay Erase, cỡ, độ cứng, cọ thông minh và độ nhạy), nhớ theo trình duyệt (`localStorage` khóa `edp.editor.brush`; không có hoặc lỗi thì dùng mặc định). Không nằm trong Recipe. */
export function useBrushSettings(): [BrushSettings, (patch: Partial<BrushSettings>) => void] {
  const [settings, setSettings] = useState<BrushSettings>(read)
  const patch = useCallback((p: Partial<BrushSettings>) => {
    setSettings((cur) => {
      const next = { ...cur, ...p }
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // không lưu được (chế độ riêng tư, bị chặn): vẫn dùng được trong phiên này
      }
      return next
    })
  }, [])
  return [settings, patch]
}
