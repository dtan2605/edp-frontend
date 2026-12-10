import { describe, expect, it } from 'vitest'
import { initialState, reducer, needsSave, canUndo, canRedo, HISTORY_LIMIT, type EditorState } from '../src/editor/editorState'
import { decodeMasks, decodeProxy, f16ToF32, halfToFloat } from '../src/editor/f16'
import { CONTROLS, HSL_BANDS, clampControl, controlSpec, detailPart, getControl, getWb, groupModified, hslBandModified, hslId, layerSummaries, resetControl, sameRecipe, setControl, setPath, setWb, type ControlId, type Recipe } from '../src/editor/recipeEdit'
import { withoutDetail } from '../src/editor/useRenderLoop'
import { chooseWb, displayWb, FALLBACK_WB, hasSolution, wbFromSlider, type WbEstimate } from '../src/editor/wb'

const recipe = (over: Recipe = {}): Recipe => ({
  version: 1,
  base: { exposure: 0.5, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } },
  tone: { contrast: 6, highlights: -25, shadows: 12, whites: 6, blacks: 0 },
  color: { vibrance: 8, saturation: -4, hsl: { red: { hue: 0, sat: 0, lum: 0 } } },
  detail: { clarity: 8 },
  layers: [{ id: 'auto-skin', name: 'Da', enabled: true }],
  ...over,
})

describe('recipeEdit', () => {
  it('đọc và ghi từng trường, giữ nguyên phần còn lại (HSL, chi tiết, lớp)', () => {
    const r = recipe()
    const r2 = setControl(r, 'contrast', 40)
    expect(getControl(r2, 'contrast')).toBe(40)
    expect(r2.detail).toBe(r.detail)
    expect(r2.layers).toBe(r.layers)
    expect((r2.color as { hsl: unknown }).hsl).toBe((r.color as { hsl: unknown }).hsl)
    expect(getControl(r, 'contrast')).toBe(6) // không sửa bản gốc
  })

  it('thiếu trường thì lấy mặc định và tạo đối tượng trung gian khi ghi', () => {
    expect(getControl({}, 'exposure')).toBe(0)
    expect(getControl({}, 'saturation')).toBe(0)
    expect(setPath({}, ['a', 'b', 'c'], 1)).toEqual({ a: { b: { c: 1 } } })
    expect(setControl({}, 'vibrance', 5)).toEqual({ color: { vibrance: 5 } })
  })

  it('kẹp về khoảng và làm tròn theo bước', () => {
    expect(clampControl(controlSpec('exposure'), 9)).toBe(5)
    expect(clampControl(controlSpec('exposure'), -9)).toBe(-5)
    expect(clampControl(controlSpec('exposure'), 0.30000000000000004)).toBe(0.3)
    expect(clampControl(controlSpec('contrast'), 120)).toBe(100)
    expect(clampControl(controlSpec('kelvin'), 100)).toBe(2000)
    expect(clampControl(controlSpec('kelvin'), 99999)).toBe(50000)
    expect(clampControl(controlSpec('tint'), -151)).toBe(-150)
    expect(clampControl(controlSpec('contrast'), NaN)).toBe(0)
    expect(getControl(setControl({}, 'exposure', 7), 'exposure')).toBe(5)
  })

  it('đủ 10 điều khiển Cơ bản, Tông, Màu, khoảng theo recipe-theme.md mục 3, đường dẫn đúng', () => {
    expect(CONTROLS.filter((c) => ['basic', 'tone', 'color'].includes(c.group)).map((c) => c.id).sort()).toEqual(['blacks', 'contrast', 'exposure', 'highlights', 'kelvin', 'saturation', 'shadows', 'tint', 'vibrance', 'whites'])
    const by = (id: string) => CONTROLS.find((c) => c.id === id)!
    expect([by('exposure').min, by('exposure').max]).toEqual([-5, 5])
    expect([by('kelvin').min, by('kelvin').max]).toEqual([2000, 50000])
    expect([by('tint').min, by('tint').max]).toEqual([-150, 150])
    for (const id of ['contrast', 'highlights', 'shadows', 'whites', 'blacks', 'vibrance', 'saturation']) expect([by(id).min, by(id).max]).toEqual([-100, 100])
    expect(by('exposure').path).toEqual(['base', 'exposure'])
    expect(by('blacks').path).toEqual(['tone', 'blacks'])
    expect(by('saturation').path).toEqual(['color', 'saturation'])
  })

  it('nhấp đúp về mặc định (0)', () => {
    expect(getControl(resetControl(recipe(), 'contrast'), 'contrast')).toBe(0)
    expect(getControl(resetControl(recipe(), 'exposure'), 'exposure')).toBe(0)
  })

  it('cân bằng trắng: chế độ, Kelvin, tint đã kẹp; mặc định as_shot', () => {
    expect(getWb({})).toEqual({ mode: 'as_shot', kelvin: 6500, tint: 0 })
    const r = setWb(recipe(), { mode: 'manual', kelvin: 99999, tint: -300 })
    expect(getWb(r)).toEqual({ mode: 'manual', kelvin: 50000, tint: -150 })
  })

  it('danh sách lớp và so sánh Recipe', () => {
    expect(layerSummaries(recipe())).toEqual([{ id: 'auto-skin', name: 'Da', enabled: true }])
    expect(layerSummaries({})).toEqual([])
    expect(layerSummaries({ layers: [{ id: 'x', enabled: false }] })).toEqual([{ id: 'x', name: 'x', enabled: false }])
    expect(sameRecipe(recipe(), recipe())).toBe(true)
    expect(sameRecipe(recipe(), setControl(recipe(), 'blacks', 1))).toBe(false)
  })
})

