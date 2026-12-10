import { describe, expect, it } from 'vitest'
import { addArea, addStroke, getStrokes, normalizeStroke, SNAP_SPEC, type Stroke } from '../src/editor/regions'
import type { Recipe } from '../src/editor/recipeEdit'

// Cọ thông minh (spec GĐ1d6c3b2 mục 3): trường `snap` của nét.
const base = (): Recipe => ({ version: 1, base: { exposure: 0 } })
const stroke = (over: Partial<Stroke> = {}): Stroke => ({ mode: 'add', radius: 300, hardness: 50, pts: [100, 200, 300, 400], ...over })

describe('normalizeStroke với snap', () => {
  it('vắng, 0, âm hoặc NaN thì không có trường snap (cọ thường, Recipe cũ không đổi)', () => {
    for (const snap of [undefined, 0, -5, Number.NaN]) {
      const n = normalizeStroke(stroke({ snap }))
      expect(n).not.toHaveProperty('snap')
    }
    expect(normalizeStroke(stroke())).toEqual({ mode: 'add', radius: 300, hardness: 50, pts: [100, 200, 300, 400] })
  })

  it('snap dương được làm tròn và kẹp về [1, 100]', () => {
    expect(normalizeStroke(stroke({ snap: 50 })).snap).toBe(50)
    expect(normalizeStroke(stroke({ snap: 0.4 })).snap).toBe(SNAP_SPEC.min)
    expect(normalizeStroke(stroke({ snap: 62.6 })).snap).toBe(63)
    expect(normalizeStroke(stroke({ snap: 250 })).snap).toBe(SNAP_SPEC.max)
  })
})

describe('addStroke giữ snap', () => {
  it('nét thông minh vào Recipe kèm snap; nét thường không có trường snap; thứ tự giữ nguyên', () => {
    const a = addArea(base())!
    const r1 = addStroke(a.recipe, `area:${a.id}`, stroke({ snap: 70 }))
    const r2 = addStroke(r1, `area:${a.id}`, stroke({ mode: 'erase' }))
    const strokes = getStrokes(r2, `area:${a.id}`)
    expect(strokes.map((s) => s.snap)).toEqual([70, undefined])
    expect(JSON.stringify(r2)).toContain('"snap":70')
    expect(JSON.stringify(strokes[1])).not.toContain('snap')
  })
})
