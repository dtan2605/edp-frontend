import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { interpret, type Ctx, type EffectProposal, type EffectRef } from '../src/editor/commands/interpret'
import { EffectsPanel } from '../src/editor/EffectsPanel'
import { addEffect, findEffect, type PresetId } from '../src/editor/effectsEdit'
import type { Recipe } from '../src/editor/recipeEdit'
import { I18nProvider } from '../src/i18n'

// GĐ1d10b Task 5 (web): mười mẫu lọc không gian và mẫu từ kiểu cũ (spec mục 4), giao diện thẻ và menu, lệnh từ khóa (spec mục 5).

const base = (): Recipe => ({ version: 1, base: { exposure: 0 } })
const fxOf = (r: Recipe, id: string) => findEffect(r, id) as Record<string, unknown>

describe('mẫu GĐ1d10b (spec mục 4)', () => {
  const table: Array<[PresetId, Record<string, unknown>]> = [
    ['glow', { type: 'glow', intensity: 60, color: { hue: 40, sat: 15, value: 100 }, shape: { radius: 30, threshold: 50 } }],
    ['soft', { type: 'soft', intensity: 30, shape: { radius: 25 } }],
    ['halation', { type: 'halation', intensity: 30, color: { hue: 12, sat: 85, value: 100 }, shape: { radius: 40, threshold: 80 } }],
    ['rays', { type: 'rays', intensity: 70, color: { hue: 45, sat: 25, value: 100 }, shape: { x: 80, y: 15, length: 50, threshold: 60 } }],
    ['chroma', { type: 'chroma', intensity: 40 }],
    ['mist', { type: 'linear', blend: 'normal', intensity: 25, color: { hue: 0, sat: 0, value: 100 }, shape: { angle: 180, reach: 80 } }],
    // GĐ1d13: Golden hour đổi sang relight, cường độ 70, follow 60
    ['goldenhour', { type: 'linear', blend: 'relight', intensity: 70, color: { hue: 32, sat: 70, value: 100 }, shape: { angle: 60, follow: 60 } }],
    ['moody', { type: 'uniform', blend: 'multiply', intensity: 40, color: { hue: 215, sat: 35, value: 85 } }],
    ['bluehour', { type: 'linear', blend: 'screen', intensity: 30, color: { hue: 220, sat: 55, value: 100 }, shape: { angle: 0 } }],
  ]
  for (const [id, want] of table) {
    it(`${id}: đúng kiểu và tham số`, () => {
      expect(fxOf(addEffect(base(), id), 'fx1')).toMatchObject({ opacity: 100, ...want })
    })
  }

  it('bgblur: blur, intensity 100, radius 40, vùng Background feather 15', () => {
    const e = fxOf(addEffect(base(), 'bgblur'), 'fx1')
    expect(e).toMatchObject({ type: 'blur', opacity: 100, intensity: 100, shape: { radius: 40 } })
    expect(e.mask).toEqual({ type: 'background', invert: false, feather: 15, expand: 0 })
  })
})

// ---------- thẻ ----------

const plain = (): Recipe => base()
const withFx = (...presets: PresetId[]): Recipe => presets.reduce((r, p) => addEffect(r, p), plain())

function panel(recipe: Recipe) {
  const cb = { onEdit: vi.fn(), onCommit: vi.fn(), onSelect: vi.fn() }
  render(
    <I18nProvider initial="en">
      <EffectsPanel recipe={recipe} personLocked={false} selected={null} {...cb} />
    </I18nProvider>,
  )
  return cb
}

// GĐ1d16: dòng hiệu ứng đóng sẵn; mở dòng, rồi "Cài đặt thêm" để thấy Blend và các thanh khác; đĩa màu nằm sau ô màu (swatch)
const openRow = (id: string) => fireEvent.click(document.querySelector(`[data-effect="${id}"] .fx-row-toggle`) as HTMLElement)
const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'More settings' }))

