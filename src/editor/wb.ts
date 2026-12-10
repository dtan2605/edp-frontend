import { getWb, setWb, type Recipe, type Wb } from './recipeEdit'

/** Kết quả của `Editor.estimate_wb` (JSON một dòng; `reason` là tên biến thể `WbReason` của `edp-analyze`). */
export interface WbEstimate {
  applied: boolean
  clamped: boolean
  reason: string
  kelvin: number
  tint: number
  raw_kelvin: number
  raw_tint: number
  neutral_count: number
  neutral_fraction: number
}

/** Khi không ước lượng được (ít điểm trung tính, không có nghiệm): Manual bắt đầu từ giá trị cố định này (spec d6c1 mục 4.1). */
export const FALLBACK_WB = { kelvin: 5500, tint: 0 }

/** Có nghiệm tin cậy để dùng làm giá trị khởi đầu (nghiệm chưa kẹp có nghĩa khi không phải `TooFewNeutrals` hay `SolveFailed`). */
export const hasSolution = (e: WbEstimate | null): e is WbEstimate => e !== null && e.reason !== 'TooFewNeutrals' && e.reason !== 'SolveFailed'

export type WbChoice = { ok: true; recipe: Recipe } | { ok: false; reason: 'no_estimate' }

/**
 * Chọn chế độ cân bằng trắng (spec d6c1 mục 4.1).
 * - `as_shot`: về `as_shot`, giữ Kelvin và tint đã có trong Recipe (không dùng khi `as_shot`).
 * - `manual`: giữ Kelvin và tint hiện hành nếu đang `auto` hoặc `manual`; từ `as_shot` thì lấy nghiệm chưa kẹp (`raw_*`) của ước lượng để ảnh gần như không đổi, không có thì `FALLBACK_WB`.
 * - `auto`: `mode: auto` với Kelvin và tint đã qua giới hạn thận trọng (như `apply_theme`); không có nghiệm áp dụng được thì `{ ok: false }` (giao diện báo "Not enough neutral areas").
 */
export function chooseWb(recipe: Recipe, mode: Wb['mode'], estimate: WbEstimate | null): WbChoice {
  const cur = getWb(recipe)
  if (mode === 'as_shot') return { ok: true, recipe: setWb(recipe, { ...cur, mode: 'as_shot' }) }
  if (mode === 'manual') {
    if (cur.mode !== 'as_shot') return { ok: true, recipe: setWb(recipe, { ...cur, mode: 'manual' }) }
    const start = hasSolution(estimate) ? { kelvin: estimate.raw_kelvin, tint: estimate.raw_tint } : FALLBACK_WB
    return { ok: true, recipe: setWb(recipe, { mode: 'manual', ...start }) }
  }
  if (!hasSolution(estimate) || !estimate.applied) {
    // vùng chết hoặc thiếu điểm: không có giá trị tự động áp dụng được
    return { ok: false, reason: 'no_estimate' }
  }
  return { ok: true, recipe: setWb(recipe, { mode: 'auto', kelvin: estimate.kelvin, tint: estimate.tint }) }
}

/** Giá trị Kelvin và tint hiện trên thanh kéo: Recipe `as_shot` không lưu giá trị có nghĩa nên hiện nghiệm của ước lượng (hoặc `FALLBACK_WB`). */
export function displayWb(recipe: Recipe, estimate: WbEstimate | null): { kelvin: number; tint: number } {
  const cur = getWb(recipe)
  if (cur.mode !== 'as_shot') return { kelvin: cur.kelvin, tint: cur.tint }
  return hasSolution(estimate) ? { kelvin: estimate.raw_kelvin, tint: estimate.raw_tint } : { ...FALLBACK_WB }
}

/** Kéo Kelvin hoặc tint: đặt `manual` với giá trị vừa kéo và giá trị còn lại đang hiện (thanh kéo không nhảy khi chuyển từ As shot hoặc Auto). */
export function wbFromSlider(recipe: Recipe, estimate: WbEstimate | null, which: 'kelvin' | 'tint', value: number): Recipe {
  const d = displayWb(recipe, estimate)
  return setWb(recipe, { mode: 'manual', kelvin: which === 'kelvin' ? value : d.kelvin, tint: which === 'tint' ? value : d.tint })
}
