/**
 * Bộ diễn giải lệnh câu chữ (spec GĐ1d6c4 mục 2): câu tiếng Anh hoặc tiếng Việt → danh sách thay đổi đề xuất. Thuần, chạy trong trình duyệt, không mạng (DEC-016, NFR-011).
 * Không đoán: câu hoặc mệnh đề không khớp bộ từ khóa thì không cho ra thay đổi nào. Không đổi Recipe (việc áp do giao diện làm sau khi người dùng xác nhận, BR-008).
 */
import type { HslBand, SliderSpec } from '../recipeEdit'
import { clampControl } from '../recipeEdit'
import { COLORS, COLOR_AFTER, COLOR_BEFORE, CONJ, DO_QUALITY, EFFECT_COLORS, EFFECT_DIRECTIONS, EFFECT_PRESET_PHRASES, EFFECT_SMALL, EFFECT_STEP, EFFECT_VERBS, LARGE, LEVEL_FACTOR, PROPS, REGIONS, SMALL, STEP, type CmdProp, type CmdRegion } from './lexicon'
import { EFFECT_LOOKS, EFFECT_PRESETS, isSubjectOnly, lookSize, MAX_EFFECTS, SUN_OF_NAME, type EffectScope, type LookId, type PresetId, type SunDirection } from '../effectsEdit'

export type CmdScope = 'whole' | 'skin' | 'background' | 'subject' | 'clothes'

/** Hiệu ứng đang có trong Recipe, do giao diện cung cấp cho bộ diễn giải (`name` là tên đã đặt, `intensity` là giá trị hiện tại). */
export interface EffectRef {
  id: string
  name?: string
  type: string
  area: EffectScope
  intensity: number
}
/** Một trường đặt vào (đường dẫn như `intensity`, `color.hue`, `shape.angle`). */
export interface EffectChange {
  path: string
  value: number
}
/** Dòng mô tả trong bảng đề xuất (giao diện dịch). */
export type EffectDetail = { k: 'color'; name: string } | { k: 'dir'; name: string } | { k: 'intensity'; from: number; to: number } | { k: 'small' } | { k: 'area'; area: EffectScope }
/**
 * Một đề xuất hiệu ứng: thêm mẫu (`add`), tăng/giảm hoặc đổi thuộc tính của hiệu ứng có sẵn (`edit`), bỏ hiệu ứng (`remove`).
 * Chỉ áp khi người dùng bấm Apply (xem `effectApply.ts`).
 */
export interface EffectProposal {
  id: string
  op: 'add' | 'remove' | 'edit'
  presetId: PresetId
  targetId?: string
  changes: EffectChange[]
  area?: EffectScope
  details: EffectDetail[]
  /** Cần mặt nạ Người (rim, halo, hoặc vùng AI): khóa khi ảnh không có người. */
  needsPerson: boolean
  /** Thêm mới mà đã đủ hiệu ứng tối đa. */
  full: boolean
  /** Chỉnh cường độ nhưng đã ở biên: không đổi được. */
  noop: boolean
  /** Nguồn đề xuất (chế độ AI lai, hybrid.ts). */
  src?: 'local' | 'ai'
  /** Lý do ngắn do mô hình đưa ra (chỉ có ở đề xuất AI). */
  reason?: string
  /** Mẫu nhiều hiệu ứng (GĐ1d12, Backlight): thêm (`add`), chỉnh cả nhóm (`edit`, `step`) hoặc bỏ (`remove`). Áp qua `effectApply.ts`. */
  look?: LookChange
}
/** Đề xuất cho một mẫu nhiều hiệu ứng: `angle` và `scale` khi thêm, `step` (±20) khi chỉnh cả nhóm. */
export interface LookChange {
  id: LookId
  angle: number
  /** Hướng mặt trời đã nêu trong câu (Sunlight, Backlight): đặt x, y và góc khi thêm. */
  from?: SunDirection
  scale: number
  step: number
}
/** Thanh chỉ chế độ AI dùng (không có trong bộ từ khóa). */
export type AiProp = 'tint' | 'whites' | 'blacks' | 'clarity'
export type HslChannel = 'hue' | 'sat' | 'lum'

