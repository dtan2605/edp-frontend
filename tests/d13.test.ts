import { describe, expect, it } from 'vitest'
import type { AiFx } from '../src/api/aiEdit'
import { applyEffectProposal } from '../src/editor/commands/effectApply'
import { effectsFromAi } from '../src/editor/commands/aiEdits'
import { interpret, type Ctx, type EffectRef } from '../src/editor/commands/interpret'
import { addEffect, addLook, directionOfSunPoint, EFFECT_BLENDS, hasLook, readEffects, scaleLook, setLookDirection, SUN_DIRECTIONS, sunPoint } from '../src/editor/effectsEdit'
import type { Recipe } from '../src/editor/recipeEdit'

// GĐ1d13: kiểu relight, hướng mặt trời, mẫu Sunlight có chi tiết, Backlight làm lại, điều khiển nhóm, từ khóa và AI.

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
const intensities = (r: Recipe): number[] => readEffects(r).map((e) => Number(e.intensity))

describe('kiểu hòa trộn relight', () => {
  it('relight có trong EFFECT_BLENDS', () => {
    expect(EFFECT_BLENDS).toContain('relight')
  })
})

describe('hướng mặt trời', () => {
  it('sunPoint theo bảng mục 4; mặc định top_right (88, 0)', () => {
    expect(sunPoint()).toEqual({ x: 88, y: 0 })
    expect(sunPoint('top')).toEqual({ x: 50, y: 0 })
    expect(sunPoint('right')).toEqual({ x: 100, y: 35 })
    expect(sunPoint('bottom_left')).toEqual({ x: 12, y: 100 })
    expect(sunPoint('left')).toEqual({ x: 0, y: 35 })
    expect(sunPoint('top_left')).toEqual({ x: 12, y: 0 })
  })

  it('directionOfSunPoint khứ hồi đúng cho 8 hướng', () => {
    expect(SUN_DIRECTIONS).toHaveLength(8)
    for (const d of SUN_DIRECTIONS) {
      const p = sunPoint(d)
      expect(directionOfSunPoint(p.x, p.y), d).toBe(d)
    }
  })
})

describe('mẫu Sunlight (addLook)', () => {
  it('ba hiệu ứng: radial relight, radial multiply đảo, glow add; cường độ mẫu 100, 35, 30', () => {
    const r = addLook(plain(), 'sunlight')
    const fx = readEffects(r)
    expect(fx.map((e) => e.type)).toEqual(['radial', 'radial', 'glow'])
    expect(fx.map((e) => e.name)).toEqual(['Sunlight light', 'Sunlight shade', 'Sunlight glow'])
    expect(fx.map((e) => e.blend)).toEqual(['relight', 'multiply', 'add'])
    expect(fx.map((e) => e.intensity)).toEqual([100, 35, 30])
    expect(fx[0]).toMatchObject({ color: { hue: 32, sat: 70, value: 100 }, shape: { x: 88, y: 0, radius: 100, softness: 100, follow: 75 } })
    expect(fx[1]).toMatchObject({ color: { hue: 220, sat: 20, value: 85 }, shape: { x: 88, y: 0, radius: 100, softness: 100, invert: true } })
    expect(fx[2]).toMatchObject({ shape: { radius: 30, threshold: 60 } })
    expect(fx[2]).not.toHaveProperty('mask')
    expect(hasLook(r, 'sunlight')).toBe(true)
    expect(hasLook(plain(), 'sunlight')).toBe(false)
  })

  it('from đặt x, y của cả hai hiệu ứng radial theo bảng (left: 0, 35)', () => {
    const fx = readEffects(addLook(plain(), 'sunlight', { from: 'left' }))
    expect(fx[0].shape).toMatchObject({ x: 0, y: 35 })
    expect(fx[1].shape).toMatchObject({ x: 0, y: 35 })
  })

  it('scale nhân cường độ và làm tròn: 0,6 cho [60, 21, 18]; 1,6 kẹp 100 cho [100, 56, 48]', () => {
    expect(intensities(addLook(plain(), 'sunlight', { scale: 0.6 }))).toEqual([60, 21, 18])
    expect(intensities(addLook(plain(), 'sunlight', { scale: 1.6 }))).toEqual([100, 56, 48])
  })

  it('đủ 12 hiệu ứng thì không thêm (cần 3 chỗ trống)', () => {
    let r = plain()
    for (let i = 0; i < 9; i++) r = addEffect(r, 'fade')
    expect(readEffects(addLook(r, 'sunlight'))).toHaveLength(12)
    r = addEffect(r, 'fade')
    expect(addLook(r, 'sunlight')).toBe(r)
  })
})

describe('mẫu Backlight theo hướng', () => {
  it('from bottom_left: góc 225 cho rim, sheen, halo; radial sun ở (12, 100)', () => {
    const fx = readEffects(addLook(plain(), 'backlight', { from: 'bottom_left' }))
    expect(fx[0].shape).toMatchObject({ angle: 225 })
    expect(fx[1].shape).toMatchObject({ angle: 225 })
    expect(fx[2].shape).toMatchObject({ angle: 225 })
    expect(fx[3].shape).toMatchObject({ x: 12, y: 100 })
  })

  it('không nêu hướng: góc 60, mặt trời ở top_right', () => {
    const fx = readEffects(addLook(plain(), 'backlight'))
    expect(fx[0].shape).toMatchObject({ angle: 60 })
    expect(fx[3].shape).toMatchObject({ x: 88, y: 0 })
  })
})

