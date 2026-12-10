/**
 * Fixtures đối chiếu Rust–TS (GĐ1d18 Task 1): ghi lại hành vi hiện tại của web khi áp đầu ra AI.
 * `EDP_WRITE_FIXTURES=1` ghi `crates/edp-api/tests/data/ai_apply_fixtures.json`; không có biến thì so với tệp đã ghi.
 * Recipe là dữ liệu tổng hợp, không có ảnh. Giả định: mặt nạ đã nạp (gate `ready`); ước lượng cân bằng trắng giả (`raw_kelvin` = Kelvin của As shot).
 * Áp dụng đúng như `EditorWorkspace.onCommand`: thanh toàn ảnh qua `wbFromSlider` hoặc `setControl`, vùng qua `setRegionValue`, hiệu ứng qua `applyEffectProposal`; đề xuất bị khóa theo `whyNot` và `effectWhy` thì bỏ.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd, env } from 'node:process'
import { describe, expect, it } from 'vitest'
import type { AiEdit, AiFx } from '../../api/aiEdit'
import { effectArea, effectNumber, readEffects } from '../effectsEdit'
import { canCreateLayer, findRegionLayer, getRegionValue, regionSpec, setRegionValue, type RegionKey } from '../regions'
import { controlSpec, getControl, sameRecipe, setControl, type ControlId, type Recipe } from '../recipeEdit'
import { displayWb, wbFromSlider, type WbEstimate } from '../wb'
import { proposalRows, type AiGate } from '../ProposalList'
import { effectWhy } from '../EffectProposalList'
import { applyEffectProposal } from './effectApply'
import { effectsFromAi, proposalsFromEdits } from './aiEdits'
import type { Ctx, EffectProposal } from './interpret'

/** Chạy từ `web/` (lệnh `npx vitest run` của dự án): tệp nằm ở `crates/edp-api/tests/data`. */
const FILE = resolve(cwd(), '..', 'crates', 'edp-api', 'tests', 'data', 'ai_apply_fixtures.json')

/** Hai mươi bốn tên mẫu của prompt v6 (khớp `PRESETS_V6` ở `crates/edp-api/src/ai_edit.rs`). */
const PRESETS_V6 = ['sunlight', 'rim', 'halo', 'spotlight', 'leak', 'flare', 'vignette', 'fade', 'gradient', 'grain', 'glow', 'soft', 'halation', 'bgblur', 'rays', 'chroma', 'mist', 'goldenhour', 'moody', 'bluehour', 'backlight', 'shafts', 'dapple', 'window']

const estimateOf = (kelvin: number): WbEstimate => ({ applied: true, clamped: false, reason: 'Ok', kelvin, tint: 0, raw_kelvin: kelvin, raw_tint: 0, neutral_count: 1000, neutral_fraction: 0.5 })

/** Ctx như `cmdCtx` trong EditorWorkspace.tsx. */
function ctxOf(recipe: Recipe, kelvin: number): Ctx {
  const est = estimateOf(kelvin)
  return {
    value: (sc, key) => (sc === 'whole' ? (key === 'kelvin' ? displayWb(recipe, est).kelvin : getControl(recipe, key as ControlId)) : getRegionValue(recipe, sc, key as RegionKey)),
    spec: (sc, key) => (sc === 'whole' ? controlSpec(key as ControlId) : regionSpec(key as RegionKey)),
    effects: readEffects(recipe).map((e) => ({ id: e.id as string, name: typeof e.name === 'string' ? e.name : undefined, type: e.type as string, area: effectArea(e), intensity: effectNumber(e, 'intensity') })),
  }
}

/** Áp một thanh toàn ảnh như `apply` trong EditorWorkspace.tsx. */
function applyWhole(r: Recipe, key: string, v: number, kelvin: number): Recipe {
  if (key === 'kelvin' || key === 'tint') return wbFromSlider(r, estimateOf(kelvin), key, v)
  return setControl(r, key as ControlId, v)
}

interface AiPayload {
  edits: AiEdit[]
  effects: AiFx[]
}