/** Một thay đổi đề xuất. `key` là khóa điều khiển: `RegionKey` khi `scope` là vùng, `ControlId` khi `scope` là `whole`. */
export interface Proposal {
  id: string
  scope: CmdScope
  key: string
  prop: CmdProp | AiProp | 'hsl'
  band?: HslBand
  channel?: HslChannel
  from: number
  to: number
  /** Thanh chưa chỉnh được theo vùng (contrast, highlights, shadows cho một vùng): không áp được. */
  unsupported?: boolean
  /** Đã ở biên của thanh nên không đổi được nữa. */
  atLimit?: boolean
  /** Nguồn đề xuất (chế độ AI lai, hybrid.ts): bộ từ khóa trên máy hoặc mô hình. Vắng với lệnh từ khóa thuần. */
  src?: 'local' | 'ai'
  /** Lý do ngắn do mô hình đưa ra (chỉ có ở đề xuất AI). */
  reason?: string
}

export interface Interpretation {
  proposals: Proposal[]
  /** Đề xuất hiệu ứng ánh sáng (GĐ1d10 Task 6). */
  effects: EffectProposal[]
  /** Mệnh đề không hiểu (nguyên văn người dùng gõ). */
  unrecognized: string[]
}

/** Giá trị hiện tại và khoảng của một thanh, do giao diện cung cấp (để chỉ phần bộ diễn giải thuần). */
export interface Ctx {
  value: (scope: CmdScope, key: string) => number
  spec: (scope: CmdScope, key: string) => SliderSpec
  /** Hiệu ứng đang có trong Recipe (vắng thì coi như chưa có hiệu ứng nào). */
  effects?: EffectRef[]
}

/** Chuẩn hóa: chữ thường, bỏ dấu tiếng Việt (`đ` thành `d`), bỏ dấu câu, gộp khoảng trắng. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    // "độ" có dấu (độ sáng, độ tương phản) là từ đệm: bỏ trước khi bỏ dấu, nếu không sẽ thành "do" (đỏ) (GĐ1d10d)
    .replace(/độ/g, ' ')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Từ của một mệnh đề sau chuẩn hóa. "do" đứng trước từ chất lượng ("tang do bao hoa", "do sang thap xuong") là từ chỉnh tính chất,
 * không phải màu đỏ: bỏ khỏi danh sách trước khi khớp cụm để các cụm còn liền nhau (GĐ1d10d).
 */
export function clauseTokens(clause: string): string[] {
  const toks = normalize(clause).split(' ').filter(Boolean)
  return toks.filter((w, k) => !(w === 'do' && DO_QUALITY.has(toks[k + 1] ?? '')))
}

/** Tách mệnh đề ở dấu phẩy, chấm phẩy, chấm và các từ nối (và, and, rồi, then, nhưng, but, ...), giữ nguyên văn mỗi mệnh đề. */
export function splitClauses(text: string): string[] {
  const conj = [...CONJ, 'và', 'rồi', 'nhưng', 'đồng thời'].map((w) => w.replace(/ /g, '\\s+')).join('|')
  const re = new RegExp(`(?:[,;.]+|(?:^|\\s)(?:${conj})(?=\\s|$))`, 'giu')
  // "đèn rọi" / "den roi" (spotlight) là một cụm: không tách ở "roi" (từ nối "rồi" không dấu). \u0001 giữ chỗ dấu cách, bỏ đi sau khi tách.
  const guarded = text.replace(/(đèn|den)\s+(rọi|roi)(?=\s|$)/giu, (m) => m.replace(/\s+/, '\u0001'))
  return guarded
    .split(re)
    .map((c) => c.replace(/\u0001/g, ' ').trim())
    .filter((c) => normalize(c) !== '')
}

type Ev =
  | { type: 'region'; region: CmdRegion; weak: boolean }
  | { type: 'prop'; prop: CmdProp; sign: 1 | -1 }
  | { type: 'color'; bands: HslBand[] }
  | { type: 'level'; level: 'small' | 'large' }
  | { type: 'before'; sign: 1 | -1 }
  | { type: 'after'; sign: 1 | -1 }

interface Phrase {
  words: string[]
  ev: Ev
}

