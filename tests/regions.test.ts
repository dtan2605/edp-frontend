import { describe, expect, it } from 'vitest'
import type { Masks } from '../src/editor/f16'
import type { Recipe } from '../src/editor/recipeEdit'
import {
  addArea,
  addStroke,
  areaId,
  areaScope,
  areasOf,
  canCreateLayer,
  clearStrokes,
  extraRegionLayers,
  findRegionLayer,
  getInvert,
  getMaskValue,
  getRegionValue,
  getStrokes,
  hasMaskEdits,
  isArea,
  MAX_LAYERS,
  MAX_POINTS_PER_RECIPE,
  MAX_POINTS_PER_STROKE,
  MAX_STROKES_PER_LAYER,
  needsAiMasks,
  newAreaId,
  NO_PERSON_LIMIT,
  normalizeStroke,
  personFraction,
  pointToPt,
  ptDistance,
  regionModified,
  regionOff,
  regionPlane,
  removeRegionLayer,
  renameArea,
  setInvert,
  setMaskValue,
  setRegionEnabled,
  setRegionValue,
  sizeToRadius,
  strokeLimit,
  STROKE_RADIUS_MAX,
  STROKE_RADIUS_MIN,
  totalPoints,
  type Stroke,
} from '../src/editor/regions'

// Hàm thuần của chỉnh theo vùng (spec GĐ1d6c3a mục 4).
const auto = (): Recipe => ({
  version: 1,
  base: { exposure: 0.5 },
  layers: [
    { id: 'auto-skin', name: 'Skin (auto)', enabled: true, opacity: 80, mask: { type: 'skin', feather: 0, expand: 0, invert: false }, adjust: { exposure: 0.6, temp: -10, contrast: 3 } },
    { id: 'auto-background', enabled: true, mask: { type: 'background' }, adjust: { exposure: -0.3 } },
  ],
})
const plain = (): Recipe => ({ version: 1, base: { exposure: 0.5 } })
const auto0 = auto

describe('tìm lớp của vùng', () => {
  it('lớp đầu tiên có mask.type khớp, kể cả lớp auto-*; lớp thiếu mask hay thiếu adjust thì bỏ qua hoặc đọc mặc định', () => {
    expect(findRegionLayer(auto(), 'skin')?.id).toBe('auto-skin')
    expect(findRegionLayer(auto(), 'background')?.id).toBe('auto-background')
    expect(findRegionLayer(auto(), 'subject')).toBeNull()
    expect(findRegionLayer(plain(), 'skin')).toBeNull()
    expect(findRegionLayer({ layers: [{ id: 'x', enabled: true }, 5, null] }, 'skin')).toBeNull()
    expect(findRegionLayer({ layers: 'bad' }, 'skin')).toBeNull()
  })

  it('đọc giá trị: lớp có sẵn đúng giá trị đã lưu, chưa có lớp thì mặc định (exposure 0, temp 0, opacity 100)', () => {
    expect(getRegionValue(auto(), 'skin', 'exposure')).toBe(0.6)
    expect(getRegionValue(auto(), 'skin', 'temp')).toBe(-10)
    expect(getRegionValue(auto(), 'skin', 'opacity')).toBe(80)
    expect(getRegionValue(auto(), 'background', 'temp')).toBe(0)
    expect(getRegionValue(auto(), 'background', 'opacity')).toBe(100)
    expect(getRegionValue(plain(), 'skin', 'exposure')).toBe(0)
    expect(getRegionValue(plain(), 'subject', 'opacity')).toBe(100)
  })

  it('đếm lớp khác cùng loại', () => {
    const r: Recipe = { layers: [{ id: 'a', mask: { type: 'skin' } }, { id: 'b', mask: { type: 'skin' } }, { id: 'c', mask: { type: 'skin' } }, { id: 'd', mask: { type: 'background' } }] }
    expect(extraRegionLayers(r, 'skin')).toBe(2)
    expect(extraRegionLayers(r, 'background')).toBe(0)
    expect(extraRegionLayers(r, 'subject')).toBe(0)
  })
})

