import { describe, expect, it } from 'vitest'
import {
  addEffect,
  EFFECT_PRESETS,
  EFFECT_SHAPE_FIELDS,
  effectArea,
  effectIsActive,
  effectNeedsPerson,
  effectNumber,
  effectsModified,
  effectsNeedPerson,
  findEffect,
  MAX_EFFECTS,
  moveEffect,
  removeEffect,
  renameEffect,
  resetEffect,
  setEffectArea,
  setEffectEnabled,
  setEffectField,
} from '../src/editor/effectsEdit'
import { groupModified, type Recipe } from '../src/editor/recipeEdit'

// Hiệu ứng ánh sáng (spec GĐ1d10a mục 5; Task 5a): hàm thuần trên Recipe.effects.
const base = (): Recipe => ({ version: 1, base: { exposure: 0 } })
const ids = (r: Recipe) => ((r.effects as Array<{ id: string }> | undefined) ?? []).map((e) => e.id)
const fx = (r: Recipe, id: string) => findEffect(r, id) as Record<string, unknown>

describe('mẫu dựng sẵn (spec mục 5.1, nguyên văn)', () => {
  it('bảng có đủ 20 mẫu (10 của GĐ1d10a, 10 của GĐ1d10b), hai nhóm Light và Look', () => {
    expect(EFFECT_PRESETS.map((p) => p.id)).toEqual([
      'sunlight', 'rim', 'halo', 'spotlight', 'leak', 'flare', 'vignette', 'fade', 'gradient', 'grain',
      'glow', 'halation', 'rays', 'mist', 'goldenhour', 'bluehour', 'soft', 'bgblur', 'chroma', 'moody',
    ])
    expect(EFFECT_PRESETS.filter((p) => p.group === 'light')).toHaveLength(12)
    expect(EFFECT_PRESETS.filter((p) => p.group === 'look')).toHaveLength(8)
  })

  it('Sunlight: linear, add, màu 38/55, angle 45, reach 60, intensity 30', () => {
    const r = addEffect(base(), 'sunlight')
    expect(r.effects).toEqual([{ id: 'fx1', name: 'Sunlight', enabled: true, type: 'linear', opacity: 100, intensity: 30, blend: 'add', color: { hue: 38, sat: 55, value: 100 }, shape: { angle: 45, reach: 60 } }])
  })

  it('Rim light (GĐ1d12): rim, add, 35/55, width 15, spread 80, follow 55, intensity 80, Area Subject feather 20', () => {
    const e = fx(addEffect(base(), 'rim'), 'fx1')
    expect(e).toMatchObject({ type: 'rim', blend: 'add', intensity: 80, color: { hue: 35, sat: 55, value: 100 }, shape: { angle: 60, width: 15, spread: 80, follow: 55 }, mask: { type: 'subject', invert: false, feather: 20, expand: 0 } })
    expect(e.mask).toEqual({ type: 'subject', invert: false, feather: 20, expand: 0 })
  })

  it('Halo, Spotlight, Light leak, Lens flare đúng bảng', () => {
    expect(fx(addEffect(base(), 'halo'), 'fx1')).toMatchObject({ type: 'halo', intensity: 30, color: { hue: 35, sat: 55, value: 100 }, shape: { angle: 45, size: 50, directional: 70 } })
    // GĐ1d13: Spotlight đổi sang relight, cường độ 60, follow 60
    expect(fx(addEffect(base(), 'spotlight'), 'fx1')).toMatchObject({ type: 'radial', blend: 'relight', intensity: 60, color: { hue: 40, sat: 30, value: 100 }, shape: { x: 50, y: 30, radius: 35, softness: 70, follow: 60 } })
    expect(fx(addEffect(base(), 'leak'), 'fx1')).toMatchObject({ type: 'radial', blend: 'screen', intensity: 30, color: { hue: 18, sat: 85, value: 100 }, shape: { x: 5, y: 40, radius: 55, softness: 90 } })
    expect(fx(addEffect(base(), 'flare'), 'fx1')).toMatchObject({ type: 'flare', blend: 'add', intensity: 50, color: { hue: 40, sat: 25, value: 100 }, shape: { x: 80, y: 15, size: 50, streak: 40, ghosts: 40 } })
  })

  it('Vignette: radial, multiply, màu 0/0/0, invert trong shape', () => {
    expect(fx(addEffect(base(), 'vignette'), 'fx1')).toMatchObject({ type: 'radial', blend: 'multiply', intensity: 50, color: { hue: 0, sat: 0, value: 0 }, shape: { x: 50, y: 50, radius: 80, softness: 70, invert: true } })
  })

  it('Fade, Color gradient, Grain đúng bảng', () => {
    expect(fx(addEffect(base(), 'fade'), 'fx1')).toMatchObject({ type: 'uniform', blend: 'screen', intensity: 30, color: { hue: 0, sat: 0, value: 20 }, shape: {} })
    expect(fx(addEffect(base(), 'gradient'), 'fx1')).toMatchObject({ type: 'linear', blend: 'normal', intensity: 30, color: { hue: 210, sat: 50, value: 60 }, shape: { angle: 0, reach: 60 } })
    expect(fx(addEffect(base(), 'grain'), 'fx1')).toMatchObject({ type: 'grain', shape: { size: 30, amount: 40 } })
  })

  it('mỗi lần thêm là bản sao độc lập: sửa một hiệu ứng không đổi mẫu', () => {
    const r1 = addEffect(base(), 'sunlight')
    const r2 = setEffectField(r1, 'fx1', 'intensity', 80)
    expect(addEffect(base(), 'sunlight').effects).toEqual(r1.effects)
    expect(fx(r2, 'fx1').intensity).toBe(80)
  })
})

