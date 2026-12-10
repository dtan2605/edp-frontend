import { describe, expect, it } from 'vitest'
import en from '../src/i18n/en.json'
import vi from '../src/i18n/vi.json'
import type { AiFx } from '../src/api/aiEdit'
import { applyEffectProposal } from '../src/editor/commands/effectApply'
import { effectsFromAi } from '../src/editor/commands/aiEdits'
import { interpret, type Ctx, type EffectRef } from '../src/editor/commands/interpret'
import { addEffect, addLook, EFFECT_SHAPE_FIELDS, hasLook, lookDirection, readEffects, removeLook, scaleLook, setLookDirection } from '../src/editor/effectsEdit'
import type { Recipe } from '../src/editor/recipeEdit'

// GĐ1d14: hoa văn ánh sáng (dapple, window, shafts): nhóm Leaf, Window, Light shafts; từ khóa; AI; trường shape mới.

const plain = (): Recipe => ({ version: 1, base: { exposure: 0 } })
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
const refsOf = (r: Recipe): EffectRef[] => readEffects(r).map((e) => ({ id: String(e.id), name: typeof e.name === 'string' ? e.name : undefined, type: String(e.type), area: 'whole', intensity: Number(e.intensity) }))
const aiOp = (over: Partial<AiFx>): AiFx => ({ preset: 'sunlight', action: 'add', color: 'none', from: 'none', amount: 'moderate', ...over })
const fx = (r: Recipe) => readEffects(r) as Array<Record<string, any>>

describe('nhóm Leaf light (dapple)', () => {
  it('hai hiệu ứng: Leaf light relight 100 và Leaf shade multiply 15 đảo; cùng góc A = 60', () => {
    const r = addLook(plain(), 'leaf')
    const [light, shade] = fx(r)
    expect(fx(r).map((e) => e.type)).toEqual(['dapple', 'dapple'])
    expect(fx(r).map((e) => e.name)).toEqual(['Leaf light', 'Leaf shade'])
    expect(fx(r).map((e) => e.blend)).toEqual(['relight', 'multiply'])
    expect(fx(r).map((e) => e.intensity)).toEqual([100, 15])
    expect(light).toMatchObject({ color: { hue: 32, sat: 70, value: 100 }, shape: { angle: 60, follow: 10, density: 70, size: 30 } })
    expect(shade).toMatchObject({ color: { hue: 220, sat: 20, value: 85 }, shape: { angle: 60, invert: true, density: 70, size: 30 } })
    expect(light).not.toHaveProperty('mask')
    expect(hasLook(r, 'leaf')).toBe(true)
  })
})

describe('nhóm Window light (window)', () => {
  it('Window light relight 100 follow 40; Window shade multiply 40 đảo; không có x, y', () => {
    const r = addLook(plain(), 'window')
    const [light, shade] = fx(r)
    expect(fx(r).map((e) => e.type)).toEqual(['window', 'window'])
    expect(fx(r).map((e) => e.intensity)).toEqual([100, 40])
    expect(light.shape).toMatchObject({ angle: 60, follow: 40 })
    expect(light.shape).not.toHaveProperty('x')
    expect(shade.shape).toMatchObject({ angle: 60, invert: true })
    expect(shade.blend).toBe('multiply')
  })
})

describe('nhóm Light shafts (shafts)', () => {
  it('một hiệu ứng shafts add 60, x 88 y 0 mặc định, follow 40 size 30; from left → x 0, y 35', () => {
    const r = addLook(plain(), 'shafts')
    expect(fx(r)).toHaveLength(1)
    expect(fx(r)[0]).toMatchObject({ type: 'shafts', name: 'Light shafts', blend: 'add', intensity: 60, shape: { x: 88, y: 0, follow: 40, size: 30 } })
    const left = addLook(plain(), 'shafts', { from: 'left' })
    expect(fx(left)[0].shape).toMatchObject({ x: 0, y: 35 })
  })

  it('đủ 12 hiệu ứng thì không thêm; thiếu chỗ cho cả nhóm thì không thêm (leaf cần 2)', () => {
    let r = plain()
    for (let i = 0; i < 11; i++) r = addEffect(r, 'fade')
    expect(readEffects(r)).toHaveLength(11)
    expect(addLook(r, 'leaf')).toBe(r)
    const full = addLook(r, 'shafts')
    expect(readEffects(full)).toHaveLength(12)
    expect(addLook(full, 'shafts')).toBe(full)
  })
})

