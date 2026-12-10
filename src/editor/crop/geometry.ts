/**
 * Hình học ảnh phía giao diện (GĐ1d22b, spec mục 1, 2, 4). Bản TS của `crates/edp-core/src/geometry.rs`: `fitCrop` và `outputSize` phải khớp Rust
 * (kiểm bằng `crates/edp-core/tests/data/fit_crop_fixtures.json`). Thuần: không gọi mạng, không phụ thuộc giao diện.
 * Editor (WASM) không áp hình học; các hàm ở đây chỉ dùng để đặt khung và vẽ.
 */
import type { Recipe } from '../recipeEdit'

export interface Crop {
  cx: number
  cy: number
  w: number
  h: number
}

/** Hình học của Recipe (`geometry`). `crop` vắng nghĩa là toàn khung. */
export interface Geometry {
  rotate90: number
  angle: number
  crop?: Crop
}

/** Dung sai kiểm khung (điểm ảnh), như `TOL` của Rust. */
const TOL = 1e-9
/** Cỡ khung tối thiểu (tỷ lệ), như `MIN_SIZE` của Rust. */
const MIN_SIZE = 1e-3
/** Khoảng góc nghiêng cho phép (độ). */
export const MAX_ANGLE = 45

const FULL: Crop = { cx: 0.5, cy: 0.5, w: 1, h: 1 }

type Pt = [number, number]

/** Kích thước sau `rotate90` k bước (k lẻ đổi chiều). */
export function rotatedDims(k: number, w: number, h: number): [number, number] {
  return k % 2 === 1 ? [h, w] : [w, h]
}

const isFull = (c: Crop) => c.cx === 0.5 && c.cy === 0.5 && c.w === 1 && c.h === 1

/** Không đổi ảnh: không xoay, không nghiêng, khung là toàn khung. */
export function isIdentity(g: Geometry): boolean {
  return g.rotate90 % 4 === 0 && g.angle === 0 && (!g.crop || isFull(g.crop))
}

/** Đọc `geometry` của Recipe (vắng thì là đồng nhất). */
export function readGeometry(recipe: Recipe): Geometry {
  const raw = recipe.geometry as Partial<{ rotate90: number; angle: number; crop: Partial<Crop> }> | undefined
  if (!raw || typeof raw !== 'object') return { rotate90: 0, angle: 0 }
  const c = raw.crop
  return {
    rotate90: Number(raw.rotate90 ?? 0),
    angle: Number(raw.angle ?? 0),
    crop: c ? { cx: Number(c.cx), cy: Number(c.cy), w: Number(c.w), h: Number(c.h) } : undefined,
  }
}

/** Đặt `geometry` của Recipe (bất biến: trả Recipe mới). Đồng nhất hay `null` thì xóa trường, để Recipe không đổi so với trước khi có hình học. */
export function setGeometry(recipe: Recipe, g: Geometry | null): Recipe {
  const next: Recipe = { ...recipe }
  if (!g || isIdentity(g)) {
    delete next.geometry
    return next
  }
  next.geometry = g.crop ? { rotate90: g.rotate90, angle: g.angle, crop: { ...g.crop } } : { rotate90: g.rotate90, angle: g.angle }
  return next
}

/** Vào khung trong (trong hệ sau `rotate90`): nửa cạnh và tâm với hệ số `s`, kiểm 4 góc sau khi nghiêng. */
function inside(theta: number, wp: number, hp: number, p: Pt, hw: number, hh: number): boolean {
  const sn = Math.sin(theta)
  const cs = Math.cos(theta)
  const cx = wp / 2
  const cy = hp / 2
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const dx = p[0] + sx * hw - cx
    const dy = p[1] + sy * hh - cy
    const x = cx + cs * dx + sn * dy
    const y = cy - sn * dx + cs * dy
    if (x < -TOL || x > wp + TOL || y < -TOL || y > hp + TOL) return false
  }
  return true
}

/**
 * Đưa khung về vừa trong ảnh `w`×`h` (như `fit_crop` của Rust): thu nhỏ quanh tâm đến hệ số lớn nhất vừa cho 4 góc; tâm ngoài vùng hợp lệ thì dịch
 * về phía tâm ảnh trước. Khung đã vừa trả về đúng giá trị cũ. Tất định.
 */
