import type { Recipe, SliderSpec } from './recipeEdit'
import presetData from '../../../themes/effect-presets.json'

/**
 * Hiệu ứng ánh sáng (spec GĐ1d10a mục 2, 3, 5; Task 5a): ngăn xếp `Recipe.effects`, tối đa 12, thứ tự mảng là thứ tự áp.
 * Thuần: không phụ thuộc giao diện. Chỉ `import type` từ recipeEdit để không vòng nạp (recipeEdit dùng `effectsModified`).
 * Mọi hàm trả Recipe mới; trường vắng trong JSON giữ vắng (máy chủ điền mặc định theo loại, như `EffectShape::filled` ở Rust).
 */

export const MAX_EFFECTS = 12

export const EFFECT_TYPES = ['rim', 'halo', 'linear', 'radial', 'flare', 'uniform', 'grain', 'glow', 'soft', 'halation', 'blur', 'rays', 'chroma', 'shafts', 'dapple', 'window'] as const
export type EffectType = (typeof EFFECT_TYPES)[number]
/** Kiểu lọc không gian (GĐ1d10b): bỏ qua `blend`; `soft`, `blur`, `chroma` không có màu. */
export const SPATIAL_TYPES = ['glow', 'soft', 'halation', 'blur', 'rays', 'chroma'] as const
export const isSpatialType = (t: unknown): boolean => (SPATIAL_TYPES as readonly unknown[]).includes(t)
const NO_COLOR_TYPES: readonly unknown[] = ['soft', 'blur', 'chroma']
/** Kiểu có đĩa và thanh màu trên thẻ (không phải grain, soft, blur, chroma). */
export const hasColorControls = (t: unknown): boolean => t !== 'grain' && !NO_COLOR_TYPES.includes(t)
/** `relight` (GĐ1d13): nhân sáng lên bề mặt, không cộng màu (`rgb ← rgb·(1 + aw·c)`); đen giữ đen. */
export const EFFECT_BLENDS = ['add', 'screen', 'normal', 'multiply', 'relight'] as const
export type EffectBlend = (typeof EFFECT_BLENDS)[number]
/** Vùng giới hạn của hiệu ứng: đúng các loại mặt nạ AI (`mask.type`). `whole` là không có `mask` trong JSON. */
export const EFFECT_AREAS = ['skin', 'background', 'subject', 'clothes'] as const
export type EffectArea = (typeof EFFECT_AREAS)[number]
export type EffectScope = 'whole' | EffectArea

export type ShapeKey = 'angle' | 'width' | 'spread' | 'size' | 'directional' | 'reach' | 'x' | 'y' | 'radius' | 'softness' | 'streak' | 'ghosts' | 'amount' | 'threshold' | 'length' | 'follow' | 'density' | 'seed' | 'height' | 'columns' | 'rows' | 'bars'
export type ShapeField = SliderSpec & { key: ShapeKey }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Trường số của hiệu ứng: mặc định và khoảng theo `crates/edp-core/src/effects.rs` (`clamp_effects`); bước là đề xuất của trợ lý. */
export const EFFECT_FIELD_SPECS: Record<string, SliderSpec> = {
  opacity: { min: 0, max: 100, step: 1, def: 100, digits: 0 },
  intensity: { min: 0, max: 100, step: 1, def: 50, digits: 0 },
  'color.hue': { min: 0, max: 360, step: 1, def: 35, digits: 0 },
  'color.sat': { min: 0, max: 100, step: 1, def: 50, digits: 0 },
  'color.value': { min: 0, max: 100, step: 1, def: 100, digits: 0 },
  'mask.feather': { min: 0, max: 100, step: 1, def: 0, digits: 0 },
}

const DEFAULT_COLOR = { hue: 35, sat: 50, value: 100 }

const angle = (def: number): ShapeField => ({ key: 'angle', min: 0, max: 360, step: 1, def, digits: 0 })
const pct = (key: ShapeKey, def: number): ShapeField => ({ key, min: 0, max: 100, step: 1, def, digits: 0 })
/** Số đếm (cột, hàng) 1…8 (GĐ1d14). */
const count = (key: ShapeKey, def: number): ShapeField => ({ key, min: 1, max: 8, step: 1, def, digits: 0 })