describe('đặt giá trị của vùng', () => {
  it('chưa có lớp: tạo lớp đúng schema ở lần chỉnh đầu; không đổi Recipe gốc', () => {
    const r = plain()
    const out = setRegionValue(r, 'skin', 'exposure', 0.4)
    expect(out.layers).toEqual([{ id: 'region-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: { exposure: 0.4 } }])
    expect(r).toEqual(plain())
    expect(out.base).toEqual({ exposure: 0.5 })
    expect(setRegionValue(plain(), 'subject', 'temp', 25).layers).toEqual([{ id: 'region-subject', enabled: true, opacity: 100, mask: { type: 'subject' }, adjust: { temp: 25 } }])
    expect(setRegionValue(plain(), 'background', 'opacity', 40).layers).toEqual([{ id: 'region-background', enabled: true, opacity: 40, mask: { type: 'background' }, adjust: {} }])
  })

  it('giá trị bằng mặc định mà chưa có lớp thì không tạo lớp', () => {
    const r = plain()
    expect(setRegionValue(r, 'skin', 'exposure', 0)).toBe(r)
    expect(setRegionValue(r, 'skin', 'temp', 0)).toBe(r)
    expect(setRegionValue(r, 'skin', 'opacity', 100)).toBe(r)
  })

  it('kẹp về khoảng của schema và làm tròn theo bước', () => {
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'exposure', 9), 'skin', 'exposure')).toBe(5)
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'exposure', -9), 'skin', 'exposure')).toBe(-5)
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'temp', -500), 'skin', 'temp')).toBe(-100)
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'opacity', 150), 'skin', 'opacity')).toBe(100)
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'opacity', -5), 'skin', 'opacity')).toBe(0)
    expect(getRegionValue(setRegionValue(plain(), 'skin', 'exposure', 0.30000000000000004), 'skin', 'exposure')).toBe(0.3)
  })

  it('lớp có sẵn: chỉ đổi trường được chọn, giữ trường khác (adjust.contrast, lớp khác); không đổi bản gốc', () => {
    const r = auto()
    const out = setRegionValue(r, 'skin', 'exposure', 1.2)
    const skin = findRegionLayer(out, 'skin')!
    expect(skin.adjust).toEqual({ exposure: 1.2, temp: -10, contrast: 3 })
    expect(skin.opacity).toBe(80)
    expect(skin.name).toBe('Skin (auto)')
    expect(findRegionLayer(out, 'background')).toEqual(findRegionLayer(auto(), 'background'))
    expect(r).toEqual(auto())
  })

  it('chỉnh lớp đang tắt thì tự bật lại (chỉnh không bao giờ để ảnh đứng yên)', () => {
    const off = setRegionEnabled(auto(), 'skin', false)
    expect(findRegionLayer(off, 'skin')!.enabled).toBe(false)
    expect(findRegionLayer(setRegionValue(off, 'skin', 'temp', 5), 'skin')!.enabled).toBe(true)
    expect(findRegionLayer(setRegionValue(off, 'skin', 'opacity', 90), 'skin')!.enabled).toBe(true)
  })

  it('id lớp mới không trùng id đã có', () => {
    const r: Recipe = { layers: [{ id: 'region-skin', mask: { type: 'background' }, adjust: {} }] }
    const out = setRegionValue(r, 'skin', 'exposure', 1)
    expect((out.layers as Array<{ id: string }>).map((l) => l.id)).toEqual(['region-skin', 'region-skin-2'])
  })

  it('đủ 16 lớp thì không tạo lớp mới nhưng vẫn sửa lớp đã có', () => {
    const full: Recipe = { layers: Array.from({ length: MAX_LAYERS }, (_, i) => ({ id: `l${i}`, mask: { type: 'background' }, adjust: {} })) }
    expect(canCreateLayer(full)).toBe(false)
    expect(setRegionValue(full, 'skin', 'exposure', 1)).toBe(full)
    expect(canCreateLayer(plain())).toBe(true)
    const edited = setRegionValue(full, 'background', 'exposure', 1)
    expect((edited.layers as unknown[]).length).toBe(MAX_LAYERS)
  })
})