/** Mọi cụm từ của bộ từ khóa, dài trước (cụm dài thắng cụm ngắn: "tang do sang" trước "tang" và "do"). */
const PHRASES: Phrase[] = (() => {
  const out: Phrase[] = []
  const add = (p: string, ev: Ev) => out.push({ words: p.split(' '), ev })
  for (const r of REGIONS) for (const p of r.phrases) add(p, { type: 'region', region: r.region, weak: r.weak === true })
  for (const e of PROPS) for (const p of e.phrases) add(p, { type: 'prop', prop: e.prop, sign: e.sign })
  for (const c of COLORS) for (const p of c.phrases) add(p, { type: 'color', bands: c.bands })
  for (const p of SMALL) add(p, { type: 'level', level: 'small' })
  for (const p of LARGE) add(p, { type: 'level', level: 'large' })
  for (const [p, sign] of Object.entries(COLOR_BEFORE)) add(p, { type: 'before', sign })
  for (const [p, sign] of Object.entries(COLOR_AFTER)) add(p, { type: 'after', sign })
  return out.sort((a, b) => b.words.length - a.words.length)
})()

function tokenize(clause: string): Ev[] {
  const toks = clauseTokens(clause)
  const evs: Ev[] = []
  let i = 0
  while (i < toks.length) {
    const hit = PHRASES.find((p) => p.words.every((w, k) => toks[i + k] === w))
    if (hit) {
      evs.push(hit.ev)
      i += hit.words.length
    } else i++
  }
  return evs
}

/** Thay đổi thô trước khi gộp; `key` (nếu có) thay cho `keyOf` (chế độ AI đặt khóa tường minh). */
export interface Change {
  scope: CmdScope
  prop: CmdProp | AiProp | 'hsl'
  band?: HslBand
  channel?: HslChannel
  key?: string
  delta: number
}

const stepOf = (scope: CmdScope, prop: CmdProp): number => (prop === 'temp' && scope === 'whole' ? STEP.kelvin : STEP[prop])

/** Khóa điều khiển của một thay đổi: vùng dùng `RegionKey`, toàn ảnh dùng `ControlId` (Warmth toàn ảnh là Kelvin). */
function keyOf(scope: CmdScope, prop: CmdProp | AiProp | 'hsl', band?: HslBand): string {
  if (prop === 'hsl') return `hsl-${band}-sat`
  if (prop === 'temp' && scope === 'whole') return 'kelvin'
  return prop
}

const REGION_ONLY_UNSUPPORTED: string[] = ['contrast', 'highlights', 'shadows']

// ---- Hiệu ứng ánh sáng: mệnh đề có cụm mẫu hiệu ứng là mệnh đề hiệu ứng (không đi qua thanh chỉnh) ----

export type FxEv =
  | { t: 'preset'; preset: PresetId }
  | { t: 'color'; name: string; hue: number; sat: number }
  | { t: 'dir'; name: string; angle: number; x?: number; y?: number }
  | { t: 'verb'; op: 'add' | 'remove' | 'stronger' | 'weaker' }
  | { t: 'small' }
  | { t: 'region'; region: CmdRegion }

const FX_PHRASES: Array<{ words: string[]; ev: FxEv }> = (() => {
  const out: Array<{ words: string[]; ev: FxEv }> = []
  const add = (p: string, ev: FxEv) => out.push({ words: p.split(' '), ev })
  for (const e of EFFECT_PRESET_PHRASES) for (const p of e.phrases) add(p, { t: 'preset', preset: e.preset })
  for (const c of EFFECT_COLORS) for (const p of c.phrases) add(p, { t: 'color', name: c.name, hue: c.hue, sat: c.sat })
  for (const d of EFFECT_DIRECTIONS) for (const p of d.phrases) add(p, { t: 'dir', name: d.name, angle: d.angle, x: d.x, y: d.y })
  for (const v of EFFECT_VERBS) for (const p of v.phrases) add(p, { t: 'verb', op: v.op })
  for (const p of EFFECT_SMALL) add(p, { t: 'small' })
  for (const r of REGIONS) if (!r.weak) for (const p of r.phrases) add(p, { t: 'region', region: r.region })
  return out.sort((a, b) => b.words.length - a.words.length)
})()

export function tokenizeFx(clause: string): FxEv[] {
  const toks = clauseTokens(clause)
  const evs: FxEv[] = []
  let i = 0
  while (i < toks.length) {
    const hit = FX_PHRASES.find((p) => p.words.every((w, k) => toks[i + k] === w))
    if (hit) {
      evs.push(hit.ev)
      i += hit.words.length
    } else i++
  }
  return evs
}