/** Các trường `shape` hiển thị theo loại, với mặc định của loại (spec mục 3). `uniform` không có trường nào. */
export const EFFECT_SHAPE_FIELDS: Record<EffectType, ShapeField[]> = {
  // `follow` (GĐ1d12): "chỉ sáng nơi đã có sáng"; mặc định 0 (bản cũ không đổi)
  rim: [angle(45), pct('width', 30), pct('spread', 40), pct('follow', 0)],
  halo: [angle(45), pct('size', 50), pct('directional', 70), pct('follow', 0)],
  linear: [angle(45), pct('reach', 60), pct('follow', 0)],
  radial: [pct('x', 50), pct('y', 30), pct('radius', 40), pct('softness', 60), pct('follow', 0)],
  flare: [pct('x', 80), pct('y', 15), pct('size', 50), pct('streak', 40), pct('ghosts', 40), pct('follow', 0)],
  uniform: [pct('follow', 0)],
  grain: [pct('size', 30), pct('amount', 40)],
  glow: [pct('radius', 30), pct('threshold', 60)],
  soft: [pct('radius', 25)],
  halation: [pct('radius', 30), pct('threshold', 70)],
  blur: [pct('radius', 40)],
  rays: [pct('x', 80), pct('y', 15), pct('length', 50), pct('threshold', 60)],
  chroma: [],
  // GĐ1d14: hoa văn ánh sáng (mặc định theo spec mục 2)
  shafts: [pct('x', 88), pct('y', 0), pct('length', 95), pct('size', 30), pct('softness', 70), pct('density', 28), pct('seed', 5), pct('follow', 0)],
  dapple: [pct('size', 18), pct('density', 55), pct('softness', 30), angle(60), pct('reach', 80), pct('seed', 3), pct('follow', 0)],
  window: [pct('x', 55), pct('y', 42), pct('width', 62), pct('height', 68), count('columns', 2), count('rows', 3), pct('bars', 22), angle(60), pct('softness', 30), pct('follow', 0)],
}
/** Loại có công tắc `invert` trên thẻ (radial từ GĐ1d10; GĐ1d14 thêm ba hoa văn ánh sáng). */
const INVERT_TYPES: readonly unknown[] = ['radial', 'shafts', 'dapple', 'window']
export const hasInvertShape = (t: unknown): boolean => INVERT_TYPES.includes(t)
/** Loại có trường `angle` trong shape (GĐ1d14: hoa văn cũng xoay theo hướng nhóm). */
const ANGLE_LOOK_TYPES: readonly unknown[] = ['rim', 'halo', 'linear', 'dapple', 'window']

/** Một mục mẫu dựng sẵn (spec mục 5.1). `name` là tên tiếng Anh lưu vào Recipe; giao diện dịch khóa `key`. */
export interface EffectBody {
  type: EffectType
  opacity: number
  intensity: number
  blend: EffectBlend
  color: { hue: number; sat: number; value: number }
  shape: Partial<Record<ShapeKey | 'invert', number | boolean>>
  mask?: { type: EffectArea; invert: boolean; feather: number; expand: number }
}
export type PresetId =
  | 'sunlight' | 'rim' | 'halo' | 'spotlight' | 'leak' | 'flare' | 'vignette' | 'fade' | 'gradient' | 'grain'
  | 'glow' | 'soft' | 'halation' | 'bgblur' | 'rays' | 'chroma' | 'mist' | 'goldenhour' | 'moody' | 'bluehour'
  /** Mẫu nhiều hiệu ứng (GĐ1d12): không nằm trong `EFFECT_PRESETS`; chỉ dùng cho đề xuất và tên khóa dịch. */
  | 'backlight'
  /** Nhóm mẫu GĐ1d14 (hoa văn ánh sáng): cùng vai trò như `backlight`, chỉ dùng cho nhóm. */
  | 'leaf' | 'window' | 'shafts'
export interface EffectPreset {
  id: PresetId
  group: 'light' | 'look'
  name: string
  body: EffectBody
}

/** Bảng mẫu dựng sẵn, nguyên văn spec GĐ1d10 mục 5.1, nay đọc từ `themes/effect-presets.json` (dùng chung với máy chủ, GĐ1d18). Mục `—` lấy mặc định của Rust. */
export const EFFECT_PRESETS = presetData.presets as EffectPreset[]
const PRESET_BY_ID = new Map<PresetId, EffectPreset>(EFFECT_PRESETS.map((p) => [p.id, p]))