describe('điều khiển nhóm hoa văn', () => {
  it('setLookDirection: leaf và window đổi angle cả nhóm; shafts đổi x, y; lookDirection khớp', () => {
    const leaf = setLookDirection(addLook(plain(), 'leaf'), 'Leaf ', 'left')
    expect(fx(leaf).map((e) => e.shape.angle)).toEqual([270, 270])
    expect(lookDirection(leaf, 'leaf')).toBe('left')

    const win = setLookDirection(addLook(plain(), 'window'), 'Window ', 'top')
    expect(fx(win).map((e) => e.shape.angle)).toEqual([0, 0])
    expect(fx(win)[0].shape).not.toHaveProperty('x')
    expect(lookDirection(win, 'window')).toBe('top')

    const sh = setLookDirection(addLook(plain(), 'shafts'), 'Light shafts', 'bottom_left')
    expect(fx(sh)[0].shape).toMatchObject({ x: 12, y: 100 })
    expect(lookDirection(sh, 'shafts')).toBe('bottom_left')
  })

  it('scaleLook nhân cường độ và kẹp 100; removeLook bỏ đúng nhóm', () => {
    const r = addLook(plain(), 'leaf')
    expect(fx(scaleLook(r, 'Leaf ', 2)).map((e) => e.intensity)).toEqual([100, 30])
    expect(fx(scaleLook(addLook(plain(), 'shafts'), 'Light shafts', 2))[0].intensity).toBe(100)
    expect(readEffects(removeLook(addLook(addLook(plain(), 'leaf'), 'window'), 'leaf')).map((e) => e.name)).toEqual(['Window light', 'Window shade'])
  })

  it('EFFECT_SHAPE_FIELDS: shafts, dapple, window có đúng các thanh; cột và hàng 1…8 mặc định 2 và 3', () => {
    expect(EFFECT_SHAPE_FIELDS.shafts.map((f) => f.key)).toEqual(['x', 'y', 'length', 'size', 'softness', 'density', 'seed', 'follow'])
    expect(EFFECT_SHAPE_FIELDS.dapple.map((f) => f.key)).toEqual(['size', 'density', 'softness', 'angle', 'reach', 'seed', 'follow'])
    expect(EFFECT_SHAPE_FIELDS.window.map((f) => f.key)).toEqual(['x', 'y', 'width', 'height', 'columns', 'rows', 'bars', 'angle', 'softness', 'follow'])
    const cols = EFFECT_SHAPE_FIELDS.window.find((f) => f.key === 'columns')!
    expect(cols).toMatchObject({ min: 1, max: 8, step: 1, def: 2 })
    expect(EFFECT_SHAPE_FIELDS.window.find((f) => f.key === 'rows')).toMatchObject({ min: 1, max: 8, def: 3 })
  })
})