/** Loại có góc (`shape.angle`) và loại có tâm (`shape.x`, `shape.y`) theo `EFFECT_SHAPE_FIELDS` của `effectsEdit.ts`. */
const ANGLE_TYPES = new Set(['rim', 'halo', 'linear'])
const XY_TYPES = new Set(['radial', 'flare', 'rays'])
const clampPct = (v: number) => Math.min(100, Math.max(0, v))

/**
 * Một mệnh đề hiệu ứng → đề xuất. Trả `null` nếu không phải mệnh đề hiệu ứng; `'bad'` nếu là mệnh đề hiệu ứng nhưng không áp được
 * (ví dụ "bỏ ánh nắng" khi chưa có hiệu ứng nắng; mục này thành "không hiểu", không đoán).
 */
/** Góc mặc định của nhóm mẫu (đúng `addLook`): không nêu hướng thì 60. */
const LOOK_ANGLE = 60
/** Mẫu nhiều hiệu ứng (GĐ1d12, GĐ1d13): mẫu nào thuộc nhóm thì đi qua `lookClause`. */
const LOOK_OF_PRESET: Partial<Record<PresetId, LookId>> = { backlight: 'backlight', sunlight: 'sunlight', leaf: 'leaf', window: 'window', shafts: 'shafts' }

/**
 * Mệnh đề của nhóm mẫu (Backlight GĐ1d12; Sunlight GĐ1d13): thêm cả nhóm, hoặc đã có thì tăng/giảm cường độ cả nhóm ±20, hoặc bỏ. Màu trong câu bị bỏ qua (màu cố định của nhóm).
 * Hướng trong câu đặt hướng mặt trời (`from`). "Mạnh hơn" hoặc "yếu hơn" khi chưa có thì thêm nhóm với hệ số 1,3 hoặc 0,6 (thay cho ±20, vì chưa có gì để cộng).
 * Sunlight không cần người (không khóa khi ảnh không có người); Backlight cần (rim, halo).
 */
function lookClause(look: LookId, evs: FxEv[], index: number, existing: EffectRef[], count: number): EffectProposal | 'bad' {
  const prefix = EFFECT_LOOKS[look].prefix
  const id = `fx:${index}`
  const verb = evs.find((e): e is Extract<FxEv, { t: 'verb' }> => e.t === 'verb')?.op ?? 'add'
  const dir = evs.find((e): e is Extract<FxEv, { t: 'dir' }> => e.t === 'dir')
  const small = evs.some((e) => e.t === 'small')
  const present = existing.filter((e) => e.name?.startsWith(prefix))
  const angle = dir?.angle ?? LOOK_ANGLE
  const sunFrom: SunDirection | undefined = dir ? SUN_OF_NAME[dir.name] : undefined
  const base = { id, presetId: look, changes: [], needsPerson: look === 'backlight', noop: false }
  if (verb === 'remove') {
    if (present.length === 0) return 'bad'
    return { ...base, op: 'remove', details: [], full: false, look: { id: look, angle, scale: 1, step: 0 } }
  }
  if (present.length > 0) {
    const step = verb === 'weaker' ? -EFFECT_STEP : EFFECT_STEP
    const from = present[0].intensity
    const to = clampPct(from + step)
    return { ...base, op: 'edit', details: [{ k: 'intensity', from, to }], full: false, noop: to === from, look: { id: look, angle, scale: 1, step } }
  }
  const scale = verb === 'weaker' ? 0.6 : verb === 'stronger' ? 1.3 : small ? 0.5 : 1
  const details: EffectDetail[] = []
  if (dir) details.push({ k: 'dir', name: dir.name })
  if (small && verb === 'add') details.push({ k: 'small' })
  return { ...base, op: 'add', details, full: count + lookSize(look) > MAX_EFFECTS, look: { id: look, angle, from: sunFrom, scale, step: 0 } }
}