/** Đọc danh sách hiệu ứng của Recipe (chỉ các mục là đối tượng). */
export function readEffects(r: Recipe): Obj[] {
  return Array.isArray(r.effects) ? r.effects.filter(isObj) : []
}

export function findEffect(r: Recipe, id: string): Obj | null {
  return readEffects(r).find((e) => e.id === id) ?? null
}

/** Ghi lại danh sách; rỗng thì bỏ khóa `effects` (như máy chủ không xuất mảng rỗng). */
function withList(r: Recipe, fx: Obj[]): Recipe {
  const out: Recipe = { ...r }
  if (fx.length === 0) delete out.effects
  else out.effects = fx
  return out
}

/** Rim và Halo luôn gắn vùng Người (GĐ1d12). Mặt nạ đã là `subject` không `invert` thì giữ nguyên; khác thì đặt lại, giữ `feather` đang có (mặc định 20). */
export function isSubjectOnly(t: unknown): boolean {
  return t === 'rim' || t === 'halo'
}
export function guardEffectMask(e: Obj): Obj {
  if (!isSubjectOnly(e.type)) return e
  const m = isObj(e.mask) ? e.mask : null
  if (m && m.type === 'subject' && m.invert !== true) return e
  const feather = m && typeof m.feather === 'number' ? m.feather : 20
  return { ...e, mask: { type: 'subject', invert: false, feather, expand: 0 } }
}

/** Thay một hiệu ứng theo id bằng `f(e)` (qua `guardEffectMask`); không có id thì trả Recipe không đổi. */
function updateEffect(r: Recipe, id: string, f: (e: Obj) => Obj): Recipe {
  const fx = readEffects(r)
  if (!fx.some((e) => e.id === id)) return r
  return withList(
    r,
    fx.map((e) => (e.id === id ? guardEffectMask(f(e)) : e)),
  )
}

/** Mẫu nhiều hiệu ứng (GĐ1d12): bấm một lần thêm cả nhóm, một bước Undo. Tên mỗi hiệu ứng bắt đầu bằng `prefix` (để nhận ra khi bỏ hoặc chỉnh). */
export type LookId = 'backlight' | 'sunlight' | 'leaf' | 'window' | 'shafts'
/** Các nhóm mẫu theo thứ tự hiện trên thẻ (GĐ1d14: Leaf, Window, Shafts thêm sau Sunlight và Backlight). */
export const LOOK_IDS: readonly LookId[] = ['sunlight', 'backlight', 'leaf', 'window', 'shafts']
export interface LookDef {
  prefix: string
  parts: Array<{ name: string; body: EffectBody }>
}

/** Hướng mặt trời (GĐ1d13, spec mục 4): tám hướng; `from` của AI và bộ từ khóa đều dùng tên này. */
export type SunDirection = 'top' | 'top_right' | 'right' | 'bottom_right' | 'bottom' | 'bottom_left' | 'left' | 'top_left'
export const SUN_DIRECTIONS: readonly SunDirection[] = ['top', 'top_right', 'right', 'bottom_right', 'bottom', 'bottom_left', 'left', 'top_left']
/** Điểm mặt trời (x, y theo phần trăm khung) và góc `angle` của hiệu ứng có góc (đúng `EFFECT_DIRECTIONS` của lexicon). */
/** Điểm (x, y) và góc của tám hướng, đọc từ `themes/effect-presets.json` (mục `sun`). `SUN_POINT` chỉ giữ x, y. */
const SUN_POINT = Object.fromEntries(SUN_DIRECTIONS.map((d) => [d, { x: presetData.sun[d].x, y: presetData.sun[d].y }])) as Record<SunDirection, { x: number; y: number }>
const SUN_ANGLE = Object.fromEntries(SUN_DIRECTIONS.map((d) => [d, presetData.sun[d].angle])) as Record<SunDirection, number>
/** Tên hướng của bộ từ khóa (camelCase, `EFFECT_DIRECTIONS`) → hướng mặt trời. */
export const SUN_OF_NAME: Record<string, SunDirection> = { top: 'top', topRight: 'top_right', right: 'right', bottomRight: 'bottom_right', bottom: 'bottom', bottomLeft: 'bottom_left', left: 'left', topLeft: 'top_left' }
const DEFAULT_SUN: SunDirection = 'top_right'