describe('điều khiển nhóm: setLookDirection và scaleLook', () => {
  it('setLookDirection đổi x, y của radial trong nhóm Sunlight; glow không có điểm nên không đổi', () => {
    const r = setLookDirection(addLook(plain(), 'sunlight'), 'Sunlight ', 'left')
    const fx = readEffects(r)
    expect(fx[0].shape).toMatchObject({ x: 0, y: 35 })
    expect(fx[1].shape).toMatchObject({ x: 0, y: 35 })
    expect(fx[2].shape).not.toHaveProperty('x')
  })

  it('setLookDirection đổi góc của rim, sheen, halo và điểm của radial sun trong nhóm Backlight', () => {
    const r = setLookDirection(addLook(plain(), 'backlight'), 'Backlight ', 'bottom')
    const fx = readEffects(r)
    expect(fx[0].shape).toMatchObject({ angle: 180 })
    expect(fx[1].shape).toMatchObject({ angle: 180 })
    expect(fx[2].shape).toMatchObject({ angle: 180 })
    expect(fx[3].shape).toMatchObject({ x: 50, y: 100 })
  })

  it('setLookDirection không đụng hiệu ứng ngoài nhóm', () => {
    const base = addEffect(plain(), 'spotlight')
    const r = setLookDirection(base, 'Sunlight ', 'left')
    expect(readEffects(r)[0]).toEqual(readEffects(base)[0])
  })

  it('scaleLook nhân cường độ cả nhóm và kẹp 0…100', () => {
    const r = addLook(plain(), 'sunlight')
    // setEffectField không làm tròn: so sánh sau khi làm tròn để tránh sai số dấu phẩy động (35 × 0,4)
    const rounded = (x: Recipe) => intensities(x).map((v) => Math.round(v))
    expect(rounded(scaleLook(r, 'Sunlight ', 0.4))).toEqual([40, 14, 12])
    expect(rounded(scaleLook(r, 'Sunlight ', 3))).toEqual([100, 100, 90])
  })
})

describe('lệnh câu chữ cho Sunlight và Backlight', () => {
  it('"thêm ánh nắng", "nắng ấm", "sun light", "sunshine": Sunlight (nhóm, không cần người)', () => {
    for (const text of ['thêm ánh nắng', 'nắng ấm', 'sun light', 'add sunshine']) {
      expect(one(text), text).toMatchObject({ op: 'add', presetId: 'sunlight', needsPerson: false })
      expect(one(text).look, text).toMatchObject({ id: 'sunlight', scale: 1, step: 0 })
    }
  })

  it('"add sunlight from the left": hướng left, góc 270', () => {
    expect(one('add sunlight from the left').look).toMatchObject({ id: 'sunlight', angle: 270, from: 'left' })
  })

  it('"ngược sáng" và "nắng ngược" vẫn là Backlight (cần người), không phải Sunlight', () => {
    expect(one('ngược sáng')).toMatchObject({ presetId: 'backlight', needsPerson: true })
    expect(one('nắng ngược')).toMatchObject({ presetId: 'backlight', needsPerson: true })
  })

  it('"bỏ ánh nắng" với nhóm có sẵn là bỏ cả nhóm; "stronger" khi có nhóm là +20 cả nhóm', () => {
    const r = applyEffectProposal(plain(), one('thêm ánh nắng'))
    expect(one('bỏ ánh nắng', refsOf(r))).toMatchObject({ op: 'remove', look: { id: 'sunlight' } })
    expect(one('tăng nắng', refsOf(r)).look).toMatchObject({ id: 'sunlight', step: 20 })
  })
})

describe('AI "sunlight" thêm cả nhóm', () => {
  it('add với hướng top_right và amount strong: nhóm có from và cỡ 1,3', () => {
    const { proposals } = effectsFromAi([aiOp({ from: 'top_right', amount: 'strong' })], ctxWith())
    expect(proposals[0]).toMatchObject({ op: 'add', presetId: 'sunlight', full: false })
    expect(proposals[0].look).toEqual({ id: 'sunlight', angle: 45, from: 'top_right', scale: 1.3, step: 0 })
  })

  it('slight cho cỡ 0,6; không nêu hướng thì không có from', () => {
    const { proposals } = effectsFromAi([aiOp({ amount: 'slight' })], ctxWith())
    expect(proposals[0].look).toMatchObject({ id: 'sunlight', scale: 0.6 })
    expect(proposals[0].look?.from).toBeUndefined()
  })

  it('remove khi có nhóm: bỏ cả nhóm', () => {
    const refs = [{ id: 'a', name: 'Sunlight light', type: 'radial', area: 'whole' as const, intensity: 100 }]
    const { proposals } = effectsFromAi([aiOp({ action: 'remove' })], ctxWith(refs))
    expect(proposals[0].look).toMatchObject({ id: 'sunlight' })
  })

  it('áp đề xuất AI "thêm" rồi "bỏ" qua applyEffectProposal: ba hiệu ứng rồi không còn', () => {
    const { proposals } = effectsFromAi([aiOp({ from: 'right' })], ctxWith())
    const r1 = applyEffectProposal(plain(), proposals[0])
    expect(readEffects(r1).map((e) => e.name)).toEqual(['Sunlight light', 'Sunlight shade', 'Sunlight glow'])
    const r2 = applyEffectProposal(r1, one('bỏ ánh nắng', refsOf(r1)))
    expect(readEffects(r2)).toHaveLength(0)
  })
})