function effectClause(clause: string, index: number, effects: EffectRef[], count: number): EffectProposal | 'bad' | null {
  const evs = tokenizeFx(clause)
  const pre = evs.find((e): e is Extract<FxEv, { t: 'preset' }> => e.t === 'preset')
  if (!pre) return null
  const look = LOOK_OF_PRESET[pre.preset]
  if (look) return lookClause(look, evs, index, effects, count)
  const preset = EFFECT_PRESETS.find((p) => p.id === pre.preset)
  if (!preset) return 'bad'
  const verbEv = evs.find((e): e is Extract<FxEv, { t: 'verb' }> => e.t === 'verb')
  const verb = verbEv?.op ?? 'add'
  const color = evs.find((e): e is Extract<FxEv, { t: 'color' }> => e.t === 'color')
  const dir = evs.find((e): e is Extract<FxEv, { t: 'dir' }> => e.t === 'dir')
  const area = evs.find((e): e is Extract<FxEv, { t: 'region' }> => e.t === 'region')
  const small = evs.some((e) => e.t === 'small')
  // hiệu ứng có sẵn cùng mẫu: khớp theo tên đã đặt (chủ đề mẫu lưu tên mẫu)
  const target = effects.find((e) => e.name !== undefined && e.name.trim().toLowerCase() === preset.name.toLowerCase()) ?? null
  const id = `fx:${index}`

  if (verb === 'remove') {
    if (!target) return 'bad'
    return { id, op: 'remove', presetId: preset.id, targetId: target.id, changes: [], details: [], needsPerson: false, full: false, noop: false }
  }

  const type = target?.type ?? preset.body.type
  const details: EffectDetail[] = []
  const changes: EffectChange[] = []
  if (color) {
    changes.push({ path: 'color.hue', value: color.hue }, { path: 'color.sat', value: color.sat })
    details.push({ k: 'color', name: color.name })
  }
  if (dir) {
    let used = false
    if (ANGLE_TYPES.has(type)) {
      changes.push({ path: 'shape.angle', value: dir.angle })
      used = true
    }
    if (XY_TYPES.has(type)) {
      if (dir.x !== undefined) changes.push({ path: 'shape.x', value: dir.x })
      if (dir.y !== undefined) changes.push({ path: 'shape.y', value: dir.y })
      used = true
    }
    if (used) details.push({ k: 'dir', name: dir.name })
  }
  // Rim và Halo luôn là Người (GĐ1d12): "rim light ở nền" vẫn ra rim, vùng thành Người
  const areaSet: EffectScope | undefined = area === undefined ? undefined : isSubjectOnly(type) ? 'subject' : area.region

  let op: 'add' | 'edit'
  let targetId: string | undefined
  if (!target) {
    op = 'add'
    let intensity = preset.body.intensity
    const from = intensity
    if (verb === 'stronger') intensity = clampPct(intensity + EFFECT_STEP)
    else if (verb === 'weaker') intensity = clampPct(intensity - EFFECT_STEP)
    else if (small) intensity = Math.round(intensity / 2)
    changes.push({ path: 'intensity', value: intensity })
    if (small && verb === 'add') details.push({ k: 'small' })
    if (intensity !== from) details.push({ k: 'intensity', from, to: intensity })
  } else {
    // đã có: "thêm" thì tăng thay vì thêm trùng (spec mục 6)
    op = 'edit'
    targetId = target.id
    const from = target.intensity
    const to = clampPct(from + (verb === 'weaker' ? -EFFECT_STEP : EFFECT_STEP))
    changes.push({ path: 'intensity', value: to })
    details.push({ k: 'intensity', from, to })
  }
  if (areaSet) details.push({ k: 'area', area: areaSet })

  const presetArea: EffectScope = preset.body.mask?.type ?? 'whole'
  const finalArea: EffectScope = areaSet ?? (target ? target.area : presetArea)
  const needsPerson = type === 'rim' || type === 'halo' || finalArea !== 'whole'
  const noop = op === 'edit' && changes.length === 1 && changes[0].value === target?.intensity && !areaSet
  return { id, op, presetId: preset.id, targetId, changes, area: areaSet, details, needsPerson, full: op === 'add' && count >= MAX_EFFECTS, noop }
}