/** Hướng gần nhất với một góc (độ, vòng tròn) trong bảng `SUN_ANGLE` (GĐ1d14: nút hướng của hoa văn). */
export function directionOfAngle(a: number): SunDirection {
  let best: SunDirection = DEFAULT_SUN
  let bestD = Infinity
  for (const d of SUN_DIRECTIONS) {
    const diff = Math.abs((((a - SUN_ANGLE[d]) % 360) + 360) % 360)
    const dd = Math.min(diff, 360 - diff)
    if (dd < bestD) {
      bestD = dd
      best = d
    }
  }
  return best
}

/** Điểm (x, y) của một hướng mặt trời; mặc định top_right. */
export function sunPoint(from: SunDirection = DEFAULT_SUN): { x: number; y: number } {
  return { ...SUN_POINT[from] }
}

/** Hướng gần nhất với điểm (x, y) (dùng để hiện nút hướng đang chọn). */
export function directionOfSunPoint(x: number, y: number): SunDirection {
  let best: SunDirection = DEFAULT_SUN
  let bestD = Infinity
  for (const d of SUN_DIRECTIONS) {
    const p = SUN_POINT[d]
    const dd = (p.x - x) ** 2 + (p.y - y) ** 2
    if (dd < bestD) {
      bestD = dd
      best = d
    }
  }
  return best
}

/**
 * Mẫu nhiều hiệu ứng (Sunlight, Backlight, Leaf, Window, Light shafts), đọc từ `themes/effect-presets.json` (mục `looks`, dùng chung với máy chủ).
 * Góc (rim, halo, linear) và điểm mặt trời (radial) lấy từ `addLook`; mặc định Sunlight và Backlight sun ở top_right.
 */
export const EFFECT_LOOKS = presetData.looks as Record<LookId, LookDef>
export const lookSize = (look: LookId): number => EFFECT_LOOKS[look].parts.length
/** Tên hiệu ứng có tiền tố của nhóm (nhận ra nhóm theo tên, không theo id). */
const hasPrefix = (e: Obj, prefix: string): boolean => typeof e.name === 'string' && e.name.startsWith(prefix)
const isLookEffect = (e: Obj, look: LookId): boolean => hasPrefix(e, EFFECT_LOOKS[look].prefix)
/** Recipe có nhóm mẫu này (nhận ra theo tiền tố tên). */
export const hasLook = (r: Recipe, look: LookId): boolean => readEffects(r).some((e) => isLookEffect(e, look))

/**
 * Thêm cả nhóm mẫu. `from` đặt hướng mặt trời (góc của hiệu ứng có góc và x, y của radial); không có thì góc `angle` (mặc định 60) và điểm top_right.
 * `scale` nhân `intensity` (kẹp 0…100). Không đủ chỗ cho cả nhóm thì trả Recipe không đổi.
 */
export function addLook(r: Recipe, look: LookId, opts: { from?: SunDirection; angle?: number; scale?: number } = {}): Recipe {
  if (readEffects(r).length + lookSize(look) > MAX_EFFECTS) return r
  const angle = opts.from !== undefined ? SUN_ANGLE[opts.from] : (opts.angle ?? 60)
  const sun = sunPoint(opts.from)
  const scale = opts.scale ?? 1
  let out = r
  for (const part of EFFECT_LOOKS[look].parts) {
    const body = JSON.parse(JSON.stringify(part.body)) as EffectBody
    if (body.shape.angle !== undefined) body.shape.angle = angle
    if (body.shape.x !== undefined) {
      body.shape.x = sun.x
      body.shape.y = sun.y
    }
    body.intensity = Math.min(100, Math.max(0, Math.round(body.intensity * scale)))
    out = withList(out, [...readEffects(out), guardEffectMask({ id: nextEffectId(out), name: part.name, enabled: true, ...body })])
  }
  return out
}

/** Bỏ cả nhóm mẫu (nhận ra theo tên). */
export function removeLook(r: Recipe, look: LookId): Recipe {
  return withList(
    r,
    readEffects(r).filter((e) => !isLookEffect(e, look)),
  )
}

