import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { ApiError } from '../src/api/http'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import { EngineProvider, type EditorEngine, type EngineFactory } from '../src/editor/engine'
import { getControl, getWb, setControl, type Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, RETRY_MS, type SaveApi } from '../src/editor/useAutosave'
import type { MasksApi } from '../src/editor/useEditorSession'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

// jsdom không có canvas 2D: giả `getContext` và `ImageData`
const putImageData = vi.fn()
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  putImageData.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData })) as unknown as HTMLCanvasElement['getContext'])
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
  base: { exposure: 0.5, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } },
  tone: { contrast: 6, highlights: -25, shadows: 12, whites: 6, blacks: 0 },
  color: { vibrance: 8, saturation: -4 },
  layers: [{ id: 'auto-skin', name: 'Skin (auto)', enabled: true, mask: { type: 'skin' }, adjust: {} }],
})
const image = (over: Partial<ImageItem> = {}): ImageItem => ({ id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 }, ...over })
const envelope = (r: Recipe = baseRecipe(), revision = 4): RecipeEnvelope => ({ revision, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate = (over: Partial<WbEstimate> = {}): WbEstimate => ({ applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2, ...over })

interface FakeEngine extends EditorEngine {
  calls: Array<{ recipe: Recipe; half: boolean; long: number }>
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
    render: async (json, half, long) => {
      calls.push({ recipe: JSON.parse(json) as Recipe, half, long })
      return new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4)
    },
    imageSizes: () => [8, 6, 4, 3],
    estimateWb: () => estimate(),
    dispose: vi.fn(),
  }
}

function fakeSave() {
  const puts: Array<{ recipe: Recipe; base: number }> = []
  let revision = 4
  let fail: (() => Error | null) | null = null
  const api: SaveApi = {
    put: async (_id, recipe, base) => {
      puts.push({ recipe, base })
      const f = fail?.()
      if (f) throw f
      revision += 1
      return { revision, recipe, clamped: [] } satisfies PutResult
    },
  }
  return { api, puts, failWith: (f: (() => Error | null) | null) => (fail = f) }
}

function mockFetch(handler: (url: string, init: RequestInit) => { status: number; body?: unknown } | undefined) {
  const calls: Array<{ method: string; url: string; body: unknown }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body as string) : undefined })
      const r = handler(url, init) ?? { status: 404, body: { code: 'NOT_FOUND' } }
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

const fakeMasks = (over: Partial<MasksApi> = {}): MasksApi => ({ status: 'idle', data: null, epoch: 0, load: vi.fn(), ...over })

function mountWorkspace(opts: { engine?: FakeEngine; save?: ReturnType<typeof fakeSave>; recipe?: Recipe; est?: WbEstimate | null; masks?: Partial<MasksApi> } = {}) {
  const engine = opts.engine ?? fakeEngine()
  const save = opts.save ?? fakeSave()
  const utils = render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image()} initial={envelope(opts.recipe ?? baseRecipe())} themeLabel="Elegant" engine={engine} estimate={opts.est === undefined ? estimate() : opts.est} masks={fakeMasks(opts.masks)} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return { engine, save, ...utils }
}

const range = (label: string) => screen.getByLabelText(label, { selector: 'input[type="range"]' }) as HTMLInputElement
const number = (label: string) => screen.getByRole('textbox', { name: new RegExp(`^${label} `) }) as HTMLInputElement
const drag = (label: string, value: number) => fireEvent.change(range(label), { target: { value: String(value) } })
const release = (label: string) => fireEvent.pointerUp(range(label))
const lastCall = (e: FakeEngine) => e.calls[e.calls.length - 1]

beforeEach(() => {
  mockFetch((url) => (url.endsWith('/recipe/history') ? { status: 200, body: [] } : undefined))
})

