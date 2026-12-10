import type { Masks } from './f16'
import { clampControl, HSL_BANDS, HSL_PROPS, type HslBand, type HslProp, type Recipe, type SliderSpec } from './recipeEdit'

/**
 * Chỉnh theo vùng (spec GĐ1d6c3a và GĐ1d6c3b): một "đích" là vùng AI (Da, Nền, Người: lớp đầu tiên có `mask.type` khớp) hoặc vùng tự vẽ (lớp `brush` theo `id`).
 * Chỉnh `adjust.exposure`, `adjust.temp`, `adjust.saturation`, `adjust.vibrance`, `adjust.hsl` (GĐ1d6c3c), `opacity`, mặt nạ (`feather`, `expand`, `invert`) và nét cọ `mask.strokes`. Thuần: không phụ thuộc giao diện.
 */

export const REGIONS = ['skin', 'background', 'subject', 'clothes'] as const
export type Region = (typeof REGIONS)[number]
/** Vùng tự vẽ: `area:<id lớp>`. */
export type AreaScope = `area:${string}`
export type Scope = 'whole' | Region | AreaScope
/** Đích của một thao tác chỉnh: vùng AI hoặc vùng tự vẽ. */
export type Target = Region | AreaScope
export type RegionBaseKey = 'exposure' | 'temp' | 'opacity' | 'saturation' | 'vibrance'
/** Một giá trị HSL của lớp: `hsl-<dải>-<hue|sat|lum>` (đường `adjust.hsl.<dải>.<giá trị>`). */
export type RegionHslKey = `hsl-${HslBand}-${HslProp}`
export type RegionKey = RegionBaseKey | RegionHslKey
export const regionHslKey = (band: HslBand, prop: HslProp): RegionHslKey => `hsl-${band}-${prop}`
const isHslKey = (k: RegionKey): k is RegionHslKey => k.startsWith('hsl-')
export type MaskKey = 'feather' | 'expand'

/** Khoảng theo `recipe.schema.json` (`layerAdjust`, `layer.opacity`, `layer.mask`); bước nhảy là đề xuất của trợ lý. */
export const REGION_SPECS: Record<RegionBaseKey, SliderSpec> = {
  exposure: { min: -5, max: 5, step: 0.05, def: 0, digits: 2 },
  temp: { min: -100, max: 100, step: 1, def: 0, digits: 0 },
  opacity: { min: 0, max: 100, step: 1, def: 100, digits: 0 },
  saturation: { min: -100, max: 100, step: 1, def: 0, digits: 0 },
  vibrance: { min: -100, max: 100, step: 1, def: 0, digits: 0 },
}
/** Mỗi giá trị HSL của lớp: −100…+100 (như HSL toàn cục), mặc định 0. */
export const HSL_REGION_SPEC: SliderSpec = { min: -100, max: 100, step: 1, def: 0, digits: 0 }
/** Khoảng, bước và mặc định của một giá trị chỉnh theo vùng. */
export const regionSpec = (key: RegionKey): SliderSpec => (isHslKey(key) ? HSL_REGION_SPEC : REGION_SPECS[key])
/** Dải và giá trị của một khóa HSL. */
const hslParts = (key: RegionHslKey): [HslBand, HslProp] => {
  const [, band, prop] = key.split('-')
  return [band as HslBand, prop as HslProp]
}
/** `adjust` mới với giá trị `key` đặt thành `v` (tạo các đối tượng trung gian). */
function withAdjust(adjust: unknown, key: RegionKey, v: number): Obj {
  const a: Obj = isObj(adjust) ? adjust : {}
  if (!isHslKey(key)) return { ...a, [key]: v }
  const [band, prop] = hslParts(key)
  const hsl: Obj = isObj(a.hsl) ? a.hsl : {}
  const cur: Obj = isObj(hsl[band]) ? (hsl[band] as Obj) : {}
  return { ...a, hsl: { ...hsl, [band]: { ...cur, [prop]: v } } }
}
export const MASK_SPECS: Record<MaskKey, SliderSpec> = {
  feather: { min: 0, max: 100, step: 1, def: 0, digits: 0 },
  expand: { min: -50, max: 50, step: 1, def: 0, digits: 0 },
}
/** Cỡ cọ trên giao diện: phần trăm cạnh dài ảnh (lưu trong Recipe là phần mười nghìn: 1% = 100). */
export const BRUSH_SIZE_SPEC: SliderSpec = { min: 0.05, max: 25, step: 0.05, def: 3, digits: 2 }
export const BRUSH_HARDNESS_SPEC: SliderSpec = { min: 0, max: 100, step: 1, def: 50, digits: 0 }
/** Độ nhạy của cọ thông minh (`snap` của nét, 1…100; spec GĐ1d6c3b2). 0 hoặc vắng là cọ thường. */
export const SNAP_SPEC: SliderSpec = { min: 1, max: 100, step: 1, def: 50, digits: 0 }

