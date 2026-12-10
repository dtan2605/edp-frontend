import { describe, expect, it } from 'vitest'
import { EXAMPLES } from '../src/editor/commands/lexicon'
import { interpret, normalize, splitClauses, type CmdScope, type Ctx } from '../src/editor/commands/interpret'
import { controlSpec, getControl, type ControlId, type Recipe } from '../src/editor/recipeEdit'
import { getRegionValue, regionSpec, type Region, type RegionKey } from '../src/editor/regions'

// Bộ diễn giải lệnh câu chữ (spec GĐ1d6c4): bảng câu có đáp án, tiếng Anh và tiếng Việt, có dấu và không dấu.
const plain = (): Recipe => ({ version: 1, base: { exposure: 0 } })

function ctxOf(recipe: Recipe): Ctx {
  return {
    value: (scope: CmdScope, key: string) => (scope === 'whole' ? (key === 'kelvin' ? 6500 : getControl(recipe, key as ControlId)) : getRegionValue(recipe, scope as Region, key as RegionKey)),
    spec: (scope: CmdScope, key: string) => (scope === 'whole' ? controlSpec(key as ControlId) : regionSpec(key as RegionKey)),
  }
}

/** Kết quả gọn: các chuỗi `phạm vi:khóa:giá trị mới` (đã sắp xếp), thanh không áp được có hậu tố `!`. */
const run = (text: string, recipe: Recipe = plain()) =>
  interpret(text, ctxOf(recipe))
    .proposals.map((p) => `${p.scope}:${p.key}:${p.unsupported ? '!' : p.to}`)
    .sort()

describe('chuẩn hóa và tách mệnh đề', () => {
  it('bỏ dấu tiếng Việt, đ thành d, bỏ dấu câu, chữ thường', () => {
    expect(normalize('Da ĐỎ quá!')).toBe('da do qua')
    expect(normalize('Nền sáng hơn, ít bão hòa.')).toBe('nen sang hon it bao hoa')
    expect(normalize('  Make the  Background brighter ')).toBe('make the background brighter')
    expect(normalize('')).toBe('')
  })

  it('tách ở dấu phẩy và các từ nối, giữ nguyên văn; bỏ mệnh đề rỗng', () => {
    expect(splitClauses('nền sáng hơn và ít bão hòa hơn')).toEqual(['nền sáng hơn', 'ít bão hòa hơn'])
    expect(splitClauses('da sáng hơn, nền tối hơn')).toEqual(['da sáng hơn', 'nền tối hơn'])
    expect(splitClauses('make it brighter and cooler then more contrast')).toEqual(['make it brighter', 'cooler', 'more contrast'])
    expect(splitClauses('  ,  ')).toEqual([])
    expect(splitClauses('brand new')).toEqual(['brand new'])
  })
})

