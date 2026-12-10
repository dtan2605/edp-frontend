import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ScopeBar } from '../src/editor/ScopeBar'
import { interpret, type Ctx } from '../src/editor/commands/interpret'
import type { Masks } from '../src/editor/f16'
import type { Recipe } from '../src/editor/recipeEdit'
import { findRegionLayer, needsAiMasks, REGIONS, regionPlane, setRegionValue } from '../src/editor/regions'
import { I18nProvider } from '../src/i18n'
import enMsg from '../src/i18n/en.json'
import viMsg from '../src/i18n/vi.json'

// Vùng Quần áo (spec GĐ1d9a, Task 2): đi cùng đường với Da và Nền.

describe('vùng Quần áo (regions)', () => {
  it('REGIONS có clothes; lớp auto-clothes được tìm theo kiểu mặt nạ, không theo id', () => {
    expect(REGIONS).toContain('clothes')
    const r: Recipe = { layers: [{ id: 'auto-clothes', enabled: true, opacity: 100, mask: { type: 'clothes' }, adjust: {} }] }
    expect(findRegionLayer(r, 'clothes')?.id).toBe('auto-clothes')
    expect(needsAiMasks(r)).toBe(true)
  })

  it('chỉnh lần đầu tạo lớp region-clothes với mask.type clothes', () => {
    const out = setRegionValue({}, 'clothes', 'exposure', 0.5)
    expect(out.layers).toEqual([{ id: 'region-clothes', enabled: true, opacity: 100, mask: { type: 'clothes' }, adjust: { exposure: 0.5 } }])
  })

  it('lớp clothes đang tắt không cần mặt nạ AI; lớp đang bật thì cần', () => {
    const off: Recipe = { layers: [{ id: 'region-clothes', enabled: false, mask: { type: 'clothes' }, adjust: {} }] }
    expect(needsAiMasks(off)).toBe(false)
  })

  it('mặt phẳng lớp phủ của Quần áo là mặt phẳng clothes của mặt nạ', () => {
    const m: Masks = { width: 2, height: 2, skin: new Float32Array(4), person: new Float32Array(4), clothes: new Float32Array([0.25, 0.5, 0.75, 1]) }
    expect(Array.from(regionPlane(m, 'clothes'))).toEqual([0.25, 0.5, 0.75, 1])
  })
})

describe('lệnh từ khóa vùng Quần áo', () => {
  const ctx: Ctx = { value: () => 0, spec: () => ({ min: -5, max: 5, step: 0.05, def: 0, digits: 2 }) }

  it('"áo sáng hơn" và "make the shirt brighter" thành Exposure + của vùng clothes', () => {
    const vi = interpret('áo sáng hơn', ctx).proposals
    expect(vi).toMatchObject([{ scope: 'clothes', key: 'exposure', from: 0, to: 0.3 }])
    const en = interpret('make the shirt brighter', ctx).proposals
    expect(en).toMatchObject([{ scope: 'clothes', key: 'exposure', from: 0, to: 0.3 }])
  })
})

describe('bộ chọn phạm vi có Quần áo', () => {
  it('năm nút radio (Quần áo, GĐ1d9a); Quần áo bị khóa khi vùng AI bị khóa', () => {
    const bar = (locked: boolean) => (
      <I18nProvider initial="en">
        <ScopeBar scope="whole" recipe={{}} regionsLocked={locked} onChange={() => {}} onAddArea={() => {}} canAddArea />
      </I18nProvider>
    )
    const { unmount } = render(bar(false))
    const group = screen.getByRole('radiogroup', { name: 'Area to adjust' })
    expect(within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['whole', 'skin', 'background', 'subject', 'clothes'])
    expect((within(group).getByRole('radio', { name: 'Clothes' }) as HTMLInputElement).disabled).toBe(false)
    unmount()
    render(bar(true))
    expect((within(screen.getByRole('radiogroup')).getByRole('radio', { name: 'Clothes' }) as HTMLInputElement).disabled).toBe(true)
  })

  it('chuỗi EN và VI đủ cặp', () => {
    expect(enMsg['editor.scope.clothes']).toBe('Clothes')
    expect(viMsg['editor.scope.clothes']).toBe('Quần áo')
  })
})
