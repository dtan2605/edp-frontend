import { describe, expect, it } from 'vitest'
import type { AiFx } from '../src/api/aiEdit'
import { applyEffectProposal } from '../src/editor/commands/effectApply'
import { effectsFromAi } from '../src/editor/commands/aiEdits'
import { interpret, type Ctx, type EffectRef } from '../src/editor/commands/interpret'
import { addEffect, addLook, EFFECT_SHAPE_FIELDS, guardEffectMask, readEffects, setEffectArea, setEffectField } from '../src/editor/effectsEdit'
import type { Recipe } from '../src/editor/recipeEdit'

// GĐ1d12: Backlight (mẫu nhiều hiệu ứng), `shape.follow`, rào chắn vùng Người cho rim và halo.

const plain = (): Recipe => ({ version: 1, base: { exposure: 0 } })
const byName = (r: Recipe, name: string) => readEffects(r).find((e) => e.name === name)
const ctxWith = (effects: EffectRef[] = []): Ctx => ({
  value: () => 0,
  spec: () => ({ min: -100, max: 100, step: 1, def: 0, digits: 0 }),
  effects,
})
const one = (text: string, effects: EffectRef[] = []) => {
  const list = interpret(text, ctxWith(effects)).effects
  expect(list, `một đề xuất cho "${text}"`).toHaveLength(1)
  return list[0]
}
const ref = (id: string, name: string, type: string, intensity: number): EffectRef => ({ id, name, type, area: 'whole', intensity })
const refsOf = (r: Recipe): EffectRef[] => readEffects(r).map((e) => ({ id: String(e.id), name: typeof e.name === 'string' ? e.name : undefined, type: String(e.type), area: 'whole', intensity: Number(e.intensity) }))
const aiOp = (over: Partial<AiFx>): AiFx => ({ preset: 'backlight', action: 'add', color: 'none', from: 'none', amount: 'moderate', ...over })

describe('mẫu Backlight (addLook)', () => {
  // GĐ1d13: Backlight làm lại bằng `relight`, năm hiệu ứng (rim, sheen, halo, sun, glow) theo bảng mục 4 của spec
  it('thêm đúng năm hiệu ứng theo bảng mục 4: rim, rim (sheen), halo, radial (sun), glow với cường độ và hình dạng mẫu', () => {
    const fx = readEffects(addLook(plain(), 'backlight'))
    expect(fx.map((e) => e.type)).toEqual(['rim', 'rim', 'halo', 'radial', 'glow'])
    expect(fx.map((e) => e.name)).toEqual(['Backlight rim', 'Backlight sheen', 'Backlight halo', 'Backlight sun', 'Backlight glow'])
    expect(fx.map((e) => e.intensity)).toEqual([100, 30, 80, 80, 30])
    expect(fx.map((e) => e.blend)).toEqual(['relight', 'add', 'relight', 'relight', 'add'])
    expect(fx[0]).toMatchObject({ shape: { angle: 60, width: 15, spread: 80, follow: 20 }, color: { hue: 35, sat: 55, value: 100 }, mask: { type: 'subject', invert: false, feather: 20, expand: 0 } })
    expect(fx[1]).toMatchObject({ shape: { angle: 60, width: 10, spread: 85, follow: 30 }, color: { hue: 38, sat: 40, value: 100 }, mask: { type: 'subject', feather: 20 } })
    expect(fx[2]).toMatchObject({ shape: { angle: 60, size: 50, directional: 70, follow: 40 }, mask: { type: 'subject', feather: 20 } })
    expect(fx[3]).toMatchObject({ shape: { x: 88, y: 0, radius: 100, softness: 100, follow: 75 }, color: { hue: 32, sat: 70, value: 100 } })
    expect(fx[3]).not.toHaveProperty('mask')
    expect(fx[4]).toMatchObject({ shape: { radius: 30, threshold: 60 }, color: { hue: 38, sat: 45, value: 100 } })
    expect(fx[4]).not.toHaveProperty('mask')
  })

  it('scale nhân cường độ và làm tròn; 1,3 với rim 100 bị kẹp ở 100', () => {
    expect(readEffects(addLook(plain(), 'backlight', { scale: 0.6 })).map((e) => e.intensity)).toEqual([60, 18, 48, 48, 18])
    expect(readEffects(addLook(plain(), 'backlight', { scale: 1.3 }))[0].intensity).toBe(100)
  })

  it('angle áp cho rim, sheen, halo; radial và glow không có góc', () => {
    const fx = readEffects(addLook(plain(), 'backlight', { angle: 270 }))
    expect((fx[0].shape as Record<string, unknown>).angle).toBe(270)
    expect((fx[1].shape as Record<string, unknown>).angle).toBe(270)
    expect((fx[2].shape as Record<string, unknown>).angle).toBe(270)
    expect(fx[3].shape as Record<string, unknown>).not.toHaveProperty('angle')
    expect(fx[4].shape as Record<string, unknown>).not.toHaveProperty('angle')
  })

  it('không đủ chỗ cho cả nhóm (7 hiệu ứng + 5 > 12 khi đã có 8) thì trả Recipe không đổi', () => {
    let r = plain()
    for (let i = 0; i < 7; i++) r = addEffect(r, 'fade')
    expect(readEffects(addLook(r, 'backlight'))).toHaveLength(12)
    r = addEffect(r, 'fade')
    expect(addLook(r, 'backlight')).toBe(r)
  })
})