describe('bật tắt và xóa lớp', () => {
  it('bật tắt: chỉ đổi enabled; chưa có lớp thì không làm gì', () => {
    const r = auto()
    const off = setRegionEnabled(r, 'skin', false)
    expect(findRegionLayer(off, 'skin')!.enabled).toBe(false)
    expect(getRegionValue(off, 'skin', 'exposure')).toBe(0.6)
    expect(findRegionLayer(setRegionEnabled(off, 'skin', true), 'skin')!.enabled).toBe(true)
    const p = plain()
    expect(setRegionEnabled(p, 'skin', true)).toBe(p)
    expect(r).toEqual(auto())
  })

  it('xóa lớp đầu tiên của vùng; hết lớp thì bỏ cả trường layers', () => {
    const out = removeRegionLayer(auto(), 'skin')
    expect((out.layers as Array<{ id: string }>).map((l) => l.id)).toEqual(['auto-background'])
    const none = removeRegionLayer(out, 'background')
    expect('layers' in none).toBe(false)
    expect(none.base).toEqual({ exposure: 0.5 })
    const p = plain()
    expect(removeRegionLayer(p, 'skin')).toBe(p)
    const twin: Recipe = { layers: [{ id: 'a', mask: { type: 'skin' } }, { id: 'b', mask: { type: 'skin' } }] }
    expect((removeRegionLayer(twin, 'skin').layers as Array<{ id: string }>).map((l) => l.id)).toEqual(['b'])
  })
})

describe('chấm có chỉnh và trạng thái không tác dụng', () => {
  it('có chỉnh khi lớp bật và exposure hoặc temp khác 0; opacity và các thanh khác không tính', () => {
    expect(regionModified(auto(), 'skin')).toBe(true)
    expect(regionModified(auto(), 'background')).toBe(true)
    expect(regionModified(auto(), 'subject')).toBe(false)
    expect(regionModified(plain(), 'skin')).toBe(false)
    expect(regionModified(setRegionEnabled(auto(), 'skin', false), 'skin')).toBe(false)
    const zero = setRegionValue(setRegionValue(auto(), 'skin', 'exposure', 0), 'skin', 'temp', 0)
    expect(regionModified(zero, 'skin')).toBe(false)
    expect(regionModified({ layers: [{ id: 'x', mask: { type: 'skin' }, adjust: { contrast: 9 } }] }, 'skin')).toBe(false)
  })

  it('lớp tắt hoặc opacity 0 là không có tác dụng', () => {
    expect(regionOff(auto(), 'skin')).toBeNull()
    expect(regionOff(plain(), 'skin')).toBeNull()
    expect(regionOff(setRegionEnabled(auto(), 'skin', false), 'skin')).toBe('disabled')
    expect(regionOff(setRegionValue(auto(), 'skin', 'opacity', 0), 'skin')).toBe('opacity0')
  })
})

// ---------- GĐ1d6c3b: vùng tự vẽ, nét cọ, Feather, Expand, Invert ----------

const stroke = (over: Partial<Stroke> = {}): Stroke => ({ mode: 'add', radius: 300, hardness: 50, pts: [100, 200, 300, 400], ...over })