/** Cộng `step` vào `intensity` của mọi hiệu ứng trong nhóm mẫu (kẹp bởi `setEffectField`). */
export function stepLook(r: Recipe, look: LookId, step: number): Recipe {
  let out = r
  for (const e of readEffects(r)) if (isLookEffect(e, look)) out = setEffectField(out, String(e.id), 'intensity', effectNumber(e, 'intensity') + step)
  return out
}

/**
 * Hướng hiện tại của nhóm mẫu (nút hướng trên thẻ): điểm (x, y) của hiệu ứng radial hoặc shafts; không có thì góc của hiệu ứng đầu có góc; vắng thì top_right.
 */
export function lookDirection(r: Recipe, look: LookId): SunDirection {
  const fx = readEffects(r).filter((e) => isLookEffect(e, look))
  const xy = fx.find((e) => e.type === 'radial' || e.type === 'shafts')
  if (xy) return directionOfSunPoint(effectNumber(xy, 'shape.x'), effectNumber(xy, 'shape.y'))
  const withAngle = fx.find((e) => isObj(e.shape) && typeof e.shape.angle === 'number')
  return withAngle ? directionOfAngle(Number((withAngle.shape as Obj).angle)) : DEFAULT_SUN
}

/** Đặt hướng mặt trời cho cả nhóm có tiền tố `prefix`: x, y của radial và shafts, góc của rim, halo, linear, dapple, window. Mỗi lần gọi là một bước Undo (giao diện). */
export function setLookDirection(r: Recipe, prefix: string, from: SunDirection): Recipe {
  const sun = sunPoint(from)
  let out = r
  for (const e of readEffects(r)) {
    if (!hasPrefix(e, prefix)) continue
    const id = String(e.id)
    if (e.type === 'radial' || e.type === 'shafts') out = setEffectField(setEffectField(out, id, 'shape.x', sun.x), id, 'shape.y', sun.y)
    if (ANGLE_LOOK_TYPES.includes(e.type)) out = setEffectField(out, id, 'shape.angle', SUN_ANGLE[from])
  }
  return out
}

/** Nhân `intensity` của cả nhóm có tiền tố `prefix` với `factor` (kẹp 0…100 bởi `setEffectField`). */
export function scaleLook(r: Recipe, prefix: string, factor: number): Recipe {
  let out = r
  for (const e of readEffects(r)) if (hasPrefix(e, prefix)) out = setEffectField(out, String(e.id), 'intensity', effectNumber(e, 'intensity') * factor)
  return out
}

/** `fx<n>` nhỏ nhất chưa dùng trong ngăn xếp. */
export function nextEffectId(r: Recipe): string {
  const used = new Set(readEffects(r).map((e) => e.id))
  for (let n = 1; ; n++) {
    const id = `fx${n}`
    if (!used.has(id)) return id
  }
}

/** Thêm một hiệu ứng từ mẫu (chọn sẵn, bật); đủ 12 thì trả Recipe không đổi. */
export function addEffect(r: Recipe, presetId: PresetId): Recipe {
  const p = PRESET_BY_ID.get(presetId)
  const fx = readEffects(r)
  if (!p || fx.length >= MAX_EFFECTS) return r
  const body = JSON.parse(JSON.stringify(p.body)) as EffectBody
  return withList(r, [...fx, guardEffectMask({ id: nextEffectId(r), name: p.name, enabled: true, ...body })])
}

export function removeEffect(r: Recipe, id: string): Recipe {
  return withList(
    r,
    readEffects(r).filter((e) => e.id !== id),
  )
}

/** Đổi chỗ với hàng trên (`dir` −1) hoặc dưới (+1); ở biên thì không đổi. */
export function moveEffect(r: Recipe, id: string, dir: -1 | 1): Recipe {
  const fx = readEffects(r)
  const i = fx.findIndex((e) => e.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= fx.length) return r
  const next = [...fx]
  next[i] = fx[j]
  next[j] = fx[i]
  return withList(r, next)
}

export function setEffectEnabled(r: Recipe, id: string, enabled: boolean): Recipe {
  return updateEffect(r, id, (e) => ({ ...e, enabled }))
}

/** Đổi tên (cắt khoảng trắng, tối đa 60 ký tự); rỗng thì bỏ tên và hiển thị theo loại. */
export function renameEffect(r: Recipe, id: string, name: string): Recipe {
  const t = name.trim().slice(0, 60)
  return updateEffect(r, id, (e) => {
    const rest: Obj = { ...e }
    delete rest.name
    return t === '' ? rest : { ...rest, name: t }
  })
}