describe('tiếng Việt', () => {
  const cases: Array<[string, string[]]> = [
    // AC-FR-021-01: "da đỏ quá" giảm bão hòa các dải đỏ và cam trên lớp da
    ['da đỏ quá', ['skin:hsl-orange-sat:-25', 'skin:hsl-red-sat:-25']],
    ['da do qua', ['skin:hsl-orange-sat:-25', 'skin:hsl-red-sat:-25']],
    ['nền sáng hơn', ['background:exposure:0.3']],
    ['nen sang hon', ['background:exposure:0.3']],
    ['nền tối hơn', ['background:exposure:-0.3']],
    ['da sáng hơn một chút', ['skin:exposure:0.15']],
    ['da ấm hơn', ['skin:temp:15']],
    ['nền lạnh hơn', ['background:temp:-15']],
    ['bớt bão hòa', ['whole:saturation:-20']],
    ['da ít bão hòa hơn', ['skin:saturation:-20']],
    ['nền rực hơn nhiều', ['background:vibrance:40']],
    ['tăng tương phản', ['whole:contrast:15']],
    ['bớt tương phản', ['whole:contrast:-15']],
    ['ảnh ấm hơn', ['whole:kelvin:6900']],
    ['sáng hơn', ['whole:exposure:0.3']],
    ['sáng quá', ['whole:exposure:-0.3']],
    ['tối quá', ['whole:exposure:0.3']],
    ['nền sáng hơn và ít bão hòa hơn', ['background:exposure:0.3', 'background:saturation:-20']],
    ['da sáng hơn, nền tối hơn', ['background:exposure:-0.3', 'skin:exposure:0.3']],
    ['da sáng hơn và ấm hơn', ['skin:exposure:0.3', 'skin:temp:15']],
    ['bầu trời xanh hơn', ['background:hsl-blue-sat:25']],
    ['da vàng quá', ['skin:hsl-orange-sat:-25', 'skin:hsl-yellow-sat:-25']],
    ['bớt đỏ', ['whole:hsl-orange-sat:-25', 'whole:hsl-red-sat:-25']],
    ['nền xanh lá quá', ['background:hsl-green-sat:-25']],
    ['nền xanh ngọc hơn', ['background:hsl-aqua-sat:25']],
    ['người sáng hơn', ['subject:exposure:0.3']],
    ['da nhạt quá', ['skin:saturation:20']],
    ['tăng vùng tối', ['whole:shadows:20']],
    ['giảm vùng sáng', ['whole:highlights:-20']],
    ['hồng hơn', ['whole:hsl-magenta-sat:25', 'whole:hsl-red-sat:25']],
    ['tối hơn và lạnh hơn một chút', ['whole:exposure:-0.3', 'whole:kelvin:6300']],
    ['da tăng tương phản', ['skin:contrast:!']],
  ]
  for (const [text, want] of cases) it(`"${text}"`, () => expect(run(text)).toEqual([...want].sort()))
})

describe('tiếng Anh', () => {
  const cases: Array<[string, string[]]> = [
    ['skin looks too red', ['skin:hsl-orange-sat:-25', 'skin:hsl-red-sat:-25']],
    ['the skin is too yellow', ['skin:hsl-orange-sat:-25', 'skin:hsl-yellow-sat:-25']],
    ['make the background brighter', ['background:exposure:0.3']],
    ['make the background brighter and less saturated', ['background:exposure:0.3', 'background:saturation:-20']],
    ['the background is too dark', ['background:exposure:0.3']],
    ['background a bit darker', ['background:exposure:-0.15']],
    ['warmer', ['whole:kelvin:6900']],
    ['cooler', ['whole:kelvin:6100']],
    ['slightly warmer', ['whole:kelvin:6700']],
    ['more contrast', ['whole:contrast:15']],
    ['less contrast', ['whole:contrast:-15']],
    ['too much contrast', ['whole:contrast:-15']],
    ['increase saturation of the skin', ['skin:saturation:20']],
    ['reduce saturation', ['whole:saturation:-20']],
    ['desaturate the background', ['background:saturation:-20']],
    ['boost vibrance', ['whole:vibrance:20']],
    ['much brighter', ['whole:exposure:0.6']],
    ['less red', ['whole:hsl-orange-sat:-25', 'whole:hsl-red-sat:-25']],
    ['more green', ['whole:hsl-green-sat:25']],
    ['lift shadows', ['whole:shadows:20']],
    ['reduce highlights', ['whole:highlights:-20']],
    ['warm up the skin', ['skin:temp:15']],
    ['darken the subject', ['subject:exposure:-0.3']],
    ['make everything brighter and cooler', ['whole:exposure:0.3', 'whole:kelvin:6100']],
    ['skin brighter, background darker', ['background:exposure:-0.3', 'skin:exposure:0.3']],
    ['warmer skin and cooler background', ['background:temp:-15', 'skin:temp:15']],
  ]
  for (const [text, want] of cases) it(`"${text}"`, () => expect(run(text)).toEqual([...want].sort()))
})

