import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { CommandBox, type AiState } from '../src/editor/CommandBox'
import type { CmdScope, Ctx } from '../src/editor/commands/interpret'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine } from '../src/editor/engine'
import type { Masks } from '../src/editor/f16'
import type { Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import type { MasksApi } from '../src/editor/useEditorSession'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// Lệnh câu chữ (spec GĐ1d6c4 mục 3): đề xuất, xác nhận, hoàn tác, không mạng.
const fetchSpy = vi.fn()
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData: vi.fn() })) as unknown as HTMLCanvasElement['getContext'])
  fetchSpy.mockReset()
  fetchSpy.mockImplementation(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fetchSpy)
  try {
    window.localStorage.clear()
  } catch {
    // không có localStorage: bỏ qua
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

// ---------- CommandBox đứng riêng ----------

const ctx: Ctx = { value: () => 0, spec: (_s: CmdScope, key: string) => (key === 'exposure' ? { min: -5, max: 5, step: 0.05, def: 0, digits: 2 } : { min: -100, max: 100, step: 1, def: 0, digits: 0 }) }

function box(over: Partial<{ ai: AiState; noPerson: boolean; canAddLayer: boolean; hasLayer: (s: CmdScope) => boolean }> = {}, lang: 'en' | 'vi' = 'en') {
  const cb = { onApply: vi.fn(), onNeedMasks: vi.fn() }
  const utils = render(
    <I18nProvider initial={lang}>
      <CommandBox ctx={ctx} ai={over.ai ?? 'ready'} noPerson={over.noPerson ?? false} canAddLayer={over.canAddLayer ?? true} hasLayer={over.hasLayer ?? (() => true)} {...cb} />
    </I18nProvider>,
  )
  return { ...utils, ...cb }
}
const type = (text: string) => {
  fireEvent.change(screen.getByLabelText('Command'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Interpret' }))
}

describe('CommandBox', () => {
  it('"da đỏ quá" hiện hai dòng đề xuất (Red và Orange saturation của Skin), chưa gọi onApply (AC-FR-021-01, AC-FR-022-01)', () => {
    const { onApply } = box()
    type('da đỏ quá')
    expect(screen.getByText(/Proposed changes/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Skin: Red saturation' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Skin: Orange saturation' })).toBeChecked()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('Apply gửi các dòng đã chọn với giá trị (đã sửa); bỏ chọn một dòng thì không gửi dòng đó; sau Apply bảng đóng và ô nhập rỗng', () => {
    const { onApply } = box()
    type('da đỏ quá')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Skin: Orange saturation' }))
    fireEvent.change(screen.getByLabelText('New value for Skin: Red saturation'), { target: { value: '-40' } })
    expect(screen.getByRole('button', { name: 'Apply (1)' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith([{ scope: 'skin', key: 'hsl-red-sat', to: -40 }], [])
    expect(screen.queryByText(/Proposed changes/)).toBeNull()
    expect(screen.getByLabelText('Command')).toHaveValue('')
  })

  it('Cancel (và Esc) bỏ đề xuất, không gọi onApply', () => {
    const { onApply } = box()
    type('nền sáng hơn')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/Proposed changes/)).toBeNull()
    type('nền sáng hơn')
    fireEvent.keyDown(screen.getByLabelText('Command'), { key: 'Escape' })
    expect(screen.queryByText(/Proposed changes/)).toBeNull()
    expect(screen.getByLabelText('Command')).toHaveValue('')
    expect(onApply).not.toHaveBeenCalled()
  })

  it('câu không hiểu: thông báo, câu mẫu theo ngôn ngữ giao diện (bấm câu mẫu điền vào ô), không có Apply (AC-FR-021-02)', () => {
    box()
    type('hello world')
    expect(screen.getByText(/I did not understand that, so nothing was changed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'warmer' }))
    expect(screen.getByLabelText('Command')).toHaveValue('warmer')
  })

  it('giao diện tiếng Việt: nhãn, câu mẫu tiếng Việt; câu tiếng Anh vẫn hiểu', () => {
    box({}, 'vi')
    fireEvent.change(screen.getByLabelText('Lệnh'), { target: { value: 'xyz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Diễn giải' }))
    expect(screen.getByRole('button', { name: 'da đỏ quá' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Lệnh'), { target: { value: 'make the background brighter' } })
    fireEvent.click(screen.getByRole('button', { name: 'Diễn giải' }))
    expect(screen.getByRole('checkbox', { name: /Background|Nền/ })).toBeChecked()
  })

  it('hiểu một phần: đề xuất phần hiểu được và nêu phần chưa hiểu', () => {
    box()
    type('da đỏ quá và xyz abc')
    expect(screen.getByText('Not understood: xyz abc')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  it('thanh chưa hỗ trợ theo vùng, ảnh không có người, mặt nạ lỗi, đủ 16 lớp, đang tìm vùng: dòng bị khóa kèm lý do và không tính vào Apply', () => {
    const a = box()
    type('nền tăng tương phản')
    expect(screen.getByText('Cannot be set per area yet; use Whole photo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeDisabled()
    a.unmount()
    const b = box({ noPerson: true })
    type('da sáng hơn')
    expect(screen.getByText(/No person found: draw a new area instead/)).toBeInTheDocument()
    b.unmount()
    const c = box({ ai: 'failed' })
    type('da sáng hơn')
    expect(screen.getByText(/This area is not available/)).toBeInTheDocument()
    c.unmount()
    const d = box({ canAddLayer: false, hasLayer: () => false })
    type('da sáng hơn')
    expect(screen.getByText('The limit of 16 layers is reached')).toBeInTheDocument()
    d.unmount()
    box({ ai: 'loading' })
    type('da sáng hơn')
    expect(screen.getAllByText('Finding the region…').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Apply/ })).toBeDisabled()
  })

  it('yêu cầu mặt nạ AI chỉ khi có đề xuất trên Da, Nền, Người; lệnh toàn ảnh thì không', () => {
    const a = box()
    type('ấm hơn')
    expect(a.onNeedMasks).not.toHaveBeenCalled()
    type('da ấm hơn')
    expect(a.onNeedMasks).toHaveBeenCalledTimes(1)
  })

  it('không có yêu cầu mạng nào trong cả luồng diễn giải và áp dụng', () => {
    const { onApply } = box()
    type('da đỏ quá')
    fireEvent.click(screen.getByRole('button', { name: /^Apply/ }))
    type('rubbish')
    expect(onApply).toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

// ---------- Editor giả: Recipe không đổi trước Apply, một bước Undo ----------

const image: ImageItem = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }
const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })

function fakeEngine() {
  const calls: Array<{ recipe: Recipe; half: boolean }> = []
  const engine: EditorEngine & { calls: typeof calls } = {
    calls,
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: () => new Float32Array(16),
    maskGrid: () => [4, 4],
    render: async (json, half) => {
      calls.push({ recipe: JSON.parse(json) as Recipe, half })
      return new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4)
    },
    imageSizes: () => [800, 600, 400, 300],
    estimateWb: () => estimate,
    dispose: vi.fn(),
  }
  return engine
}
function fakeSave() {
  const puts: Array<{ recipe: Recipe; base: number }> = []
  let revision = 4
  const api: SaveApi = {
    put: async (_id, recipe, base) => {
      puts.push({ recipe, base })
      revision += 1
      return { revision, recipe, clamped: [] } satisfies PutResult
    },
  }
  return { api, puts }
}
const masksOf = (person: number): MasksApi => ({ status: 'ready', data: { width: 4, height: 4, skin: new Float32Array(16).fill(0.5), person: new Float32Array(16).fill(person) } as Masks, epoch: 0, load: vi.fn() })

function mountEditor(recipe: Recipe, person = 1) {
  const engine = fakeEngine()
  const save = fakeSave()
  // GĐ1d11b vòng 2 và GĐ1d16: ô Command nằm trong "Quick command" (cuối thẻ Ask AI, thu gọn): mở thẻ và mở mục đó trước khi thao tác
  window.localStorage.setItem('edp.editor.tab', 'ask')
  render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(recipe)} themeLabel="Elegant" engine={engine} estimate={estimate} masks={masksOf(person)} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  fireEvent.click(screen.getByText('Quick command (works offline)'))
  return { engine, save }
}
const last =(e: ReturnType<typeof fakeEngine>) => e.calls[e.calls.length - 1].recipe
const ask = (text: string) => {
  fireEvent.change(screen.getByLabelText('Command'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Interpret' }))
}

describe('Editor với lệnh câu chữ', () => {
  it('"da đỏ quá": Recipe không đổi và không lưu trước Apply; Apply tạo lớp Da với hai dải âm trong một bước Undo; Undo trả về Recipe cũ (AC-FR-022-01, AC-FR-022-02)', async () => {
    const m = mountEditor(plain())
    await advance(IDLE_FULL_MS + 20)
    const before = last(m.engine)
    ask('da đỏ quá')
    await advance(AUTOSAVE_MS + 100)
    expect(m.save.puts).toHaveLength(0)
    expect(last(m.engine)).toEqual(before)
    expect(screen.getByRole('checkbox', { name: 'Skin: Red saturation' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }))
    await advance(IDLE_FULL_MS + 20)
    const layers = last(m.engine).layers as Array<Record<string, any>>
    expect(layers).toHaveLength(1)
    expect(layers[0].mask.type).toBe('skin')
    expect(layers[0].adjust.hsl.red.sat).toBe(-25)
    expect(layers[0].adjust.hsl.orange.sat).toBe(-25)
    await advance(AUTOSAVE_MS + 100)
    expect(m.save.puts).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(last(m.engine)).toEqual(before)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled() // đúng một bước
  })

  it('lệnh nhiều thay đổi ("nền sáng hơn và ít bão hòa hơn", "ấm hơn") áp trong một bước Undo; Kelvin toàn ảnh chuyển sang Manual', async () => {
    const m = mountEditor(plain())
    await advance(IDLE_FULL_MS + 20)
    ask('nền sáng hơn và ít bão hòa hơn')
    fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }))
    await advance(IDLE_FULL_MS + 20)
    const bg = (last(m.engine).layers as Array<Record<string, any>>)[0]
    expect([bg.mask.type, bg.adjust.exposure, bg.adjust.saturation]).toEqual(['background', 0.3, -20])
    ask('ấm hơn')
    fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }))
    await advance(IDLE_FULL_MS + 20)
    const wb = (last(m.engine).base as { wb: { mode: string; kelvin: number } }).wb
    expect(wb.mode).toBe('manual')
    expect(wb.kelvin).toBeGreaterThan(estimate.kelvin)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(((last(m.engine).base as { wb: { mode: string } }).wb).mode).toBe('as_shot')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(last(m.engine).layers).toBeUndefined()
  })

  it('ảnh không có người: lệnh về da bị khóa kèm gợi ý vẽ vùng mới, Recipe không đổi', async () => {
    const m = mountEditor(plain(), 0)
    await advance(IDLE_FULL_MS + 20)
    ask('da sáng hơn')
    expect(screen.getByText(/No person found: draw a new area instead/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply (0)' })).toBeDisabled()
    await advance(AUTOSAVE_MS + 100)
    expect(m.save.puts).toHaveLength(0)
  })

  it('câu không hiểu không đổi gì và không gọi mạng', async () => {
    const m = mountEditor(plain())
    await advance(IDLE_FULL_MS + 20)
    const before = last(m.engine)
    const calls = fetchSpy.mock.calls.length
    ask('make it pop')
    expect(screen.getByText(/I did not understand that/)).toBeInTheDocument()
    await advance(AUTOSAVE_MS + 100)
    expect(m.save.puts).toHaveLength(0)
    expect(last(m.engine)).toEqual(before)
    expect(fetchSpy.mock.calls.length).toBe(calls)
  })
})
