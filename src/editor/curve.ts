/**
 * Đường cong tone của Editor (spec GĐ1d6c2b mục 2). Thuần: không phụ thuộc giao diện.
 * `evalCurve` cài lại đúng nội suy monotone cubic (Fritsch-Carlson) của `crates/edp-engine/src/reference/curve.rs`; ngoài [x đầu, x cuối] giữ hằng của điểm đầu hoặc cuối.
 * Điểm đầu và cuối khóa x (chỉ đổi y); điểm giữa cách hàng xóm tối thiểu `MIN_GAP`; tối đa `MAX_POINTS` điểm, tối thiểu 2.
 */
import type { Recipe } from './recipeEdit'

export type Point = [number, number]

export const MAX_POINTS = 32
export const MIN_POINTS = 2
/** Khoảng cách x tối thiểu giữa hai điểm kề (đề xuất của trợ lý). */
export const MIN_GAP = 0.01
export const IDENTITY: Point[] = [
  [0, 0],
  [1, 1],
]

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
/** Làm tròn 4 chữ số thập phân (giá trị lưu trong Recipe). */
const r4 = (v: number) => Math.round(v * 10000) / 10000

/** Nội suy tại `x` qua các điểm `points` (x tăng ngặt, ít nhất 2 điểm). */
export function evalCurve(points: Point[], x: number): number {
  const n = points.length
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  if (x <= xs[0]) return ys[0]
  if (x >= xs[n - 1]) return ys[n - 1]
  const h: number[] = []
  const delta: number[] = []
  for (let k = 0; k < n - 1; k++) {
    h.push(xs[k + 1] - xs[k])
    delta.push((ys[k + 1] - ys[k]) / h[k])
  }
  const m = new Array<number>(n).fill(0)
  m[0] = delta[0]
  m[n - 1] = delta[n - 2]
  for (let k = 1; k < n - 1; k++) m[k] = delta[k - 1] * delta[k] <= 0 ? 0 : (delta[k - 1] + delta[k]) / 2
  for (let k = 0; k < n - 1; k++) {
    if (delta[k] === 0) {
      m[k] = 0
      m[k + 1] = 0
    } else {
      const a = m[k] / delta[k]
      const b = m[k + 1] / delta[k]
      const s = a * a + b * b
      if (s > 9) {
        const tau = 3 / Math.sqrt(s)
        m[k] = tau * a * delta[k]
        m[k + 1] = tau * b * delta[k]
      }
    }
  }
  let k = 0
  while (k < n - 2 && x >= xs[k + 1]) k++
  const t = (x - xs[k]) / h[k]
  const t2 = t * t
  const t3 = t2 * t
  const h00 = 2 * t3 - 3 * t2 + 1
  const h10 = t3 - 2 * t2 + t
  const h01 = -2 * t3 + 3 * t2
  const h11 = t3 - t2
  return h00 * ys[k] + h10 * h[k] * m[k] + h01 * ys[k + 1] + h11 * h[k] * m[k + 1]
}

/** Đúng 2 điểm [0,0] và [1,1] (đường chéo, không đổi ảnh). */
export function isIdentity(points: Point[]): boolean {
  return points.length === 2 && points[0][0] === 0 && points[0][1] === 0 && points[1][0] === 1 && points[1][1] === 1
}

/** Điểm của Recipe (`tone.curve.points`) nếu hợp lệ về hình dạng, ngược lại đường chéo. */
export function getCurve(r: Recipe): Point[] {
  const tone = r.tone
  const curve = typeof tone === 'object' && tone !== null ? (tone as Record<string, unknown>).curve : undefined
  const pts = typeof curve === 'object' && curve !== null ? (curve as Record<string, unknown>).points : undefined
  if (!Array.isArray(pts) || pts.length < MIN_POINTS) return IDENTITY.map((p) => [...p] as Point)
  const out: Point[] = []
  for (const p of pts) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return IDENTITY.map((q) => [...q] as Point)
    out.push([clamp01(p[0]), clamp01(p[1])])
  }
  return out
}

/** Ghi đường cong vào Recipe; đường chéo (hoặc `null`) thì bỏ khóa `tone.curve` để Recipe không đổi. */
export function setCurve(r: Recipe, points: Point[] | null): Recipe {
  if (points === null || isIdentity(points)) {
    const tone = typeof r.tone === 'object' && r.tone !== null ? { ...(r.tone as Record<string, unknown>) } : null
    if (!tone || !('curve' in tone)) return r
    delete tone.curve
    return { ...r, tone }
  }
  const tone = typeof r.tone === 'object' && r.tone !== null ? (r.tone as Record<string, unknown>) : {}
  return { ...r, tone: { ...tone, curve: { points: points.map((p) => [r4(clamp01(p[0])), r4(clamp01(p[1]))]) } } }
}

/** Thêm điểm tại (x, y) vào đúng thứ tự; không thêm khi đủ 32 điểm hoặc x cách điểm gần nhất dưới `MIN_GAP`. Trả `{ points, index }` (index = -1 nếu không thêm). */
export function addPoint(points: Point[], x: number, y: number): { points: Point[]; index: number } {
  if (points.length >= MAX_POINTS) return { points, index: -1 }
  const px = clamp01(x)
  let at = points.findIndex((p) => p[0] > px)
  if (at < 0) at = points.length
  const left = at > 0 ? points[at - 1][0] : -Infinity
  const right = at < points.length ? points[at][0] : Infinity
  if (px - left < MIN_GAP || right - px < MIN_GAP) return { points, index: -1 }
  const next = points.slice()
  next.splice(at, 0, [r4(px), r4(clamp01(y))])
  return { points: next, index: at }
}

/** Đặt điểm `i` tại (x, y): điểm đầu và cuối giữ x; điểm giữa kẹp x vào (x trái + MIN_GAP, x phải − MIN_GAP); y kẹp [0, 1]. */
export function movePoint(points: Point[], i: number, x: number, y: number): Point[] {
  if (i < 0 || i >= points.length) return points
  const last = points.length - 1
  const px = i === 0 || i === last ? points[i][0] : Math.min(points[i + 1][0] - MIN_GAP, Math.max(points[i - 1][0] + MIN_GAP, clamp01(x)))
  const next = points.slice()
  next[i] = [r4(px), r4(clamp01(y))]
  return next
}

/** Xóa điểm giữa `i` (điểm đầu, cuối và đường cong chỉ còn 2 điểm thì không xóa). */
export function removePoint(points: Point[], i: number): Point[] {
  if (points.length <= MIN_POINTS || i <= 0 || i >= points.length - 1) return points
  const next = points.slice()
  next.splice(i, 1)
  return next
}

/** Lấy mẫu đường cong đều theo x để vẽ (n + 1 điểm từ x đầu đến x cuối của khung [0, 1]). */
export function sampleCurve(points: Point[], n = 64): Point[] {
  const out: Point[] = []
  for (let i = 0; i <= n; i++) {
    const x = i / n
    out.push([x, evalCurve(points, x)])
  }
  return out
}