/** Chạy một ca: diễn giải, gate như `whyNot`/`effectWhy` (mặt nạ sẵn sàng), rồi áp đề xuất được chọn. */
function runCase(recipe_in: Recipe, ai: AiPayload, kelvin: number, hasPerson: boolean) {
  const ctx = ctxOf(recipe_in, kelvin)
  const gate: AiGate = {
    ai: 'ready',
    noPerson: !hasPerson,
    canAddLayer: canCreateLayer(recipe_in),
    hasLayer: (scope) => scope !== 'whole' && findRegionLayer(recipe_in, scope) !== null,
  }
  const rows = proposalRows(proposalsFromEdits(ai.edits, ctx), gate)
  const fx = effectsFromAi(ai.effects, ctx)
  const fxRows = fx.proposals.map((p) => ({ p, why: effectWhy(p, gate) }))
  let r = recipe_in
  for (const { p, why } of rows) {
    if (why !== null) continue
    r = p.scope === 'whole' ? applyWhole(r, p.key, p.to, kelvin) : setRegionValue(r, p.scope, p.key as RegionKey, p.to)
  }
  for (const { p, why } of fxRows) if (why === null) r = applyEffectProposal(r, p)
  return {
    recipe_out: r,
    proposals: rows.map(({ p, why }) => ({ scope: p.scope, key: p.key, from: p.from, to: p.to, why })),
    effects: fxRows.map(({ p, why }) => describeFx(p, why)),
    skipped: fx.skipped.map((s) => ({ preset: s.preset, action: s.action })),
    changed: !sameRecipe(r, recipe_in),
  }
}

function describeFx(p: EffectProposal, why: ReturnType<typeof effectWhy>) {
  return { op: p.op, presetId: p.presetId, look: p.look?.id ?? null, area: p.area ?? null, changes: p.changes, why }
}

// ---- Recipe tổng hợp ----
const RIM = { id: 'fx1', name: 'Rim light', enabled: true, type: 'rim', opacity: 100, intensity: 60, blend: 'add', color: { hue: 35, sat: 55, value: 100 }, shape: { angle: 45, width: 30, spread: 40, follow: 0 }, mask: { type: 'subject', invert: false, feather: 20, expand: 0 } }
const GLOW = { id: 'fx2', name: 'Glow', enabled: true, type: 'glow', opacity: 100, intensity: 60, blend: 'add', color: { hue: 40, sat: 15, value: 100 }, shape: { radius: 30, threshold: 50 } }
const UNIFORM = { id: 'fx3', enabled: true, type: 'uniform', opacity: 100, intensity: 30, blend: 'screen', color: { hue: 0, sat: 0, value: 20 }, shape: {} }
const uniformN = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `fx${i + 1}`, enabled: true, type: 'uniform', opacity: 100, intensity: 50, blend: 'add', color: { hue: 35, sat: 50, value: 100 }, shape: {} }))
const SUNLIGHT_GROUP = [
  { id: 'fx1', name: 'Sunlight light', enabled: true, type: 'radial', opacity: 100, intensity: 100, blend: 'relight', color: { hue: 32, sat: 70, value: 100 }, shape: { x: 88, y: 0, radius: 100, softness: 100, follow: 75 } },
  { id: 'fx2', name: 'Sunlight glow', enabled: true, type: 'glow', opacity: 100, intensity: 30, blend: 'add', color: { hue: 38, sat: 45, value: 100 }, shape: { radius: 30, threshold: 60 } },
]

