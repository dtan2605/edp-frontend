import { describe, expect, it } from 'vitest'
import reference from './data/curve_reference.json'
import { addPoint, evalCurve, getCurve, IDENTITY, isIdentity, MAX_POINTS, MIN_GAP, movePoint, removePoint, sampleCurve, setCurve, type Point } from '../src/editor/curve'
import { discBackground, hueSatToPoint, markerColor, oklchToHex, pointToHueSat } from '../src/editor/gradeDisc'
import { CONTROLS, getControl, groupModified, resetGrading, resetWheel, setControl, setControls, type Recipe } from '../src/editor/recipeEdit'

// Color grading và đường cong (spec GĐ1d6c2b): phần thuần.

describe('evalCurve khớp eval_curve của Rust', () => {
  // `tests/data/curve_reference.json` do chương trình Rust (`curve.rs`, không đổi) in ra: tiêu chí 2 của spec
  const sets = reference as unknown as Record<string, { points: Point[]; x: number[]; y: number[] }>
  for (const [name, s] of Object.entries(sets)) {
    it(`${name}: lệch tối đa ≤ 1e-9 trên ${s.x.length} điểm`, () => {
      let worst = 0
      s.x.forEach((x, i) => {
        worst = Math.max(worst, Math.abs(evalCurve(s.points, x) - s.y[i]))
      })
      expect(worst).toBeLessThanOrEqual(1e-9)
    })
  }
  it('đi qua đúng các điểm và giữ hằng ngoài khoảng', () => {
    const pts: Point[] = [
      [0.1, 0.2],
      [0.5, 0.55],
      [0.9, 0.8],
    ]
    for (const p of pts) expect(evalCurve(pts, p[0])).toBeCloseTo(p[1], 12)
    expect(evalCurve(pts, 0)).toBe(0.2)
    expect(evalCurve(pts, 1)).toBe(0.8)
  })
  it('sampleCurve có n + 1 điểm từ x = 0 đến 1', () => {
    const s = sampleCurve(IDENTITY, 8)
    expect(s).toHaveLength(9)
    expect(s[0][0]).toBe(0)
    expect(s[8][0]).toBe(1)
    expect(s.every((p) => Math.abs(p[0] - p[1]) < 1e-12)).toBe(true)
  })
})

describe('điểm đường cong', () => {
  const three: Point[] = [
    [0, 0],
    [0.5, 0.5],
    [1, 1],
  ]
  it('getCurve: Recipe trống hoặc hỏng thì đường chéo; hợp lệ thì đúng các điểm (kẹp [0, 1])', () => {
    expect(getCurve({})).toEqual(IDENTITY)
    expect(getCurve({ tone: { curve: { points: [[0, 0]] } } })).toEqual(IDENTITY)
    expect(getCurve({ tone: { curve: { points: [[0, 0], ['a', 1]] } } })).toEqual(IDENTITY)
    expect(getCurve({ tone: { curve: { points: [[0, 0], [0.4, 1.5], [1, 1]] } } })).toEqual([[0, 0], [0.4, 1], [1, 1]])
  })
  it('isIdentity chỉ đúng với hai điểm [0,0] và [1,1]', () => {
    expect(isIdentity(IDENTITY)).toBe(true)
    expect(isIdentity(three)).toBe(false)
    expect(isIdentity([[0, 0.1], [1, 1]])).toBe(false)
  })
  it('setCurve: đường chéo xóa khóa curve (giữ các trường khác); đường khác ghi điểm làm tròn 4 chữ số', () => {
    const r: Recipe = { version: 1, tone: { contrast: 5, curve: { points: [[0, 0], [0.5, 0.6], [1, 1]] } } }
    const cleared = setCurve(r, IDENTITY)
    expect(cleared.tone).toEqual({ contrast: 5 })
    expect(setCurve(cleared, null)).toBe(cleared)
    const set = setCurve({ version: 1 }, [[0, 0], [0.123456, 0.654321], [1, 1]])
    expect((set.tone as { curve: { points: Point[] } }).curve.points[1]).toEqual([0.1235, 0.6543])
    expect(setCurve({ version: 1 }, null)).toEqual({ version: 1 })
  })
  it('addPoint: đúng thứ tự, không thêm khi sát điểm khác (< MIN_GAP) hoặc đủ 32 điểm', () => {
    const a = addPoint(three, 0.25, 0.4)
    expect(a.index).toBe(1)
    expect(a.points.map((p) => p[0])).toEqual([0, 0.25, 0.5, 1])
    expect(addPoint(three, 0.5 + MIN_GAP / 2, 0.5).index).toBe(-1)
    expect(addPoint(three, 0.001, 0.5).index).toBe(-1)
    const many: Point[] = Array.from({ length: MAX_POINTS }, (_, i) => [i / (MAX_POINTS - 1), i / (MAX_POINTS - 1)])
    expect(addPoint(many, 0.5001, 0.5).index).toBe(-1)
    expect(addPoint(many, 0.5001, 0.5).points).toBe(many)
  })
  it('movePoint: hai đầu giữ x và chỉ đổi y; điểm giữa kẹp cách hàng xóm MIN_GAP; y kẹp [0, 1]', () => {
    expect(movePoint(three, 0, 0.3, 0.2)[0]).toEqual([0, 0.2])
    expect(movePoint(three, 2, 0.3, 2)[2]).toEqual([1, 1])
    expect(movePoint(three, 1, 0.9999, 0.5)[1][0]).toBeCloseTo(1 - MIN_GAP, 10)
    expect(movePoint(three, 1, -3, -3)[1]).toEqual([MIN_GAP, 0])
    expect(movePoint(three, 5, 0.5, 0.5)).toBe(three)
  })
  it('removePoint: chỉ xóa điểm giữa và không xuống dưới 2 điểm', () => {
    expect(removePoint(three, 1)).toEqual(IDENTITY)
    expect(removePoint(three, 0)).toBe(three)
    expect(removePoint(three, 2)).toBe(three)
    expect(removePoint(IDENTITY, 1)).toBe(IDENTITY)
  })
})

