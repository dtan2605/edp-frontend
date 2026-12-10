import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine } from '../src/editor/engine'
import { getControl, hslId, type Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// Nhóm HSL và Chi tiết của Editor (spec GĐ1d6c2a). Bộ khung dựng Editor giả theo `editorUi.test.tsx`.
const putImageData = vi.fn()
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  putImageData.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData })) as unknown as HTMLCanvasElement['getContext'])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })))
})
// GĐ1d11b: Editor mở sẵn thẻ 'adjust' (điều khiển nằm trong thẻ ẩn bị loại khỏi truy vấn; khẳng định giữ nguyên)
beforeEach(() => {
  window.localStorage.setItem('edp.editor.tab', 'adjust')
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

const baseRecipe = (): Recipe => ({
  version: 1,
  base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } },
  tone: { contrast: 6 },
  color: { vibrance: 8 },
})
const image: ImageItem = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }

interface FakeEngine extends EditorEngine {
  calls: Array<{ recipe: Recipe; half: boolean }>
}
function fakeEngine(): FakeEngine {
  const calls: FakeEngine['calls'] = []
  return {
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
    imageSizes: () => [8, 6, 4, 3],
    estimateWb: () => estimate,
    dispose: vi.fn(),
  }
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

function mount(recipe: Recipe = baseRecipe()) {
  const engine = fakeEngine()
  const save = fakeSave()
  const tree = (
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(recipe)} themeLabel="Elegant" engine={engine} estimate={estimate} masks={{ status: 'idle', data: null, epoch: 0, load: vi.fn() }} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>
  )
  const utils = render(tree)
  return { engine, save, tree, ...utils }
}

const group = (container: HTMLElement, id: string) => container.querySelector(`details[data-group="${id}"]`) as HTMLDetailsElement
const toggle = (container: HTMLElement, id: string) => fireEvent.click(group(container, id).querySelector('summary') as HTMLElement)
const range = (label: string) => screen.getByLabelText(label, { selector: 'input[type="range"]' }) as HTMLInputElement
const drag = (label: string, value: number) => fireEvent.change(range(label), { target: { value: String(value) } })
const release = (label: string) => fireEvent.pointerUp(range(label))
const last = (e: FakeEngine) => e.calls[e.calls.length - 1]
const detailOf = (r: Recipe) => (r as Record<string, unknown>).detail

describe('Editor: nhóm thu gọn', () => {
  // GĐ1d16 mục 3.2: chỉ Cơ bản mở sẵn; các nhóm khác đóng sẵn (trước GĐ1d16 Tông và Màu mở sẵn)
  it('sáu nhóm (GĐ1d16): chỉ Basic mở sẵn; Tone, Color, HSL, Color grading, Detail đóng sẵn', () => {
    const { container } = mount()
    const titles = [...container.querySelectorAll('details.control-group > summary')].map((s) => s.textContent?.replace('has changes', '').trim())
    expect(titles).toEqual(['Basic', 'Tone', 'Color', 'HSL', 'Color grading', 'Detail'])
    expect(['basic', 'tone', 'color', 'hsl', 'grade', 'detail'].map((g) => group(container, g).open)).toEqual([true, false, false, false, false, false])
  })

  it('bấm tiêu đề mở hoặc đóng và nhớ lại (localStorage) khi dựng lại Editor', () => {
    const first = mount()
    toggle(first.container, 'hsl')
    toggle(first.container, 'tone')
    expect(group(first.container, 'hsl').open).toBe(true)
    expect(group(first.container, 'tone').open).toBe(true)
    expect(JSON.parse(window.localStorage.getItem('edp.editor.groups') ?? '{}')).toMatchObject({ hsl: true, tone: true, basic: true })
    first.unmount()
    const second = mount()
    expect(group(second.container, 'hsl').open).toBe(true)
    expect(group(second.container, 'tone').open).toBe(true)
  })

  it('localStorage hỏng hoặc bị chặn: vẫn dùng được với mặc định', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bị chặn')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bị chặn')
    })
    const { container } = mount()
    expect(group(container, 'hsl').open).toBe(false)
    toggle(container, 'detail')
    expect(group(container, 'detail').open).toBe(true)
  })

  it('chấm "có thay đổi" ở tiêu đề nhóm có giá trị khác mặc định (Tone có contrast 6, Color có vibrance 8)', () => {
    const { container } = mount()
    const dotted = (g: string) => within(group(container, g).querySelector('summary') as HTMLElement).queryByText('has changes') !== null
    expect(['basic', 'tone', 'color', 'hsl', 'detail'].map(dotted)).toEqual([false, true, true, false, false])
  })
})