/** Diễn giải một câu. `ctx` cho giá trị hiện tại và khoảng của thanh. */
export function interpret(text: string, ctx: Ctx): Interpretation {
  const unrecognized: string[] = []
  const changes: Change[] = []
  const effects: EffectProposal[] = []
  const existing = ctx.effects ?? []
  let inherited: CmdScope | null = null
  for (const clause of splitClauses(text)) {
    const fx = effectClause(clause, effects.length, existing, existing.length + effects.filter((p) => p.op === 'add').length)
    if (fx === 'bad') {
      unrecognized.push(clause)
      continue
    }
    if (fx) {
      effects.push(fx)
      continue
    }
    const evs = tokenize(clause)
    const strong = evs.find((e): e is Extract<Ev, { type: 'region' }> => e.type === 'region' && !e.weak)
    const weak = evs.find((e): e is Extract<Ev, { type: 'region' }> => e.type === 'region' && e.weak)
    const scope: CmdScope = strong ? strong.region : inherited ?? (weak ? weak.region : 'whole')
    if (strong) inherited = strong.region
    const small = evs.some((e) => e.type === 'level' && e.level === 'small')
    const large = evs.some((e) => e.type === 'level' && e.level === 'large')
    const factor = LEVEL_FACTOR[small ? 'small' : large ? 'large' : 'normal']
    const found: Change[] = []
    for (const e of evs) if (e.type === 'prop') found.push({ scope, prop: e.prop, delta: e.sign * stepOf(scope, e.prop) * factor })
    // màu: "đỏ quá" / "đỏ hơn" (từ sau màu), "bớt đỏ" / "less red" / "too red" / "more red" (từ trước màu)
    evs.forEach((e, k) => {
      if (e.type !== 'color') return
      const after = evs[k + 1]
      const before = evs[k - 1]
      const sign = after?.type === 'after' ? after.sign : before?.type === 'before' ? before.sign : 0
      if (sign === 0) return
      for (const band of e.bands) found.push({ scope, prop: 'hsl', band, delta: sign * STEP.hslSat * factor })
    })
    if (found.length === 0) unrecognized.push(clause)
    changes.push(...found)
  }
  return { proposals: proposalsFrom(changes, ctx), effects: dedupeAddEffects(effects), unrecognized }
}

/**
 * Gộp các đề xuất `add` cùng mẫu (ví dụ "sương mù" và "haze" đều là Mist): giữ đề xuất đầu, bổ sung màu, hướng, vùng
 * mà đề xuất đầu còn thiếu. Không gộp `edit` hay `remove`.
 */
export function dedupeAddEffects(list: EffectProposal[]): EffectProposal[] {
  const out: EffectProposal[] = []
  for (const p of list) {
    const first = p.op === 'add' ? out.find((q) => q.op === 'add' && q.presetId === p.presetId) : undefined
    if (first === undefined) {
      // bản sao: việc gộp sau này không làm đổi danh sách đầu vào
      out.push({ ...p, changes: [...p.changes], details: [...p.details] })
      continue
    }
    for (const c of p.changes) if (!first.changes.some((x) => x.path === c.path)) first.changes.push(c)
    for (const d of p.details) if (!first.details.some((x) => x.k === d.k)) first.details.push(d)
    if (first.area === undefined && p.area !== undefined) first.area = p.area
    first.needsPerson = first.needsPerson || p.needsPerson
  }
  return out
}

/** Gộp thay đổi trùng thanh (cộng dồn), rồi kẹp vào khoảng của thanh. Dùng chung cho lệnh từ khóa và chế độ AI (spec GĐ1d8a mục 5). */
export function proposalsFrom(changes: Change[], ctx: Ctx): Proposal[] {
  const merged = new Map<string, Change>()
  for (const c of changes) {
    const id = `${c.scope}:${c.key ?? keyOf(c.scope, c.prop, c.band)}`
    const cur = merged.get(id)
    if (cur) cur.delta += c.delta
    else merged.set(id, { ...c })
  }
  const proposals: Proposal[] = []
  for (const [id, c] of merged) {
    const key = c.key ?? keyOf(c.scope, c.prop, c.band)
    if (c.scope !== 'whole' && c.prop !== 'hsl' && REGION_ONLY_UNSUPPORTED.includes(c.prop)) {
      proposals.push({ id, scope: c.scope, key, prop: c.prop, from: 0, to: 0, unsupported: true })
      continue
    }
    const from = ctx.value(c.scope, key)
    const spec = ctx.spec(c.scope, key)
    const to = clampControl(spec, from + c.delta)
    proposals.push({ id, scope: c.scope, key, prop: c.prop, band: c.band, channel: c.channel, from, to, atLimit: to === from })
  }
  return proposals
}