/** Số lớp tối đa của Recipe (schema `layers.maxItems`) và giới hạn nét (spec GĐ1d6c3b mục 3; đề xuất của trợ lý). */
export const MAX_LAYERS = 16
export const MAX_STROKES_PER_LAYER = 200
export const MAX_POINTS_PER_STROKE = 1000
export const MAX_POINTS_PER_RECIPE = 20000
export const STROKE_RADIUS_MIN = 5
export const STROKE_RADIUS_MAX = 2500
export const PT_MAX = 10000

/** Tỷ lệ ô `person ≥ 0,5` dưới ngưỡng này thì coi là không có người (cùng định nghĩa và ngưỡng `min_person_fraction` của auto-edit, GĐ2g). */
export const NO_PERSON_LIMIT = 0.05

export type StrokeMode = 'add' | 'erase'
export interface Stroke {
  mode: StrokeMode
  radius: number
  hardness: number
  /** Cọ thông minh: độ nhạy 1…100; vắng hoặc 0 là cọ thường (không ghi ra Recipe). */
  snap?: number
  pts: number[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const layerList = (r: Recipe): unknown[] => (Array.isArray(r.layers) ? r.layers : [])
const kindOf = (l: unknown): unknown => (isObj(l) && isObj(l.mask) ? l.mask.type : undefined)
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

export const isArea = (t: Target | Scope): t is AreaScope => typeof t === 'string' && t.startsWith('area:')
export const areaId = (t: AreaScope): string => t.slice(5)
export const areaScope = (id: string): AreaScope => `area:${id}`

function indexOfTarget(r: Recipe, t: Target): number {
  const list = layerList(r)
  if (isArea(t)) {
    const id = areaId(t)
    // vùng là lớp brush (tự vẽ) hoặc object (object mask của SAM 3, CR-012)
    return list.findIndex((l) => isObj(l) && l.id === id && (kindOf(l) === 'brush' || kindOf(l) === 'object'))
  }
  return list.findIndex((l) => kindOf(l) === t)
}

/** Lớp của đích (vùng AI: lớp đầu tiên cùng loại; vùng tự vẽ: lớp `brush` có đúng `id`), hoặc null. */
export function findRegionLayer(r: Recipe, t: Target): Obj | null {
  const l = layerList(r)[indexOfTarget(r, t)]
  return isObj(l) ? l : null
}

/** Số lớp khác cùng loại (ngoài lớp đang hiển thị); chỉ có nghĩa với vùng AI. */
export function extraRegionLayers(r: Recipe, t: Target): number {
  if (isArea(t)) return 0
  return Math.max(0, layerList(r).filter((l) => kindOf(l) === t).length - 1)
}

export const canCreateLayer = (r: Recipe): boolean => layerList(r).length < MAX_LAYERS

export function getRegionValue(r: Recipe, t: Target, key: RegionKey): number {
  const l = findRegionLayer(r, t)
  const def = regionSpec(key).def
  if (!l) return def
  if (key === 'opacity') return num(l.opacity, 100)
  if (!isObj(l.adjust)) return 0
  if (isHslKey(key)) {
    const [band, prop] = hslParts(key)
    const hsl = l.adjust.hsl
    const cur = isObj(hsl) ? hsl[band] : undefined
    return isObj(cur) ? num(cur[prop], 0) : 0
  }
  return num(l.adjust[key], 0)
}

/** Id chưa dùng cho lớp mới (`region-<loại>`, `region-<loại>-2`, ...). */
function newRegionId(r: Recipe, region: Region): string {
  const used = new Set(layerList(r).map((l) => (isObj(l) ? l.id : undefined)))
  let id = `region-${region}`
  for (let n = 2; used.has(id); n++) id = `region-${region}-${n}`
  return id
}

/** Lớp vùng AI mới (chưa có chỉnh nào); đủ 16 lớp thì null. */
function blankRegionLayer(r: Recipe, region: Region): Obj | null {
  if (!canCreateLayer(r)) return null
  return { id: newRegionId(r, region), enabled: true, opacity: 100, mask: { type: region }, adjust: {} }
}

/** Thay lớp thứ `idx` (đích đã có) bằng kết quả của `f`. */
function mapLayer(r: Recipe, idx: number, f: (l: Obj) => Obj): Recipe {
  return { ...r, layers: layerList(r).map((l, i) => (i === idx ? f(l as Obj) : l)) }
}

/**
 * Đặt một giá trị của đích (đã kẹp). Vùng AI chưa có lớp: tạo lớp ở lần chỉnh đầu (giá trị bằng mặc định thì không tạo; đủ 16 lớp thì không tạo). Vùng tự vẽ luôn có lớp.
 * Lớp đã có mà đang tắt: tự bật lại (chỉnh không bao giờ để ảnh đứng yên, như nút Before).
 */
export function setRegionValue(r: Recipe, t: Target, key: RegionKey, value: number): Recipe {
  const spec = regionSpec(key)
  const v = clampControl(spec, value)
  const idx = indexOfTarget(r, t)
  if (idx < 0) {
    if (isArea(t) || v === spec.def) return r
    const blank = blankRegionLayer(r, t)
    if (!blank) return r
    const layer: Obj = key === 'opacity' ? { ...blank, opacity: v } : { ...blank, adjust: withAdjust({}, key, v) }
    return { ...r, layers: [...layerList(r), layer] }
  }
  return mapLayer(r, idx, (old) => {
    const next: Obj = { ...old, enabled: true }
    if (key === 'opacity') next.opacity = v
    else next.adjust = withAdjust(old.adjust, key, v)
    return next
  })
}

/** Bật hoặc tắt lớp của đích; chưa có lớp thì không làm gì. */
export function setRegionEnabled(r: Recipe, t: Target, enabled: boolean): Recipe {
  const idx = indexOfTarget(r, t)
  return idx < 0 ? r : mapLayer(r, idx, (l) => ({ ...l, enabled }))
}

/** Xóa lớp của đích (vùng AI: lớp đầu tiên cùng loại); hết lớp thì bỏ cả trường `layers`. */
export function removeRegionLayer(r: Recipe, t: Target): Recipe {
  const idx = indexOfTarget(r, t)
  if (idx < 0) return r
  const rest = layerList(r).filter((_, i) => i !== idx)
  if (rest.length > 0) return { ...r, layers: rest }
  const out = { ...r }
  delete out.layers
  return out
}

/** Dải HSL của lớp của đích có giá trị khác 0 không (chấm trên ô màu của bảng vùng). */
export function regionHslBandModified(r: Recipe, t: Target, band: HslBand): boolean {
  return HSL_PROPS.some((p) => getRegionValue(r, t, regionHslKey(band, p)) !== 0)
}

/** Lớp của đích đang bật và có chỉnh khác 0 (exposure, temp, saturation, vibrance hoặc HSL; chấm "có chỉnh" ở nút phạm vi). */
export function regionModified(r: Recipe, t: Target): boolean {
  const l = findRegionLayer(r, t)
  if (!l || l.enabled === false) return false
  if (['exposure', 'temp', 'saturation', 'vibrance'].some((k) => getRegionValue(r, t, k as RegionBaseKey) !== 0)) return true
  return HSL_BANDS.some((band) => regionHslBandModified(r, t, band))
}

/** Lớp có nhưng không có tác dụng: đã tắt hoặc Opacity 0. */
export function regionOff(r: Recipe, t: Target): 'disabled' | 'opacity0' | null {
  const l = findRegionLayer(r, t)
  if (!l) return null
  if (l.enabled === false) return 'disabled'
  return getRegionValue(r, t, 'opacity') === 0 ? 'opacity0' : null
}

// ---------- vùng tự vẽ ----------

export interface AreaInfo {
  id: string
  /** Tên do người dùng hoặc hệ thống đặt (chưa đặt thì rỗng: giao diện hiển thị "Area N"). */
  name: string
  /** Vùng từ object mask của SAM 3 (CR-012) hay vùng tự vẽ. */
  object: boolean
}

/** Các vùng hiện trong bộ chọn phạm vi: lớp `brush` (vùng tự vẽ) và lớp `object` (object mask của SAM 3, CR-012), theo thứ tự mảng. */
export function areasOf(r: Recipe): AreaInfo[] {
  return layerList(r)
    .filter((l): l is Obj => isObj(l) && (kindOf(l) === 'brush' || kindOf(l) === 'object'))
    .map((l) => ({ id: String(l.id), name: typeof l.name === 'string' ? l.name : '', object: kindOf(l) === 'object' }))
}

/** Id chưa dùng cho vùng tự vẽ mới (`area-1`, `area-2`, ...). */
export function newAreaId(r: Recipe): string {
  const used = new Set(layerList(r).map((l) => (isObj(l) ? l.id : undefined)))
  for (let n = 1; ; n++) if (!used.has(`area-${n}`)) return `area-${n}`
}

/** Thêm một vùng tự vẽ rỗng; đủ 16 lớp thì `null`. */
export function addArea(r: Recipe): { recipe: Recipe; id: string } | null {
  if (!canCreateLayer(r)) return null
  const id = newAreaId(r)
  const layer: Obj = { id, enabled: true, opacity: 100, mask: { type: 'brush' }, adjust: {} }
  return { recipe: { ...r, layers: [...layerList(r), layer] }, id }
}

/** Đặt tên vùng tự vẽ (cắt khoảng trắng hai đầu; rỗng thì bỏ tên). */
export function renameArea(r: Recipe, id: string, name: string): Recipe {
  const idx = indexOfTarget(r, areaScope(id))
  if (idx < 0) return r
  const trimmed = name.trim()
  return mapLayer(r, idx, (l) => {
    const next = { ...l }
    if (trimmed === '') delete next.name
    else next.name = trimmed
    return next
  })
}

// ---------- mặt nạ: Feather, Expand, Invert, nét ----------

export function getMaskValue(r: Recipe, t: Target, key: MaskKey): number {
  const l = findRegionLayer(r, t)
  return l && isObj(l.mask) ? num(l.mask[key], MASK_SPECS[key].def) : MASK_SPECS[key].def
}

export function getInvert(r: Recipe, t: Target): boolean {
  const l = findRegionLayer(r, t)
  return !!(l && isObj(l.mask) && l.mask.invert === true)
}

/** Lớp của đích, tạo lớp vùng AI rỗng nếu chưa có (vùng tự vẽ luôn có); `null` nếu không tạo được. Trả Recipe đã có lớp và chỉ số của nó. */
function ensureLayer(r: Recipe, t: Target): { recipe: Recipe; idx: number } | null {
  const idx = indexOfTarget(r, t)
  if (idx >= 0) return { recipe: r, idx }
  if (isArea(t)) return null
  const blank = blankRegionLayer(r, t)
  if (!blank) return null
  const recipe = { ...r, layers: [...layerList(r), blank] }
  return { recipe, idx: layerList(r).length }
}

function mapMask(r: Recipe, t: Target, f: (m: Obj) => Obj, enable: boolean): Recipe {
  const e = ensureLayer(r, t)
  if (!e) return r
  return mapLayer(e.recipe, e.idx, (l) => ({ ...l, ...(enable ? { enabled: true } : {}), mask: f(isObj(l.mask) ? l.mask : {}) }))
}

/** Đặt Feather hoặc Expand (đã kẹp). Giá trị bằng mặc định mà chưa có lớp thì không tạo lớp. Chỉnh lớp đang tắt thì tự bật lại. */
export function setMaskValue(r: Recipe, t: Target, key: MaskKey, value: number): Recipe {
  const spec = MASK_SPECS[key]
  const v = clampControl(spec, value)
  if (indexOfTarget(r, t) < 0 && v === spec.def) return r
  return mapMask(r, t, (m) => ({ ...m, [key]: v }), true)
}

/** Bật hoặc tắt Invert của đích (tạo lớp vùng AI nếu cần khi bật). */
export function setInvert(r: Recipe, t: Target, on: boolean): Recipe {
  if (indexOfTarget(r, t) < 0 && !on) return r
  return mapMask(r, t, (m) => ({ ...m, invert: on }), true)
}

export function getStrokes(r: Recipe, t: Target): Stroke[] {
  const l = findRegionLayer(r, t)
  const s = l && isObj(l.mask) ? l.mask.strokes : undefined
  return Array.isArray(s) ? (s as Stroke[]) : []
}

/** Tổng số điểm của mọi nét trong Recipe (giới hạn cả Recipe). */
export function totalPoints(r: Recipe): number {
  return layerList(r).reduce<number>((n, l) => {
    const s = isObj(l) && isObj(l.mask) ? l.mask.strokes : undefined
    return n + (Array.isArray(s) ? (s as Stroke[]).reduce((m, st) => m + st.pts.length / 2, 0) : 0)
  }, 0)
}

export interface StrokeLimit {
  strokes: number
  points: number
  /** Không thêm được nét mới nữa (đủ nét ở lớp này, hoặc đủ điểm cả Recipe). */
  full: boolean
}

export function strokeLimit(r: Recipe, t: Target): StrokeLimit {
  const strokes = getStrokes(r, t).length
  const points = totalPoints(r)
  return { strokes, points, full: strokes >= MAX_STROKES_PER_LAYER || points >= MAX_POINTS_PER_RECIPE }
}

/** Bao một số về số nguyên trong [lo, hi]. */
const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)))