const BASE: Recipe = { version: 1, base: { exposure: 0.2, wb: { mode: 'as_shot' } }, tone: { contrast: 5, highlights: -10, shadows: 0, whites: 0, blacks: 0 }, color: { vibrance: 10, saturation: 0, hsl: { red: { sat: -20 } } }, detail: { clarity: 5 } }
const BASE_MANUAL: Recipe = { ...BASE, base: { exposure: 0.2, wb: { mode: 'manual', kelvin: 5200, tint: 4 } } }
const BASE_NEAR_MAX: Recipe = { ...BASE, base: { exposure: 4.9, wb: { mode: 'as_shot' } } }
const BASE_MAX: Recipe = { ...BASE, base: { exposure: 5, wb: { mode: 'as_shot' } } }
const BASE_LOW_CONTRAST: Recipe = { ...BASE, tone: { ...(BASE.tone as object), contrast: -95 } }
const BASE_LAYERS: Recipe = {
  ...BASE,
  layers: [
    { id: 'region-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: { exposure: 0.5, temp: 10, saturation: -5, vibrance: 0, hsl: { orange: { sat: 10 } } } },
    { id: 'region-subject', enabled: true, opacity: 80, mask: { type: 'subject' }, adjust: {} },
  ],
}
const BASE_FULL_LAYERS: Recipe = { ...BASE, layers: Array.from({ length: 16 }, (_, i) => ({ id: `x${i}`, enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: {} })) }
const BASE_FX: Recipe = { ...BASE, effects: [RIM, GLOW, UNIFORM] }
const BASE_LOOK: Recipe = { ...BASE, effects: SUNLIGHT_GROUP }
const FX_11: Recipe = { ...BASE, effects: uniformN(11) }
const FX_12: Recipe = { ...BASE, effects: uniformN(12) }
const FX_HIGH_GLOW: Recipe = { ...BASE, effects: [{ ...GLOW, intensity: 100 }] }

const E = (scope: string, param: string, level: number, reason?: string): AiEdit => ({ scope: scope as AiEdit['scope'], param, band: null, channel: null, level, ...(reason ? { reason } : {}) })
const H = (scope: string, band: string, channel: 'hue' | 'sat' | 'lum', level: number): AiEdit => ({ scope: scope as AiEdit['scope'], param: 'hsl', band, channel, level })
const F = (preset: string, action: AiFx['action'], color = 'none', from = 'none', amount: AiFx['amount'] = 'moderate'): AiFx => ({ preset, action, color, from, amount })

interface Case {
  name: string
  recipe_in: Recipe
  ai: AiPayload
  as_shot_kelvin: number
  has_person: boolean
}
const cases: Case[] = []
const add = (name: string, recipe_in: Recipe, edits: AiEdit[], effects: AiFx[] = [], as_shot_kelvin = 5500, has_person = true) => cases.push({ name, recipe_in, ai: { edits, effects }, as_shot_kelvin, has_person })

// Toàn ảnh: 11 thanh, mỗi thanh tăng và giảm với mức 1, 2, 3 (Kelvin là `temp` của mô hình)
const WHOLE = ['exposure', 'temp', 'tint', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'vibrance', 'saturation', 'clarity']
for (const p of WHOLE) for (const lv of [1, 2, 3, -1, -2, -3]) add(`whole ${p} ${lv}`, BASE, [E('whole', p, lv)])
add('whole temp manual +2', BASE_MANUAL, [E('whole', 'temp', 2)])
add('whole temp manual -3', BASE_MANUAL, [E('whole', 'temp', -3)])
add('whole tint manual +2', BASE_MANUAL, [E('whole', 'tint', 2)])
add('whole tint as_shot -2', BASE, [E('whole', 'tint', -2)])
// kẹp biên và đã ở biên
add('clamp exposure 4,9 +3', BASE_NEAR_MAX, [E('whole', 'exposure', 3)])
add('at limit exposure 5 +1', BASE_MAX, [E('whole', 'exposure', 1)])
add('clamp contrast -95 -3', BASE_LOW_CONTRAST, [E('whole', 'contrast', -3)])
// HSL toàn ảnh
for (const band of ['red', 'aqua']) for (const ch of ['hue', 'sat', 'lum'] as const) add(`whole hsl ${band} ${ch} +2`, BASE, [H('whole', band, ch, 2)])
// vùng: thanh được hỗ trợ, có lớp và chưa có lớp
for (const sc of ['skin', 'background', 'subject']) {
  for (const p of ['exposure', 'temp', 'saturation', 'vibrance']) {
    add(`${sc} ${p} has-layer +2`, BASE_LAYERS, [E(sc, p, 2)])
    add(`${sc} ${p} no-layer -3`, BASE, [E(sc, p, -3)])
  }
  add(`${sc} hsl orange sat +1 has-layer`, BASE_LAYERS, [H(sc, 'orange', 'sat', 1)])
  add(`${sc} hsl orange hue -2 no-layer`, BASE, [H(sc, 'orange', 'hue', -2)])
  add(`${sc} contrast unsupported`, BASE_LAYERS, [E(sc, 'contrast', 1)])
  add(`${sc} exposure no person`, BASE_LAYERS, [E(sc, 'exposure', 2)], [], 5500, false)
}
add('whole exposure no person', BASE, [E('whole', 'exposure', 2)], [], 5500, false)
add('background exposure limit (16 layers)', BASE_FULL_LAYERS, [E('background', 'exposure', 2)])
add('skin exposure 16 layers, lớp có sẵn', BASE_FULL_LAYERS, [E('skin', 'exposure', 2)])
add('reason kept', BASE_LAYERS, [E('skin', 'temp', 1, 'Da hơi lạnh')])
add('mixed whole region hsl', BASE_LAYERS, [E('whole', 'exposure', 2), E('skin', 'temp', 1), H('whole', 'red', 'sat', -2)])
add('mixed edit with effect', BASE_LAYERS, [E('whole', 'saturation', -1)], [F('glow', 'add', 'warm', 'none', 'slight')], 4200)
// hiệu ứng: thêm từng mẫu trong 24 tên v6
for (const preset of PRESETS_V6) add(`fx add ${preset}`, BASE, [], [F(preset, 'add')])
add('fx add rim slight', BASE, [], [F('rim', 'add', 'none', 'none', 'slight')])
add('fx add glow slight', BASE, [], [F('glow', 'add', 'none', 'none', 'slight')])
add('fx add vignette slight', BASE, [], [F('vignette', 'add', 'none', 'none', 'slight')])
add('fx add backlight slight', BASE, [], [F('backlight', 'add', 'none', 'none', 'slight')])
add('fx add backlight strong', BASE, [], [F('backlight', 'add', 'none', 'none', 'strong')])
add('fx add halo blue', BASE, [], [F('halo', 'add', 'blue')])
add('fx add fade red', BASE, [], [F('fade', 'add', 'red')])
add('fx add grain warm', BASE, [], [F('grain', 'add', 'warm')])
add('fx add gradient blue', BASE, [], [F('gradient', 'add', 'blue')])
add('fx add sunlight top_right', BASE, [], [F('sunlight', 'add', 'none', 'top_right')])
add('fx add backlight left strong', BASE, [], [F('backlight', 'add', 'none', 'left', 'strong')])
add('fx add leaf top', BASE, [], [F('leaf', 'add', 'none', 'top')])
add('fx add window bottom_right slight', BASE, [], [F('window', 'add', 'none', 'bottom_right', 'slight')])
add('fx add shafts top_left', BASE, [], [F('shafts', 'add', 'none', 'top_left')])
add('fx add rays top strong', BASE, [], [F('rays', 'add', 'none', 'top', 'strong')])
add('fx remove rim', BASE_FX, [], [F('rim', 'remove')])
add('fx remove glow', BASE_FX, [], [F('glow', 'remove')])
add('fx remove grain (không có)', BASE_FX, [], [F('grain', 'remove')])
add('fx remove sunlight (nhóm)', BASE_LOOK, [], [F('sunlight', 'remove')])
add('fx remove shafts (không có)', BASE_LOOK, [], [F('shafts', 'remove')])
add('fx stronger rim', BASE_FX, [], [F('rim', 'stronger')])
add('fx weaker glow', BASE_FX, [], [F('glow', 'weaker')])
add('fx stronger sunlight (nhóm)', BASE_LOOK, [], [F('sunlight', 'stronger')])
add('fx weaker backlight (không có)', BASE_LOOK, [], [F('backlight', 'weaker')])
add('fx add rim khi đủ 11', FX_11, [], [F('rim', 'add')])
add('fx add sunlight khi đủ 11 (3 lớp)', FX_11, [], [F('sunlight', 'add')])
add('fx add rim khi đủ 12', FX_12, [], [F('rim', 'add')])
add('fx add rim không người', BASE, [], [F('rim', 'add')], 5500, false)
add('fx add bgblur không người', BASE, [], [F('bgblur', 'add')], 5500, false)
add('fx add glow không người', BASE, [], [F('glow', 'add')], 5500, false)
add('fx stronger glow đã ở 100', FX_HIGH_GLOW, [], [F('glow', 'stronger')])

describe('fixtures áp đầu ra AI (đối chiếu với máy chủ Rust)', () => {
  it(`có ${cases.length} ca và tên không trùng`, () => {
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length)
  })

  it('ghi hoặc so khớp với tệp fixtures', () => {
    const out = cases.map((c) => ({ name: c.name, recipe_in: c.recipe_in, ai: c.ai, as_shot_kelvin: c.as_shot_kelvin, has_person: c.has_person, ...runCase(c.recipe_in, c.ai, c.as_shot_kelvin, c.has_person) }))
    if (env.EDP_WRITE_FIXTURES === '1') {
      writeFileSync(FILE, JSON.stringify(out, null, 2) + '\n', 'utf8')
      return
    }
    const saved = JSON.parse(readFileSync(FILE, 'utf8')) as Array<{ name: string; recipe_out: Recipe; proposals: unknown; effects: unknown }>
    expect(saved.map((s) => s.name)).toEqual(cases.map((c) => c.name))
    for (const s of saved) {
      const now = out.find((o) => o.name === s.name)!
      expect(now.recipe_out, s.name).toEqual(s.recipe_out)
      expect(now.proposals, s.name).toEqual(s.proposals)
      expect(now.effects, s.name).toEqual(s.effects)
    }
  })

  it('bộ ca có đủ nhóm: thanh, vùng, hiệu ứng, khóa', () => {
    const outs = cases.map((c) => runCase(c.recipe_in, c.ai, c.as_shot_kelvin, c.has_person))
    expect(outs.some((o) => o.changed)).toBe(true)
    expect(outs.some((o) => o.proposals.some((p) => p.why === 'atLimit'))).toBe(true)
    expect(outs.some((o) => o.effects.some((e) => e.why === 'effectLimit'))).toBe(true)
    expect(outs.some((o) => o.effects.some((e) => e.why === 'noPerson'))).toBe(true)
    expect(outs.some((o) => o.proposals.some((p) => p.why === 'unsupported'))).toBe(true)
  })
})
