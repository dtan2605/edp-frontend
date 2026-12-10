import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiFx } from '../src/api/aiEdit'
import { AiPanel } from '../src/editor/AiPanel'
import { effectsFromAi } from '../src/editor/commands/aiEdits'
import type { Ctx, EffectRef } from '../src/editor/commands/interpret'
import { MAX_EFFECTS } from '../src/editor/effectsEdit'
import { I18nProvider } from '../src/i18n'

// GĐ1d10c: chế độ AI đề xuất hiệu ứng (prompt v2, trường `effects`): chỉ áp khi Apply, một bước Undo.
// GĐ1d18: Ask AI gọi `ai-plan`; hiệu ứng hiện trong danh sách thay đổi và Apply đặt `recipe_after` (không còn hộp chọn từng hiệu ứng).

const ctxWith = (effects: EffectRef[] = []): Ctx => ({
  value: () => 0,
  spec: () => ({ min: -100, max: 100, step: 1, def: 0, digits: 0 }),
  effects,
})
const ref = (id: string, name: string, type: string, intensity: number): EffectRef => ({ id, name, type, area: 'whole', intensity })
const op = (over: Partial<AiFx>): AiFx => ({ preset: 'sunlight', action: 'add', color: 'none', from: 'none', amount: 'moderate', ...over })
const val = (changes: Array<{ path: string; value: number }>, path: string) => changes.find((c) => c.path === path)?.value

describe('effectsFromAi (đề xuất hiệu ứng từ kết quả AI)', () => {
  // GĐ1d13: Sunlight là nhóm nhiều hiệu ứng (không còn một hiệu ứng linear); màu của câu bị bỏ qua, hướng `right` đặt góc 90 và điểm mặt trời
  it('add sunlight từ bên phải: một đề xuất add của nhóm sunlight, hướng right (góc 90), cỡ 1', () => {
    const { proposals, skipped } = effectsFromAi([op({ color: 'warm', from: 'right' })], ctxWith())
    expect(skipped).toEqual([])
    expect(proposals).toHaveLength(1)
    const [p] = proposals
    expect(p).toMatchObject({ id: 'fx:0', op: 'add', presetId: 'sunlight', full: false })
    expect(p.changes).toEqual([])
    expect(p.look).toMatchObject({ id: 'sunlight', angle: 90, from: 'right', scale: 1, step: 0 })
  })

  it('stronger khi đã có nhóm Sunlight → đề xuất edit của nhóm (step +20), không có targetId', () => {
    const { proposals } = effectsFromAi([op({ action: 'stronger' })], ctxWith([ref('fx-a', 'Sunlight light', 'radial', 100), ref('fx-b', 'Sunlight glow', 'glow', 30)]))
    expect(proposals[0]).toMatchObject({ op: 'edit', presetId: 'sunlight', look: { id: 'sunlight', step: 20 } })
    expect(proposals[0].targetId).toBeUndefined()
  })

  it('remove khi chưa có hiệu ứng → vào skipped, không có đề xuất', () => {
    const bad = op({ action: 'remove', preset: 'vignette' })
    const { proposals, skipped } = effectsFromAi([bad], ctxWith())
    expect(proposals).toEqual([])
    expect(skipped).toEqual([bad])
  })

  it('ghép nhiều thao tác: id khác nhau theo chỉ số thao tác; thao tác bỏ không đề xuất vào skipped', () => {
    const ops = [op({ preset: 'vignette', action: 'add' }), op({ preset: 'grain', action: 'remove' }), op({ preset: 'fade', action: 'add', amount: 'slight' })]
    const { proposals, skipped } = effectsFromAi(ops, ctxWith())
    expect(proposals.map((p) => p.id)).toEqual(['fx:0', 'fx:2'])
    expect(proposals.map((p) => p.presetId)).toEqual(['vignette', 'fade'])
    expect(skipped).toEqual([ops[1]])
    // "nhẹ" khi thêm: cường độ bằng một nửa mẫu (Fade 30 → 15)
    expect(val(proposals[1].changes, 'intensity')).toBe(15)
  })

  it('vượt MAX_EFFECTS: các add vượt quá được đánh full', () => {
    const existing = Array.from({ length: MAX_EFFECTS - 1 }, (_, i) => ref(`e${i}`, `Other ${i}`, 'uniform', 10))
    const { proposals } = effectsFromAi([op({ preset: 'vignette' }), op({ preset: 'fade' })], ctxWith(existing))
    expect(proposals.map((p) => p.full)).toEqual([false, true])
  })
})

// ---------- AiPanel: hiện hiệu ứng, chỉ áp khi Apply ----------

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const fxBody = () => ({
  understood: 'Add a vignette.',
  scene: null,
  sliders: [],
  effects: [{ op: 'add', what: 'vignette', reason: '' }],
  skipped: [],
  unsupported: [],
  neutral: false,
  recipe_after: { version: 1, effects: [{ id: 'fx-v', type: 'vignette' }] },
  checks: [],
  outside_warning: null,
  timings: {},
})

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => reply(fxBody())))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AiPanel với đề xuất hiệu ứng', () => {
  it('hiện hiệu ứng trong danh sách thay đổi; chưa bấm Apply thì không áp; Apply đặt recipe_after một lần, không gọi onApply', async () => {
    const onApply = vi.fn()
    const onApplyRecipe = vi.fn()
    render(
      <I18nProvider initial="en">
        <AiPanel imageId="img-1" recipe={{ version: 1 }} ctx={ctxWith()} ai="ready" noPerson={false} canAddLayer hasLayer={() => true} onNeedMasks={vi.fn()} onApply={onApply} onApplyRecipe={onApplyRecipe} />
      </I18nProvider>,
    )
    fireEvent.change(screen.getByLabelText('Describe the look you want'), { target: { value: 'add a vignette' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }))

    expect(await screen.findByText(/Vignette/, { selector: 'li' })).toBeInTheDocument()
    expect(onApplyRecipe).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }))
    expect(onApplyRecipe).toHaveBeenCalledTimes(1)
    expect(onApplyRecipe).toHaveBeenCalledWith({ version: 1, effects: [{ id: 'fx-v', type: 'vignette' }] })
    expect(onApply).not.toHaveBeenCalled()
  })

  it('kết quả chỉ có hiệu ứng (neutral false) không hiện "không có gì để đổi"', async () => {
    render(
      <I18nProvider initial="en">
        <AiPanel imageId="img-1" recipe={{ version: 1 }} ctx={ctxWith()} ai="ready" noPerson={false} canAddLayer hasLayer={() => true} onNeedMasks={vi.fn()} onApply={vi.fn()} onApplyRecipe={vi.fn()} />
      </I18nProvider>,
    )
    fireEvent.change(screen.getByLabelText('Describe the look you want'), { target: { value: 'add a vignette' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }))
    expect(await screen.findByText(/Vignette/, { selector: 'li' })).toBeInTheDocument()
    expect(screen.queryByText('Nothing to change. Describe how you want the photo to look.')).toBeNull()
  })
})
