import { describe, expect, it } from 'vitest'
import { pointToAngle, pointToPercent } from '../src/editor/effectHandleMath'

// Task 5b: đổi tọa độ chuột sang giá trị núm hiệu ứng (quy ước góc: 0 lên, 90 phải, chiều kim đồng hồ, như effects.rs)
const rect = { left: 100, top: 50, width: 400, height: 200 }

describe('pointToPercent', () => {
  it('góc và tâm của khung ảnh', () => {
    expect(pointToPercent(100, 50, rect)).toEqual({ x: 0, y: 0 })
    expect(pointToPercent(500, 250, rect)).toEqual({ x: 100, y: 100 })
    expect(pointToPercent(300, 150, rect)).toEqual({ x: 50, y: 50 })
  })

  it('kẹp ngoài khung và làm tròn', () => {
    expect(pointToPercent(-50, 999, rect)).toEqual({ x: 0, y: 100 })
    // 100 + 0,3·400 = 220 → x 30 (làm tròn); 50 + 0,26·200 = 102 → y 26
    expect(pointToPercent(220, 102, rect)).toEqual({ x: 30, y: 26 })
  })

  it('khung rỗng không chia cho 0', () => {
    expect(pointToPercent(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 })
  })
})

describe('pointToAngle', () => {
  const cx = 200
  const cy = 200
  it('lên là 0, phải là 90, xuống là 180, trái là 270', () => {
    expect(pointToAngle(200, 100, cx, cy)).toBe(0)
    expect(pointToAngle(300, 200, cx, cy)).toBe(90)
    expect(pointToAngle(200, 300, cx, cy)).toBe(180)
    expect(pointToAngle(100, 200, cx, cy)).toBe(270)
  })

  it('chiều kim đồng hồ: từ lên sang phải tăng dần', () => {
    // góc 45 là phía trên bên phải
    expect(pointToAngle(271, 129, cx, cy)).toBe(45)
  })

  it('luôn trong 0..359 kể cả khi sát 360', () => {
    // phía trên hơi lệch về trái: 359,x độ, không được ra 360
    const a = pointToAngle(199.9, 100, cx, cy)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThan(360)
    expect(a).toBe(0)
  })
})
