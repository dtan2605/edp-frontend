/**
 * Hình học của đĩa chọn màu của bánh xe grading (spec GĐ1d6c2b mục 3.1). Thuần: không phụ thuộc giao diện.
 * Quy ước hue của engine (`apply_grade`, `coloradj.rs`): góc trong mặt phẳng Oklab (a = cos, b = sin), ngược chiều kim đồng hồ từ hướng đông; saturation 0…100 là bán kính (0 ở tâm).
 */

/** Điểm trỏ (x, y trong khung vuông `size`, y hướng xuống) → hue (0…359, số nguyên) và saturation (0…100, số nguyên). Gần tâm thì giữ hue cũ. */
export function pointToHueSat(x: number, y: number, size: number, prevHue = 0): { hue: number; sat: number } {
  const r = size / 2
  const dx = x - r
  const dy = y - r
  const dist = Math.hypot(dx, dy)
  const sat = Math.round(Math.min(100, (dist / r) * 100))
  if (dist < 0.5) return { hue: prevHue, sat: 0 }
  let hue = Math.round((Math.atan2(-dy, dx) * 180) / Math.PI)
  hue = ((hue % 360) + 360) % 360
  return { hue, sat }
}

/** Ngược lại: vị trí chấm đánh dấu (x, y trong khung vuông `size`) của (hue, sat). */
export function hueSatToPoint(hue: number, sat: number, size: number): { x: number; y: number } {
  const r = size / 2
  const t = (hue * Math.PI) / 180
  const d = (Math.min(100, Math.max(0, sat)) / 100) * r
  return { x: r + d * Math.cos(t), y: r - d * Math.sin(t) }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const encode = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)

/** Màu sRGB (`#rrggbb`) của Oklab (L, C, hue độ), kẹp vào gam sRGB (chỉ để minh họa). */
export function oklchToHex(L: number, C: number, hueDeg: number): string {
  const t = (hueDeg * Math.PI) / 180
  const a = C * Math.cos(t)
  const b = C * Math.sin(t)
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3)
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3)
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3)
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  const hex = (v: number) => Math.round(clamp01(encode(clamp01(v))) * 255).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(bl)}`
}

/** Độ sáng và độ rực dùng để tô đĩa (minh họa). */
export const DISC_L = 0.75
export const DISC_C = 0.12

/**
 * Nền CSS của đĩa: vòng màu theo hue (`conic-gradient` tính góc theo chiều kim đồng hồ từ đỉnh, nên góc CSS = 90° − hue) phủ lớp xám nhạt dần ra viền
 * (saturation 0 ở tâm).
 */
export function discBackground(): string {
  const stops: string[] = []
  for (let k = 0; k <= 12; k++) {
    const css = k * 30
    const hue = (((90 - css) % 360) + 360) % 360
    stops.push(`${oklchToHex(DISC_L, DISC_C, hue)} ${css}deg`)
  }
  const gray = oklchToHex(DISC_L, 0, 0)
  return `radial-gradient(circle closest-side, ${gray} 0%, ${gray}00 100%), conic-gradient(${stops.join(', ')})`
}

/** Màu của chấm đánh dấu (hue, sat): cùng công thức với đĩa, độ rực theo saturation. */
export function markerColor(hue: number, sat: number): string {
  return oklchToHex(DISC_L, (DISC_C * Math.min(100, Math.max(0, sat))) / 100, hue)
}