describe('Editor: thanh kéo và render', () => {
  it('hiện 10 điều khiển theo nhóm; lần render đầu là bản đầy đủ với Recipe của ảnh và cạnh dài ảnh gốc', async () => {
    const { engine } = mountWorkspace()
    for (const l of ['Exposure', 'Contrast', 'Highlights', 'Shadows', 'Whites', 'Blacks', 'Vibrance', 'Saturation', 'Temperature (K)', 'Tint']) expect(range(l)).toBeInTheDocument()
    expect(range('Exposure')).toHaveAttribute('min', '-5')
    expect(range('Exposure')).toHaveAttribute('max', '5')
    expect(range('Contrast')).toHaveAttribute('aria-valuetext', '6')
    expect(range('Exposure')).toHaveAttribute('aria-valuetext', '0.50')
    await advance(10)
    expect(engine.calls.length).toBe(1)
    expect(engine.calls[0].half).toBe(false)
    expect(engine.calls[0].long).toBe(5000)
    expect(getControl(engine.calls[0].recipe, 'contrast')).toBe(6)
    await waitFor(() => expect(putImageData).toHaveBeenCalled())
    expect(screen.getByRole('img', { name: 'Live preview of IMG_1.CR3' })).toBeInTheDocument()
  })

  it('kéo: render bản thu nửa ngay, không lưu; thả rồi nghỉ thì render bản đầy đủ', async () => {
    const { engine, save } = mountWorkspace()
    await advance(10)
    const before = engine.calls.length
    drag('Contrast', 20)
    drag('Contrast', 35)
    await advance(5)
    expect(engine.calls.length).toBeGreaterThan(before)
    expect(lastCall(engine).half).toBe(true)
    expect(getControl(lastCall(engine).recipe, 'contrast')).toBe(35)
    expect(save.puts.length).toBe(0)
    release('Contrast')
    await advance(IDLE_FULL_MS + 20)
    expect(lastCall(engine).half).toBe(false)
    expect(getControl(lastCall(engine).recipe, 'contrast')).toBe(35)
  })

  it('kéo: khung xem tạm bỏ `detail` (khử nhiễu, clarity, sharpen) cho nhanh; thả thì render đầy đủ với `detail`; Recipe đã lưu không mất `detail`', async () => {
    const withDetail: Recipe = { ...baseRecipe(), detail: { clarity: 12, sharpen: { amount: 40 }, denoise: { luma: 20 } } } as Recipe
    const { engine, save } = mountWorkspace({ recipe: withDetail })
    await advance(10)
    expect((lastCall(engine).recipe as Record<string, unknown>).detail).toBeDefined() // lần đầu (đầy đủ)
    drag('Contrast', 25)
    await advance(5)
    expect(lastCall(engine).half).toBe(true)
    expect((lastCall(engine).recipe as Record<string, unknown>).detail).toBeUndefined()
    expect(getControl(lastCall(engine).recipe, 'contrast')).toBe(25)
    release('Contrast')
    await advance(IDLE_FULL_MS + 20)
    expect(lastCall(engine).half).toBe(false)
    expect((lastCall(engine).recipe as Record<string, unknown>).detail).toEqual(withDetail.detail)
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(1)
    expect((save.puts[0].recipe as Record<string, unknown>).detail).toEqual(withDetail.detail)
  })

  it('kéo liên tục nhanh hơn render: bản tạm vẫn được vẽ khi xong (không chỉ khi ngừng tay); bản đầy đủ đã cũ thì bỏ', async () => {
    const engine = fakeEngine()
    const gates: Array<() => void> = []
    const base = engine.render.bind(engine)
    let n = 0
    engine.render = async (j, h, l) => {
      n++
      if (n >= 2) await new Promise<void>((r) => gates.push(r)) // từ lần render thứ hai: giữ lại cho tới khi test mở
      return base(j, h, l)
    }
    mountWorkspace({ engine })
    await advance(10) // lần đầu (đầy đủ) xong
    putImageData.mockClear()
    drag('Contrast', 10) // render #2 (bản tạm) bắt đầu và bị giữ
    await advance(5)
    drag('Contrast', 20) // đã có yêu cầu mới hơn trong lúc #2 chạy
    gates.shift()?.() // #2 xong
    await advance(5)
    expect(putImageData).toHaveBeenCalledTimes(1) // bản tạm cũ vẫn được vẽ
    // #3 (Contrast 20) đang chạy; thả và nghỉ: yêu cầu bản đầy đủ chờ sẵn
    release('Contrast')
    await advance(IDLE_FULL_MS + 20)
    gates.shift()?.() // #3 (bản tạm) xong: vẫn được vẽ
    await advance(5)
    expect(putImageData).toHaveBeenCalledTimes(2)
    // #4 là bản đầy đủ, đang chạy; kéo lại thì bản đầy đủ đó đã cũ: không vẽ
    drag('Contrast', 30)
    await advance(5)
    gates.shift()?.() // #4 xong (bản đầy đủ đã cũ)
    await advance(5)
    expect(putImageData).toHaveBeenCalledTimes(2)
    gates.shift()?.() // #5 (bản tạm mới nhất) xong: vẽ
    await advance(5)
    expect(putImageData).toHaveBeenCalledTimes(3)
  })

  it('trong lúc một lần render đang chạy `imageSizes()` rỗng: khung ảnh giữ kích thước, không nhảy về cỡ bitmap', async () => {
    const engine = fakeEngine()
    let inFlight = false
    const gate: { open: (() => void) | null } = { open: null }
    const base = engine.render.bind(engine)
    let n = 0
    engine.imageSizes = () => (inFlight ? [] : [8, 6, 4, 3]) // như động cơ thật: ảnh đang được mượn qua `await`
    engine.render = async (j, h, l) => {
      n++
      if (n === 2) {
        inFlight = true
        await new Promise<void>((r) => (gate.open = r))
        inFlight = false
      }
      return base(j, h, l)
    }
    const { container } = mountWorkspace({ engine })
    await advance(10)
    const zoomEl = () => container.querySelector('.editor-zoom') as HTMLElement
    expect(zoomEl().style.width).toBe('8px')
    drag('Contrast', 20) // render #2 bắt đầu: imageSizes() trả []
    await advance(5)
    expect(inFlight).toBe(true)
    drag('Contrast', 30) // buộc EditorWorkspace dựng lại trong lúc render đang chạy
    await advance(5)
    expect(zoomEl().style.width).toBe('8px')
    expect(zoomEl().style.height).toBe('6px')
    gate.open?.()
    await advance(5)
    expect(zoomEl().style.width).toBe('8px')
  })

  it('chỉ render Recipe mới nhất khi kéo nhanh hơn render (bỏ các giá trị trung gian)', async () => {
    const engine = fakeEngine()
    const gate: { open: (() => void) | null } = { open: null }
    const slow = engine.render.bind(engine)
    let n = 0
    engine.render = async (j, h, l) => {
      n++
      if (n === 2) await new Promise<void>((r) => (gate.open = r)) // lần render kéo đầu tiên bị giữ lại
      return slow(j, h, l)
    }
    mountWorkspace({ engine })
    await advance(10)
    drag('Contrast', 10) // lần 2: bị giữ
    await advance(5)
    drag('Contrast', 20)
    drag('Contrast', 30)
    drag('Contrast', 40)
    gate.open?.()
    await advance(5)
    const contrasts = engine.calls.map((c) => getControl(c.recipe, 'contrast'))
    expect(contrasts).toContain(40)
    expect(contrasts).not.toContain(20)
    expect(contrasts).not.toContain(30)
  })

  it('nhấp đúp về mặc định; mũi tên và ô số đặt giá trị, kẹp về khoảng', async () => {
    const { engine } = mountWorkspace()
    await advance(10)
    fireEvent.doubleClick(range('Contrast'))
    expect(range('Contrast')).toHaveValue('0')
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const box = number('Shadows')
    await u.clear(box)
    await u.type(box, '250{Enter}')
    expect(range('Shadows')).toHaveValue('100')
    await u.clear(box)
    await u.type(box, 'abc{Enter}')
    expect(box).toHaveValue('100')
    await u.clear(box)
    await u.type(box, '-30{Tab}')
    expect(range('Shadows')).toHaveValue('-30')
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(lastCall(engine).recipe, 'shadows')).toBe(-30)
  })
})

