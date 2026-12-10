import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine, EngineFactory } from '../src/editor/engine'
import type { Masks } from '../src/editor/f16'
import type { Recipe } from '../src/editor/recipeEdit'
import { addArea, addStroke, MAX_STROKES_PER_LAYER, type Stroke } from '../src/editor/regions'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import { DEFAULT_BRUSH, useBrushSettings } from '../src/editor/useBrushSettings'
import { useEditorSession, type MasksApi } from '../src/editor/useEditorSession'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { useSpaceKey, ZoomStage } from '../src/editor/ZoomStage'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// Cọ, vùng tự vẽ, Feather, Expand, Invert của Editor (spec GĐ1d6c3b). Bộ khung dựng Editor giả theo `d6c3a.test.tsx`.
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
  try {
    window.localStorage.clear()
  } catch {
    // không có localStorage: bỏ qua
  }
})
// GĐ1d11b: Editor mở sẵn thẻ 'regions' (điều khiển nằm trong thẻ ẩn bị loại khỏi truy vấn; khẳng định giữ nguyên)
beforeEach(() => {
  window.localStorage.setItem('edp.editor.tab', 'regions')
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

const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 }, color: { vibrance: 8 } })
const withSkin = (): Recipe => ({ ...plain(), layers: [{ id: 'auto-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: { exposure: 0.6 } }] })
const image: ImageItem = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }

interface FakeEngine extends EditorEngine {
  calls: Array<{ recipe: Recipe; half: boolean }>
  layerMaskCalls: Array<{ recipe: Recipe; id: string; fast: boolean }>
  maskGridCalls: boolean[]
}
function fakeEngine(maskValue = 1): FakeEngine {
  const calls: FakeEngine['calls'] = []
  const layerMaskCalls: FakeEngine['layerMaskCalls'] = []
  const maskGridCalls: FakeEngine['maskGridCalls'] = []
  return {
    calls,
    layerMaskCalls,
    maskGridCalls,
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: (json, id, fast) => {
      layerMaskCalls.push({ recipe: JSON.parse(json) as Recipe, id, fast: fast === true })
      return new Float32Array(16).fill(maskValue)
    },
    maskGrid: (fast) => {
      maskGridCalls.push(fast === true)
      return [4, 4]
    },
    render: async (json, half) => {
      calls.push({ recipe: JSON.parse(json) as Recipe, half })
      return new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4)
    },
    imageSizes: () => [800, 600, 400, 300],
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

const masksOf = (person: number): Masks => ({ width: 4, height: 4, skin: new Float32Array(16).fill(person / 2), person: new Float32Array(16).fill(person), clothes: new Float32Array(16) })

function mount(opts: { recipe?: Recipe; masks?: Partial<MasksApi>; engine?: FakeEngine } = {}) {
  const engine = opts.engine ?? fakeEngine()
  const save = fakeSave()
  const load = vi.fn()
  const m: MasksApi = { status: 'ready', data: masksOf(1), epoch: 0, load, ...opts.masks }
  const utils = render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(opts.recipe ?? plain())} themeLabel="Elegant" engine={engine} estimate={estimate} masks={m} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return { engine, save, load, ...utils }
}

const range = (label: string) => screen.getByLabelText(label, { selector: 'input[type="range"]' }) as HTMLInputElement
const drag = (label: string, value: number) => fireEvent.change(range(label), { target: { value: String(value) } })
const release = (label: string) => fireEvent.pointerUp(range(label))
const scope = (name: RegExp | string) => screen.getByRole('radio', { name }) as HTMLInputElement
const choose = (name: RegExp | string) => fireEvent.click(scope(name))
const lastCall = (e: FakeEngine) => e.calls[e.calls.length - 1]
const layerOf = (r: Recipe, id: string) => (r.layers as Array<Record<string, any>>).find((l) => l.id === id)!
const newArea = () => fireEvent.click(screen.getByRole('button', { name: 'New area' }))
const layerEl = (c: HTMLElement) => c.querySelector('[data-brush-layer]') as HTMLElement

/** Hộp của lớp vẽ: ảnh 800 × 600 đặt ở (100, 50) (đã phóng thu và dịch chuyển). */
function fakeRect() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ left: 100, top: 50, width: 800, height: 600, right: 900, bottom: 650, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect)
}
const ptr = (el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, init: Record<string, unknown> = {}) =>
  fireEvent[type](el, { clientX: x, clientY: y, pointerId: 1, button: 0, ...init })

describe('+ New area và vùng tự vẽ', () => {
  it('bấm New area: tạo lớp brush area-1, chọn vùng đó (radio Area 1), bật Paint, bảng toàn cục được thay', async () => {
    const m = mount()
    await advance(10)
    expect(screen.queryByRole('radio', { name: /^Area/ })).toBeNull()
    newArea()
    await advance(IDLE_FULL_MS + 20)
    expect(scope('Area 1').checked).toBe(true)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1')).toEqual({ id: 'area-1', enabled: true, opacity: 100, mask: { type: 'brush' }, adjust: {} })
    expect(screen.getByRole('button', { name: 'Paint' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('details[data-group="basic"]')).toBeNull()
    expect(document.querySelector('[data-brush-layer]')).not.toBeNull()
    expect(screen.getByRole('textbox', { name: 'Area name' })).toBeInTheDocument()
    // vùng tự vẽ không cần mặt nạ AI: không gọi tải
    expect(m.load).not.toHaveBeenCalled()
  })

  it('đổi tên vùng bằng Enter hoặc khi rời ô: nút phạm vi đổi theo, Recipe có name, một bước Undo', async () => {
    const m = mount()
    await advance(10)
    newArea()
    await advance(IDLE_FULL_MS + 20)
    const box = screen.getByRole('textbox', { name: 'Area name' })
    fireEvent.change(box, { target: { value: '  Áo sơ mi ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await advance(IDLE_FULL_MS + 20)
    expect(scope('Áo sơ mi').checked).toBe(true)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').name).toBe('Áo sơ mi')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(scope('Area 1')).toBeTruthy()
    expect('name' in layerOf(lastCall(m.engine).recipe, 'area-1')).toBe(false)
  })

  it('vùng tự vẽ chỉnh được Exposure, Warmth, Opacity như vùng AI; Remove xóa vùng và về Toàn ảnh; Undo đưa vùng về', async () => {
    const m = mount()
    await advance(10)
    newArea()
    await advance(IDLE_FULL_MS + 20)
    drag('Exposure', 0.8)
    release('Exposure')
    drag('Warmth', 25)
    release('Warmth')
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').adjust).toEqual({ exposure: 0.8, temp: 25 })
    fireEvent.click(screen.getByRole('button', { name: 'Remove this area' }))
    await advance(IDLE_FULL_MS + 20)
    expect(lastCall(m.engine).recipe.layers).toBeUndefined()
    expect(scope('Whole photo').checked).toBe(true)
    expect(screen.queryByRole('radio', { name: /^Area/ })).toBeNull()
    expect(document.querySelector('[data-brush-layer]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1')).toBeTruthy()
  })

  it('nút vùng tự vẽ không bao giờ bị khóa dù ảnh không có người; ba nút vùng AI khóa', async () => {
    mount({ masks: { data: masksOf(0) } })
    await advance(10)
    for (const n of [/^Skin/, /^Background/, /^Person/]) expect(scope(n)).toBeDisabled()
    const add = screen.getByRole('button', { name: 'New area' })
    expect(add).not.toBeDisabled()
    fireEvent.click(add)
    await advance(IDLE_FULL_MS + 20)
    expect(scope('Area 1')).not.toBeDisabled()
    expect(scope('Area 1').checked).toBe(true)
  })

  it('đủ 16 lớp thì nút New area tắt và có chú thích', async () => {
    const layers = Array.from({ length: 16 }, (_, i) => ({ id: `l${i}`, enabled: true, mask: { type: 'background' }, adjust: {} }))
    mount({ recipe: { ...plain(), layers } })
    await advance(10)
    const add = screen.getByRole('button', { name: 'New area' })
    expect(add).toBeDisabled()
    expect(add).toHaveAttribute('title', 'The limit of 16 layers is reached, so a new area cannot be added.')
  })

  it('tiếng Việt: Vùng mới, Vùng 1, mục Mặt nạ', async () => {
    const engine = fakeEngine()
    render(
      <I18nProvider initial="vi">
        <MemoryRouter>
          <ToastProvider>
            <EditorWorkspace image={image} initial={envelope(addArea(plain())!.recipe)} themeLabel="Elegant" engine={engine} estimate={estimate} masks={{ status: 'idle', data: null, epoch: 0, load: vi.fn() }} saveApi={fakeSave().api} />
          </ToastProvider>
        </MemoryRouter>
      </I18nProvider>,
    )
    await advance(10)
    expect(screen.getByRole('button', { name: 'Vùng mới' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Vùng 1' }))
    await advance(10)
    expect(screen.getByText('Mặt nạ')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vẽ' })).toBeInTheDocument()
    expect(range('Làm mềm biên')).toBeTruthy()
    expect(range('Mở rộng')).toBeTruthy()
  })
})

describe('vẽ bằng cọ', () => {
  async function openArea(over: Parameters<typeof mount>[0] = {}) {
    fakeRect()
    const m = mount(over)
    await advance(10)
    newArea()
    await advance(IDLE_FULL_MS + 20)
    return m
  }

  it('một lần nhấn, kéo, thả là một nét: điểm theo phần mười nghìn của ảnh, cỡ 3% = 300, độ cứng 50, Add; một bước Undo; tự lưu', async () => {
    const m = await openArea()
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200) // (200/800, 150/600) = (2500, 2500)
    ptr(el, 'pointerMove', 500, 350) // (5000, 5000)
    ptr(el, 'pointerMove', 900, 650) // (10000, 10000)
    ptr(el, 'pointerUp', 900, 650)
    await advance(IDLE_FULL_MS + 20)
    const strokes = layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[]
    expect(strokes).toHaveLength(1)
    expect(strokes[0]).toEqual({ mode: 'add', radius: 300, hardness: 50, snap: 50, pts: [2500, 2500, 5000, 5000, 10000, 10000] })
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.type).toBe('brush')
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.puts).toHaveLength(1)
    expect(layerOf(m.save.puts[0].recipe, 'area-1').mask.strokes).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toBeUndefined()
  })

  it('hai nét là hai bước Undo; Redo đưa nét về', async () => {
    const m = await openArea()
    const el = layerEl(document.body)
    for (const [x, y] of [[300, 200], [700, 500]]) {
      ptr(el, 'pointerDown', x, y)
      ptr(el, 'pointerMove', x + 100, y + 100)
      ptr(el, 'pointerUp', x + 100, y + 100)
      await advance(10)
    }
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(1)
  })

  it('chỉ nhấn rồi thả (không kéo) là một chấm: một điểm; đổi sang Erase thì nét là erase', async () => {
    const m = await openArea()
    fireEvent.click(screen.getByRole('radio', { name: 'Erase' }))
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 500, 350)
    ptr(el, 'pointerUp', 500, 350)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toEqual([{ mode: 'erase', radius: 300, hardness: 50, snap: 50, pts: [5000, 5000] }])
  })

  it('cọ thông minh: lúc kéo là cọ thường (không snap), thả chuột nét mang snap bằng độ nhạy; đổi độ nhạy thì nét sau mang giá trị mới', async () => {
    const m = await openArea()
    const smart = screen.getByRole('button', { name: 'Smart' })
    expect(smart).toHaveAttribute('aria-pressed', 'true')
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerMove', 500, 350)
    await advance(IDLE_FULL_MS + 20)
    expect((layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[])[0]).not.toHaveProperty('snap')
    ptr(el, 'pointerUp', 500, 350)
    await advance(IDLE_FULL_MS + 20)
    expect((layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[])[0].snap).toBe(50)
    drag('Sensitivity', 80)
    ptr(el, 'pointerDown', 700, 500)
    ptr(el, 'pointerUp', 700, 500)
    await advance(IDLE_FULL_MS + 20)
    const strokes = layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[]
    expect(strokes.map((s) => s.snap)).toEqual([50, 80])
    expect(JSON.parse(window.localStorage.getItem('edp.editor.brush')!)).toMatchObject({ smart: true, sensitivity: 80 })
  })

  it('tắt Smart: nét là cọ thường (không có trường snap) và thanh Sensitivity ẩn; bật lại thì hiện', async () => {
    const m = await openArea()
    fireEvent.click(screen.getByRole('button', { name: 'Smart' }))
    expect(screen.getByRole('button', { name: 'Smart' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('slider', { name: /Sensitivity/ })).toBeNull()
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerMove', 500, 350)
    ptr(el, 'pointerUp', 500, 350)
    await advance(IDLE_FULL_MS + 20)
    expect((layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[])[0]).not.toHaveProperty('snap')
    fireEvent.click(screen.getByRole('button', { name: 'Smart' }))
    expect(screen.getByRole('slider', { name: /Sensitivity/ })).toBeInTheDocument()
  })

  it('điểm gần nhau hơn một phần tư bán kính bị lọc; điểm cuối khi thả vẫn được thêm', async () => {
    const m = await openArea()
    const el = layerEl(document.body)
    // bán kính 3% × 800 = 24 px; một phần tư = 6 px
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerMove', 303, 200) // 3 px: bỏ
    ptr(el, 'pointerMove', 308, 200) // 8 px kể từ điểm đầu: giữ
    ptr(el, 'pointerMove', 310, 200) // 2 px: bỏ
    ptr(el, 'pointerUp', 312, 200) // điểm cuối thả (4 px) vẫn thêm
    await advance(IDLE_FULL_MS + 20)
    const pts = (layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes as Stroke[])[0].pts
    expect(pts).toEqual([2500, 2500, 2600, 2500, 2650, 2500])
  })

  it('giữ Space thì không vẽ (nhường cho dịch ảnh); nhả Space vẽ lại; nút chuột phải và giữa không vẽ', async () => {
    const m = await openArea()
    const el = layerEl(document.body)
    fireEvent.keyDown(window, { key: ' ' })
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerUp', 300, 200)
    fireEvent.keyUp(window, { key: ' ' })
    ptr(el, 'pointerDown', 300, 200, { button: 2 })
    ptr(el, 'pointerUp', 300, 200, { button: 2 })
    ptr(el, 'pointerDown', 300, 200, { button: 1 })
    ptr(el, 'pointerUp', 300, 200, { button: 1 })
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toBeUndefined()
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerUp', 300, 200)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(1)
  })

  it('vẽ khi Before đang bật: Before tự tắt (chỉnh không bao giờ để ảnh đứng yên)', async () => {
    await openArea()
    fireEvent.click(screen.getByRole('button', { name: 'Before' }))
    expect(screen.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerUp', 300, 200)
    await advance(10)
    expect(screen.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('con trỏ cọ là vòng tròn đúng cỡ: đường kính = 2 × bán kính × cạnh dài ảnh; đổi cỡ bằng thanh và phím [ ]; X đổi Add và Erase; Esc tắt Paint', async () => {
    await openArea()
    const el = layerEl(document.body)
    ptr(el, 'pointerMove', 500, 350)
    const cursor = () => document.querySelector('[data-brush-cursor]') as HTMLElement
    expect(parseFloat(cursor().style.width)).toBeCloseTo(48, 5) // 3% × 800 × 2
    expect(cursor().style.left).toBe('50%')
    fireEvent.keyDown(window, { key: ']' })
    await advance(10)
    expect(range('Size')).toHaveValue('3.75')
    ptr(layerEl(document.body), 'pointerMove', 500, 350)
    expect(parseFloat(cursor().style.width)).toBeCloseTo(60, 5)
    fireEvent.keyDown(window, { key: '[' })
    fireEvent.keyDown(window, { key: '[' })
    await advance(10)
    expect(range('Size')).toHaveValue('2.4')
    fireEvent.keyDown(window, { key: 'x' })
    await advance(10)
    expect(screen.getByRole('radio', { name: 'Erase' })).toBeChecked()
    fireEvent.keyDown(window, { key: 'X' })
    await advance(10)
    expect(screen.getByRole('radio', { name: 'Add' })).toBeChecked()
    drag('Hardness', 80)
    expect(range('Hardness')).toHaveValue('80')
    fireEvent.keyDown(window, { key: 'Escape' })
    await advance(10)
    expect(screen.getByRole('button', { name: 'Paint' })).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('[data-brush-layer]')).toBeNull()
  })

  it('phím tắt không hoạt động khi đang gõ trong ô nhập; Paint tắt thì `[` không đổi cỡ', async () => {
    await openArea()
    const box = screen.getByRole('textbox', { name: 'Area name' })
    box.focus()
    fireEvent.keyDown(box, { key: ']' })
    await advance(10)
    expect(range('Size')).toHaveValue('3')
    fireEvent.click(screen.getByRole('button', { name: 'Paint' }))
    fireEvent.keyDown(window, { key: ']' })
    await advance(10)
    expect(range('Size')).toHaveValue('3')
  })

  it('cài đặt cọ nhớ ở localStorage (khóa edp.editor.brush) và không nằm trong Recipe', async () => {
    const m = await openArea()
    fireEvent.click(screen.getByRole('radio', { name: 'Erase' }))
    drag('Hardness', 20)
    expect(JSON.parse(window.localStorage.getItem('edp.editor.brush')!)).toMatchObject({ mode: 'erase', hardness: 20, size: 3 })
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.puts.every((p) => !JSON.stringify(p.recipe).includes('hardness'))).toBe(true)
  })

  it('đủ 200 nét ở lớp: Paint báo giới hạn và không thêm nét; Clear strokes xóa hết trong một bước Undo', async () => {
    let r = addArea(plain())!.recipe
    for (let i = 0; i < MAX_STROKES_PER_LAYER; i++) r = addStroke(r, 'area:area-1', { mode: 'add', radius: 300, hardness: 50, pts: [1, 2] })
    fakeRect()
    const m = mount({ recipe: r })
    await advance(10)
    choose('Area 1')
    await advance(10)
    fireEvent.click(screen.getByRole('button', { name: 'Paint' }))
    expect(screen.getByText(/The brush limit is reached/)).toBeInTheDocument()
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerUp', 300, 200)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(MAX_STROKES_PER_LAYER)
    fireEvent.click(screen.getByRole('button', { name: 'Clear strokes' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toBeUndefined()
    expect(screen.queryByText(/The brush limit is reached/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Clear strokes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'area-1').mask.strokes).toHaveLength(MAX_STROKES_PER_LAYER)
  })
})

describe('mặt nạ của vùng AI: nét, Feather, Expand, Invert', () => {
  it('vẽ trên Skin chưa có lớp tạo lớp region-skin có nét; Paint tắt cho đến khi mặt nạ AI sẵn sàng', async () => {
    fakeRect()
    const a = mount({ masks: { status: 'loading', data: null } })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    expect(screen.getByText('Finding the region…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Paint' })).toBeNull()
    a.unmount()
    const m = mount()
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    fireEvent.click(screen.getByRole('button', { name: 'Paint' }))
    const el = layerEl(document.body)
    ptr(el, 'pointerDown', 300, 200)
    ptr(el, 'pointerUp', 300, 200)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'region-skin')).toMatchObject({ enabled: true, mask: { type: 'skin', strokes: [{ mode: 'add', radius: 300, hardness: 50, pts: [2500, 2500] }] } })
  })

  it('Feather và Expand là thanh kéo như các thanh khác: kéo tạo lớp, đặt đúng trường mask, một bước Undo; nhấp đúp về 0', async () => {
    const m = mount({ recipe: withSkin() })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    drag('Feather', 40)
    release('Feather')
    drag('Expand', -15)
    release('Expand')
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').mask).toMatchObject({ type: 'skin', feather: 40, expand: -15 })
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').adjust).toEqual({ exposure: 0.6 })
    fireEvent.doubleClick(range('Feather'))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').mask.feather).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').mask.feather).toBe(40)
  })

  it('Invert bật tắt (aria-pressed) và ghi mask.invert; Clear strokes tắt khi chưa có nét', async () => {
    const m = mount({ recipe: withSkin() })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    const inv = screen.getByRole('button', { name: 'Invert' })
    expect(inv).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Clear strokes' })).toBeDisabled()
    fireEvent.click(inv)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').mask.invert).toBe(true)
    expect(screen.getByRole('button', { name: 'Invert' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('đổi vùng hay Remove tắt Paint; chọn Toàn ảnh thì bảng toàn cục về lại', async () => {
    mount({ recipe: withSkin() })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    fireEvent.click(screen.getByRole('button', { name: 'Paint' }))
    expect(document.querySelector('[data-brush-layer]')).not.toBeNull()
    choose('Whole photo')
    await advance(10)
    expect(document.querySelector('[data-brush-layer]')).toBeNull()
    expect(document.querySelector('details[data-group="basic"]')).not.toBeNull()
  })
})

describe('lớp phủ vùng dùng mặt nạ cuối', () => {
  it('lớp có chỉnh sửa lấy mặt nạ cuối từ engine (layerMask) theo Recipe và id lớp; lớp AI thô lấy mặt phẳng 256×256; vùng tự vẽ có màu hổ phách', async () => {
    const engine = fakeEngine(0.5)
    const m = mount({ engine, recipe: addStroke(withSkin(), 'skin', { mode: 'erase', radius: 300, hardness: 50, pts: [5, 5] }) })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    expect(m.engine.layerMaskCalls.length).toBeGreaterThan(0)
    expect(m.engine.layerMaskCalls.at(-1)!.id).toBe('auto-skin')
    const last = putImageData.mock.calls.at(-1)![0] as { data: Uint8ClampedArray; width: number }
    expect(last.width).toBe(4)
    expect(last.data[3]).toBe(Math.round(0.5 * 0.45 * 255))
    expect(document.querySelector('.region-overlay')!.getAttribute('data-region')).toBe('skin')
    m.unmount()
    const m2 = mount({ engine: fakeEngine(1) })
    await advance(10)
    newArea()
    await advance(10)
    expect(document.querySelector('.region-overlay')!.getAttribute('data-region')).toBe('area')
    expect(m2.engine.layerMaskCalls.at(-1)!.id).toBe('area-1')
    const px = (putImageData.mock.calls.at(-1)![0] as { data: Uint8ClampedArray }).data
    expect([px[0], px[1], px[2]]).toEqual([245, 166, 35])
  })

  it('Invert đảo lớp phủ: 1 − mặt nạ cuối; mặt phẳng AI thô cũng đảo', async () => {
    const engine = fakeEngine(1)
    const r = addArea(plain())!.recipe
    const inverted = { ...r, layers: [{ ...(r.layers as Array<Record<string, any>>)[0], mask: { type: 'brush', invert: true } }] }
    mount({ engine, recipe: inverted })
    await advance(10)
    choose('Area 1')
    await advance(10)
    expect((putImageData.mock.calls.at(-1)![0] as { data: Uint8ClampedArray }).data[3]).toBe(0)
  })

  it('layerMask lỗi (chưa có mặt nạ AI) thì không có lớp phủ nhưng Editor vẫn dùng được', async () => {
    const engine = fakeEngine()
    engine.layerMask = () => {
      throw new Error('LAYER_MASK_MISSING')
    }
    mount({ engine, recipe: addArea(plain())!.recipe })
    await advance(10)
    choose('Area 1')
    await advance(10)
    expect(document.querySelector('.region-overlay')).toBeNull()
    expect(screen.getByRole('button', { name: 'Paint' })).toBeInTheDocument()
  })

  it('đang kéo thanh: lớp phủ và render dựng mặt nạ ở lưới thô (fast); thả thì về lưới đầy đủ', async () => {
    const engine = fakeEngine(1)
    const r = addStroke(addArea(plain())!.recipe, 'area:area-1', { mode: 'add', radius: 300, hardness: 50, pts: [5, 5] })
    mount({ engine, recipe: r })
    await advance(10)
    choose('Area 1')
    await advance(10)
    const before = engine.layerMaskCalls.length
    drag('Feather', 20)
    await advance(10)
    const during = engine.layerMaskCalls.slice(before)
    expect(during.length).toBeGreaterThan(0)
    expect(during.every((c) => c.fast), 'lớp phủ dựng lưới thô khi kéo').toBe(true)
    expect(engine.maskGridCalls.at(-1), 'maskGrid nhận cờ fast').toBe(true)
    expect(engine.calls.at(-1)!.half, 'render dùng bản tạm khi kéo').toBe(true)
    release('Feather')
    await advance(10)
    expect(engine.layerMaskCalls.at(-1)!.fast, 'thả thì về lưới đầy đủ').toBe(false)
  })
})

describe('tự tải mặt nạ AI chỉ khi cần', () => {
  it('Recipe chỉ có vùng tự vẽ: không tải mặt nạ AI dù chưa có; có lớp AI bật thì tải', async () => {
    const a = mount({ recipe: addArea(plain())!.recipe, masks: { status: 'idle', data: null } })
    await advance(10)
    expect(a.load).not.toHaveBeenCalled()
    a.unmount()
    const b = mount({ recipe: withSkin(), masks: { status: 'idle', data: null } })
    await advance(10)
    expect(b.load).toHaveBeenCalledTimes(1)
  })

  it('Recipe có lớp AI mà mặt nạ lỗi, không có lớp AI: lời nhắn thay vì biểu ngữ', async () => {
    mount({ recipe: addArea(plain())!.recipe, masks: { status: 'failed', data: null } })
    await advance(10)
    expect(screen.getByText(/You can still draw a new area/)).toBeInTheDocument()
    expect(screen.queryByText(/area layers could not be loaded/)).toBeNull()
    expect(scope('Area 1')).not.toBeDisabled()
  })
})

describe('ZoomStage ở chế độ vẽ, useSpaceKey và useBrushSettings', () => {
  it('ZoomStage có lớp is-drawing khi đang vẽ, không có khi không', () => {
    const view = (drawing: boolean) => (
      <I18nProvider initial="en">
        <ZoomStage imgW={100} imgH={50} drawing={drawing}>
          <div />
        </ZoomStage>
      </I18nProvider>
    )
    const { container, rerender } = render(view(true))
    expect(container.querySelector('.editor-stage')!.classList.contains('is-drawing')).toBe(true)
    rerender(view(false))
    expect(container.querySelector('.editor-stage')!.classList.contains('is-drawing')).toBe(false)
  })

  it('Space giữ thì ref true, nhả hoặc mất focus cửa sổ thì false; không hoạt động khi tắt hay đang gõ', () => {
    const on = renderHook(() => useSpaceKey(true))
    expect(on.result.current.current).toBe(false)
    fireEvent.keyDown(window, { key: ' ' })
    expect(on.result.current.current).toBe(true)
    fireEvent.keyUp(window, { key: ' ' })
    expect(on.result.current.current).toBe(false)
    fireEvent.keyDown(window, { key: ' ' })
    fireEvent.blur(window)
    expect(on.result.current.current).toBe(false)
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: ' ' })
    expect(on.result.current.current).toBe(false)
    input.remove()
    const off = renderHook(() => useSpaceKey(false))
    fireEvent.keyDown(window, { key: ' ' })
    expect(off.result.current.current).toBe(false)
  })

  it('cài đặt cọ: mặc định, lưu, đọc lại, dữ liệu hỏng thì về mặc định, kẹp khoảng', () => {
    const a = renderHook(() => useBrushSettings())
    expect(a.result.current[0]).toEqual(DEFAULT_BRUSH)
    act(() => a.result.current[1]({ mode: 'erase', size: 7.5 }))
    expect(a.result.current[0]).toEqual({ ...DEFAULT_BRUSH, mode: 'erase', size: 7.5 })
    const b = renderHook(() => useBrushSettings())
    expect(b.result.current[0]).toEqual({ ...DEFAULT_BRUSH, mode: 'erase', size: 7.5 })
    window.localStorage.setItem('edp.editor.brush', '{"mode":"zzz","size":999,"hardness":-5}')
    expect(renderHook(() => useBrushSettings()).result.current[0]).toEqual({ mode: 'add', size: 25, hardness: 0, smart: true, sensitivity: 50 })
    window.localStorage.setItem('edp.editor.brush', '{"smart":false,"sensitivity":999}')
    expect(renderHook(() => useBrushSettings()).result.current[0]).toEqual({ ...DEFAULT_BRUSH, smart: false, sensitivity: 100 })
    window.localStorage.setItem('edp.editor.brush', '{"sensitivity":0.2}')
    expect(renderHook(() => useBrushSettings()).result.current[0].sensitivity).toBe(1)
    window.localStorage.setItem('edp.editor.brush', 'không phải JSON')
    expect(renderHook(() => useBrushSettings()).result.current[0]).toEqual(DEFAULT_BRUSH)
    window.localStorage.setItem('edp.editor.brush', '{"size":"x"}')
    expect(renderHook(() => useBrushSettings()).result.current[0]).toEqual(DEFAULT_BRUSH)
  })
})

// ---------- phiên Editor: kích thước ảnh gốc và mặt nạ AI chỉ khi cần ----------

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
const factoryOf = (engine: EditorEngine): EngineFactory => ({ available: () => true, create: async () => engine })

describe('useEditorSession: kích thước ảnh gốc và mặt nạ AI', () => {
  function stub() {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        if (url.endsWith('/proxy')) return new Response(binaryProxy(8, 6), { status: 200 })
        if (url.includes('/masks')) return new Response(binaryMasks(4, 4), { status: 200 })
        return new Response('[]')
      }),
    )
    return urls
  }

  it('đặt kích thước ảnh gốc cho động cơ ngay sau khi nạp proxy; không đặt khi thiếu hoặc bằng 0', async () => {
    stub()
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const recipe = plain()
    const size = { width: 5000, height: 3333 }
    const { result } = renderHook(() => useEditorSession('i1', recipe, factory, size))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(engine.setSourceSize).toHaveBeenCalledTimes(1)
    expect(engine.setSourceSize).toHaveBeenCalledWith(5000, 3333)
    const e2 = fakeEngine()
    const f2 = factoryOf(e2)
    const zero = { width: 0, height: 0 }
    const r2 = renderHook(() => useEditorSession('i1', recipe, f2, zero))
    await waitFor(() => expect(r2.result.current.status).toBe('ready'))
    expect(e2.setSourceSize).not.toHaveBeenCalled()
    const e3 = fakeEngine()
    const f3 = factoryOf(e3)
    const r3 = renderHook(() => useEditorSession('i1', recipe, f3))
    await waitFor(() => expect(r3.result.current.status).toBe('ready'))
    expect(e3.setSourceSize).not.toHaveBeenCalled()
  })

  it('Recipe chỉ có vùng tự vẽ: không tải mặt nạ AI lúc mở; có lớp AI thì tải', async () => {
    const urls = stub()
    const factory = factoryOf(fakeEngine())
    const brushOnly = addArea(plain())!.recipe
    const a = renderHook(() => useEditorSession('i1', brushOnly, factory, null))
    await waitFor(() => expect(a.result.current.status).toBe('ready'))
    expect(urls.some((u) => u.includes('/masks'))).toBe(false)
    const ai = withSkin()
    const f2 = factoryOf(fakeEngine())
    const b = renderHook(() => useEditorSession('i1', ai, f2, null))
    await waitFor(() => expect(b.result.current.status).toBe('ready'))
    expect(urls.filter((u) => u.includes('/masks'))).toEqual(['/v1/images/i1/masks'])
    const ready = b.result.current as Extract<typeof b.result.current, { status: 'ready' }>
    expect(ready.masks.status).toBe('ready')
  })
})
