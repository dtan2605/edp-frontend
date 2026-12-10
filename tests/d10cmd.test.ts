import { describe, expect, it } from 'vitest'
import { EFFECT_PRESETS, type EffectScope } from '../src/editor/effectsEdit'
import { applyEffectProposal } from '../src/editor/commands/effectApply'
import { interpret, splitClauses, type Ctx, type EffectProposal, type EffectRef } from '../src/editor/commands/interpret'
import type { Recipe } from '../src/editor/recipeEdit'

// GĐ1d10 Task 6: lệnh câu chữ cho hiệu ứng (spec mục 6). Đề xuất khi diễn giải; chỉ áp khi Apply.

const ctxWith = (effects: EffectRef[] = []): Ctx => ({
  value: () => 0,
  spec: () => ({ min: -100, max: 100, step: 1, def: 0, digits: 0 }),
  effects,
})
const fx = (text: string, effects: EffectRef[] = []): EffectProposal[] => interpret(text, ctxWith(effects)).effects
const one = (text: string, effects: EffectRef[] = []): EffectProposal => {
  const list = fx(text, effects)
  expect(list, `một đề xuất cho "${text}"`).toHaveLength(1)
  return list[0]
}
const val = (p: EffectProposal, path: string) => p.changes.find((c) => c.path === path)?.value
const ref = (id: string, name: string, type: string, intensity: number, area: EffectScope = 'whole'): EffectRef => ({ id, name, type, area, intensity })
const plain = (): Recipe => ({ version: 1, base: { exposure: 0 } })
/** Nhóm Sunlight có sẵn (GĐ1d13: ba hiệu ứng, tên bắt đầu bằng "Sunlight "). */
const sunRefs: EffectRef[] = [ref('s1', 'Sunlight light', 'radial', 100), ref('s2', 'Sunlight shade', 'radial', 35), ref('s3', 'Sunlight glow', 'glow', 30)]

describe('hiệu ứng tiếng Việt', () => {
  it('"thêm hào quang ấm từ bên phải": halo, màu ấm, góc 90, cường độ mẫu 30', () => {
    const p = one('thêm hào quang ấm từ bên phải')
    expect(p).toMatchObject({ op: 'add', presetId: 'halo', needsPerson: true, full: false, noop: false })
    expect(val(p, 'color.hue')).toBe(35)
    expect(val(p, 'color.sat')).toBe(55)
    expect(val(p, 'shape.angle')).toBe(90)
    expect(val(p, 'intensity')).toBe(30)
  })
  it('không dấu: "them hao quang am tu ben phai" cho cùng kết quả', () => {
    expect(one('them hao quang am tu ben phai')).toEqual(one('thêm hào quang ấm từ bên phải'))
  })
  it('"bỏ ánh nắng" khi có Sunlight: đề xuất bỏ; khi chưa có: không hiểu', () => {
    // GĐ1d13: Sunlight là nhóm (tên bắt đầu bằng "Sunlight "), bỏ cả nhóm
    expect(one('bỏ ánh nắng', sunRefs)).toMatchObject({ op: 'remove', presetId: 'sunlight', look: { id: 'sunlight' } })
    const r = interpret('bỏ ánh nắng', ctxWith())
    expect(r.effects).toEqual([])
    expect(r.unrecognized).toEqual(['bỏ ánh nắng'])
  })
  it('"ngược sáng": thêm Rim light, cần người', () => {
    expect(one('ngược sáng')).toMatchObject({ op: 'add', presetId: 'backlight', needsPerson: true })
  })
  it('"tối góc nhẹ": thêm Vignette với nửa cường độ (50 thành 25), đúng mục nhẹ', () => {
    const p = one('tối góc nhẹ')
    expect(p).toMatchObject({ op: 'add', presetId: 'vignette', needsPerson: false })
    expect(val(p, 'intensity')).toBe(25)
    expect(p.details).toContainEqual({ k: 'small' })
  })
  it('"thêm hạt phim": Grain mặc định', () => {
    expect(one('thêm hạt phim')).toMatchObject({ op: 'add', presetId: 'grain', needsPerson: false })
  })
  it('"đèn rọi lên mặt" và "den roi len mat": Spotlight (không tách ở "rồi")', () => {
    expect(one('đèn rọi lên mặt')).toMatchObject({ op: 'add', presetId: 'spotlight' })
    expect(one('den roi len mat')).toMatchObject({ op: 'add', presetId: 'spotlight' })
    expect(splitClauses('đèn rọi lên mặt')).toEqual(['đèn rọi lên mặt'])
  })
  it('"thêm rò sáng màu hồng": Light leak, màu hồng 330/45', () => {
    const p = one('thêm rò sáng màu hồng')
    expect(p).toMatchObject({ op: 'add', presetId: 'leak' })
    expect(val(p, 'color.hue')).toBe(330)
    expect(val(p, 'color.sat')).toBe(45)
  })
  it('"thêm rim light và hạt phim": hai đề xuất', () => {
    const list = fx('thêm rim light và hạt phim')
    expect(list.map((p) => p.presetId)).toEqual(['rim', 'grain'])
    expect(list.map((p) => p.id)).toEqual(['fx:0', 'fx:1'])
  })
  it('"tắt hạt phim" có hạt phim: bỏ; "bớt ánh nắng" khi có nhóm Sunlight: giảm cả nhóm 20', () => {
    expect(one('tắt hạt phim', [ref('g', 'Grain', 'grain', 50)])).toMatchObject({ op: 'remove', targetId: 'g' })
    expect(one('bớt ánh nắng', sunRefs).look).toMatchObject({ id: 'sunlight', step: -20 })
  })
  it('"thêm hào quang trên da": halo luôn vùng Người (GĐ1d12), không đổi sang Da', () => {
    const p = one('thêm hào quang trên da')
    expect(p.area).toBe('subject')
    expect(p.details).toContainEqual({ k: 'area', area: 'subject' })
  })
  it('"thêm đèn rọi từ góc dưới bên trái": radial có x 15, y 85; không đặt góc', () => {
    const p = one('thêm đèn rọi từ góc dưới bên trái')
    expect(val(p, 'shape.x')).toBe(15)
    expect(val(p, 'shape.y')).toBe(85)
    expect(val(p, 'shape.angle')).toBeUndefined()
  })
  it('có hiệu ứng cùng mẫu: "thêm hào quang ấm" tăng cường độ 30 thành 50, không thêm trùng', () => {
    const p = one('thêm hào quang ấm', [ref('h', 'Halo', 'halo', 30)])
    expect(p).toMatchObject({ op: 'edit', targetId: 'h' })
    expect(val(p, 'intensity')).toBe(50)
  })
  it('"rim light mạnh hơn" khi chưa có rim: thêm rim với cường độ 80 + 20', () => {
    expect(val(one('rim light mạnh hơn'), 'intensity')).toBe(100)
  })
  it('"vignette mạnh hơn" đã ở 100: đề xuất không đổi được (noop)', () => {
    expect(one('vignette mạnh hơn', [ref('v', 'Vignette', 'radial', 100)])).toMatchObject({ op: 'edit', noop: true })
  })
  it('đủ 12 hiệu ứng: thêm mới bị đánh dấu full', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ref(`u${i}`, `U${i}`, 'uniform', 10))
    expect(one('thêm đèn rọi', twelve)).toMatchObject({ op: 'add', full: true })
  })
})

