import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Recipe } from '../recipeEdit'
import { applyAspect, cropPolygon, fitCrop, isIdentity, matchRatio, outputSize, readGeometry, rotateSteps, setGeometry, toFrame, toSrc, type Geometry } from './geometry'

// Bảng đối chiếu do `crates/edp-core/tests/fit_crop_fixtures.rs` sinh (cùng thuật toán với `fit_crop` của Rust).
// vitest chạy trong thư mục web/ (cwd); jsdom không cho dùng import.meta.url dạng file
const FIXTURES = resolve(process.cwd(), '../crates/edp-core/tests/data/fit_crop_fixtures.json')
interface Fixture {
  geometry_in: Geometry
  width: number
  height: number
  geometry_out: Geometry
  output_size: [number, number]
}
const cases: Fixture[] = JSON.parse(readFileSync(FIXTURES, 'utf8'))

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9

describe('khớp Rust qua fixtures', () => {
  it('có ít nhất 20 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20)
  })

  it.each(cases.map((c, i) => [i, c] as const))('ca %i: fitCrop và outputSize khớp Rust', (_i, c) => {
    const out = fitCrop(c.geometry_in, c.width, c.height)
    expect(out.rotate90).toBe(c.geometry_out.rotate90)
    expect(close(out.angle, c.geometry_out.angle)).toBe(true)
    if (c.geometry_out.crop) {
      expect(out.crop).toBeDefined()
      for (const k of ['cx', 'cy', 'w', 'h'] as const) expect(close(out.crop![k], c.geometry_out.crop[k])).toBe(true)
    } else expect(out.crop).toBeUndefined()
    expect(outputSize(c.geometry_in, c.width, c.height)).toEqual(c.output_size)
  })
})

describe('tỷ lệ và khung', () => {
  it('4:5 trên ảnh 6000×4000 ra 3200×4000 khi khung vừa', () => {
    const g = applyAspect({ rotate90: 0, angle: 0 }, 4 / 5, 6000, 4000)
    expect(outputSize(g, 6000, 4000)).toEqual([3200, 4000])
  })

  it('tỷ lệ đặt xong vẫn vừa khi nghiêng', () => {
    const g = applyAspect({ rotate90: 0, angle: 3 }, 4 / 5, 6000, 4000)
    expect(g.crop!.w).toBeLessThan(0.6)
    expect(fitCrop(g, 6000, 4000)).toEqual(g)
  })

  it('cropPolygon toàn khung không nghiêng là bốn góc của ảnh', () => {
    const p = cropPolygon({ rotate90: 0, angle: 0 }, 600, 400)
    expect(p.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
      [0, 0],
      [600, 0],
      [600, 400],
      [0, 400],
    ])
  })

  it('cropPolygon đổi qua lại với toFrame/toSrc', () => {
    const g = { rotate90: 1, angle: 12, crop: { cx: 0.4, cy: 0.6, w: 0.5, h: 0.3 } }
    const p = toSrc(g, 600, 400, [100, 50])
    const back = toFrame(g, 600, 400, p)
    expect(close(back[0], 100) && close(back[1], 50)).toBe(true)
  })

  it('rotateSteps 1 bước đổi kích thước ra như hoán vị', () => {
    const g = rotateSteps({ rotate90: 0, angle: 0 }, 1, 600, 400)
    expect(g.rotate90).toBe(1)
    expect(outputSize(g, 600, 400)).toEqual([400, 600])
  })

  it('matchRatio nhận 4:5 và chiều ngược', () => {
    expect(matchRatio(3200, 4000)).toBe('4:5')
    expect(matchRatio(4000, 3200)).toBe('5:4')
    expect(matchRatio(3201, 4000)).toBe('4:5')
    expect(matchRatio(1233, 997)).toBeNull()
  })
})

describe('Recipe', () => {
  it('setGeometry không đổi Recipe gốc và xóa trường khi đồng nhất', () => {
    const base: Recipe = { version: 1, tone: {} }
    const with1 = setGeometry(base, { rotate90: 0, angle: 3 })
    expect(base.geometry).toBeUndefined()
    expect(with1.geometry).toEqual({ rotate90: 0, angle: 3 })
    expect(setGeometry(with1, { rotate90: 0, angle: 0, crop: { cx: 0.5, cy: 0.5, w: 1, h: 1 } })).not.toHaveProperty('geometry')
    expect(setGeometry(with1, null)).not.toHaveProperty('geometry')
  })

  it('readGeometry đọc Recipe không có trường thành đồng nhất', () => {
    const g = readGeometry({})
    expect(isIdentity(g)).toBe(true)
    expect(readGeometry({ geometry: { rotate90: 2, angle: -4, crop: { cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 } } }).crop?.w).toBe(0.5)
  })
})
