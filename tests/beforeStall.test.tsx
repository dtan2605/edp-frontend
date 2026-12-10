import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine } from '../src/editor/engine'
import type { Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import { IDLE_FULL_MS, STALL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// Ảnh Trước (nút Before) không được che ảnh đã chỉnh khi người dùng chỉnh; cảnh báo khi một lần render treo.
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

const baseRecipe = (): Recipe => ({ version: 1, base: { exposure: 0.5, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 }, color: { vibrance: 8 } })
const image = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', width: 5000, height: 3333, revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const env = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const est: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }

function fakeEngine(render?: EditorEngine['render']) {
  const e: EditorEngine = {
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: () => new Float32Array(16),
    maskGrid: () => [4, 4],
    render: render ?? (async (_j, half) => new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4)),
    imageSizes: () => [8, 6, 4, 3],
    estimateWb: () => est,
    dispose: vi.fn(),
  }
  return e
}
function saveApi(): SaveApi {
  let revision = 4
  return {
    put: async (_id, recipe) => {
      revision += 1
      return { revision, recipe, clamped: [] } satisfies PutResult
    },
  }
}

function mount(engine = fakeEngine()) {
  const utils = render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={env(baseRecipe())} themeLabel="Elegant" engine={engine} estimate={est} masks={{ status: 'idle', data: null, epoch: 0, load: vi.fn() }} saveApi={saveApi()} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return { engine, ...utils }
}

const range = (l: string) => screen.getByLabelText(l, { selector: 'input[type="range"]' }) as HTMLInputElement
const beforeBtn = () => screen.getByRole('button', { name: 'Before' })
const beforeImg = (c: HTMLElement) => c.querySelector('.editor-before') as HTMLElement | null
const shown = (c: HTMLElement) => beforeImg(c) !== null && !beforeImg(c)!.classList.contains('is-hidden')

describe('Before: không che ảnh đã chỉnh', () => {
  it('đang bật Before thì kéo thanh đưa về ảnh đã chỉnh (nút tắt, ảnh Trước ẩn, nhãn mất)', async () => {
    const { container } = mount()
    await advance(10)
    fireEvent.click(beforeBtn())
    expect(beforeBtn()).toHaveAttribute('aria-pressed', 'true')
    expect(shown(container)).toBe(true)
    expect(screen.getByText('Showing the original photo')).toBeInTheDocument()
    fireEvent.change(range('Contrast'), { target: { value: '30' } })
    await advance(5)
    expect(beforeBtn()).toHaveAttribute('aria-pressed', 'false')
    expect(shown(container)).toBe(false)
    expect(screen.queryByText('Showing the original photo')).toBeNull()
  })

  it('Undo, Redo, Ctrl+Z, nhập số và nhấp đúp thanh cũng đưa về ảnh đã chỉnh', async () => {
    const { container } = mount()
    await advance(10)
    fireEvent.change(range('Contrast'), { target: { value: '30' } })
    fireEvent.pointerUp(range('Contrast'))
    await advance(5)
    const toggleOn = () => {
      if (beforeBtn().getAttribute('aria-pressed') !== 'true') fireEvent.click(beforeBtn())
      expect(shown(container)).toBe(true)
    }
    toggleOn()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(shown(container)).toBe(false)
    toggleOn()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(shown(container)).toBe(false)
    toggleOn()
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(shown(container)).toBe(false)
    toggleOn()
    fireEvent.doubleClick(range('Vibrance'))
    expect(shown(container)).toBe(false)
    toggleOn()
    const box = screen.getByRole('textbox', { name: /^Contrast / }) as HTMLInputElement
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: '50' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(shown(container)).toBe(false)
  })

  it('tự lưu (việc nền) không tắt Before', async () => {
    const { container } = mount()
    await advance(10)
    fireEvent.change(range('Contrast'), { target: { value: '30' } })
    fireEvent.pointerUp(range('Contrast'))
    fireEvent.click(beforeBtn()) // bật Before ngay sau khi chỉnh, trước khi tự lưu
    expect(shown(container)).toBe(true)
    await advance(AUTOSAVE_MS + IDLE_FULL_MS + 100) // tự lưu xong, `saveOk` thay Recipe bằng bản máy chủ
    expect(shown(container)).toBe(true)
    expect(screen.getByText('Showing the original photo')).toBeInTheDocument()
  })

  it('giữ phím `\\` chỉ tạm thời: kéo thanh không tắt; nhả phím hoặc mất focus cửa sổ thì hết', async () => {
    const { container } = mount()
    await advance(10)
    fireEvent.keyDown(window, { key: '\\' })
    expect(shown(container)).toBe(true)
    fireEvent.change(range('Contrast'), { target: { value: '30' } })
    expect(shown(container)).toBe(true)
    fireEvent.keyUp(window, { key: '\\' })
    expect(shown(container)).toBe(false)
    // nhả phím không đến được (đổi cửa sổ khi đang giữ): sự kiện blur phải thả
    fireEvent.keyDown(window, { key: '\\' })
    expect(shown(container)).toBe(true)
    fireEvent.blur(window)
    expect(shown(container)).toBe(false)
  })
})

describe('Render treo: cảnh báo hiển thị', () => {
  it('một lần render quá STALL_MS: hiện cảnh báo; vẽ được ảnh kế tiếp thì hết', async () => {
    const gate: { open: (() => void) | null } = { open: null }
    let n = 0
    const engine = fakeEngine(async (_j, half) => {
      n += 1
      if (n === 2) await new Promise<void>((r) => (gate.open = r)) // lần render thứ hai không xong cho tới khi mở
      return new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4)
    })
    mount(engine)
    await advance(10)
    expect(screen.queryByText(/taking too long/)).toBeNull()
    fireEvent.change(range('Contrast'), { target: { value: '30' } }) // render #2 treo
    await advance(STALL_MS - 100)
    expect(screen.queryByText(/taking too long/)).toBeNull()
    await advance(200)
    expect(screen.getByRole('alert')).toHaveTextContent(/taking too long to draw/)
    gate.open?.() // hết treo: ảnh vẽ được
    await advance(20)
    expect(screen.queryByText(/taking too long/)).toBeNull()
  })

  it('render bình thường (nhanh) không bao giờ hiện cảnh báo', async () => {
    mount()
    await advance(10)
    fireEvent.change(range('Contrast'), { target: { value: '30' } })
    fireEvent.pointerUp(range('Contrast'))
    await advance(STALL_MS + 1000)
    expect(screen.queryByText(/taking too long/)).toBeNull()
  })
})