describe('Editor: HSL', () => {
  it('8 ô màu là nhóm radio "Color range"; mặc định Red; chọn dải đổi 3 thanh theo dải', () => {
    const { container } = mount()
    toggle(container, 'hsl')
    const radios = within(screen.getByRole('radiogroup', { name: 'Color range' })).getAllByRole('radio')
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'])
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'])
    expect((radios[0] as HTMLInputElement).checked).toBe(true)
    expect(range('Red hue')).toBeInTheDocument()
    expect(range('Red saturation')).toBeInTheDocument()
    expect(range('Red luminance')).toBeInTheDocument()
    expect(screen.getByText('Red', { selector: '.hsl-band-name' })).toBeInTheDocument() // tên dải bằng chữ
    fireEvent.click(radios[1])
    expect(range('Orange hue')).toHaveAttribute('min', '-100')
    expect(range('Orange hue')).toHaveAttribute('max', '100')
    expect(screen.queryByLabelText('Red hue', { selector: 'input[type="range"]' })).toBeNull()
  })

  it('mũi tên chuyển dải bằng bàn phím', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { container } = mount()
    toggle(container, 'hsl')
    const group8 = screen.getByRole('radiogroup', { name: 'Color range' })
    const red = within(group8).getByRole('radio', { name: 'Red' })
    red.focus()
    await user.keyboard('{ArrowRight}')
    expect((within(group8).getByRole('radio', { name: 'Orange' }) as HTMLInputElement).checked).toBe(true)
    expect(range('Orange saturation')).toBeInTheDocument()
  })

  it('kéo thanh HSL: Recipe đúng trường, khung tạm bỏ detail, tự lưu một lần; ô và nhóm có chấm', async () => {
    const { container, engine, save } = mount({ ...baseRecipe(), detail: { clarity: 9 } } as Recipe)
    await advance(10)
    toggle(container, 'hsl')
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Color range' })).getByRole('radio', { name: 'Orange' }))
    drag('Orange saturation', 40)
    await advance(5)
    expect(last(engine).half).toBe(true)
    expect(getControl(last(engine).recipe, hslId('orange', 'sat'))).toBe(40)
    expect(detailOf(last(engine).recipe)).toBeUndefined()
    release('Orange saturation')
    await advance(IDLE_FULL_MS + 20)
    expect(last(engine).half).toBe(false)
    expect(detailOf(last(engine).recipe)).toEqual({ clarity: 9 })
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(1)
    expect((save.puts[0].recipe as Record<string, any>).color.hsl.orange).toEqual({ sat: 40 })
    expect(container.querySelector('.hsl-dot[data-band="orange"]')).not.toBeNull()
    expect(container.querySelector('.hsl-dot[data-band="red"]')).toBeNull()
    expect(within(group(container, 'hsl').querySelector('summary') as HTMLElement).queryByText('has changes')).not.toBeNull()
  })

  it('nhấp đúp thanh HSL về 0; Undo và Redo áp dụng cho HSL', async () => {
    const { container, engine } = mount()
    await advance(10)
    toggle(container, 'hsl')
    drag('Red hue', 25)
    release('Red hue')
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(last(engine).recipe, hslId('red', 'hue'))).toBe(25)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(last(engine).recipe, hslId('red', 'hue'))).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(last(engine).recipe, hslId('red', 'hue'))).toBe(25)
    fireEvent.doubleClick(range('Red hue'))
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(last(engine).recipe, hslId('red', 'hue'))).toBe(0)
  })

  it('hiển thị đúng giá trị HSL đã lưu của chủ đề (không giả định mặc định)', () => {
    const r = { ...baseRecipe(), color: { vibrance: 8, hsl: { red: { sat: -12 }, aqua: { lum: 7 } } } } as Recipe
    const { container } = mount(r)
    toggle(container, 'hsl')
    expect(range('Red saturation')).toHaveAttribute('aria-valuetext', '-12')
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Color range' })).getByRole('radio', { name: 'Aqua' }))
    expect(range('Aqua luminance')).toHaveAttribute('aria-valuetext', '7')
    expect(container.querySelector('.hsl-dot[data-band="red"]')).not.toBeNull()
    expect(container.querySelector('.hsl-dot[data-band="aqua"]')).not.toBeNull()
  })
})