describe('vùng tự vẽ', () => {
  it('thêm vùng: id area-1, area-2 không trùng, lớp brush rỗng đúng schema, đủ 16 lớp thì không thêm', () => {
    const a = addArea(plain())!
    expect(a.id).toBe('area-1')
    expect(a.recipe.layers).toEqual([{ id: 'area-1', enabled: true, opacity: 100, mask: { type: 'brush' }, adjust: {} }])
    const b = addArea(a.recipe)!
    expect(b.id).toBe('area-2')
    // id đã dùng bởi lớp khác loại vẫn tránh
    const odd: Recipe = { layers: [{ id: 'area-1', mask: { type: 'skin' }, adjust: {} }] }
    expect(newAreaId(odd)).toBe('area-2')
    const full: Recipe = { layers: Array.from({ length: MAX_LAYERS }, (_, i) => ({ id: `l${i}`, mask: { type: 'background' }, adjust: {} })) }
    expect(addArea(full)).toBeNull()
    expect(plain().layers).toBeUndefined()
  })

  it('đích vùng tự vẽ tìm theo id và loại brush; chỉnh Exposure, Warmth, Opacity, bật tắt, xóa như vùng AI', () => {
    let r = addArea(plain())!.recipe
    const t = areaScope('area-1')
    expect(findRegionLayer(r, t)?.id).toBe('area-1')
    expect(findRegionLayer(r, areaScope('area-2'))).toBeNull()
    // lớp cùng id nhưng không phải brush không tính
    expect(findRegionLayer({ layers: [{ id: 'area-1', mask: { type: 'skin' } }] }, t)).toBeNull()
    r = setRegionValue(r, t, 'exposure', 0.8)
    r = setRegionValue(r, t, 'temp', -20)
    expect(getRegionValue(r, t, 'exposure')).toBe(0.8)
    expect(getRegionValue(r, t, 'temp')).toBe(-20)
    expect(regionModified(r, t)).toBe(true)
    expect(setRegionValue(plain(), t, 'exposure', 0.8)).toEqual(plain())
    expect(findRegionLayer(setRegionEnabled(r, t, false), t)!.enabled).toBe(false)
    expect(regionOff(setRegionEnabled(r, t, false), t)).toBe('disabled')
    const removed = removeRegionLayer(r, t)
    expect('layers' in removed).toBe(false)
    expect(extraRegionLayers(r, t)).toBe(0)
  })

  it('danh sách vùng theo thứ tự mảng kèm tên; đổi tên cắt khoảng trắng, rỗng thì bỏ tên', () => {
    let r = addArea(plain())!.recipe
    r = addArea(r)!.recipe
    expect(areasOf(r)).toEqual([{ id: 'area-1', name: '', object: false }, { id: 'area-2', name: '', object: false }])
    r = renameArea(r, 'area-2', '  Áo sơ mi  ')
    expect(areasOf(r)[1].name).toBe('Áo sơ mi')
    r = renameArea(r, 'area-2', '   ')
    expect(areasOf(r)[1].name).toBe('')
    expect('name' in (findRegionLayer(r, areaScope('area-2')) as object)).toBe(false)
    const same = plain()
    expect(renameArea(same, 'khong-co', 'x')).toBe(same)
    expect(areasOf({ layers: [{ id: 's', mask: { type: 'skin' } }, 5, null] })).toEqual([])
    expect(isArea('area:x')).toBe(true)
    expect(isArea('skin')).toBe(false)
    expect(areaId(areaScope('abc'))).toBe('abc')
  })

  it('object mask của SAM 3 (CR-012) hiện như một vùng chỉnh được, không phải vùng AI cố định', () => {
    const r: Recipe = { ...plain(), layers: [{ id: 'object-stone', name: 'Stone', enabled: true, opacity: 100, mask: { type: 'object', semantic: 'stone', ref: 'object:stone' }, adjust: {} }] }
    expect(areasOf(r)).toEqual([{ id: 'object-stone', name: 'Stone', object: true }])
    const t = areaScope('object-stone')
    expect(findRegionLayer(r, t)?.id).toBe('object-stone')
    const adjusted = setRegionValue(r, t, 'exposure', 0.5)
    expect(getRegionValue(adjusted, t, 'exposure')).toBe(0.5)
    expect(regionModified(adjusted, t)).toBe(true)
    expect(removeRegionLayer(adjusted, t).layers).toBeUndefined()
  })
})

describe('Feather, Expand, Invert', () => {
  it('đặt Feather và Expand: kẹp, làm tròn, tạo lớp vùng AI ở lần chỉnh đầu, không tạo khi bằng mặc định, tự bật lớp tắt', () => {
    const r = setMaskValue(plain(), 'skin', 'feather', 35)
    expect(r.layers).toEqual([{ id: 'region-skin', enabled: true, opacity: 100, mask: { type: 'skin', feather: 35 }, adjust: {} }])
    expect(getMaskValue(r, 'skin', 'feather')).toBe(35)
    expect(getMaskValue(r, 'skin', 'expand')).toBe(0)
    expect(setMaskValue(plain(), 'skin', 'expand', 0)).toEqual(plain())
    expect(getMaskValue(setMaskValue(plain(), 'skin', 'feather', 500), 'skin', 'feather')).toBe(100)
    expect(getMaskValue(setMaskValue(plain(), 'skin', 'expand', -500), 'skin', 'expand')).toBe(-50)
    const off = setRegionEnabled(r, 'skin', false)
    expect(findRegionLayer(setMaskValue(off, 'skin', 'expand', 10), 'skin')!.enabled).toBe(true)
    // lớp có sẵn giữ trường khác và không đổi bản gốc
    const before = auto0()
    const edited = setMaskValue(before, 'skin', 'expand', 12)
    expect(findRegionLayer(edited, 'skin')!.adjust).toEqual({ exposure: 0.6, temp: -10, contrast: 3 })
    expect(before).toEqual(auto0())
  })

  it('Invert: bật tạo lớp khi cần, tắt khi chưa có lớp thì không làm gì', () => {
    expect(getInvert(plain(), 'skin')).toBe(false)
    const r = setInvert(plain(), 'background', true)
    expect(getInvert(r, 'background')).toBe(true)
    expect(getInvert(setInvert(r, 'background', false), 'background')).toBe(false)
    const p = plain()
    expect(setInvert(p, 'skin', false)).toBe(p)
  })

  it('hasMaskEdits: vùng tự vẽ, nét, Expand hoặc Feather khác 0; Invert một mình thì không (engine đảo)', () => {
    expect(hasMaskEdits({ mask: { type: 'brush' } })).toBe(true)
    expect(hasMaskEdits({ mask: { type: 'skin', strokes: [stroke()] } })).toBe(true)
    expect(hasMaskEdits({ mask: { type: 'skin', expand: 1 } })).toBe(true)
    expect(hasMaskEdits({ mask: { type: 'skin', feather: 1 } })).toBe(true)
    expect(hasMaskEdits({ mask: { type: 'skin', invert: true } })).toBe(false)
    expect(hasMaskEdits({ mask: { type: 'skin' } })).toBe(false)
    expect(hasMaskEdits({ id: 'x' })).toBe(false)
    expect(hasMaskEdits(null)).toBe(false)
  })
})