export function fitCrop(g: Geometry, w: number, h: number): Geometry {
  const c = g.crop
  if (!c) return { ...g }
  const [wp, hp] = rotatedDims(g.rotate90 % 4, w, h)
  const theta = (g.angle * Math.PI) / 180
  const ok = (p: Pt, s: number) => inside(theta, wp, hp, p, (s * c.w * wp) / 2, (s * c.h * hp) / 2)
  const p0: Pt = [c.cx * wp, c.cy * hp]
  if (ok(p0, 1)) return { ...g, crop: { ...c } }
  const center: Pt = [wp / 2, hp / 2]
  let pc: Pt = p0
  if (!ok(pc, 0)) {
    // bisection: t lớn nhất để C + t(P0 − C) vào vùng hợp lệ (C luôn hợp lệ, vùng lồi)
    let lo = 0
    let hi = 1
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (ok([center[0] + mid * (p0[0] - center[0]), center[1] + mid * (p0[1] - center[1])], 0)) lo = mid
      else hi = mid
    }
    pc = [center[0] + lo * (p0[0] - center[0]), center[1] + lo * (p0[1] - center[1])]
  }
  const shrink = (p: Pt) => {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (ok(p, mid)) lo = mid
      else hi = mid
    }
    return lo
  }
  let s = shrink(pc)
  if (s < MIN_SIZE) {
    pc = center
    s = shrink(pc)
  }
  return { rotate90: g.rotate90, angle: g.angle, crop: { cx: pc[0] / wp, cy: pc[1] / hp, w: c.w * s, h: c.h * s } }
}

/** Kích thước đầu ra (điểm ảnh, trên ảnh gốc) như `output_size` của Rust: `max(1, floor(x + 0,5))` với khung. */
export function outputSize(g: Geometry, w: number, h: number): [number, number] {
  const [wp, hp] = rotatedDims(g.rotate90 % 4, w, h)
  if (!g.crop) return [wp, hp]
  return [Math.max(1, Math.floor(g.crop.w * wp + 0.5)), Math.max(1, Math.floor(g.crop.h * hp + 0.5))]
}

/** Điểm trong hệ sau `rotate90` (liên tục) về tọa độ liên tục của ảnh gốc `w`×`h` (như `frame_to_src`). */
function rotToSrc(k: number, w: number, h: number, x: number, y: number): Pt {
  switch (k) {
    case 0:
      return [x, y]
    case 1:
      return [y, h - x]
    case 2:
      return [w - x, h - y]
    default:
      return [w - y, x]
  }
}

/** Ngược của `rotToSrc`: tọa độ ảnh gốc về hệ sau `rotate90`. */
function srcToRot(k: number, w: number, h: number, sx: number, sy: number): Pt {
  switch (k) {
    case 0:
      return [sx, sy]
    case 1:
      return [h - sy, sx]
    case 2:
      return [w - sx, h - sy]
    default:
      return [sy, w - sx]
  }
}

/**
 * Điểm P (hệ khung đã xoay 90° nhưng chưa nghiêng, tọa độ liên tục) về tọa độ ảnh gốc (spec mục 2 bước 2–3).
 * `toFrame` là phép ngược: ảnh gốc về P, dùng để đổi con trỏ thành dịch khung.
 */
export function toSrc(g: Geometry, w: number, h: number, p: Pt): Pt {
  const k = g.rotate90 % 4
  const [wp, hp] = rotatedDims(k, w, h)
  const theta = (g.angle * Math.PI) / 180
  const sn = Math.sin(theta)
  const cs = Math.cos(theta)
  const ccx = wp / 2
  const ccy = hp / 2
  const dx = p[0] - ccx
  const dy = p[1] - ccy
  return rotToSrc(k, w, h, ccx + cs * dx + sn * dy, ccy - sn * dx + cs * dy)
}

export function toFrame(g: Geometry, w: number, h: number, s: Pt): Pt {
  const k = g.rotate90 % 4
  const [wp, hp] = rotatedDims(k, w, h)
  const theta = (g.angle * Math.PI) / 180
  const sn = Math.sin(theta)
  const cs = Math.cos(theta)
  const [sx, sy] = srcToRot(k, w, h, s[0], s[1])
  const dx = sx - wp / 2
  const dy = sy - hp / 2
  return [wp / 2 + cs * dx - sn * dy, hp / 2 + sn * dx + cs * dy]
}

/** Bốn góc khung cắt trên ảnh gốc (tọa độ liên tục, theo thứ tự trên-trái, trên-phải, dưới-phải, dưới-trái; spec mục 2 bước 1–3). Dùng để vẽ. */
export function cropPolygon(g: Geometry, w: number, h: number): Pt[] {
  const [wp, hp] = rotatedDims(g.rotate90 % 4, w, h)
  const c = g.crop ?? FULL
  const [ow, oh] = outputSize(g, w, h)
  return (
    [
      [0, 0],
      [ow, 0],
      [ow, oh],
      [0, oh],
    ] as Pt[]
  ).map(([u, v]) => toSrc(g, w, h, [c.cx * wp + (u - ow / 2), c.cy * hp + (v - oh / 2)]))
}

