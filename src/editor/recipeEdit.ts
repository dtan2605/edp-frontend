import { getCurve, isIdentity } from './curve'
import { effectsModified } from './effectsEdit'

/**
 * Chỉnh các trường Recipe của nhóm Cơ bản, Tông, Màu (spec GĐ1d6c1 mục 4.1), HSL và Chi tiết (spec GĐ1d6c2a mục 4), Color grading (spec GĐ1d6c2b). Thuần: không phụ thuộc giao diện.
 * Recipe là đối tượng JSON do máy chủ trả; chỉ đổi đúng các trường được chọn, giữ nguyên mọi trường còn lại (lớp vùng, LUT, đường cong, color grading...).
 */

export type Recipe = Record<string, unknown>

/** 8 dải màu của HSL, theo thứ tự của schema (`color.hsl.<dải>`). */
export const HSL_BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const
export type HslBand = (typeof HSL_BANDS)[number]
export type HslProp = 'hue' | 'sat' | 'lum'
export const HSL_PROPS: HslProp[] = ['hue', 'sat', 'lum']
export type HslId = `hsl-${HslBand}-${HslProp}`
export const hslId = (band: HslBand, prop: HslProp): HslId => `hsl-${band}-${prop}`

/** Ba bánh xe của Color grading, theo thứ tự của schema (`color.grade.<bánh>`). */
export const GRADE_WHEELS = ['shadows', 'midtones', 'highlights'] as const
export type GradeWheel = (typeof GRADE_WHEELS)[number]
export type GradeProp = 'hue' | 'sat' | 'lum'
export const GRADE_PROPS: GradeProp[] = ['hue', 'sat', 'lum']
export type GradeId = `grade-${GradeWheel}-${GradeProp}`
export const gradeId = (wheel: GradeWheel, prop: GradeProp): GradeId => `grade-${wheel}-${prop}`

/** Sáu điều khiển của nhóm Chi tiết. */
export type DetailId = 'clarity' | 'sharpenAmount' | 'sharpenRadius' | 'sharpenMasking' | 'denoiseLuma' | 'denoiseChroma'

/** Mã của một điều khiển (khóa dịch `editor.control.<mã>` cho nhóm Cơ bản, Tông, Màu, Chi tiết; HSL dùng `editor.hsl.<hue|sat|lum>`). */
export type ControlId = 'exposure' | 'contrast' | 'highlights' | 'shadows' | 'whites' | 'blacks' | 'vibrance' | 'saturation' | 'kelvin' | 'tint' | DetailId | HslId | GradeId | 'gradeBlending' | 'gradeBalance'

export type ControlGroup = 'basic' | 'tone' | 'color' | 'hsl' | 'grade' | 'effects' | 'detail'

export interface ControlSpec {
  id: ControlId
  group: ControlGroup
  path: string[]
  min: number
  max: number
  /** Bước nhảy của thanh kéo (đề xuất của trợ lý). */
  step: number
  /** Giá trị mặc định của Recipe rỗng (nhấp đúp về giá trị này). */
  def: number
  /** Số chữ số thập phân khi hiển thị. */
  digits: number
}

/** Phần của `ControlSpec` mà thanh kéo và `clampControl` cần (thanh của vùng không có `id` hay `path` của Recipe toàn cục). */
export type SliderSpec = Pick<ControlSpec, 'min' | 'max' | 'step' | 'def' | 'digits'>