/** Đưa hiệu ứng về mặc định của loại (giữ id, tên, bật/tắt; bỏ vùng giới hạn). Mẫu dựng sẵn không lưu trong Recipe nên không quay về mẫu. */
export function resetEffect(r: Recipe, id: string): Recipe {
  return updateEffect(r, id, (e) => ({
    id: e.id,
    ...(typeof e.name === 'string' ? { name: e.name } : {}),
    enabled: e.enabled !== false,
    type: e.type,
    opacity: 100,
    intensity: 50,
    blend: 'add',
    color: { ...DEFAULT_COLOR },
    shape: {},
  }))
}

/** Lấy giá trị theo đường dẫn có dấu chấm (`shape.angle`). */
function getAt(o: Obj, path: string): unknown {
  let cur: unknown = o
  for (const k of path.split('.')) {
    if (!isObj(cur)) return undefined
    cur = cur[k]
  }
  return cur
}

/** Đặt `o[path]` (có dấu chấm) thành `v`, các đối tượng trung gian được tạo hoặc sao chép. */
function putAt(o: Obj, path: string, v: unknown): Obj {
  const [head, ...rest] = path.split('.')
  if (rest.length === 0) return { ...o, [head]: v }
  const child = isObj(o[head]) ? (o[head] as Obj) : {}
  return { ...o, [head]: putAt(child, rest.join('.'), v) }
}

function numericSpec(type: EffectType, path: string): SliderSpec | null {
  if (EFFECT_FIELD_SPECS[path]) return EFFECT_FIELD_SPECS[path]
  if (path.startsWith('shape.')) return EFFECT_SHAPE_FIELDS[type]?.find((f) => f.key === path.slice(6)) ?? null
  return null
}

/**
 * Giá trị hiện tại của một trường số (đường dẫn như `intensity`, `shape.angle`, `color.hue`, `mask.feather`); vắng thì mặc định của loại.
 * Trường không thuộc loại (ví dụ `shape.x` của `rim`) trả 0.
 */
export function effectNumber(e: Obj, path: string): number {
  const v = getAt(e, path)
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const spec = numericSpec(e.type as EffectType, path)
  return spec ? spec.def : 0
}

/** Cờ bật (`shape.invert` của `radial`, `mask.invert`): vắng thì false. */
export function effectFlag(e: Obj, path: string): boolean {
  return getAt(e, path) === true
}

/** Vùng giới hạn hiện tại (`whole` nếu không có `mask`). */
export function effectArea(e: Obj): EffectScope {
  const m = e.mask
  const t = isObj(m) ? m.type : undefined
  return (EFFECT_AREAS as readonly unknown[]).includes(t) ? (t as EffectArea) : 'whole'
}