describe('editorState', () => {
  const r0 = recipe()
  const s0 = initialState(r0, 3)
  const run = (s: EditorState, ...actions: Parameters<typeof reducer>[1][]) => actions.reduce(reducer, s)

  it('sửa một lần: một bước hoàn tác, trạng thái dirty, xóa làm lại', () => {
    const s = run(s0, { type: 'edit', recipe: setControl(r0, 'contrast', 30) })
    expect(s.save).toBe('dirty')
    expect(s.past).toEqual([r0])
    expect(needsSave(s)).toBe(true)
    // sửa y hệt hiện tại không làm gì
    expect(reducer(s, { type: 'edit', recipe: s.recipe })).toBe(s)
    // sửa về đúng bản đã lưu: không còn gì cần lưu
    const back = run(s, { type: 'edit', recipe: r0 })
    expect(back.save).toBe('saved')
    expect(needsSave(back)).toBe(false)
  })

  it('kéo gộp nhiều thay đổi thành một bước hoàn tác khi thả; không cần lưu trong lúc kéo', () => {
    let s = s0
    for (const v of [10, 20, 30, 40]) s = reducer(s, { type: 'drag', recipe: setControl(r0, 'contrast', v) })
    expect(s.past).toEqual([])
    expect(s.gesture).toEqual(r0)
    expect(needsSave(s)).toBe(false)
    expect(canUndo(s)).toBe(false)
    s = reducer(s, { type: 'commit' })
    expect(s.past).toEqual([r0])
    expect(s.gesture).toBeNull()
    expect(getControl(s.recipe, 'contrast')).toBe(40)
    expect(needsSave(s)).toBe(true)
    expect(canUndo(s)).toBe(true)
  })

  it('kéo rồi trả về giá trị cũ: không thêm bước hoàn tác và hết thay đổi', () => {
    let s = reducer(s0, { type: 'drag', recipe: setControl(r0, 'contrast', 50) })
    s = reducer(s, { type: 'drag', recipe: r0 })
    s = reducer(s, { type: 'commit' })
    expect(s.past).toEqual([])
    expect(s.save).toBe('saved')
  })

  it('hoàn tác và làm lại; sửa mới xóa nhánh làm lại; giới hạn lịch sử', () => {
    const a = setControl(r0, 'contrast', 10)
    const b = setControl(r0, 'contrast', 20)
    let s = run(s0, { type: 'edit', recipe: a }, { type: 'edit', recipe: b })
    s = reducer(s, { type: 'undo' })
    expect(getControl(s.recipe, 'contrast')).toBe(10)
    expect(canRedo(s)).toBe(true)
    s = reducer(s, { type: 'redo' })
    expect(getControl(s.recipe, 'contrast')).toBe(20)
    s = run(s, { type: 'undo' }, { type: 'edit', recipe: setControl(r0, 'blacks', 5) })
    expect(s.future).toEqual([])
    expect(reducer(s0, { type: 'undo' })).toBe(s0)
    expect(reducer(s0, { type: 'redo' })).toBe(s0)
    let long = s0
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) long = reducer(long, { type: 'edit', recipe: setControl(r0, 'exposure', (i % 100) / 20 - 2.5 + (i > 100 ? 0.01 : 0)) })
    expect(long.past.length).toBeLessThanOrEqual(HISTORY_LIMIT)
  })

  it('lưu thành công: cập nhật revision; máy chủ kẹp thì lấy bản đã kẹp nếu không sửa thêm', () => {
    const edited = setControl(r0, 'contrast', 30)
    let s = run(s0, { type: 'edit', recipe: edited }, { type: 'saveStarted' })
    expect(s.save).toBe('saving')
    expect(needsSave(s)).toBe(false) // một yêu cầu một lúc
    const serverRecipe = setControl(r0, 'contrast', 29)
    s = reducer(s, { type: 'saveOk', revision: 4, recipe: serverRecipe, clamped: ['tone.contrast'] })
    expect(s.baseRevision).toBe(4)
    expect(s.save).toBe('saved')
    expect(getControl(s.recipe, 'contrast')).toBe(29)
    expect(s.clamped).toEqual(['tone.contrast'])
    expect(reducer(s, { type: 'dismissClamped' }).clamped).toEqual([])
  })

  it('sửa thêm trong lúc lưu: giữ bản của người dùng và lưu lần kế', () => {
    let s = run(s0, { type: 'edit', recipe: setControl(r0, 'contrast', 30) }, { type: 'saveStarted' })
    s = reducer(s, { type: 'edit', recipe: setControl(r0, 'contrast', 55) })
    expect(s.save).toBe('saving')
    s = reducer(s, { type: 'saveOk', revision: 4, recipe: setControl(r0, 'contrast', 30), clamped: [] })
    expect(getControl(s.recipe, 'contrast')).toBe(55)
    expect(s.save).toBe('dirty')
    expect(needsSave(s)).toBe(true)
    expect(s.baseRevision).toBe(4)
  })

  it('ngoại tuyến giữ trạng thái khi sửa tiếp, thử lại được; lỗi khác không tự lặp', () => {
    let s = run(s0, { type: 'edit', recipe: setControl(r0, 'contrast', 30) }, { type: 'saveStarted' }, { type: 'saveOffline' })
    expect(s.save).toBe('offline')
    expect(needsSave(s)).toBe(true)
    s = reducer(s, { type: 'edit', recipe: setControl(r0, 'contrast', 31) })
    expect(s.save).toBe('offline')
    expect(reducer(s, { type: 'retry' }).save).toBe('dirty')
    expect(reducer(s0, { type: 'retry' })).toBe(s0)
    const e = run(s0, { type: 'edit', recipe: setControl(r0, 'contrast', 30) }, { type: 'saveStarted' }, { type: 'saveError' })
    expect(e.save).toBe('error')
    expect(reducer(e, { type: 'edit', recipe: setControl(r0, 'contrast', 32) }).save).toBe('dirty')
  })

  it('xung đột: giữ bản của tôi lưu lại trên revision mới; lấy bản mới nhất bỏ thay đổi', () => {
    const mine = setControl(r0, 'contrast', 30)
    const theirs = setControl(r0, 'blacks', 9)
    const base = run(s0, { type: 'edit', recipe: mine }, { type: 'saveStarted' }, { type: 'conflict', current: { revision: 7, recipe: theirs } })
    expect(base.save).toBe('conflict')
    expect(needsSave(base)).toBe(false)
    const keep = reducer(base, { type: 'keepMine' })
    expect(keep.baseRevision).toBe(7)
    expect(keep.conflict).toBeNull()
    expect(keep.recipe).toEqual(mine)
    expect(keep.save).toBe('dirty')
    expect(needsSave(keep)).toBe(true)
    const latest = reducer(base, { type: 'useLatest' })
    expect(latest.recipe).toEqual(theirs)
    expect(latest.baseRevision).toBe(7)
    expect(latest.past).toEqual([])
    expect(latest.save).toBe('saved')
    expect(reducer(s0, { type: 'keepMine' })).toBe(s0)
  })

  it('khôi phục revision: Recipe mới, revision mới, vẫn hoàn tác được', () => {
    const s = run(s0, { type: 'edit', recipe: setControl(r0, 'contrast', 30) })
    const restored = reducer(s, { type: 'restored', revision: 9, recipe: r0 })
    expect(restored.baseRevision).toBe(9)
    expect(restored.save).toBe('saved')
    expect(restored.recipe).toEqual(r0)
    expect(canUndo(restored)).toBe(true)
  })
})