describe('mức độ, kẹp biên, cộng dồn, kế thừa vùng, không hiểu', () => {
  it('mức độ ×0,5, ×1, ×2 nhân bước cơ bản', () => {
    expect(run('da sáng hơn hơi')).toEqual(['skin:exposure:0.15'])
    expect(run('da sáng hơn')).toEqual(['skin:exposure:0.3'])
    expect(run('da sáng hơn rất nhiều')).toEqual(['skin:exposure:0.6'])
    const small = interpret('da đỏ quá một chút', ctxOf(plain())).proposals
    expect(small).toHaveLength(2)
    for (const p of small) expect(Math.abs(p.to)).toBeGreaterThanOrEqual(12)
    for (const p of small) expect(Math.abs(p.to)).toBeLessThanOrEqual(13)
  })

  it('giá trị mới kẹp vào khoảng của thanh; đã ở biên thì atLimit', () => {
    const top: Recipe = { version: 1, base: { exposure: 5 } }
    const r = interpret('sáng hơn', ctxOf(top)).proposals[0]
    expect([r.from, r.to, r.atLimit]).toEqual([5, 5, true])
    const near: Recipe = { version: 1, base: { exposure: 4.9 } }
    expect(interpret('sáng hơn', ctxOf(near)).proposals[0].to).toBe(5)
    const sat: Recipe = { version: 1, color: { saturation: -95 } }
    expect(interpret('bớt bão hòa', ctxOf(sat)).proposals[0].to).toBe(-100)
  })

  it('lệnh lặp lại cộng dồn từ giá trị hiện tại; hai lần trong một câu cũng cộng dồn', () => {
    const skin: Recipe = { version: 1, layers: [{ id: 'auto-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: { saturation: -30 } }] }
    expect(run('da ít bão hòa hơn', skin)).toEqual(['skin:saturation:-50'])
    expect(run('sáng hơn và sáng hơn')).toEqual(['whole:exposure:0.6'])
  })

  it('vùng của mệnh đề trước được kế thừa; vùng nêu rõ thắng vùng yếu ("ảnh")', () => {
    expect(run('da sáng hơn và ấm hơn')).toEqual(['skin:exposure:0.3', 'skin:temp:15'])
    expect(run('ảnh nền sáng hơn')).toEqual(['background:exposure:0.3'])
    expect(run('toàn ảnh sáng hơn')).toEqual(['whole:exposure:0.3'])
  })

  it('contrast, highlights, shadows theo vùng chưa hỗ trợ: đề xuất đánh dấu không áp được', () => {
    const p = interpret('nền tăng tương phản', ctxOf(plain())).proposals
    expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({ scope: 'background', prop: 'contrast', unsupported: true })
  })

  it('câu không hiểu: không có đề xuất, giữ nguyên văn mệnh đề không hiểu (AC-FR-021-02)', () => {
    for (const t of ['hello world', 'make it pop', 'da đẹp hơn', 'xyz', '', '   ', 'da']) {
      const r = interpret(t, ctxOf(plain()))
      expect(r.proposals, t).toEqual([])
    }
    expect(interpret('hello world', ctxOf(plain())).unrecognized).toEqual(['hello world'])
    expect(interpret('', ctxOf(plain())).unrecognized).toEqual([])
  })

  it('hiểu một phần: đề xuất phần hiểu được và liệt kê mệnh đề không hiểu', () => {
    const r = interpret('da đỏ quá và xyz abc', ctxOf(plain()))
    expect(r.proposals.map((p) => p.id).sort()).toEqual(['skin:hsl-orange-sat', 'skin:hsl-red-sat'])
    expect(r.unrecognized).toEqual(['xyz abc'])
  })

  it('không đổi Recipe và không phụ thuộc trạng thái giữa các lần gọi', () => {
    const recipe = plain()
    const snap = JSON.stringify(recipe)
    const a = run('da đỏ quá', recipe)
    const b = run('da đỏ quá', recipe)
    expect(a).toEqual(b)
    expect(JSON.stringify(recipe)).toBe(snap)
  })

  it('câu mẫu của mỗi ngôn ngữ đều được hiểu', () => {
    for (const lang of ['en', 'vi'] as const) {
      for (const ex of EXAMPLES[lang]) expect(interpret(ex, ctxOf(plain())).proposals.length, `${lang}: ${ex}`).toBeGreaterThan(0)
    }
  })
})