describe('thêm, xóa, thứ tự, id', () => {
  it('id là fx<n> nhỏ nhất chưa dùng, duy nhất', () => {
    let r = addEffect(base(), 'sunlight')
    r = addEffect(r, 'halo')
    r = addEffect(r, 'grain')
    expect(ids(r)).toEqual(['fx1', 'fx2', 'fx3'])
    r = removeEffect(r, 'fx2')
    r = addEffect(r, 'flare')
    expect(ids(r)).toEqual(['fx1', 'fx3', 'fx2'])
  })

  it('tối đa 12: thêm lần thứ 13 thì Recipe không đổi', () => {
    let r = base()
    for (let i = 0; i < MAX_EFFECTS; i++) r = addEffect(r, 'fade')
    expect(ids(r)).toHaveLength(12)
    expect(addEffect(r, 'sunlight')).toBe(r)
  })

  it('xóa đến rỗng thì bỏ khóa effects (không để mảng rỗng)', () => {
    const r = removeEffect(addEffect(base(), 'fade'), 'fx1')
    expect('effects' in r).toBe(false)
    expect(effectsModified(r)).toBe(false)
  })

  it('lên và xuống đổi chỗ; ở biên thì không đổi', () => {
    let r = addEffect(addEffect(base(), 'sunlight'), 'halo')
    r = moveEffect(r, 'fx2', -1)
    expect(ids(r)).toEqual(['fx2', 'fx1'])
    expect(moveEffect(r, 'fx2', -1)).toBe(r)
    expect(moveEffect(r, 'fx1', 1)).toBe(r)
    r = moveEffect(r, 'fx2', 1)
    expect(ids(r)).toEqual(['fx1', 'fx2'])
  })

  it('id không có trong danh sách: Recipe không đổi', () => {
    const r = addEffect(base(), 'fade')
    expect(removeEffect(r, 'nope')).toEqual(r)
    expect(setEffectField(r, 'nope', 'intensity', 10)).toEqual(r)
  })
})