describe('Editor: Chi tiết', () => {
  it('6 thanh đúng khoảng; bán kính mặc định 1,0; ghi chú xem trước là xấp xỉ', () => {
    const { container } = mount()
    toggle(container, 'detail')
    const expected: Array<[string, string, string, string]> = [
      ['Clarity', '-100', '100', '0'],
      ['Amount', '0', '150', '0'],
      ['Radius', '0.5', '3', '1.0'],
      ['Masking', '0', '100', '0'],
      ['Luminance', '0', '100', '0'],
      ['Color', '0', '100', '0'],
    ]
    for (const [label, min, max, shown] of expected) {
      const r = range(label)
      expect([r.getAttribute('min'), r.getAttribute('max'), r.getAttribute('aria-valuetext')], label).toEqual([min, max, shown])
    }
    expect(range('Radius')).toHaveAttribute('step', '0.1')
    expect(screen.getByRole('group', { name: 'Sharpen' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Noise reduction' })).toBeInTheDocument()
    expect(screen.getByText(/preview is approximate/i)).toBeInTheDocument()
  })

  it('kéo thanh Chi tiết: khung tạm giữ đúng phần đang kéo; thanh khác bỏ toàn bộ detail; thả thì đầy đủ', async () => {
    const detail = { clarity: 12, sharpen: { amount: 40 }, denoise: { luma: 20 } }
    const { container, engine } = mount({ ...baseRecipe(), detail } as Recipe)
    await advance(10)
    toggle(container, 'detail')
    drag('Clarity', 30)
    await advance(5)
    expect(last(engine).half).toBe(true)
    expect(detailOf(last(engine).recipe)).toEqual({ clarity: 30 })
    release('Clarity')
    await advance(IDLE_FULL_MS + 20)
    expect(last(engine).half).toBe(false)
    expect(detailOf(last(engine).recipe)).toEqual({ clarity: 30, sharpen: { amount: 40 }, denoise: { luma: 20 } })

    drag('Amount', 55)
    await advance(5)
    expect(detailOf(last(engine).recipe)).toEqual({ sharpen: { amount: 55 } })
    release('Amount')
    await advance(IDLE_FULL_MS + 20)

    drag('Luminance', 45)
    await advance(5)
    expect(detailOf(last(engine).recipe)).toEqual({ denoise: { luma: 45 } })
    release('Luminance')
    await advance(IDLE_FULL_MS + 20)

    // thanh ngoài Chi tiết: bỏ toàn bộ detail
    drag('Contrast', 10)
    await advance(5)
    expect(last(engine).half).toBe(true)
    expect(detailOf(last(engine).recipe)).toBeUndefined()
    release('Contrast')
    await advance(IDLE_FULL_MS + 20)
    expect(detailOf(last(engine).recipe)).toEqual({ clarity: 30, sharpen: { amount: 55 }, denoise: { luma: 45 } })
  })

  it('đặt bán kính: tạo detail.sharpen.radius, lưu đúng trường; nhấp đúp về 1,0', async () => {
    const { container, save } = mount()
    await advance(10)
    toggle(container, 'detail')
    drag('Radius', 2.4)
    release('Radius')
    await advance(AUTOSAVE_MS + 50)
    expect((save.puts[0].recipe as Record<string, any>).detail.sharpen).toEqual({ radius: 2.4 })
    fireEvent.doubleClick(range('Radius'))
    expect(range('Radius')).toHaveAttribute('aria-valuetext', '1.0')
  })

  it('nhóm Chi tiết có chấm khi một thanh khác mặc định', () => {
    const { container } = mount({ ...baseRecipe(), detail: { sharpen: { radius: 1.5 } } } as Recipe)
    expect(within(group(container, 'detail').querySelector('summary') as HTMLElement).queryByText('has changes')).not.toBeNull()
  })
})