/** Nét đã chuẩn hóa: bán kính, độ cứng và điểm kẹp về khoảng; cắt bớt điểm vượt giới hạn một nét. */
export function normalizeStroke(s: Stroke): Stroke {
  const pts = s.pts.slice(0, 2 * MAX_POINTS_PER_STROKE).map((v) => clampInt(v, 0, PT_MAX))
  const snap = s.snap !== undefined && s.snap > 0 ? clampInt(s.snap, SNAP_SPEC.min, SNAP_SPEC.max) : 0
  return {
    mode: s.mode,
    radius: clampInt(s.radius, STROKE_RADIUS_MIN, STROKE_RADIUS_MAX),
    hardness: Math.min(100, Math.max(0, s.hardness)),
    ...(snap > 0 ? { snap } : {}),
    pts: pts.length % 2 === 0 ? pts : pts.slice(0, -1),
  }
}

/**
 * Thêm một nét vào đích (vùng AI chưa có lớp thì tạo lớp). Không thêm khi nét rỗng, đủ nét ở lớp, hoặc vượt tổng điểm của Recipe (trả Recipe gốc).
 * Dùng khi vẽ: gọi lại với nét đang vẽ dở trên Recipe trước khi bắt đầu nét.
 */
export function addStroke(r: Recipe, t: Target, stroke: Stroke): Recipe {
  const s = normalizeStroke(stroke)
  if (s.pts.length < 2) return r
  const lim = strokeLimit(r, t)
  if (lim.strokes >= MAX_STROKES_PER_LAYER || lim.points + s.pts.length / 2 > MAX_POINTS_PER_RECIPE) return r
  const e = ensureLayer(r, t)
  if (!e) return r
  return mapLayer(e.recipe, e.idx, (l) => {
    const m = isObj(l.mask) ? l.mask : {}
    return { ...l, enabled: true, mask: { ...m, strokes: [...(Array.isArray(m.strokes) ? (m.strokes as Stroke[]) : []), s] } }
  })
}