describe('hiệu ứng tiếng Anh', () => {
  it('"make the rim light stronger" khi có Rim light: tăng 20 (40 thành 60)', () => {
    const p = one('make the rim light stronger', [ref('r', 'Rim light', 'rim', 40)])
    expect(p).toMatchObject({ op: 'edit', targetId: 'r' })
    expect(val(p, 'intensity')).toBe(60)
  })
  it('"remove the vignette" khi có Vignette: bỏ', () => {
    expect(one('remove the vignette', [ref('v', 'Vignette', 'radial', 50)])).toMatchObject({ op: 'remove', targetId: 'v' })
  })
  it('"lens flare from top right": flare có x 85, y 15', () => {
    const p = one('lens flare from top right')
    expect(p).toMatchObject({ op: 'add', presetId: 'flare' })
    expect(val(p, 'shape.x')).toBe(85)
    expect(val(p, 'shape.y')).toBe(15)
  })
  it('"sunlight softer" chưa có: thêm nhóm Sunlight với cỡ 0,6 (yếu hơn)', () => {
    expect(one('sunlight softer').look).toMatchObject({ id: 'sunlight', scale: 0.6, step: 0 })
  })
  it('"add a flare" và "add a halo from the left"', () => {
    expect(one('add a flare')).toMatchObject({ op: 'add', presetId: 'flare' })
    const h = one('add a halo from the left')
    expect(val(h, 'shape.angle')).toBe(270)
  })
  it('"light leak from the left": Light leak, x 10', () => {
    expect(val(one('light leak from the left'), 'shape.x')).toBe(10)
  })
  it('"backlight" là Rim light; "make the halo warmer" đổi hue thành 35', () => {
    expect(one('backlight')).toMatchObject({ op: 'add', presetId: 'backlight' })
    const p = one('make the halo warmer', [ref('h', 'Halo', 'halo', 30)])
    expect(val(p, 'color.hue')).toBe(35)
  })
  it('"gradient blue": màu xanh dương 215/60 (blue)', () => {
    const p = one('gradient blue')
    expect(p).toMatchObject({ presetId: 'gradient' })
    expect(val(p, 'color.hue')).toBe(215)
    expect(val(p, 'color.sat')).toBe(60)
  })
  it('"subtle halo": nửa cường độ 15', () => {
    expect(val(one('subtle halo'), 'intensity')).toBe(15)
  })
  it('"matte look" và "film grain": Fade và Grain', () => {
    expect(one('add matte')).toMatchObject({ presetId: 'fade' })
    expect(one('add film grain')).toMatchObject({ presetId: 'grain' })
  })
  it('"put a spotlight on the background": vùng Nền', () => {
    const p = one('put a spotlight on the background')
    expect(p.area).toBe('background')
    expect(p.needsPerson).toBe(true)
  })
  it('"make the sunlight softer" khi có nhóm Sunlight: giảm cả nhóm 20', () => {
    expect(one('make the sunlight softer', sunRefs).look).toMatchObject({ id: 'sunlight', step: -20 })
  })
  it('"add a rim light and make the grain stronger": hai đề xuất', () => {
    const list = fx('add a rim light and make the grain stronger')
    expect(list.map((p) => p.presetId)).toEqual(['rim', 'grain'])
  })
})