describe('sửa trường', () => {
  it('đặt intensity, shape.angle, color.hue và blend; trường lồng tạo đúng đường dẫn', () => {
    let r = addEffect(base(), 'rim')
    r = setEffectField(r, 'fx1', 'intensity', 60)
    r = setEffectField(r, 'fx1', 'shape.angle', 180)
    r = setEffectField(r, 'fx1', 'color.hue', 200)
    r = setEffectField(r, 'fx1', 'blend', 'screen')
    expect(fx(r, 'fx1')).toMatchObject({ intensity: 60, blend: 'screen', color: { hue: 200, sat: 55, value: 100 }, shape: { angle: 180, width: 15, spread: 80 } })
  })

  it('kẹp về khoảng: angle 400 thành 360, intensity −5 thành 0', () => {
    let r = addEffect(base(), 'sunlight')
    r = setEffectField(r, 'fx1', 'shape.angle', 400)
    r = setEffectField(r, 'fx1', 'intensity', -5)
    expect(fx(r, 'fx1').shape).toMatchObject({ angle: 360 })
    expect(fx(r, 'fx1').intensity).toBe(0)
  })

  it('giá trị sai kiểu, trường không cho phép, blend lạ: không đổi', () => {
    const r = addEffect(base(), 'fade')
    expect(setEffectField(r, 'fx1', 'blend', 'overlay')).toEqual(r)
    expect(setEffectField(r, 'fx1', 'type', 'rim')).toEqual(r)
    expect(setEffectField(r, 'fx1', 'intensity', Number.NaN)).toEqual(r)
    expect(setEffectField(r, 'fx1', 'shape.x', 10)).toEqual(r) // fade không có x
  })

  it('shape.invert chỉ với radial; mask.feather cần đã có mặt nạ', () => {
    const fade = addEffect(base(), 'fade')
    expect(setEffectField(fade, 'fx1', 'shape.invert', true)).toEqual(fade)
    const vig = addEffect(base(), 'vignette')
    expect(fx(setEffectField(vig, 'fx1', 'shape.invert', false), 'fx1').shape).toMatchObject({ invert: false })
    expect(setEffectField(fade, 'fx1', 'mask.feather', 10)).toEqual(fade)
  })

  it('mask.type tạo mặt nạ khi chưa có; mask.invert và feather theo mặt nạ', () => {
    let r = addEffect(base(), 'fade')
    r = setEffectField(r, 'fx1', 'mask.type', 'clothes')
    expect(fx(r, 'fx1').mask).toEqual({ type: 'clothes', invert: false, feather: 0, expand: 0 })
    r = setEffectField(r, 'fx1', 'mask.feather', 25)
    r = setEffectField(r, 'fx1', 'mask.invert', true)
    expect(fx(r, 'fx1').mask).toEqual({ type: 'clothes', invert: true, feather: 25, expand: 0 })
  })

  it('setEffectArea: whole bỏ mask; vùng khác giữ invert và feather đang có', () => {
    let r = setEffectArea(addEffect(base(), 'fade'), 'fx1', 'skin')
    r = setEffectField(r, 'fx1', 'mask.feather', 30)
    r = setEffectField(r, 'fx1', 'mask.invert', true)
    r = setEffectArea(r, 'fx1', 'background')
    expect(fx(r, 'fx1').mask).toEqual({ type: 'background', invert: true, feather: 30, expand: 0 })
    expect(effectArea(fx(r, 'fx1'))).toBe('background')
    r = setEffectArea(r, 'fx1', 'whole')
    expect('mask' in fx(r, 'fx1')).toBe(false)
    expect(effectArea(fx(r, 'fx1'))).toBe('whole')
  })

  it('bật tắt, đổi tên (cắt khoảng trắng, rỗng thì bỏ tên), Reset giữ id và tên nhưng về mặc định loại', () => {
    let r = addEffect(base(), 'rim')
    r = setEffectEnabled(r, 'fx1', false)
    expect(fx(r, 'fx1').enabled).toBe(false)
    r = renameEffect(r, 'fx1', '  Viền mới  ')
    expect(fx(r, 'fx1').name).toBe('Viền mới')
    r = renameEffect(r, 'fx1', '   ')
    expect('name' in fx(r, 'fx1')).toBe(false)
    r = renameEffect(r, 'fx1', 'Giữ')
    r = resetEffect(r, 'fx1')
    // rim luôn áp lên Người (GĐ1d12): Reset giữ mặt nạ subject, feather mặc định 20
    expect(fx(r, 'fx1')).toEqual({ id: 'fx1', name: 'Giữ', enabled: false, type: 'rim', opacity: 100, intensity: 50, blend: 'add', color: { hue: 35, sat: 50, value: 100 }, shape: {}, mask: { type: 'subject', invert: false, feather: 20, expand: 0 } })
  })
})

