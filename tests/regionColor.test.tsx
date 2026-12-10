import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RegionPanel } from '../src/editor/RegionPanel'
import type { Recipe } from '../src/editor/recipeEdit'
import { getRegionValue, regionHslBandModified, regionHslKey, regionModified, regionSpec, setRegionValue } from '../src/editor/regions'
import { I18nProvider } from '../src/i18n'

// Chỉnh màu theo vùng (spec GĐ1d6c3c): Saturation, Vibrance, HSL.
const plain = (): Recipe => ({ version: 1, base: { exposure: 0 } })
const skin = (adjust: Record<string, unknown>): Recipe => ({ ...plain(), layers: [{ id: 'auto-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust }] })

describe('regions.ts: saturation, vibrance, HSL', () => {
  it('khoảng và mặc định: saturation, vibrance và mỗi giá trị HSL −100…+100, mặc định 0', () => {
    for (const k of ['saturation', 'vibrance', regionHslKey('orange', 'sat')] as const) {
      expect(regionSpec(k)).toMatchObject({ min: -100, max: 100, def: 0 })
    }
  })

  it('đọc từ lớp: giá trị thiếu là 0; saturation và HSL theo đường adjust', () => {
    expect(getRegionValue(plain(), 'skin', 'saturation')).toBe(0)
    const r = skin({ saturation: -30, vibrance: 12, hsl: { orange: { sat: -80, hue: 5 }, blue: { lum: 25 } } })
    expect(getRegionValue(r, 'skin', 'saturation')).toBe(-30)
    expect(getRegionValue(r, 'skin', 'vibrance')).toBe(12)
    expect(getRegionValue(r, 'skin', regionHslKey('orange', 'sat'))).toBe(-80)
    expect(getRegionValue(r, 'skin', regionHslKey('orange', 'hue'))).toBe(5)
    expect(getRegionValue(r, 'skin', regionHslKey('blue', 'lum'))).toBe(25)
    expect(getRegionValue(r, 'skin', regionHslKey('red', 'lum'))).toBe(0)
  })

  it('ghi: vùng AI chưa có lớp thì tạo lớp ở lần chỉnh đầu với đúng đường adjust; kẹp về khoảng', () => {
    const r = setRegionValue(plain(), 'skin', regionHslKey('orange', 'sat'), -250)
    const layer = (r.layers as Array<Record<string, any>>)[0]
    expect(layer.mask).toEqual({ type: 'skin' })
    expect(layer.adjust).toEqual({ hsl: { orange: { sat: -100 } } })
    const s = setRegionValue(plain(), 'background', 'saturation', 40)
    expect((s.layers as Array<Record<string, any>>)[0].adjust).toEqual({ saturation: 40 })
    // bằng mặc định thì không tạo lớp
    const same = plain()
    expect(setRegionValue(same, 'skin', 'vibrance', 0)).toBe(same)
  })

  it('ghi vào lớp có sẵn giữ các trường khác (Exposure, dải HSL khác) và tự bật lại lớp đã tắt', () => {
    const base = skin({ exposure: 0.5, hsl: { orange: { sat: -10 } } })
    ;(base.layers as Array<Record<string, any>>)[0].enabled = false
    const r = setRegionValue(base, 'skin', regionHslKey('green', 'lum'), 30)
    const l = (r.layers as Array<Record<string, any>>)[0]
    expect(l.enabled).toBe(true)
    expect(l.adjust).toEqual({ exposure: 0.5, hsl: { orange: { sat: -10 }, green: { lum: 30 } } })
  })

  it('regionModified và regionHslBandModified tính cả màu; lớp tắt thì không', () => {
    expect(regionModified(plain(), 'skin')).toBe(false)
    expect(regionModified(skin({ saturation: 5 }), 'skin')).toBe(true)
    expect(regionModified(skin({ hsl: { aqua: { hue: 3 } } }), 'skin')).toBe(true)
    expect(regionModified(skin({ vibrance: 0, hsl: { aqua: { hue: 0 } } }), 'skin')).toBe(false)
    expect(regionHslBandModified(skin({ hsl: { aqua: { hue: 3 } } }), 'skin', 'aqua')).toBe(true)
    expect(regionHslBandModified(skin({ hsl: { aqua: { hue: 3 } } }), 'skin', 'red')).toBe(false)
    const off = skin({ saturation: 5 })
    ;(off.layers as Array<Record<string, any>>)[0].enabled = false
    expect(regionModified(off, 'skin')).toBe(false)
  })
})

function panel(recipe: Recipe) {
  const cb = { onDrag: vi.fn(), onCommit: vi.fn(), onSet: vi.fn(), onReset: vi.fn(), onToggle: vi.fn(), onRemove: vi.fn() }
  const utils = render(
    <I18nProvider initial="en">
      <RegionPanel recipe={recipe} target="skin" finding={false} {...cb} />
    </I18nProvider>,
  )
  return { cb, ...utils }
}
const range = (label: string) => screen.getByLabelText(label, { selector: 'input[type="range"]' }) as HTMLInputElement

describe('RegionPanel: Saturation, Vibrance và nhóm HSL', () => {
  it('có các thanh Exposure, Warmth, Saturation, Vibrance, Opacity và nhóm HSL đóng sẵn', () => {
    panel(plain())
    for (const l of ['Exposure', 'Warmth', 'Saturation', 'Vibrance', 'Opacity']) expect(range(l)).toBeInTheDocument()
    expect(document.querySelector('[data-group="regionHsl"]')).not.toHaveAttribute('open')
  })

  it('kéo Saturation và Vibrance gửi onDrag với khóa tương ứng; nhấp đúp gửi onReset', () => {
    const { cb } = panel(skin({ saturation: -20 }))
    expect(range('Saturation')).toHaveValue('-20')
    fireEvent.change(range('Saturation'), { target: { value: '-55' } })
    expect(cb.onDrag).toHaveBeenCalledWith('saturation', -55)
    fireEvent.change(range('Vibrance'), { target: { value: '30' } })
    expect(cb.onDrag).toHaveBeenCalledWith('vibrance', 30)
    fireEvent.doubleClick(range('Vibrance'))
    expect(cb.onReset).toHaveBeenCalledWith('vibrance')
  })

  it('HSL: mở nhóm, chọn dải bằng ô màu, ba thanh của dải; kéo gửi khóa hsl-<dải>-<giá trị>; ô có chấm khi dải khác 0', () => {
    const { cb } = panel(skin({ hsl: { orange: { sat: -60 } } }))
    fireEvent.click(screen.getByText('HSL'))
    expect(document.querySelector('[data-group="regionHsl"]')).toHaveAttribute('open')
    const chips = within(screen.getByRole('radiogroup', { name: 'Color range' }))
    expect(chips.getAllByRole('radio')).toHaveLength(8)
    // dải mặc định là Orange: thấy giá trị −60
    expect(range('Orange saturation')).toHaveValue('-60')
    fireEvent.change(range('Orange hue'), { target: { value: '12' } })
    expect(cb.onDrag).toHaveBeenLastCalledWith('hsl-orange-hue', 12)
    fireEvent.click(chips.getByRole('radio', { name: 'Blue' }))
    fireEvent.change(range('Blue luminance'), { target: { value: '25' } })
    expect(cb.onDrag).toHaveBeenLastCalledWith('hsl-blue-lum', 25)
    expect(document.querySelector('.hsl-dot[data-band="orange"]')).not.toBeNull()
    expect(document.querySelector('.hsl-dot[data-band="blue"]')).toBeNull()
    expect(document.querySelector('[data-group="regionHsl"] .group-dot')).not.toBeNull()
  })

  it('đủ 16 lớp mà vùng chưa có lớp: các thanh (kể cả HSL) bị khóa', () => {
    const layers = Array.from({ length: 16 }, (_, i) => ({ id: `area-${i}`, enabled: true, opacity: 100, mask: { type: 'brush' }, adjust: {} }))
    const full: Recipe = { ...plain(), layers }
    panel(full)
    expect(range('Saturation')).toBeDisabled()
    fireEvent.click(screen.getByText('HSL'))
    expect(range('Orange hue')).toBeDisabled()
  })
})