const BASE_CONTROLS: ControlSpec[] = [
  { id: 'exposure', group: 'basic', path: ['base', 'exposure'], min: -5, max: 5, step: 0.05, def: 0, digits: 2 },
  { id: 'kelvin', group: 'basic', path: ['base', 'wb', 'kelvin'], min: 2000, max: 50000, step: 50, def: 6500, digits: 0 },
  { id: 'tint', group: 'basic', path: ['base', 'wb', 'tint'], min: -150, max: 150, step: 1, def: 0, digits: 0 },
  { id: 'contrast', group: 'tone', path: ['tone', 'contrast'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'highlights', group: 'tone', path: ['tone', 'highlights'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'shadows', group: 'tone', path: ['tone', 'shadows'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'whites', group: 'tone', path: ['tone', 'whites'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'blacks', group: 'tone', path: ['tone', 'blacks'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'vibrance', group: 'color', path: ['color', 'vibrance'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'saturation', group: 'color', path: ['color', 'saturation'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
]

/** Chi tiết: khoảng và mặc định theo `docs/specs/recipe-theme.md` mục 3; bước nhảy là đề xuất của trợ lý. */
const DETAIL_CONTROLS: ControlSpec[] = [
  { id: 'clarity', group: 'detail', path: ['detail', 'clarity'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'sharpenAmount', group: 'detail', path: ['detail', 'sharpen', 'amount'], min: 0, max: 150, step: 1, def: 0, digits: 0 },
  { id: 'sharpenRadius', group: 'detail', path: ['detail', 'sharpen', 'radius'], min: 0.5, max: 3, step: 0.1, def: 1, digits: 1 },
  { id: 'sharpenMasking', group: 'detail', path: ['detail', 'sharpen', 'masking'], min: 0, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'denoiseLuma', group: 'detail', path: ['detail', 'denoise', 'luma'], min: 0, max: 100, step: 1, def: 0, digits: 0 },
  { id: 'denoiseChroma', group: 'detail', path: ['detail', 'denoise', 'chroma'], min: 0, max: 100, step: 1, def: 0, digits: 0 },
]

/** HSL: 8 dải × (hue, sat, lum), mỗi giá trị −100 … +100, mặc định 0. */
const HSL_CONTROLS: ControlSpec[] = HSL_BANDS.flatMap((band) =>
  HSL_PROPS.map((prop): ControlSpec => ({ id: hslId(band, prop), group: 'hsl', path: ['color', 'hsl', band, prop], min: -100, max: 100, step: 1, def: 0, digits: 0 })),
)

/** Color grading (spec GĐ1d6c2b mục 2): mỗi bánh hue 0…360, sat 0…100, lum −100…+100; blending 0…100 (mặc định 50), balance −100…+100. Khoảng theo `crates/edp-core/src/recipe.rs`; bước nhảy là đề xuất của trợ lý. */
const GRADE_CONTROLS: ControlSpec[] = [
  ...GRADE_WHEELS.flatMap((wheel) => [
    { id: gradeId(wheel, 'hue'), group: 'grade', path: ['color', 'grade', wheel, 'hue'], min: 0, max: 360, step: 1, def: 0, digits: 0 } as ControlSpec,
    { id: gradeId(wheel, 'sat'), group: 'grade', path: ['color', 'grade', wheel, 'sat'], min: 0, max: 100, step: 1, def: 0, digits: 0 } as ControlSpec,
    { id: gradeId(wheel, 'lum'), group: 'grade', path: ['color', 'grade', wheel, 'lum'], min: -100, max: 100, step: 1, def: 0, digits: 0 } as ControlSpec,
  ]),
  { id: 'gradeBlending', group: 'grade', path: ['color', 'grade', 'blending'], min: 0, max: 100, step: 1, def: 50, digits: 0 },
  { id: 'gradeBalance', group: 'grade', path: ['color', 'grade', 'balance'], min: -100, max: 100, step: 1, def: 0, digits: 0 },
]

export const CONTROLS: ControlSpec[] = [...BASE_CONTROLS, ...DETAIL_CONTROLS, ...HSL_CONTROLS, ...GRADE_CONTROLS]

const SPEC_BY_ID = new Map<ControlId, ControlSpec>(CONTROLS.map((c) => [c.id, c]))
export const controlSpec = (id: ControlId): ControlSpec => SPEC_BY_ID.get(id) as ControlSpec

/** Phần của `detail` mà một thanh Chi tiết thuộc về (khung xem tạm khi kéo chỉ giữ phần này, spec GĐ1d6c2a mục 4.4); thanh khác: null. */
export type DetailPart = 'clarity' | 'sharpen' | 'denoise'
export function detailPart(id: ControlId): DetailPart | null {
  if (id === 'clarity') return 'clarity'
  if (id === 'sharpenAmount' || id === 'sharpenRadius' || id === 'sharpenMasking') return 'sharpen'
  if (id === 'denoiseLuma' || id === 'denoiseChroma') return 'denoise'
  return null
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Đọc một số theo đường dẫn; thiếu hoặc không phải số thì `fallback`. */
export function getNumber(r: Recipe, path: string[], fallback: number): number {
  let cur: unknown = r
  for (const k of path) {
    if (!isObj(cur)) return fallback
    cur = cur[k]
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : fallback
}

/** Bản sao có trường `path` đặt thành `value` (tạo các đối tượng trung gian nếu thiếu); không sửa bản gốc. */
export function setPath(r: Recipe, path: string[], value: unknown): Recipe {
  const [head, ...rest] = path
  const out: Obj = { ...r }
  if (rest.length === 0) {
    out[head] = value
    return out
  }
  const child = isObj(r[head]) ? (r[head] as Obj) : {}
  out[head] = setPath(child, rest, value)
  return out
}

/** Kẹp về khoảng của điều khiển và làm tròn theo bước (tránh 0,30000000000000004). */
export function clampControl(spec: SliderSpec, value: number): number {
  if (!Number.isFinite(value)) return spec.def
  const v = Math.min(spec.max, Math.max(spec.min, value))
  const decimals = Math.max(0, Math.ceil(-Math.log10(spec.step)))
  return Number(v.toFixed(Math.min(decimals, 6)))
}

export function getControl(r: Recipe, id: ControlId): number {
  const s = controlSpec(id)
  return getNumber(r, s.path, s.def)
}

/** Đặt giá trị của một điều khiển (đã kẹp). Kelvin và tint nằm trong `base.wb`: dùng `setWb` để đổi cả chế độ. */
export function setControl(r: Recipe, id: ControlId, value: number): Recipe {
  const s = controlSpec(id)
  return setPath(r, s.path, clampControl(s, value))
}

/** Đặt nhiều điều khiển một lúc (mỗi giá trị đã kẹp): dùng khi một thao tác đổi hai giá trị (đĩa màu đặt hue và saturation). */
export function setControls(r: Recipe, updates: Array<[ControlId, number]>): Recipe {
  return updates.reduce((acc, [id, v]) => setControl(acc, id, v), r)
}

/** Đặt cả một bánh xe grading về 0 (hue, saturation, luminance). */
export function resetWheel(r: Recipe, wheel: GradeWheel): Recipe {
  return setControls(r, GRADE_PROPS.map((p): [ControlId, number] => [gradeId(wheel, p), 0]))
}

/** Đặt cả nhóm Color grading về mặc định (ba bánh về 0, Blending 50, Balance 0). */
export function resetGrading(r: Recipe): Recipe {
  return setControls(r, CONTROLS.filter((c) => c.group === 'grade').map((c): [ControlId, number] => [c.id, c.def]))
}

export function resetControl(r: Recipe, id: ControlId): Recipe {
  return setControl(r, id, controlSpec(id).def)
}

export type WbMode = 'as_shot' | 'auto' | 'manual'

export interface Wb {
  mode: WbMode
  kelvin: number
  tint: number
}

export function getWb(r: Recipe): Wb {
  const base = isObj(r.base) ? (r.base as Obj) : {}
  const wb = isObj(base.wb) ? (base.wb as Obj) : {}
  const mode = wb.mode === 'auto' || wb.mode === 'manual' ? wb.mode : 'as_shot'
  return { mode, kelvin: getNumber(r, ['base', 'wb', 'kelvin'], 6500), tint: getNumber(r, ['base', 'wb', 'tint'], 0) }
}

/** Đặt cân bằng trắng (chế độ, Kelvin, tint đã kẹp). */
export function setWb(r: Recipe, wb: Wb): Recipe {
  const k = clampControl(controlSpec('kelvin'), wb.kelvin)
  const t = clampControl(controlSpec('tint'), wb.tint)
  return setPath(r, ['base', 'wb'], { mode: wb.mode, kelvin: k, tint: t })
}

/** Số lớp vùng (danh sách chỉ đọc ở lát 1). */
export function layerSummaries(r: Recipe): Array<{ id: string; name: string; enabled: boolean }> {
  const l = r.layers
  if (!Array.isArray(l)) return []
  return l.filter(isObj).map((x, i) => ({ id: typeof x.id === 'string' ? x.id : String(i), name: typeof x.name === 'string' ? x.name : typeof x.id === 'string' ? x.id : `#${i + 1}`, enabled: x.enabled !== false }))
}

const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9

/** Dải HSL có giá trị khác 0 không. */
export function hslBandModified(r: Recipe, band: HslBand): boolean {
  return HSL_PROPS.some((p) => differs(getControl(r, hslId(band, p)), 0))
}

/**
 * Nhóm có giá trị khác mặc định không (chấm "có thay đổi" ở tiêu đề nhóm). Nhóm Cơ bản: phơi sáng khác 0 hoặc cân bằng trắng không phải As shot
 * (Kelvin và tint không tính vì Recipe đã lưu có thể mang giá trị Kelvin của ảnh ở chế độ As shot).
 */
export function groupModified(r: Recipe, group: ControlGroup): boolean {
  if (group === 'basic') return differs(getControl(r, 'exposure'), 0) || getWb(r).mode !== 'as_shot'
  if (group === 'tone' && !isIdentity(getCurve(r))) return true
  if (group === 'effects') return effectsModified(r)
  return CONTROLS.some((c) => c.group === group && differs(getControl(r, c.id), c.def))
}

/** So sánh hai Recipe theo giá trị (để biết có thay đổi cần lưu không). */
export function sameRecipe(a: Recipe, b: Recipe): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