/** Xóa mọi nét của đích (không còn nét thì bỏ trường `strokes`). */
export function clearStrokes(r: Recipe, t: Target): Recipe {
  const idx = indexOfTarget(r, t)
  if (idx < 0 || getStrokes(r, t).length === 0) return r
  return mapLayer(r, idx, (l) => {
    const m = { ...(isObj(l.mask) ? l.mask : {}) }
    delete m.strokes
    return { ...l, mask: m }
  })
}

/** Có lớp bật cần mặt nạ AI (da, nền, người) không: không thì không cần tải mặt nạ AI (như `needs_ai_masks` ở Rust). */
export function needsAiMasks(r: Recipe): boolean {
  return layerList(r).some((l) => isObj(l) && l.enabled !== false && (kindOf(l) === 'skin' || kindOf(l) === 'background' || kindOf(l) === 'subject' || kindOf(l) === 'clothes'))
}

export function objectMaskSemantics(r: Recipe): string[] {
  return layerList(r).filter((l) => isObj(l) && l.enabled !== false && isObj(l.mask) && l.mask.type === 'object' && typeof l.mask.semantic === 'string' && l.mask.semantic.trim()).map((l) => isObj(l) && isObj(l.mask) ? l.mask.semantic as string : '').filter((v, i, a) => Boolean(v) && a.indexOf(v) === i)
}