describe('Editor: tự lưu, hoàn tác, xung đột', () => {
  it('thả thanh kéo: lưu một lần sau khoảng nghỉ với base_revision; trạng thái Saved và revision mới', async () => {
    const { save } = mountWorkspace()
    await advance(10)
    drag('Contrast', 33)
    release('Contrast')
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument()
    await advance(AUTOSAVE_MS - 100)
    expect(save.puts.length).toBe(0)
    await advance(200)
    expect(save.puts.length).toBe(1)
    expect(save.puts[0].base).toBe(4)
    expect(getControl(save.puts[0].recipe, 'contrast')).toBe(33)
    expect(await screen.findByText(/Saved · revision 5/)).toBeInTheDocument()
  })

  it('đổi nhiều lần liên tiếp chỉ lưu bản cuối (debounce)', async () => {
    const { save } = mountWorkspace()
    await advance(10)
    for (const v of [10, 20, 30]) {
      drag('Blacks', v)
      release('Blacks')
      await advance(400)
    }
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(1)
    expect(getControl(save.puts[0].recipe, 'blacks')).toBe(30)
  })

  it('Undo và Redo bằng nút và bàn phím (Ctrl+Z, Ctrl+Shift+Z); mỗi lần đổi là một lần lưu', async () => {
    const { save, engine } = mountWorkspace()
    await advance(10)
    const undo = screen.getByRole('button', { name: 'Undo' })
    const redo = screen.getByRole('button', { name: 'Redo' })
    expect(undo).toBeDisabled()
    drag('Contrast', 50)
    release('Contrast')
    expect(undo).toBeEnabled()
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(1)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(range('Contrast')).toHaveValue('6')
    expect(redo).toBeEnabled()
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(2)
    expect(save.puts[1].base).toBe(5)
    expect(getControl(save.puts[1].recipe, 'contrast')).toBe(6)
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
    expect(range('Contrast')).toHaveValue('50')
    await advance(IDLE_FULL_MS + 20)
    expect(getControl(lastCall(engine).recipe, 'contrast')).toBe(50)
    // đang gõ trong ô số thì Ctrl+Z không hoàn tác Recipe
    const box = number('Blacks')
    box.focus()
    fireEvent.keyDown(box, { key: 'z', ctrlKey: true })
    expect(range('Contrast')).toHaveValue('50')
  })

  it('mất kết nối: hiện Offline, giữ thay đổi và tự lưu lại khi có mạng', async () => {
    const save = fakeSave()
    save.failWith(() => new ApiError('NETWORK', 0))
    mountWorkspace({ save })
    await advance(10)
    drag('Vibrance', 40)
    release('Vibrance')
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(1)
    expect(await screen.findByText(/Offline: will save when back online/)).toBeInTheDocument()
    save.failWith(null)
    await advance(RETRY_MS + 100)
    expect(save.puts.length).toBe(2)
    expect(getControl(save.puts[1].recipe, 'vibrance')).toBe(40)
    expect(await screen.findByText(/Saved · revision 5/)).toBeInTheDocument()
  })

  it('xung đột 409: hộp thoại không đóng bằng Esc; Keep mine lưu lại trên revision mới; Use latest nạp bản mới', async () => {
    const save = fakeSave()
    const theirs = setControl(baseRecipe(), 'blacks', 9)
    save.failWith(() => new ApiError('REVISION_CONFLICT', 409, undefined, { current: { revision: 9, recipe: theirs } }))
    mountWorkspace({ save })
    await advance(10)
    drag('Contrast', 44)
    release('Contrast')
    await advance(AUTOSAVE_MS + 50)
    const dialog = await screen.findByRole('dialog', { name: 'A newer version exists' })
    expect(within(dialog).getByText(/now revision 9/)).toBeInTheDocument()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.getByRole('dialog', { name: 'A newer version exists' })).toBeInTheDocument()
    save.failWith(null)
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(within(dialog).getByRole('button', { name: 'Keep mine' }))
    await advance(AUTOSAVE_MS + 50)
    expect(save.puts.length).toBe(2)
    expect(save.puts[1].base).toBe(9)
    expect(getControl(save.puts[1].recipe, 'contrast')).toBe(44)
  })

  it('Use latest bỏ thay đổi của tôi và nạp Recipe mới nhất', async () => {
    const save = fakeSave()
    const theirs = setControl(baseRecipe(), 'blacks', 9)
    save.failWith(() => new ApiError('REVISION_CONFLICT', 409, undefined, { current: { revision: 9, recipe: theirs } }))
    mountWorkspace({ save })
    await advance(10)
    drag('Contrast', 44)
    release('Contrast')
    await advance(AUTOSAVE_MS + 50)
    const dialog = await screen.findByRole('dialog', { name: 'A newer version exists' })
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(within(dialog).getByRole('button', { name: 'Use latest' }))
    expect(range('Contrast')).toHaveValue('6')
    expect(range('Blacks')).toHaveValue('9')
    expect(screen.getByText(/Saved · revision 9/)).toBeInTheDocument()
  })

  it('lỗi khác (422): báo không lưu được và không tự lặp lại', async () => {
    const save = fakeSave()
    save.failWith(() => new ApiError('RECIPE_INVALID', 422))
    mountWorkspace({ save })
    await advance(10)
    drag('Whites', 30)
    release('Whites')
    await advance(AUTOSAVE_MS + 50)
    expect(await screen.findByText(/Not saved/)).toBeInTheDocument()
    await advance(AUTOSAVE_MS * 5)
    expect(save.puts.length).toBe(1)
  })
})