describe('nét cọ', () => {
  it('thêm nét: tạo lớp vùng AI khi cần, thêm vào vùng tự vẽ, giữ thứ tự; không đổi Recipe gốc', () => {
    const r0 = plain()
    const r1 = addStroke(r0, 'skin', stroke())
    expect(r1.layers).toEqual([{ id: 'region-skin', enabled: true, opacity: 100, mask: { type: 'skin', strokes: [stroke()] }, adjust: {} }])
    expect(r0).toEqual(plain())
    const r2 = addStroke(r1, 'skin', stroke({ mode: 'erase', pts: [5, 6] }))
    expect(getStrokes(r2, 'skin').map((s) => s.mode)).toEqual(['add', 'erase'])
    const area = addArea(plain())!
    const r3 = addStroke(area.recipe, areaScope(area.id), stroke())
    expect(getStrokes(r3, areaScope(area.id))).toEqual([stroke()])
    // vùng tự vẽ không tồn tại thì không tạo
    const p = plain()
    expect(addStroke(p, areaScope('khong-co'), stroke())).toBe(p)
  })

  it('chuẩn hóa nét: kẹp bán kính, độ cứng và điểm về khoảng; điểm lẻ cuối bị bỏ; nét dưới 1 điểm bị từ chối', () => {
    const n = normalizeStroke({ mode: 'add', radius: 3, hardness: 150, pts: [-5, 10001, 5.6, 7.4, 9] })
    expect(n).toEqual({ mode: 'add', radius: STROKE_RADIUS_MIN, hardness: 100, pts: [0, 10000, 6, 7] })
    expect(normalizeStroke(stroke({ radius: 9999 })).radius).toBe(STROKE_RADIUS_MAX)
    expect(normalizeStroke(stroke({ pts: new Array(5000).fill(5) })).pts.length).toBe(2 * MAX_POINTS_PER_STROKE)
    const p = plain()
    expect(addStroke(p, 'skin', stroke({ pts: [5] }))).toBe(p)
    expect(addStroke(p, 'skin', stroke({ pts: [] }))).toBe(p)
  })

  it('giới hạn: 200 nét mỗi lớp và 20000 điểm cả Recipe; đủ thì trả Recipe gốc và báo đủ', () => {
    let r = addArea(plain())!.recipe
    const t = areaScope('area-1')
    for (let i = 0; i < MAX_STROKES_PER_LAYER; i++) r = addStroke(r, t, stroke({ pts: [1, 2] }))
    expect(getStrokes(r, t)).toHaveLength(MAX_STROKES_PER_LAYER)
    expect(strokeLimit(r, t).full).toBe(true)
    expect(addStroke(r, t, stroke())).toBe(r)
    // 20 nét × 1000 điểm = đúng 20000 điểm: đạt; thêm điểm nữa thì từ chối
    let big = addArea(plain())!.recipe
    for (let i = 0; i < 20; i++) big = addStroke(big, t, stroke({ pts: new Array(2 * MAX_POINTS_PER_STROKE).fill(5) }))
    expect(totalPoints(big)).toBe(MAX_POINTS_PER_RECIPE)
    expect(strokeLimit(big, t).full).toBe(true)
    expect(addStroke(big, t, stroke({ pts: [1, 2] }))).toBe(big)
    expect(strokeLimit(plain(), 'skin')).toEqual({ strokes: 0, points: 0, full: false })
  })

  it('xóa nét: bỏ trường strokes; không có nét thì không đổi', () => {
    const r = addStroke(addStroke(plain(), 'skin', stroke()), 'skin', stroke())
    const c = clearStrokes(r, 'skin')
    expect(getStrokes(c, 'skin')).toEqual([])
    expect('strokes' in (findRegionLayer(c, 'skin')!.mask as object)).toBe(false)
    expect(findRegionLayer(c, 'skin')).not.toBeNull()
    expect(clearStrokes(c, 'skin')).toBe(c)
    expect(clearStrokes(plain(), 'skin').layers).toBeUndefined()
  })

  it('needsAiMasks: chỉ lớp BẬT loại da, nền, người; vùng tự vẽ và lớp tắt thì không', () => {
    expect(needsAiMasks(plain())).toBe(false)
    expect(needsAiMasks(addArea(plain())!.recipe)).toBe(false)
    expect(needsAiMasks(auto0())).toBe(true)
    const both = setRegionEnabled(setRegionEnabled(auto0(), 'skin', false), 'background', false)
    expect(needsAiMasks(both)).toBe(false)
    expect(needsAiMasks(setRegionEnabled(auto0(), 'skin', false))).toBe(true)
    expect(needsAiMasks({ layers: [{ id: 'a', mask: { type: 'brush' } }, { id: 'b', mask: { type: 'subject' } }] })).toBe(true)
    expect(needsAiMasks({ layers: [{ id: 'x', enabled: true }] })).toBe(false)
  })
})