describe('mặc định đọc được và mặt nạ AI', () => {
  it('effectNumber trả mặc định theo loại khi trường vắng', () => {
    const e = fx(addEffect(base(), 'spotlight'), 'fx1')
    expect(effectNumber(e, 'shape.x')).toBe(50)
    expect(effectNumber({ type: 'radial' }, 'shape.x')).toBe(50)
    expect(effectNumber(e, 'shape.size')).toBe(0) // radial không có size
    const flare = fx(addEffect(base(), 'flare'), 'fx1')
    expect(effectNumber(flare, 'shape.x')).toBe(80)
    expect(effectNumber(flare, 'shape.reach')).toBe(0)
    expect(effectNumber({ type: 'fade' }, 'opacity')).toBe(100)
  })

  it('rim và halo cần người; vùng AI cần người; uniform và vùng không có thì không', () => {
    expect(effectNeedsPerson(fx(addEffect(base(), 'rim'), 'fx1'))).toBe(true)
    expect(effectNeedsPerson(fx(addEffect(base(), 'halo'), 'fx1'))).toBe(true)
    expect(effectNeedsPerson(fx(addEffect(base(), 'sunlight'), 'fx1'))).toBe(false)
    expect(effectNeedsPerson(fx(setEffectArea(addEffect(base(), 'fade'), 'fx1', 'clothes'), 'fx1'))).toBe(true)
  })

  it('effectsNeedPerson chỉ tính hiệu ứng đang hoạt động (tắt hoặc intensity 0 thì không cần)', () => {
    const rim = addEffect(base(), 'rim')
    expect(effectsNeedPerson(rim)).toBe(true)
    expect(effectsNeedPerson(setEffectEnabled(rim, 'fx1', false))).toBe(false)
    expect(effectsNeedPerson(setEffectField(rim, 'fx1', 'intensity', 0))).toBe(false)
    // grain: intensity 0 thì chỉ còn `amount` để nó hoạt động
    const grain = addEffect(base(), 'grain')
    const quiet = setEffectField(grain, 'fx1', 'intensity', 0)
    expect(effectIsActive(fx(quiet, 'fx1'))).toBe(true)
    expect(effectIsActive(fx(setEffectField(quiet, 'fx1', 'shape.amount', 0), 'fx1'))).toBe(false)
  })
})

describe('chấm có thay đổi và các trường theo loại', () => {
  it('groupModified("effects") bật khi có hiệu ứng', () => {
    expect(groupModified(base(), 'effects')).toBe(false)
    expect(groupModified(addEffect(base(), 'sunlight'), 'effects')).toBe(true)
  })

  it('EFFECT_SHAPE_FIELDS: angle 0…360, các trường khác 0…100; uniform chỉ có follow (GĐ1d12)', () => {
    expect(EFFECT_SHAPE_FIELDS.uniform.map((f) => f.key)).toEqual(['follow'])
    for (const list of Object.values(EFFECT_SHAPE_FIELDS)) {
      for (const f of list) {
        // GĐ1d14: cột và hàng là số đếm 1…8; góc 0…360; còn lại 0…100
        const count = f.key === 'columns' || f.key === 'rows'
        expect(f.min).toBe(count ? 1 : 0)
        expect(f.max).toBe(f.key === 'angle' ? 360 : count ? 8 : 100)
      }
    }
    expect(EFFECT_SHAPE_FIELDS.radial.map((f) => f.key)).toEqual(['x', 'y', 'radius', 'softness', 'follow'])
  })
})