describe('wb', () => {
  const est = (over: Partial<WbEstimate> = {}): WbEstimate => ({ applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6039, raw_tint: -49, neutral_count: 7589, neutral_fraction: 0.1, ...over })

  it('Manual từ As shot bắt đầu từ nghiệm chưa kẹp; không có nghiệm thì 5500 K, tint 0', () => {
    const r = chooseWb(recipe(), 'manual', est())
    expect(r.ok && getWb(r.recipe)).toEqual({ mode: 'manual', kelvin: 6039, tint: -49 })
    const f = chooseWb(recipe(), 'manual', est({ reason: 'TooFewNeutrals' }))
    expect(f.ok && getWb(f.recipe)).toEqual({ mode: 'manual', ...FALLBACK_WB })
    const n = chooseWb(recipe(), 'manual', null)
    expect(n.ok && getWb(n.recipe)).toEqual({ mode: 'manual', ...FALLBACK_WB })
  })

  it('Manual từ Auto giữ giá trị hiện hành', () => {
    const auto = setWb(recipe(), { mode: 'auto', kelvin: 7000, tint: 5 })
    const r = chooseWb(auto, 'manual', est())
    expect(r.ok && getWb(r.recipe)).toEqual({ mode: 'manual', kelvin: 7000, tint: 5 })
  })

  it('Auto dùng Kelvin và tint đã qua giới hạn thận trọng; không áp dụng được thì báo', () => {
    const r = chooseWb(recipe(), 'auto', est())
    expect(r.ok && getWb(r.recipe)).toEqual({ mode: 'auto', kelvin: 6039, tint: -40 })
    expect(chooseWb(recipe(), 'auto', est({ applied: false, reason: 'WithinDeadZone' }))).toEqual({ ok: false, reason: 'no_estimate' })
    expect(chooseWb(recipe(), 'auto', est({ reason: 'TooFewNeutrals', applied: false }))).toEqual({ ok: false, reason: 'no_estimate' })
    expect(chooseWb(recipe(), 'auto', null)).toEqual({ ok: false, reason: 'no_estimate' })
  })

  it('As shot giữ giá trị trong Recipe, chỉ đổi chế độ', () => {
    const manual = setWb(recipe(), { mode: 'manual', kelvin: 7000, tint: 5 })
    const r = chooseWb(manual, 'as_shot', est())
    expect(r.ok && getWb(r.recipe)).toEqual({ mode: 'as_shot', kelvin: 7000, tint: 5 })
  })

  it('thanh Kelvin và tint hiện nghiệm ước lượng khi As shot; kéo thì sang Manual không nhảy giá trị còn lại', () => {
    expect(displayWb(recipe(), est())).toEqual({ kelvin: 6039, tint: -49 })
    expect(displayWb(recipe(), null)).toEqual({ ...FALLBACK_WB })
    const dragged = wbFromSlider(recipe(), est(), 'kelvin', 7200)
    expect(getWb(dragged)).toEqual({ mode: 'manual', kelvin: 7200, tint: -49 })
    const dragged2 = wbFromSlider(dragged, est(), 'tint', 10)
    expect(getWb(dragged2)).toEqual({ mode: 'manual', kelvin: 7200, tint: 10 })
    expect(hasSolution(est({ reason: 'SolveFailed' }))).toBe(false)
    expect(hasSolution(est({ reason: 'WithinDeadZone' }))).toBe(true)
  })
})