describe('tọa độ con trỏ', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 }
  it('chuyển điểm màn hình sang phần mười nghìn của ảnh theo hộp đã phóng thu; kẹp vào [0, 10000]', () => {
    expect(pointToPt(100, 50, rect)).toEqual([0, 0])
    expect(pointToPt(300, 150, rect)).toEqual([5000, 5000])
    expect(pointToPt(500, 250, rect)).toEqual([10000, 10000])
    expect(pointToPt(0, 0, rect)).toEqual([0, 0])
    expect(pointToPt(9999, 9999, rect)).toEqual([10000, 10000])
    expect(pointToPt(101, 51, rect)).toEqual([25, 50])
    expect(pointToPt(1, 1, { left: 0, top: 0, width: 0, height: 0 })).toEqual([0, 0])
  })

  it('bán kính từ cỡ cọ (% cạnh dài) và khoảng cách điểm theo cỡ ảnh hiển thị', () => {
    expect(sizeToRadius(3)).toBe(300)
    expect(sizeToRadius(0.05)).toBe(STROKE_RADIUS_MIN)
    expect(sizeToRadius(0.01)).toBe(STROKE_RADIUS_MIN)
    expect(sizeToRadius(25)).toBe(STROKE_RADIUS_MAX)
    expect(sizeToRadius(99)).toBe(STROKE_RADIUS_MAX)
    expect(ptDistance([0, 0], [10000, 0], 800, 600)).toBe(800)
    expect(ptDistance([0, 0], [0, 10000], 800, 600)).toBe(600)
    expect(ptDistance([0, 0], [10000, 10000], 300, 400)).toBe(500)
  })
})

describe('mặt nạ', () => {
  const masks = (person: number[], skin: number[] = person.map(() => 0)): Masks => ({ width: person.length, height: 1, skin: Float32Array.from(skin), person: Float32Array.from(person), clothes: new Float32Array(person.length) })

  it('tỷ lệ người = số ô person ≥ 0,5 trên tổng số ô', () => {
    expect(personFraction(masks([1, 0.5, 0.49, 0]))).toBe(0.5)
    expect(personFraction(masks([0, 0, 0, 0]))).toBe(0)
    expect(personFraction({ width: 0, height: 0, skin: new Float32Array(), person: new Float32Array(), clothes: new Float32Array() })).toBe(0)
    expect(NO_PERSON_LIMIT).toBe(0.05)
  })

  it('mặt phẳng vẽ lớp phủ: Da = skin, Người = person, Nền = 1 − person', () => {
    const m = masks([1, 0.25, 0, 0.5], [0.5, 0, 0, 0.75])
    expect(Array.from(regionPlane(m, 'skin'))).toEqual([0.5, 0, 0, 0.75])
    expect(Array.from(regionPlane(m, 'subject'))).toEqual([1, 0.25, 0, 0.5])
    expect(Array.from(regionPlane(m, 'background'))).toEqual([0, 0.75, 1, 0.5])
  })
})