/**
 * Khung lớn nhất có tỷ lệ pixel `ratio` (rộng/cao) đặt ở giữa, rồi `fitCrop` (spec mục 1). `ratio` là tỷ lệ của kích thước ra.
 */
export function applyAspect(g: Geometry, ratio: number, w: number, h: number): Geometry {
  const [wp, hp] = rotatedDims(g.rotate90 % 4, w, h)
  const wantW = wp / hp > ratio ? hp * ratio : wp
  const wantH = wp / hp > ratio ? hp : wp / ratio
  return fitCrop({ ...g, crop: { cx: 0.5, cy: 0.5, w: wantW / wp, h: wantH / hp } }, w, h)
}

/** Tỷ lệ pixel (rộng/cao) của lựa chọn tỷ lệ; `null` là Free. `original` theo hướng của ảnh đã xoay 90°. `swapped` đổi dọc/ngang. */
export type AspectId =
  | 'free'
  | 'original'
  | '1:1'
  | '4:5'
  | '9:16'
  | '1.91:1'
  | '3:2'
  | '2:3'
  | '4:3'
  | '3:4'
  | '5:4'
  | '16:9'
  | '16:10'
  | '21:9'
  | '9:19.5'
  | '9:20'
export interface AspectState {
  id: AspectId
  swapped: boolean
}
/** Nhóm trong ô chọn tỷ lệ (`null`: không nhóm). `9:16` nằm ở hai nhóm, giống spec mục 7. */
export const ASPECT_GROUPS: Array<{ group: 'social' | 'photo' | 'screens' | 'phone' | null; ids: AspectId[] }> = [
  { group: null, ids: ['free', 'original'] },
  { group: 'social', ids: ['1:1', '4:5', '9:16', '1.91:1'] },
  { group: 'photo', ids: ['3:2', '2:3', '4:3', '3:4', '5:4'] },
  { group: 'screens', ids: ['16:9', '16:10', '21:9'] },
  { group: 'phone', ids: ['9:16', '9:19.5', '9:20'] },
]
/** Khóa i18n mô tả một tỷ lệ (`crop.asp.<id>`, ký tự `:` và `.` đổi thành `_`). */
export const aspectKey = (id: AspectId) => `crop.asp.${id.replace(/[.:]/g, '_')}`
const PRESET: Partial<Record<AspectId, [number, number]>> = {
  '1:1': [1, 1],
  '4:5': [4, 5],
  '9:16': [9, 16],
  '1.91:1': [191, 100],
  '3:2': [3, 2],
  '2:3': [2, 3],
  '4:3': [4, 3],
  '3:4': [3, 4],
  '5:4': [5, 4],
  '16:9': [16, 9],
  '16:10': [16, 10],
  '21:9': [21, 9],
  '9:19.5': [9, 19.5],
  '9:20': [9, 20],
}

export function aspectRatio(a: AspectState, g: Geometry, w: number, h: number): number | null {
  if (a.id === 'free') return null
  const base = a.id === 'original' ? rotatedDims(g.rotate90 % 4, w, h) : PRESET[a.id]!
  const [pw, ph] = base
  return a.swapped ? ph / pw : pw / ph
}

/** Tên tỷ lệ của khung đã cắt nếu khớp một lựa chọn (sai số 1%), ngược lại null. Dùng cho nhãn "Cropped 4:5". */
export function matchRatio(ow: number, oh: number): string | null {
  for (const [name, [pw, ph]] of Object.entries(PRESET) as Array<[AspectId, [number, number]]>) {
    const r = ow / oh
    const want = pw / ph
    if (Math.abs(r - want) / want < 0.01) return name
    if (Math.abs(r - ph / pw) / (ph / pw) < 0.01) return `${ph}:${pw}`
  }
  return null
}

/** Quay 90° theo chiều kim đồng hồ `steps` lần: khung được quay theo (cx, cy, w, h đổi như hệ tọa độ quay). */
export function rotateSteps(g: Geometry, steps: number, w: number, h: number): Geometry {
  let r: Geometry = { ...g }
  for (let i = 0; i < steps; i++) {
    const c = r.crop
    r = {
      rotate90: (r.rotate90 + 1) % 4,
      angle: r.angle,
      crop: c ? { cx: 1 - c.cy, cy: c.cx, w: c.h, h: c.w } : undefined,
    }
  }
  return fitCrop(r, w, h)
}