describe('f16', () => {
  it('đổi f16 sang f32 đúng với các giá trị đặc biệt', () => {
    const cases: Array<[number, number]> = [[0x0000, 0], [0x3c00, 1], [0xbc00, -1], [0x3800, 0.5], [0x4000, 2], [0x7bff, 65504], [0x0001, Math.pow(2, -24)], [0x7c00, Infinity]]
    for (const [bits, v] of cases) expect(halfToFloat(bits)).toBe(v)
    expect(Number.isNaN(halfToFloat(0x7e00))).toBe(true)
    expect(Array.from(f16ToF32(new Uint16Array([0x3c00, 0x4000])))).toEqual([1, 2])
  })

  const header = (magic: string, ints: number[]) => {
    const b = new Uint8Array(32)
    for (let i = 0; i < 8; i++) b[i] = magic.charCodeAt(i)
    const dv = new DataView(b.buffer)
    ints.forEach((v, i) => dv.setUint32(8 + 4 * i, v, true))
    return b
  }
  const join = (h: Uint8Array, body: Uint16Array) => {
    const out = new Uint8Array(h.length + body.byteLength)
    out.set(h)
    out.set(new Uint8Array(body.buffer), h.length)
    return out.buffer
  }

  it('giải proxy EDPPROXY và từ chối tiêu đề hay độ dài sai', () => {
    const px = new Uint16Array([0x3c00, 0x4000, 0x3800, 0, 0x3c00, 0x3c00]) // 2×1, 3 kênh
    const p = decodeProxy(join(header('EDPPROXY', [1, 2, 1, 3, 1, 1]), px))
    expect([p.width, p.height]).toEqual([2, 1])
    expect(Array.from(p.data)).toEqual([1, 2, 0.5, 0, 1, 1])
    expect(() => decodeProxy(join(header('EDPPROXX', [1, 2, 1, 3, 1, 1]), px))).toThrow('PROXY_INVALID')
    expect(() => decodeProxy(join(header('EDPPROXY', [2, 2, 1, 3, 1, 1]), px))).toThrow('PROXY_INVALID')
    expect(() => decodeProxy(join(header('EDPPROXY', [1, 2, 1, 3, 1, 1]), px.slice(0, 5)))).toThrow('PROXY_INVALID')
    expect(() => decodeProxy(new ArrayBuffer(10))).toThrow('PROXY_INVALID')
  })

  it('giải mặt nạ EDPMASKS version 2 (skin, person, clothes) và từ chối nhị phân sai', () => {
    const body = new Uint16Array([0x3c00, 0x3800, 0, 0x4000, 0x3c00, 0x0000, 0x3800, 0x3c00, 0x3800, 0x4000, 0, 0x3c00]) // 2×2 × 3 mặt nạ
    const m = decodeMasks(join(header('EDPMASKS', [2, 2, 2, 3, 1, 0]), body))
    expect([m.width, m.height]).toEqual([2, 2])
    expect(Array.from(m.skin)).toEqual([1, 0.5, 0, 2])
    expect(Array.from(m.person)).toEqual([1, 0, 0.5, 1])
    expect(Array.from(m.clothes)).toEqual([0.5, 2, 0, 1])
    expect(() => decodeMasks(join(header('EDPMASKS', [3, 2, 2, 4, 1, 0]), body))).toThrow('MASKS_INVALID')
    expect(() => decodeMasks(join(header('EDPMASKS', [1, 2, 2, 2, 1, 0]), body.slice(0, 8)))).toThrow('MASKS_INVALID')
    expect(() => decodeMasks(join(header('EDPMASKS', [2, 2, 2, 4, 1, 0]), body))).toThrow('MASKS_INVALID')
    expect(() => decodeMasks(join(header('EDPMASKS', [2, 2, 2, 3, 1, 0]), body.slice(0, 11)))).toThrow('MASKS_INVALID')
    expect(() => decodeMasks(new ArrayBuffer(8))).toThrow('MASKS_INVALID')
  })
})