describe('điều khiển Color grading trong Recipe', () => {
  it('khoảng, mặc định và đường Recipe đúng schema', () => {
    const grade = CONTROLS.filter((c) => c.group === 'grade')
    expect(grade).toHaveLength(11)
    expect(getControl({}, 'grade-shadows-hue')).toBe(0)
    expect(getControl({}, 'gradeBlending')).toBe(50)
    expect(getControl({}, 'gradeBalance')).toBe(0)
    const r = setControl({}, 'grade-midtones-sat', 130)
    expect(r).toEqual({ color: { grade: { midtones: { sat: 100 } } } })
    expect(setControl({}, 'grade-highlights-hue', 400)).toEqual({ color: { grade: { highlights: { hue: 360 } } } })
    expect(setControl({}, 'grade-shadows-lum', -250)).toEqual({ color: { grade: { shadows: { lum: -100 } } } })
    expect(setControl({}, 'gradeBlending', 70)).toEqual({ color: { grade: { blending: 70 } } })
  })
  it('setControls đặt nhiều giá trị; resetWheel và resetGrading về mặc định', () => {
    const r = setControls({}, [['grade-shadows-hue', 200], ['grade-shadows-sat', 40], ['gradeBlending', 80]])
    expect(getControl(r, 'grade-shadows-hue')).toBe(200)
    expect(getControl(r, 'grade-shadows-sat')).toBe(40)
    const w = resetWheel(r, 'shadows')
    expect(getControl(w, 'grade-shadows-hue') + getControl(w, 'grade-shadows-sat') + getControl(w, 'grade-shadows-lum')).toBe(0)
    expect(getControl(w, 'gradeBlending')).toBe(80)
    const all = resetGrading(r)
    expect(getControl(all, 'gradeBlending')).toBe(50)
    expect(groupModified(all, 'grade')).toBe(false)
  })
  it('groupModified: nhóm grade theo giá trị khác mặc định (Blending 50 không tính); nhóm tone tính cả đường cong', () => {
    expect(groupModified({}, 'grade')).toBe(false)
    expect(groupModified({ color: { grade: { blending: 50 } } }, 'grade')).toBe(false)
    expect(groupModified({ color: { grade: { blending: 51 } } }, 'grade')).toBe(true)
    expect(groupModified({ color: { grade: { highlights: { sat: 5 } } } }, 'grade')).toBe(true)
    expect(groupModified({}, 'tone')).toBe(false)
    expect(groupModified({ tone: { curve: { points: [[0, 0], [1, 1]] } } }, 'tone')).toBe(false)
    expect(groupModified({ tone: { curve: { points: [[0, 0], [0.5, 0.6], [1, 1]] } } }, 'tone')).toBe(true)
  })
})

describe('đĩa chọn màu', () => {
  const S = 128
  it('điểm trỏ → hue và saturation ở tâm, bốn hướng, viền và ngoài viền', () => {
    expect(pointToHueSat(64, 64, S, 123)).toEqual({ hue: 123, sat: 0 })
    expect(pointToHueSat(128, 64, S)).toEqual({ hue: 0, sat: 100 })
    expect(pointToHueSat(64, 0, S)).toEqual({ hue: 90, sat: 100 })
    expect(pointToHueSat(0, 64, S)).toEqual({ hue: 180, sat: 100 })
    expect(pointToHueSat(64, 128, S)).toEqual({ hue: 270, sat: 100 })
    expect(pointToHueSat(96, 64, S)).toEqual({ hue: 0, sat: 50 })
    expect(pointToHueSat(500, 64, S)).toEqual({ hue: 0, sat: 100 })
  })
  it('hue và saturation → vị trí chấm, ngược lại khớp (vòng đi vòng lại)', () => {
    expect(hueSatToPoint(0, 100, S)).toEqual({ x: 128, y: 64 })
    expect(hueSatToPoint(0, 0, S)).toEqual({ x: 64, y: 64 })
    const p = hueSatToPoint(90, 50, S)
    expect(p.x).toBeCloseTo(64, 9)
    expect(p.y).toBeCloseTo(32, 9)
    for (const hue of [0, 37, 90, 181, 270, 359]) {
      for (const sat of [10, 50, 100]) {
        const q = hueSatToPoint(hue, sat, S)
        expect(pointToHueSat(q.x, q.y, S)).toEqual({ hue, sat })
      }
    }
  })
  it('oklchToHex: xám trung tính, đỏ ở hue 29° gần đỏ; nền đĩa là radial trên conic', () => {
    const gray = oklchToHex(0.75, 0, 0)
    expect(gray).toMatch(/^#[0-9a-f]{6}$/)
    expect(gray.slice(1, 3)).toBe(gray.slice(3, 5))
    expect(gray.slice(3, 5)).toBe(gray.slice(5, 7))
    const red = oklchToHex(0.63, 0.2, 29)
    expect(parseInt(red.slice(1, 3), 16)).toBeGreaterThan(parseInt(red.slice(3, 5), 16) + 60)
    expect(discBackground()).toMatch(/^radial-gradient\(.*\), conic-gradient\(/)
    expect(markerColor(0, 0)).toBe(oklchToHex(0.75, 0, 0))
  })
})