describe('mệnh đề không phải hiệu ứng và câu lạ', () => {
  it('câu chỉnh thanh cũ không bị hiệu ứng nuốt', () => {
    const r = interpret('da đỏ quá', ctxWith())
    expect(r.effects).toEqual([])
    expect(r.proposals.map((p) => p.key).sort()).toEqual(['hsl-orange-sat', 'hsl-red-sat'])
    expect(interpret('make it softer', ctxWith()).effects).toEqual([])
    expect(interpret('ấm hơn', ctxWith()).effects).toEqual([])
  })
  it('câu lạ không tạo đề xuất hiệu ứng nào', () => {
    const r = interpret('xyz abc', ctxWith())
    expect(r.effects).toEqual([])
    expect(r.unrecognized).toEqual(['xyz abc'])
  })
  it('mọi mẫu dựng sẵn có một cụm nhận diện được (bảng từ khóa khớp mẫu)', () => {
    const sample: Record<string, string> = {
      rim: 'rim light', leak: 'light leak', flare: 'lens flare', gradient: 'gradient', fade: 'fade', grain: 'grain',
      soft: 'soft focus', bgblur: 'blur the background', rays: 'light rays', chroma: 'chromatic aberration', goldenhour: 'golden hour', bluehour: 'blue hour',
    }
    expect(EFFECT_PRESETS.length).toBe(20)
    // GĐ1d14: "light rays" gọi nhóm Light shafts, không còn mẫu rays đơn
    for (const { id } of EFFECT_PRESETS) expect(fx(`add ${sample[id] ?? id}`)[0]?.presetId).toBe(id === 'rays' ? 'shafts' : id)
  })
})

describe('áp đề xuất hiệu ứng (một thao tác, không đổi khi chưa Apply)', () => {
  it('thêm halo ấm từ bên phải vào Recipe: đúng loại, màu, góc, cường độ; Recipe gốc không đổi', () => {
    const r0 = plain()
    const r1 = applyEffectProposal(r0, one('thêm hào quang ấm từ bên phải'))
    const e = (r1.effects as Array<Record<string, any>>)[0]
    expect(e).toMatchObject({ id: 'fx1', type: 'halo', name: 'Halo', intensity: 30, color: { hue: 35, sat: 55 }, shape: { angle: 90 } })
    expect(r0).toEqual(plain())
  })
  it('bỏ hiệu ứng: xóa đúng mục, Recipe rỗng bỏ khóa effects', () => {
    const r0: Recipe = { version: 1, effects: [{ id: 'fx1', type: 'grain', name: 'Grain', intensity: 50 }] }
    const p = one('tắt hạt phim', [ref('fx1', 'Grain', 'grain', 50)])
    expect(applyEffectProposal(r0, p)).toEqual({ version: 1 })
  })
  it('đề xuất chỉnh có sẵn: đổi cường độ đúng mục, các mục khác giữ nguyên', () => {
    const r0: Recipe = { version: 1, effects: [{ id: 'fx1', type: 'rim', name: 'Rim light', intensity: 40, shape: { angle: 45 } }] }
    const p = one('make the rim light stronger', [ref('fx1', 'Rim light', 'rim', 40)])
    const r1 = applyEffectProposal(r0, p) as { effects: Array<{ intensity: number }> }
    expect(r1.effects[0].intensity).toBe(60)
  })
})
