/**
 * Đổi tọa độ chuột sang giá trị của núm hiệu ứng (spec GĐ1d10a mục 5; Task 5b). Thuần: không DOM, không React.
 * Quy ước góc theo `crates/edp-core/src/effects.rs` (`light`): 0 là hướng lên, 90 là sang phải, chiều kim đồng hồ.
 */

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Điểm chuột → (x, y) theo phần trăm của khung ảnh `rect` (đã gồm phóng thu), kẹp 0..100 và làm tròn số nguyên (bước của thanh). */
export function pointToPercent(clientX: number, clientY: number, rect: Rect): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
  return {
    x: Math.round(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100)),
    y: Math.round(clamp(((clientY - rect.top) / rect.height) * 100, 0, 100)),
  }
}

/** Điểm chuột quanh tâm (cx, cy) → góc 0..359 độ (làm tròn). Đỉnh (lên) là 0, phải là 90, dưới là 180. */
export function pointToAngle(clientX: number, clientY: number, cx: number, cy: number): number {
  const deg = (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI
  return Math.round((deg + 360) % 360) % 360
}