describe('thẻ hiệu ứng: Blend và màu theo kiểu', () => {
  it('kiểu không gian (glow, rays) ẩn Blend, còn ô Color', () => {
    panel(withFx('glow'))
    openRow('fx1')
    openMore()
    expect(screen.queryByLabelText('Blend')).toBeNull()
    expect(screen.getByRole('button', { name: 'Color' })).toBeInTheDocument()
    expect(screen.getByLabelText('Threshold', { selector: 'input[type="range"]' })).toHaveValue('50')
  })

  it('rays có Length và Threshold, không Blend', () => {
    panel(withFx('rays'))
    openRow('fx1')
    openMore()
    expect(screen.queryByLabelText('Blend')).toBeNull()
    expect(screen.getByLabelText('Length', { selector: 'input[type="range"]' })).toHaveValue('50')
    expect(screen.getByRole('button', { name: 'Color' })).toBeInTheDocument()
  })

  it('soft và blur không có Blend và cũng không có ô Color; soft có Radius', () => {
    panel(withFx('soft', 'bgblur'))
    expect(screen.queryByLabelText('Blend')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
    expect(screen.getAllByLabelText('Radius', { selector: 'input[type="range"]' })).toHaveLength(2) // soft và blur đều có Radius
  })

  it('kiểu cũ (Sunlight) vẫn có Blend và ô Color', () => {
    panel(withFx('sunlight'))
    openRow('fx1')
    openMore()
    expect(screen.getByLabelText('Blend')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Color' })).toBeInTheDocument()
  })
})

describe('menu Add effect có mẫu mới', () => {
  it('nhóm Light và Look có đủ mục GĐ1d10b', () => {
    panel(plain())
    fireEvent.click(screen.getByRole('button', { name: '+ Add effect' }))
    const light = screen.getByRole('group', { name: 'Light' })
    for (const name of ['Glow', 'Halation', 'Light rays', 'Mist', 'Golden hour', 'Blue hour']) expect(within(light).getByRole('button', { name })).toBeInTheDocument()
    const look = screen.getByRole('group', { name: 'Look' })
    for (const name of ['Soft focus', 'Background blur', 'Chromatic aberration', 'Moody tint']) expect(within(look).getByRole('button', { name })).toBeInTheDocument()
  })
})

// ---------- lệnh câu chữ ----------

const ctx = (effects: EffectRef[] = []): Ctx => ({ value: () => 0, spec: () => ({ min: -100, max: 100, step: 1, def: 0, digits: 0 }), effects })
const fx = (text: string, effects: EffectRef[] = []): EffectProposal[] => interpret(text, ctx(effects)).effects
const one = (text: string, effects: EffectRef[] = []): EffectProposal => {
  const list = fx(text, effects)
  expect(list, `một đề xuất cho "${text}"`).toHaveLength(1)
  return list[0]
}

describe('lệnh từ khóa GĐ1d10b', () => {
  it('"add a glow" ra glow (không còn là halo)', () => {
    expect(one('add a glow')).toMatchObject({ op: 'add', presetId: 'glow' })
  })

  it('"blur the background" và "làm mờ nền" ra Background blur, cần mặt nạ Người', () => {
    expect(one('blur the background')).toMatchObject({ op: 'add', presetId: 'bgblur', needsPerson: true })
    expect(one('lam mo nen')).toMatchObject({ op: 'add', presetId: 'bgblur', needsPerson: true })
  })

  it('"xóa phông" là thêm Background blur (không phải bỏ); "bỏ background blur" là bỏ', () => {
    expect(one('xoa phong')).toMatchObject({ op: 'add', presetId: 'bgblur' })
    const ref: EffectRef = { id: 'fx1', name: 'Background blur', type: 'blur', area: 'background', intensity: 100 }
    expect(one('bo background blur', [ref])).toMatchObject({ op: 'remove', presetId: 'bgblur', targetId: 'fx1' })
  })

  // GĐ1d14: "tia sáng", "tia nắng", "light rays" gọi nhóm Light shafts (không còn mẫu rays đơn)
  it('"thêm tia sáng từ bên phải": nhóm Light shafts hướng right', () => {
    const p = one('them tia sang tu ben phai')
    expect(p).toMatchObject({ op: 'add', presetId: 'shafts', look: { id: 'shafts', from: 'right' } })
  })

  it('"tia nắng" là Light shafts, "nắng" đứng riêng vẫn là Sunlight', () => {
    expect(one('add tia nang')).toMatchObject({ presetId: 'shafts' })
    expect(one('add nang')).toMatchObject({ presetId: 'sunlight' })
  })

  it('cụm mới: soft focus, golden hour, blue hour, chromatic aberration, mist, moody', () => {
    expect(one('add soft focus')).toMatchObject({ presetId: 'soft' })
    expect(one('add golden hour')).toMatchObject({ presetId: 'goldenhour' })
    expect(one('add blue hour')).toMatchObject({ presetId: 'bluehour' })
    expect(one('add chromatic aberration')).toMatchObject({ presetId: 'chroma' })
    expect(one('add fog')).toMatchObject({ presetId: 'mist' })
    expect(one('add tong tram')).toMatchObject({ presetId: 'moody' })
  })

  it('"make it clearer" và "blur" đứng riêng KHÔNG ra hiệu ứng', () => {
    expect(interpret('make it clearer', ctx()).effects).toEqual([])
    const r = interpret('blur', ctx())
    expect(r.effects).toEqual([])
    expect(r.unrecognized).toEqual(['blur'])
  })
})