/** Kiểm và kẹp một giá trị đặt vào: trả giá trị đã kẹp, hoặc `undefined` nếu đường dẫn không được phép hoặc giá trị sai kiểu. */
function coerce(e: Obj, path: string, value: unknown): unknown {
  if (path === 'blend') return (EFFECT_BLENDS as readonly unknown[]).includes(value) ? value : undefined
  if (path === 'mask.type') return (EFFECT_AREAS as readonly unknown[]).includes(value) ? value : undefined
  if (path === 'mask.invert') return typeof value === 'boolean' ? value : undefined
  if (path === 'shape.invert') return typeof value === 'boolean' && hasInvertShape(e.type) ? value : undefined
  const spec = numericSpec(e.type as EffectType, path)
  if (!spec || typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(spec.max, Math.max(spec.min, value))
}

/**
 * Đặt một trường của hiệu ứng. Đường dẫn được phép: `opacity`, `intensity`, `blend`, `color.hue|sat|value`, `shape.<trường của loại>`, `shape.invert` (radial),
 * `mask.type`, `mask.invert`, `mask.feather`. Mặt nạ vắng thì chỉ `mask.type` tạo được (vùng mới); đường dẫn khác hoặc giá trị sai thì không đổi.
 */
export function setEffectField(r: Recipe, id: string, path: string, value: number | boolean | string): Recipe {
  return updateEffect(r, id, (e) => {
    const v = coerce(e, path, value)
    if (v === undefined) return e
    if (path.startsWith('mask.')) {
      if (!isObj(e.mask)) {
        if (path !== 'mask.type') return e
        return { ...e, mask: { type: v, invert: false, feather: 0, expand: 0 } }
      }
      return putAt(e, path, v)
    }
    return putAt(e, path, v)
  })
}

/** Đổi vùng giới hạn: `whole` bỏ `mask`; vùng khác giữ `invert`, `feather`, `expand` đang có. */
export function setEffectArea(r: Recipe, id: string, area: EffectScope): Recipe {
  return updateEffect(r, id, (e) => {
    if (area === 'whole') {
      const rest: Obj = { ...e }
      delete rest.mask
      return rest
    }
    const old = isObj(e.mask) ? e.mask : {}
    return { ...e, mask: { type: area, invert: old.invert === true, feather: typeof old.feather === 'number' ? old.feather : 0, expand: typeof old.expand === 'number' ? old.expand : 0 } }
  })
}

/** Có chỉnh gì không (chấm "có thay đổi" của nhóm Effects): có ít nhất một hiệu ứng. */
export function effectsModified(r: Recipe): boolean {
  return readEffects(r).length > 0
}

/** Cần mặt nạ Người: `rim`, `halo`, hoặc có vùng giới hạn (mọi vùng đều là mặt nạ AI). */
export function effectNeedsPerson(e: Obj): boolean {
  return e.type === 'rim' || e.type === 'halo' || effectArea(e) !== 'whole'
}

/** Đang có tác dụng (cùng điều kiện `Effect::is_active` ở Rust): bật, `opacity` > 0, và `intensity` > 0 hoặc (`grain` có `amount` > 0). */
export function effectIsActive(e: Obj): boolean {
  if (e.enabled === false) return false
  if (effectNumber(e, 'opacity') <= 0) return false
  return effectNumber(e, 'intensity') > 0 || (e.type === 'grain' && effectNumber(e, 'shape.amount') > 0)
}

/** Có hiệu ứng đang hoạt động cần mặt nạ Người: phải nạp `/masks` (như `needs_ai_masks` ở Rust). */
export function effectsNeedPerson(r: Recipe): boolean {
  return readEffects(r).some((e) => effectIsActive(e) && effectNeedsPerson(e))
}

/**
 * Điều khiển thiết yếu hiện trên dòng hiệu ứng, ngoài Strength (GĐ1d16, tối đa 2). Các trường còn lại nằm trong "Cài đặt thêm".
 * Chọn theo việc người dùng hay chỉnh nhất của mỗi loại; `uniform` và `chroma` không có (chỉ Strength); `rays` lấy vị trí nguồn sáng.
 */
export const ESSENTIAL_FIELDS: Record<EffectType, ShapeKey[]> = {
  rim: ['angle'],
  halo: ['angle'],
  linear: ['angle'],
  radial: ['x', 'y'],
  flare: ['x', 'y'],
  uniform: [],
  grain: ['amount'],
  glow: ['radius'],
  soft: ['radius'],
  halation: ['radius'],
  blur: ['radius'],
  rays: ['x', 'y'],
  chroma: [],
  shafts: ['x', 'y'],
  dapple: ['angle'],
  window: ['x', 'y'],
}

/** Nhóm mẫu của một hiệu ứng (nhận ra theo tiền tố tên), hoặc null nếu là hiệu ứng đơn. */
export function lookOf(e: Obj): LookId | null {
  return LOOK_IDS.find((l) => isLookEffect(e, l)) ?? null
}

/** Các lớp của một nhóm mẫu theo thứ tự áp. */
export function lookMembers(r: Recipe, look: LookId): Obj[] {
  return readEffects(r).filter((e) => isLookEffect(e, look))
}

/** Cả nhóm đang bật (không lớp nào tắt). */
export function lookEnabled(r: Recipe, look: LookId): boolean {
  return lookMembers(r, look).every((e) => e.enabled !== false)
}

/** Bật hoặc tắt mọi lớp của một nhóm trong một lần đặt (nút mắt của nhóm; một bước Undo). */
export function setLookEnabled(r: Recipe, look: LookId, enabled: boolean): Recipe {
  return withList(
    r,
    readEffects(r).map((e) => (isLookEffect(e, look) ? { ...e, enabled } : e)),
  )
}