/** Lớp có chỉnh sửa mặt nạ (nét, Expand, Feather hoặc vùng tự vẽ) cần mặt nạ cuối do WASM dựng (như `has_mask_edits` ở Rust). */
export function hasMaskEdits(l: unknown): boolean {
  if (!isObj(l) || !isObj(l.mask)) return false
  const m = l.mask
  return m.type === 'brush' || (Array.isArray(m.strokes) && m.strokes.length > 0) || num(m.expand, 0) !== 0 || num(m.feather, 0) !== 0
}

// ---------- tọa độ ----------

/** Điểm con trỏ (toạ độ màn hình) thành cặp `[x, y]` phần mười nghìn của ảnh; `rect` là hộp của ảnh đã phóng thu và dịch chuyển. */
export function pointToPt(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): [number, number] {
  if (rect.width <= 0 || rect.height <= 0) return [0, 0]
  return [clampInt(((clientX - rect.left) / rect.width) * PT_MAX, 0, PT_MAX), clampInt(((clientY - rect.top) / rect.height) * PT_MAX, 0, PT_MAX)]
}

/** Bán kính nét (phần mười nghìn cạnh dài) từ cỡ cọ trên giao diện (% cạnh dài), đã kẹp. */
export const sizeToRadius = (sizePercent: number): number => clampInt(sizePercent * 100, STROKE_RADIUS_MIN, STROKE_RADIUS_MAX)

/** Khoảng cách (điểm ảnh của ảnh hiển thị `imgW × imgH`) giữa hai điểm `pts`, để lọc điểm gần nhau. */
export function ptDistance(a: [number, number], b: [number, number], imgW: number, imgH: number): number {
  const dx = ((a[0] - b[0]) / PT_MAX) * imgW
  const dy = ((a[1] - b[1]) / PT_MAX) * imgH
  return Math.sqrt(dx * dx + dy * dy)
}

// ---------- mặt nạ cho lớp phủ ----------

/** Tỷ lệ ô người (`person ≥ 0,5`) trên cả mặt nạ. */
export function personFraction(m: Masks): number {
  let n = 0
  for (let i = 0; i < m.person.length; i++) if (m.person[i] >= 0.5) n++
  return m.person.length === 0 ? 0 : n / m.person.length
}

/** Mặt phẳng mặt nạ AI của vùng để vẽ lớp phủ: Da = `skin`, Người = `person`, Quần áo = `clothes`, Nền = `1 − person` (như engine). */
export function regionPlane(m: Masks, region: Region): Float32Array {
  if (region === 'skin') return m.skin
  if (region === 'clothes') return m.clothes
  if (region === 'subject') return m.person
  return m.person.map((v) => 1 - v)
}