describe('từ khóa EN và VI (GĐ1d14)', () => {
  it('nhóm Leaf, Window, Shafts nhận đúng cụm', () => {
    for (const t of ['nắng xuyên lá', 'nắng qua tán lá', 'bóng lá', 'ánh nắng lá', 'dappled', 'leaf light', 'sun through the leaves']) expect(one(`add ${t}`), t).toMatchObject({ presetId: 'leaf' })
    for (const t of ['nắng cửa sổ', 'nắng xuyên cửa sổ', 'ánh sáng cửa sổ', 'window light', 'sun through the window']) expect(one(`add ${t}`), t).toMatchObject({ presetId: 'window' })
    for (const t of ['tia nắng', 'tia sáng', 'tia nắng xuyên', 'god rays', 'light shafts', 'sunbeams', 'light rays']) expect(one(`add ${t}`), t).toMatchObject({ presetId: 'shafts' })
  })

  it('thứ tự ưu tiên: cụm dài thắng "nắng"; "ngược sáng" vẫn Backlight; "nắng" và "thêm ánh nắng" vẫn Sunlight', () => {
    expect(one('nắng xuyên lá')).toMatchObject({ presetId: 'leaf' })
    expect(one('thêm ánh nắng')).toMatchObject({ presetId: 'sunlight' })
    expect(one('add nang')).toMatchObject({ presetId: 'sunlight' })
    expect(one('ngược sáng')).toMatchObject({ presetId: 'backlight' })
    expect(one('light rays')).toMatchObject({ presetId: 'shafts' })
  })

  it('thêm nhóm qua lệnh cho ra đúng hiệu ứng khi áp', () => {
    const r = applyEffectProposal(plain(), one('nắng cửa sổ'))
    expect(fx(r).map((e) => e.type)).toEqual(['window', 'window'])
    expect(applyEffectProposal(plain(), one('thêm tia nắng từ bên trái')).effects).toHaveLength(1)
  })

  it('"bỏ tia nắng" xóa nhóm Light shafts có sẵn', () => {
    const r = addLook(plain(), 'shafts')
    const p = one('bỏ tia nắng', refsOf(r))
    expect(p).toMatchObject({ op: 'remove', presetId: 'shafts' })
    expect(readEffects(applyEffectProposal(r, p))).toHaveLength(0)
  })
})

describe('AI (effectsFromAi) cho hoa văn', () => {
  it('dapple → leaf; window → window; shafts → shafts (hướng theo from); rays → shafts', () => {
    const ctx = ctxWith()
    expect(effectsFromAi([aiOp({ preset: 'dapple' })], ctx).proposals[0]).toMatchObject({ presetId: 'leaf', look: { id: 'leaf', scale: 1 } })
    expect(effectsFromAi([aiOp({ preset: 'window' })], ctx).proposals[0]).toMatchObject({ presetId: 'window', look: { id: 'window' } })
    expect(effectsFromAi([aiOp({ preset: 'shafts', from: 'right' })], ctx).proposals[0]).toMatchObject({ presetId: 'shafts', look: { id: 'shafts', from: 'right' } })
    expect(effectsFromAi([aiOp({ preset: 'rays' })], ctx).proposals[0]).toMatchObject({ presetId: 'shafts' })
  })

  it('cỡ theo mức: slight 0,6, strong 1,3', () => {
    expect(effectsFromAi([aiOp({ preset: 'shafts', amount: 'slight' })], ctxWith()).proposals[0].look?.scale).toBe(0.6)
    expect(effectsFromAi([aiOp({ preset: 'window', amount: 'strong' })], ctxWith()).proposals[0].look?.scale).toBe(1.3)
  })

  it('remove và stronger thao tác cả nhóm', () => {
    const r = addLook(plain(), 'window')
    const ctx = ctxWith(refsOf(r))
    const rm = effectsFromAi([aiOp({ preset: 'window', action: 'remove' })], ctx).proposals[0]
    expect(rm).toMatchObject({ op: 'remove', look: { id: 'window' } })
    const st = effectsFromAi([aiOp({ preset: 'window', action: 'stronger' })], ctx).proposals[0]
    expect(st).toMatchObject({ op: 'edit', look: { id: 'window', step: 20 } })
  })
})

describe('i18n GĐ1d14', () => {
  it('các khóa mới có ở cả hai ngôn ngữ', () => {
    const keys = ['editor.fx.preset.leaf', 'editor.fx.preset.window', 'editor.fx.preset.shafts', 'editor.fx.type.dapple', 'editor.fx.type.window', 'editor.fx.type.shafts', 'editor.fx.shape.density', 'editor.fx.shape.seed', 'editor.fx.shape.height', 'editor.fx.shape.columns', 'editor.fx.shape.rows', 'editor.fx.shape.bars']
    for (const k of keys) {
      expect(en as Record<string, string>, k).toHaveProperty([k])
      expect(vi as Record<string, string>, k).toHaveProperty([k])
    }
  })
})