describe('Editor: cân bằng trắng, lớp vùng, Trước/Sau, lịch sử', () => {
  it('Manual từ As shot bắt đầu từ ước lượng; thanh Kelvin hiện ước lượng; kéo Kelvin sang Manual', async () => {
    const { engine } = mountWorkspace()
    await advance(10)
    expect(range('Temperature (K)')).toHaveValue('6100')
    expect(screen.getByRole('radio', { name: 'As shot' })).toBeChecked()
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('radio', { name: 'Manual' }))
    await advance(IDLE_FULL_MS + 20)
    expect(getWb(lastCall(engine).recipe)).toEqual({ mode: 'manual', kelvin: 6100, tint: -45 })
    drag('Temperature (K)', 7000)
    await advance(5)
    expect(getWb(lastCall(engine).recipe)).toEqual({ mode: 'manual', kelvin: 7000, tint: -45 })
  })

  it('Auto khi không có nghiệm áp dụng được: báo và không đổi Recipe; có nghiệm thì mode auto', async () => {
    const { engine, unmount } = mountWorkspace({ est: estimate({ applied: false, reason: 'WithinDeadZone' }) })
    await advance(10)
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('radio', { name: 'Auto' }))
    expect(screen.getByText('Not enough neutral areas for automatic white balance.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'As shot' })).toBeChecked()
    unmount()
    const m = mountWorkspace({ est: estimate() })
    await advance(10)
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getAllByRole('radio', { name: 'Auto' })[0])
    await advance(IDLE_FULL_MS + 20)
    expect(getWb(lastCall(m.engine).recipe)).toEqual({ mode: 'auto', kelvin: 6039, tint: -40 })
    void engine
  })

  it('mặt nạ lỗi mà Recipe có lớp thì có cảnh báo xem trước bỏ qua lớp', async () => {
    mountWorkspace({ masks: { status: 'failed' } })
    await advance(10)
    expect(screen.getByText(/area layers could not be loaded/)).toBeInTheDocument()
  })

  it('Trước/Sau: nút bật tắt và giữ phím \\ hiện ảnh Trước của máy chủ', async () => {
    mountWorkspace()
    await advance(10)
    expect(document.querySelector('.editor-before')).toBeNull()
    const btn = screen.getByRole('button', { name: 'Before' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.keyDown(window, { key: '\\' })
    expect(document.querySelector('.editor-before')?.getAttribute('src')).toBe('/v1/images/i1/preview?size=1280&base=1')
    expect(btn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyUp(window, { key: '\\' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(btn)
    expect(btn).toHaveAttribute('aria-pressed', 'true')
  })

  it('Lịch sử: liệt kê revision, Restore gọi API với base_revision và nạp Recipe mới; Reset to auto khôi phục revision auto gần nhất', async () => {
    const restored = setControl(baseRecipe(), 'contrast', 77)
    const calls = mockFetch((url, init) => {
      if (url.endsWith('/recipe/history'))
        return {
          status: 200,
          body: [
            { revision: 6, label: 'manual', theme_id: 'elegant', theme_version: 3, created_at: '2026-01-02T00:00:00Z' },
            { revision: 4, label: 'auto', theme_id: 'elegant', theme_version: 3, created_at: '2026-01-01T00:00:00Z' },
            { revision: 5, label: 'restore:4', theme_id: 'elegant', theme_version: 3, created_at: '2026-01-01T12:00:00Z' },
          ],
        }
      if (url.endsWith('/recipe/restore') && init.method === 'POST') return { status: 200, body: { revision: 7, recipe: restored, label: 'restore:4', restored_from: 4 } }
    })
    mountWorkspace()
    await advance(10)
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // GĐ1d11b vòng 2: nút Lịch sử trên thanh đã bỏ, lịch sử là thẻ History
    await u.click(screen.getByRole('tab', { name: 'History' }))
    const list = await screen.findByRole('list', { name: 'History' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(within(list).getByText('Theme applied')).toBeInTheDocument()
    expect(within(list).getByText('Restored from revision 4')).toBeInTheDocument()
    await u.click(within(list).getByRole('button', { name: 'Restore revision 6' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/recipe/restore'))).toBe(true))
    expect(calls.find((c) => c.url.endsWith('/recipe/restore'))?.body).toEqual({ revision: 6, base_revision: 4 })
    expect(await screen.findByText(/Saved · revision 7/)).toBeInTheDocument()
    expect(range('Contrast')).toHaveValue('77')
    // Reset to auto: revision auto gần nhất là 4, khác revision hiện tại (7)
    await u.click(screen.getByRole('button', { name: 'Reset to auto' }))
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/recipe/restore')).length).toBe(2))
    expect(calls.filter((c) => c.url.endsWith('/recipe/restore'))[1].body).toEqual({ revision: 4, base_revision: 7 })
  })
})

// ---------- màn hình ----------

function binaryProxy(w: number, h: number): ArrayBuffer {
  const n = w * h * 3
  const buf = new ArrayBuffer(32 + n * 2)
  const dv = new DataView(buf)
  'EDPPROXY'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)))
  ;[1, w, h, 3, 1, 1].forEach((v, i) => dv.setUint32(8 + 4 * i, v, true))
  for (let i = 0; i < n; i++) dv.setUint16(32 + 2 * i, 0x3800, true)
  return buf
}
function binaryMasks(w: number, h: number): ArrayBuffer {
  const n = w * h
  const buf = new ArrayBuffer(32 + 3 * n * 2)
  const dv = new DataView(buf)
  'EDPMASKS'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)))
  ;[2, w, h, 3, 1, 0].forEach((v, i) => dv.setUint32(8 + 4 * i, v, true))
  for (let i = 0; i < 3 * n; i++) dv.setUint16(32 + 2 * i, 0x3800, true)
  return buf
}

function mountScreen(factory: EngineFactory, handler: (url: string, init: RequestInit) => { status: number; body?: unknown; bytes?: ArrayBuffer } | undefined) {
  const calls: Array<{ method: string; url: string }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url })
      const r = handler(url, init) ?? { status: 404, body: { code: 'NOT_FOUND' } }
      if (r.bytes) return new Response(r.bytes, { status: r.status })
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  render(
    <I18nProvider initial="en">
      <MemoryRouter initialEntries={['/images/i1/result']}>
        <EngineProvider factory={factory}>
          <ToastProvider>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </ToastProvider>
        </EngineProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return calls
}

const me = { id: 'u1', email: 'an@example.com', is_admin: false, must_change_password: false }
const themes = [{ id: 'elegant', version: 3, name: { en: 'Elegant', vi: 'Thanh lịch' } }]
const screenHandler = (layers: boolean, extra?: (url: string, init: RequestInit) => ReturnType<Parameters<typeof mountScreen>[1]>): Parameters<typeof mountScreen>[1] => (url, init) => {
  const e = extra?.(url, init)
  if (e) return e
  if (url === '/v1/auth/me') return { status: 200, body: me }
  if (url === '/v1/themes') return { status: 200, body: themes }
  if (url === '/v1/images/i1') return { status: 200, body: image() }
  if (url === '/v1/images/i1/recipe') return { status: 200, body: envelope(layers ? baseRecipe() : { ...baseRecipe(), layers: [] }) }
  if (url === '/v1/images/i1/proxy') return { status: 200, bytes: binaryProxy(8, 6) }
  if (url === '/v1/images/i1/masks') return layers ? { status: 200, bytes: binaryMasks(4, 4) } : { status: 204 }
  if (url.endsWith('/recipe/history')) return { status: 200, body: [] }
}

describe('màn hình Editor (/images/:id/result)', () => {
  it('có WebGPU: tạo động cơ, nạp proxy và mặt nạ (khi có lớp), ước lượng cân bằng trắng, rồi hiện Editor', async () => {
    const engine = fakeEngine()
    const calls = mountScreen({ available: () => true, create: async () => engine }, screenHandler(true))
    expect(await screen.findByRole('toolbar', { name: 'Editor tools' })).toBeInTheDocument()
    expect(engine.setImage).toHaveBeenCalledTimes(1)
    expect((engine.setImage as ReturnType<typeof vi.fn>).mock.calls[0].slice(0, 2)).toEqual([8, 6])
    expect(engine.setMasks).toHaveBeenCalledTimes(1)
    expect((engine.setMasks as ReturnType<typeof vi.fn>).mock.calls[0].slice(0, 2)).toEqual([4, 4])
    expect(calls.map((c) => c.url)).toEqual(expect.arrayContaining(['/v1/images/i1/proxy', '/v1/images/i1/masks', '/v1/images/i1/recipe']))
    expect(screen.getByText('Review & edit', { selector: '[aria-current="step"]' })).toBeInTheDocument()
    expect(screen.getAllByText('Elegant').length).toBeGreaterThan(0)
    await advance(20)
    expect(engine.calls.length).toBeGreaterThan(0)
  })

  it('Recipe không có lớp: không gọi API mặt nạ', async () => {
    const engine = fakeEngine()
    const calls = mountScreen({ available: () => true, create: async () => engine }, screenHandler(false))
    await screen.findByRole('toolbar', { name: 'Editor tools' })
    expect(calls.some((c) => c.url.endsWith('/masks'))).toBe(false)
    expect(engine.setMasks).not.toHaveBeenCalled()
  })

  it('mặt nạ lỗi: vẫn dùng được, có cảnh báo xem trước bỏ qua lớp', async () => {
    const engine = fakeEngine()
    mountScreen({ available: () => true, create: async () => engine }, screenHandler(true, (url) => (url === '/v1/images/i1/masks' ? { status: 503, body: { code: 'MODEL_UNAVAILABLE' } } : undefined)))
    expect(await screen.findByRole('toolbar', { name: 'Editor tools' })).toBeInTheDocument()
    expect(screen.getByText(/area layers could not be loaded/)).toBeInTheDocument()
  })

  it('không có WebGPU: ảnh của máy chủ, thông báo, Trước/Sau, Change theme, Export và Lịch sử dùng được; không tải proxy', async () => {
    const create = vi.fn()
    const calls = mountScreen({ available: () => false, create }, screenHandler(true))
    expect(await screen.findByText(/Live preview needs Chrome or Edge with WebGPU/)).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
    expect(calls.some((c) => c.url.endsWith('/proxy'))).toBe(false)
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('button', { name: 'Before' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Change theme' })).toHaveAttribute('href', '/images/i1/theme')
    expect(screen.getAllByRole('link', { name: 'Export' }).some((a) => a.getAttribute('href') === '/export?image=i1')).toBe(true)
    expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument()
  })

  it('không có WebGPU: Restore từ lịch sử gọi API và nạp lại ảnh', async () => {
    let revision = 4
    const calls = mountScreen(
      { available: () => false, create: vi.fn() },
      screenHandler(true, (url, init) => {
        if (url === '/v1/images/i1') return { status: 200, body: image({ revision }) }
        if (url.endsWith('/recipe/history')) return { status: 200, body: [{ revision: 4, label: 'auto', theme_id: 'elegant', theme_version: 3, created_at: '2026-01-01T00:00:00Z' }, { revision: 3, label: 'auto', theme_id: 'elegant', theme_version: 3, created_at: '2025-12-31T00:00:00Z' }] }
        if (url.endsWith('/recipe/restore') && init.method === 'POST') {
          revision = 5
          return { status: 200, body: { revision: 5, recipe: {}, label: 'restore:3', restored_from: 3 } }
        }
      }),
    )
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await u.click(await screen.findByRole('button', { name: 'History' }))
    await u.click(await screen.findByRole('button', { name: 'Restore revision 3' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/recipe/restore'))).toBe(true))
    await waitFor(() => expect(screen.getAllByText('5').length).toBeGreaterThan(0)) // revision mới ở bảng thông tin
  })

  it('động cơ lỗi lúc khởi tạo: báo mã và quay về ảnh của máy chủ', async () => {
    mountScreen({ available: () => true, create: async () => Promise.reject(new Error('boom')) }, screenHandler(true))
    expect(await screen.findByText(/live preview could not start \(code ENGINE_FAILED\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Before' })).toBeInTheDocument()
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('ảnh chưa có Recipe: chuyển sang bước chọn chủ đề', async () => {
    mountScreen({ available: () => true, create: async () => fakeEngine() }, screenHandler(true, (url) => (url === '/v1/images/i1' ? { status: 200, body: image({ revision: 0, theme: null }) } : undefined)))
    expect(await screen.findByRole('heading', { name: 'Choose a theme' })).toBeInTheDocument()
  })
})