describe('rào chắn vùng Người cho rim và halo', () => {
  it('guardEffectMask đặt subject, giữ feather, bỏ invert; loại khác thì giữ nguyên tham chiếu', () => {
    expect(guardEffectMask({ type: 'rim', mask: { type: 'background', invert: true, feather: 30, expand: 0 } })).toEqual({ type: 'rim', mask: { type: 'subject', invert: false, feather: 30, expand: 0 } })
    expect(guardEffectMask({ type: 'halo' })).toEqual({ type: 'halo', mask: { type: 'subject', invert: false, feather: 20, expand: 0 } })
    const linear = { type: 'linear' }
    expect(guardEffectMask(linear)).toBe(linear)
  })

  it('setEffectArea và setEffectField trên rim không đổi được vùng hay đảo vùng', () => {
    let r = addEffect(plain(), 'rim')
    r = setEffectArea(r, 'fx1', 'background')
    expect(byName(r, 'Rim light')?.mask).toMatchObject({ type: 'subject' })
    r = setEffectField(r, 'fx1', 'mask.invert', true)
    expect(byName(r, 'Rim light')?.mask).toMatchObject({ invert: false, type: 'subject' })
  })

  it('addEffect halo có mask subject feather 20', () => {
    expect(readEffects(addEffect(plain(), 'halo'))[0].mask).toEqual({ type: 'subject', invert: false, feather: 20, expand: 0 })
  })

  it('mẫu Rim light mặc định có shape.follow 55; follow chỉ có ở loại ánh sáng điểm (không ở grain)', () => {
    expect(readEffects(addEffect(plain(), 'rim'))[0].shape).toMatchObject({ follow: 55 })
    expect(EFFECT_SHAPE_FIELDS.grain.some((f) => f.key === 'follow')).toBe(false)
    expect(EFFECT_SHAPE_FIELDS.rim.some((f) => f.key === 'follow')).toBe(true)
  })
})