describe('GĐ1d6c2a: Chi tiết và HSL', () => {
  it('Chi tiết: 6 điều khiển đúng đường dẫn, khoảng, mặc định, bước (recipe-theme.md mục 3)', () => {
    const detail = CONTROLS.filter((c) => c.group === 'detail')
    expect(detail.map((c) => c.id)).toEqual(['clarity', 'sharpenAmount', 'sharpenRadius', 'sharpenMasking', 'denoiseLuma', 'denoiseChroma'])
    const row = (id: ControlId) => {
      const c = controlSpec(id)
      return [c.path.join('.'), c.min, c.max, c.def, c.step]
    }
    expect(row('clarity')).toEqual(['detail.clarity', -100, 100, 0, 1])
    expect(row('sharpenAmount')).toEqual(['detail.sharpen.amount', 0, 150, 0, 1])
    expect(row('sharpenRadius')).toEqual(['detail.sharpen.radius', 0.5, 3, 1, 0.1])
    expect(row('sharpenMasking')).toEqual(['detail.sharpen.masking', 0, 100, 0, 1])
    expect(row('denoiseLuma')).toEqual(['detail.denoise.luma', 0, 100, 0, 1])
    expect(row('denoiseChroma')).toEqual(['detail.denoise.chroma', 0, 100, 0, 1])
  })

  it('HSL: 8 dải × 3 = 24 điều khiển, −100 … +100, đường dẫn color.hsl.<dải>.<hue|sat|lum>', () => {
    const hsl = CONTROLS.filter((c) => c.group === 'hsl')
    expect(hsl.length).toBe(24)
    expect(HSL_BANDS).toEqual(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'])
    for (const c of hsl) {
      expect([c.min, c.max, c.def, c.step]).toEqual([-100, 100, 0, 1])
      expect(c.path.slice(0, 2)).toEqual(['color', 'hsl'])
    }
    expect(controlSpec(hslId('orange', 'sat')).path).toEqual(['color', 'hsl', 'orange', 'sat'])
    expect(controlSpec(hslId('magenta', 'lum')).path).toEqual(['color', 'hsl', 'magenta', 'lum'])
  })

  it('đặt giá trị tạo đối tượng trung gian, kẹp, làm tròn theo bước và giữ nguyên mọi trường khác', () => {
    const base = recipe({ layers: [{ id: 'auto-skin' }], lut: { id: 'x', intensity: 50 }, tone: { contrast: 6, curve: { points: [[0, 0], [1, 1]] } }, color: { vibrance: 8, grade: { blending: 40 }, hsl: { red: { hue: 0, sat: 0, lum: 0 } } } })
    let r = setControl(base, 'sharpenRadius', 1.2300000000000002)
    expect(getControl(r, 'sharpenRadius')).toBe(1.2)
    r = setControl(r, 'sharpenAmount', 999)
    expect(getControl(r, 'sharpenAmount')).toBe(150)
    r = setControl(r, 'denoiseLuma', -5)
    expect(getControl(r, 'denoiseLuma')).toBe(0)
    r = setControl(r, hslId('orange', 'sat'), 40)
    r = setControl(r, hslId('orange', 'hue'), -250)
    expect(getControl(r, hslId('orange', 'sat'))).toBe(40)
    expect(getControl(r, hslId('orange', 'hue'))).toBe(-100)
    const o = r as Record<string, any>
    expect(o.detail.sharpen).toEqual({ radius: 1.2, amount: 150 })
    expect(o.color.hsl.orange).toEqual({ sat: 40, hue: -100 })
    expect(o.color.hsl.red).toEqual({ hue: 0, sat: 0, lum: 0 }) // dải khác không đổi
    // các trường chưa có điều khiển ở lát này giữ nguyên
    expect(o.layers).toEqual([{ id: 'auto-skin' }])
    expect(o.lut).toEqual({ id: 'x', intensity: 50 })
    expect(o.tone.curve).toEqual({ points: [[0, 0], [1, 1]] })
    expect(o.color.grade).toEqual({ blending: 40 })
    expect(o.detail.clarity).toBe(8)
  })

  it('nhấp đúp về mặc định: bán kính về 1,0, các thanh khác về 0', () => {
    const r = setControl(setControl(recipe(), 'sharpenRadius', 2.5), hslId('aqua', 'lum'), -30)
    expect(getControl(resetControl(r, 'sharpenRadius'), 'sharpenRadius')).toBe(1)
    expect(getControl(resetControl(r, hslId('aqua', 'lum')), hslId('aqua', 'lum'))).toBe(0)
    expect(getControl({}, 'sharpenRadius')).toBe(1) // Recipe thưa: mặc định của bảng
  })

  it('dải HSL và nhóm có giá trị khác mặc định (chấm "có thay đổi")', () => {
    const r0 = recipe({ detail: {}, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6039, tint: -20 } }, tone: {}, color: { hsl: { red: { hue: 0, sat: 0, lum: 0 } } } })
    for (const g of ['basic', 'tone', 'color', 'hsl', 'detail'] as const) expect(groupModified(r0, g), g).toBe(false) // Kelvin lưu sẵn ở As shot không tính
    expect(hslBandModified(r0, 'red')).toBe(false)
    const r1 = setControl(r0, hslId('green', 'hue'), 12)
    expect(hslBandModified(r1, 'green')).toBe(true)
    expect(hslBandModified(r1, 'red')).toBe(false)
    expect(groupModified(r1, 'hsl')).toBe(true)
    expect(groupModified(setControl(r0, 'sharpenRadius', 1.5), 'detail')).toBe(true)
    expect(groupModified(setControl(r0, 'sharpenRadius', 1), 'detail')).toBe(false) // bằng mặc định
    expect(groupModified(setControl(r0, 'exposure', 0.3), 'basic')).toBe(true)
    expect(groupModified(setWb(r0, { mode: 'manual', kelvin: 5000, tint: 0 }), 'basic')).toBe(true)
    expect(groupModified(setControl(r0, 'contrast', 5), 'tone')).toBe(true)
    expect(groupModified(setControl(r0, 'vibrance', 5), 'color')).toBe(true)
  })

  it('thanh Chi tiết thuộc phần nào của detail; thanh khác: null', () => {
    expect(detailPart('clarity')).toBe('clarity')
    expect(detailPart('sharpenAmount')).toBe('sharpen')
    expect(detailPart('sharpenRadius')).toBe('sharpen')
    expect(detailPart('sharpenMasking')).toBe('sharpen')
    expect(detailPart('denoiseLuma')).toBe('denoise')
    expect(detailPart('denoiseChroma')).toBe('denoise')
    for (const id of ['exposure', 'contrast', 'saturation', 'kelvin', hslId('red', 'hue')] as ControlId[]) expect(detailPart(id), id).toBeNull()
  })

  it('khung tạm khi kéo: bỏ detail, hoặc giữ đúng phần đang kéo; Recipe không có detail thì không đổi', () => {
    const json = JSON.stringify({ tone: { contrast: 5 }, detail: { clarity: 12, sharpen: { amount: 40 }, denoise: { luma: 20 } } })
    expect(JSON.parse(withoutDetail(json))).toEqual({ tone: { contrast: 5 } })
    expect(JSON.parse(withoutDetail(json, null))).toEqual({ tone: { contrast: 5 } })
    expect(JSON.parse(withoutDetail(json, 'clarity'))).toEqual({ tone: { contrast: 5 }, detail: { clarity: 12 } })
    expect(JSON.parse(withoutDetail(json, 'sharpen'))).toEqual({ tone: { contrast: 5 }, detail: { sharpen: { amount: 40 } } })
    expect(JSON.parse(withoutDetail(json, 'denoise'))).toEqual({ tone: { contrast: 5 }, detail: { denoise: { luma: 20 } } })
    const partial = JSON.stringify({ detail: { clarity: 12 } })
    expect(JSON.parse(withoutDetail(partial, 'denoise'))).toEqual({}) // phần đang kéo chưa có trong Recipe: bỏ cả detail
    const noDetail = JSON.stringify({ tone: { contrast: 5 } })
    expect(withoutDetail(noDetail, 'sharpen')).toBe(noDetail)
    expect(withoutDetail('không phải JSON', 'clarity')).toBe('không phải JSON')
  })
})