describe('từ khóa Backlight và rim', () => {
  it('backlight, ngược sáng, nắng ngược, contre-jour, back light, backlit là Backlight', () => {
    for (const text of ['backlight', 'ngược sáng', 'nắng ngược', 'contre-jour', 'back light', 'backlit']) {
      expect(one(text), text).toMatchObject({ op: 'add', presetId: 'backlight', needsPerson: true })
    }
  })

  it('hướng từ cụm "from the top right" đặt góc 45 cho mẫu', () => {
    expect(one('backlight from the top right').look).toEqual({ id: 'backlight', angle: 45, from: 'top_right', scale: 1, step: 0 })
  })

  it('"rim light ở nền" vẫn ra Rim light nhưng vùng là Người', () => {
    expect(one('rim light ở nền')).toMatchObject({ presetId: 'rim', area: 'subject', needsPerson: true })
  })

  it('"backlight stronger" khi đã có nhóm: tăng cả nhóm +20; "remove backlight" khi chưa có thì không hiểu', () => {
    const refs = [ref('a', 'Backlight rim', 'rim', 50), ref('b', 'Backlight halo', 'halo', 35)]
    expect(one('backlight stronger', refs)).toMatchObject({ op: 'edit', look: { id: 'backlight', step: 20 }, details: [{ k: 'intensity', from: 50, to: 70 }] })
    expect(one('backlight weaker', refs).look?.step).toBe(-20)
    expect(interpret('remove backlight', ctxWith()).effects).toHaveLength(0)
    expect(one('remove backlight', refs)).toMatchObject({ op: 'remove', look: { id: 'backlight' } })
  })

  it('đủ 12 hiệu ứng thì đề xuất thêm Backlight bị đánh dấu full', () => {
    const refs = Array.from({ length: 9 }, (_, i) => ref(`x${i}`, `Fade ${i}`, 'uniform', 30))
    expect(one('backlight', refs).full).toBe(true)
  })
})

describe('effectsFromAi với backlight (schema v5 sẵn sàng)', () => {
  it('thêm: hướng từ top_right (góc 45), cỡ theo amount strong (1,3)', () => {
    const { proposals } = effectsFromAi([aiOp({ from: 'top_right', amount: 'strong' })], ctxWith())
    expect(proposals[0]).toMatchObject({ op: 'add', presetId: 'backlight', full: false })
    expect(proposals[0].look).toEqual({ id: 'backlight', angle: 45, from: 'top_right', scale: 1.3, step: 0 })
  })

  it('slight cho cỡ 0,6; bỏ thì remove; mạnh hơn khi đã có thì edit +20', () => {
    expect(effectsFromAi([aiOp({ amount: 'slight' })], ctxWith()).proposals[0].look?.scale).toBe(0.6)
    const refs = [ref('a', 'Backlight rim', 'rim', 60)]
    expect(effectsFromAi([aiOp({ action: 'remove' })], ctxWith(refs)).proposals[0].look).toMatchObject({ id: 'backlight' })
    const up = effectsFromAi([aiOp({ action: 'stronger' })], ctxWith(refs)).proposals[0]
    expect(up).toMatchObject({ op: 'edit' })
    expect(up.look?.step).toBe(20)
  })

  it('đủ 12 hiệu ứng (9 có sẵn + 4 thêm) thì full', () => {
    const refs = Array.from({ length: 9 }, (_, i) => ref(`x${i}`, `Fade ${i}`, 'uniform', 30))
    expect(effectsFromAi([aiOp({})], ctxWith(refs)).proposals[0].full).toBe(true)
  })
})

describe('áp đề xuất Backlight vào Recipe', () => {
  it('thêm rồi bỏ: năm hiệu ứng, sau đó không còn mục effects', () => {
    const r1 = applyEffectProposal(plain(), one('backlight'))
    expect(readEffects(r1)).toHaveLength(5)
    const r2 = applyEffectProposal(r1, one('remove backlight', refsOf(r1)))
    expect(readEffects(r2)).toHaveLength(0)
    expect(r2).not.toHaveProperty('effects')
  })

  it('chỉnh cả nhóm +20: sheen 30 thành 50, halo 80 +20 bị kẹp ở 100, rim đã ở 100 thì giữ 100', () => {
    const r1 = applyEffectProposal(plain(), one('backlight'))
    const r2 = applyEffectProposal(r1, one('backlight stronger', refsOf(r1)))
    expect(byName(r2, 'Backlight sheen')?.intensity).toBe(50)
    expect(byName(r2, 'Backlight halo')?.intensity).toBe(100)
    expect(byName(r2, 'Backlight rim')?.intensity).toBe(100)
  })
})
