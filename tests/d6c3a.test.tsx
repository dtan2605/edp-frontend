import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine, EngineFactory } from '../src/editor/engine'
import type { Masks } from '../src/editor/f16'
import type { Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import { useEditorSession, type MasksApi } from '../src/editor/useEditorSession'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// Chỉnh theo vùng của Editor (spec GĐ1d6c3a): bộ chọn phạm vi, bảng vùng, lớp phủ, mặt nạ tải theo yêu cầu. Bộ khung dựng Editor giả theo `d6c2a.test.tsx`.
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

const layered = (): Recipe => ({
  version: 1,
  base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } },
  tone: { contrast: 6 },
  color: { vibrance: 8 },
  layers: [
    { id: 'auto-skin', name: 'Da (tự động)', enabled: true, opacity: 100, mask: { type: 'skin', feather: 0, expand: 0, invert: false }, adjust: { exposure: 0.6, temp: -10 } },
    { id: 'auto-background', enabled: true, opacity: 100, mask: { type: 'background' }, adjust: { exposure: -0.3 } },
  ],
})
const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 }, color: { vibrance: 8 } })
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
    setObjectMask: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: vi.fn(() => new Float32Array(16)),
    maskGrid: vi.fn(() => [4, 4]),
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

/** Mặt nạ 4×4: `person` (và `skin`) là giá trị cố định cho mọi ô. */
const masksOf = (person: number, skin = person): Masks => ({ width: 4, height: 4, skin: new Float32Array(16).fill(skin), person: new Float32Array(16).fill(person), clothes: new Float32Array(16) })

function mount(opts: { recipe?: Recipe; masks?: Partial<MasksApi> } = {}) {
  const engine = fakeEngine()
  const save = fakeSave()
  const load = vi.fn()
  const base: MasksApi = { status: 'ready', data: masksOf(1, 0.5), epoch: 0, load, ...opts.masks }
  const el = (m: MasksApi) => (
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(opts.recipe ?? layered())} themeLabel="Elegant" engine={engine} estimate={estimate} masks={m} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>
  )
  const utils = render(el(base))
  return { engine, save, load, ...utils, setMasks: (next: Partial<MasksApi>) => utils.rerender(el({ ...base, ...next })) }
}

const range = (label: string) => screen.getByLabelText(label, { selector: 'input[type="range"]' }) as HTMLInputElement
const drag = (label: string, value: number) => fireEvent.change(range(label), { target: { value: String(value) } })
const release = (label: string) => fireEvent.pointerUp(range(label))
const scope = (name: RegExp | string) => screen.getByRole('radio', { name }) as HTMLInputElement
const choose = (name: RegExp | string) => fireEvent.click(scope(name))
const lastCall = (e: FakeEngine) => e.calls[e.calls.length - 1]
const overlay = (c: HTMLElement) => c.querySelector('.region-overlay') as HTMLElement | null
const layerOf = (r: Recipe, id: string) => (r.layers as Array<Record<string, unknown>>).find((l) => l.id === id)!

describe('bộ chọn phạm vi', () => {
  it('bốn nút radio, mặc định Toàn ảnh với bảng điều khiển đầy đủ; mũi tên và nút chuyển phạm vi', async () => {
    mount()
    await advance(10)
    const group = screen.getByRole('radiogroup', { name: 'Area to adjust' })
    expect(within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['whole', 'skin', 'background', 'subject', 'clothes'])
    expect(scope('Whole photo').checked).toBe(true)
    expect(document.querySelector('details[data-group="basic"]')).not.toBeNull()
    expect(document.querySelector('.region-panel')).toBeNull()
    choose(/^Skin/)
    await advance(10)
    expect(scope(/^Skin/).checked).toBe(true)
    expect(document.querySelector('details[data-group="basic"]')).toBeNull()
    expect(document.querySelector('.region-panel')).not.toBeNull()
    choose('Whole photo')
    await advance(10)
    expect(document.querySelector('details[data-group="basic"]')).not.toBeNull()
  })

  it('chấm "có chỉnh" ở nút vùng khi lớp bật và có exposure hoặc temp khác 0; Người chưa có lớp thì không chấm', async () => {
    mount()
    await advance(10)
    expect(scope(/^Skin/).closest('label')!.querySelector('.group-dot')).not.toBeNull()
    expect(scope(/^Background/).closest('label')!.querySelector('.group-dot')).not.toBeNull()
    expect(scope(/^Person/).closest('label')!.querySelector('.group-dot')).toBeNull()
    expect(scope('Whole photo').closest('label')!.querySelector('.group-dot')).toBeNull()
  })

  it('chọn vùng khi chưa có mặt nạ thì gọi load và hiện "Finding the region…" cho tới khi xong; chọn Toàn ảnh thì không gọi', async () => {
    const m = mount({ recipe: plain(), masks: { status: 'idle', data: null } })
    await advance(10)
    expect(m.load).not.toHaveBeenCalled()
    choose('Whole photo')
    expect(m.load).not.toHaveBeenCalled()
    choose(/^Skin/)
    await advance(10)
    expect(m.load).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Finding the region…')).toBeInTheDocument()
    expect(screen.queryByLabelText('Exposure', { selector: 'input[type="range"]' })).toBeNull()
    m.setMasks({ status: 'loading', data: null })
    await advance(10)
    expect(screen.getByText('Finding the region…')).toBeInTheDocument()
    m.setMasks({ status: 'ready', data: masksOf(1, 0.5), epoch: 1 })
    await advance(10)
    expect(screen.queryByText('Finding the region…')).toBeNull()
    expect(range('Exposure')).toHaveValue('0')
  })

  it('lớp object mask của SAM 3 (CR-012) hiện như một vùng trong bộ chọn và chỉnh được', async () => {
    const recipe: Recipe = { ...plain(), layers: [{ id: 'object-stone', name: 'Stone', enabled: true, opacity: 100, mask: { type: 'object', semantic: 'stone', ref: 'object:stone' }, adjust: {} }] }
    mount({ recipe })
    await advance(10)
    const group = screen.getByRole('radiogroup', { name: 'Area to adjust' })
    expect(within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['whole', 'skin', 'background', 'subject', 'clothes', 'area:object-stone'])
    choose(/^Stone/)
    await advance(10)
    expect(scope(/^Stone/).checked).toBe(true)
    expect(range('Exposure')).toHaveValue('0')
  })
})

describe('bảng vùng', () => {
  it('hiện đúng giá trị của lớp auto-skin và auto-background; chỉ Exposure, Warmth, Opacity (không còn nhóm toàn cục)', async () => {
    mount()
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    expect(range('Exposure')).toHaveValue('0.6')
    expect(range('Warmth')).toHaveValue('-10')
    expect(range('Opacity')).toHaveValue('100')
    expect(screen.queryByLabelText('Contrast', { selector: 'input[type="range"]' })).toBeNull()
    expect(screen.getByText(/Per area you can adjust exposure, warmth, saturation, vibrance and HSL/)).toBeInTheDocument()
    choose(/^Background/)
    await advance(10)
    expect(range('Exposure')).toHaveValue('-0.3')
    expect(range('Warmth')).toHaveValue('0')
  })

  it('kéo Exposure đổi đúng trường của lớp, render khung tạm rồi đầy đủ, tự lưu một revision; Undo trả về', async () => {
    const m = mount()
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    drag('Exposure', 1.2)
    await advance(10)
    expect(lastCall(m.engine).half).toBe(true)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').adjust).toEqual({ exposure: 1.2, temp: -10 })
    expect(layerOf(lastCall(m.engine).recipe, 'auto-background').adjust).toEqual({ exposure: -0.3 })
    release('Exposure')
    await advance(IDLE_FULL_MS + 20)
    expect(lastCall(m.engine).half).toBe(false)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').adjust).toEqual({ exposure: 1.2, temp: -10 })
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.puts).toHaveLength(1)
    expect(layerOf(m.save.puts[0].recipe, 'auto-skin').adjust).toEqual({ exposure: 1.2, temp: -10 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').adjust).toEqual({ exposure: 0.6, temp: -10 })
  })

  it('ảnh chưa có lớp: chỉnh lần đầu tạo lớp region-skin đúng schema; nhập số và nhấp đúp về mặc định', async () => {
    const m = mount({ recipe: plain() })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    drag('Warmth', 25)
    release('Warmth')
    await advance(IDLE_FULL_MS + 20)
    expect(lastCall(m.engine).recipe.layers).toEqual([{ id: 'region-skin', enabled: true, opacity: 100, mask: { type: 'skin' }, adjust: { temp: 25 } }])
    fireEvent.doubleClick(range('Warmth'))
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'region-skin').adjust).toEqual({ temp: 0 })
    const number = screen.getByRole('textbox', { name: /^Exposure / }) as HTMLInputElement
    fireEvent.focus(number)
    fireEvent.change(number, { target: { value: '0,5' } })
    fireEvent.blur(number)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'region-skin').adjust).toEqual({ temp: 0, exposure: 0.5 })
  })

  it('Opacity, Bật/Tắt vùng và Xóa chỉnh vùng này; chỉnh lớp đang tắt thì tự bật lại', async () => {
    const m = mount()
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    drag('Opacity', 40)
    release('Opacity')
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').opacity).toBe(40)
    const toggle = screen.getByRole('button', { name: 'Area on' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(toggle)
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').enabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Area on' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText("This area's adjustment is switched off, so it has no effect.")).toBeInTheDocument()
    drag('Exposure', 0.9)
    release('Exposure')
    await advance(IDLE_FULL_MS + 20)
    expect(layerOf(lastCall(m.engine).recipe, 'auto-skin').enabled).toBe(true)
    expect(screen.queryByText(/switched off/)).toBeNull()
    drag('Opacity', 0)
    release('Opacity')
    await advance(IDLE_FULL_MS + 20)
    expect(screen.getByText('Opacity is 0%, so this area has no effect.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "Remove this area's edits" }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastCall(m.engine).recipe.layers as Array<{ id: string }>).map((l) => l.id)).toEqual(['auto-background'])
    expect(range('Exposure')).toHaveValue('0')
    expect(screen.getByRole('button', { name: "Remove this area's edits" })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Area on' })).toBeDisabled()
  })

  it('còn lớp thứ hai cùng loại thì có ghi chú', async () => {
    const r = layered()
    ;(r.layers as unknown[]).push({ id: 'extra', enabled: true, mask: { type: 'skin' }, adjust: {} })
    mount({ recipe: r })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    expect(screen.getByText('1 more layer(s) of this kind are not shown here.')).toBeInTheDocument()
  })

  it('tiếng Việt: nhãn nút phạm vi và thanh vùng', async () => {
    const engine = fakeEngine()
    render(
      <I18nProvider initial="vi">
        <MemoryRouter>
          <ToastProvider>
            <EditorWorkspace image={image} initial={envelope(layered())} themeLabel="Elegant" engine={engine} estimate={estimate} masks={{ status: 'ready', data: masksOf(1), epoch: 0, load: vi.fn() }} saveApi={fakeSave().api} />
          </ToastProvider>
        </MemoryRouter>
      </I18nProvider>,
    )
    await advance(10)
    expect(screen.getByRole('radiogroup', { name: 'Vùng cần chỉnh' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /^Da/ }))
    await advance(10)
    expect(range('Phơi sáng')).toHaveValue('0.6')
    expect(range('Độ ấm')).toBeInTheDocument()
    expect(range('Độ che phủ')).toBeInTheDocument()
  })
})

describe('lớp phủ vùng', () => {
  it('bật mặc định khi chọn vùng, ẩn ở Toàn ảnh, nút Hiện vùng bật tắt, đúng vùng', async () => {
    const { container } = mount()
    await advance(10)
    expect(overlay(container)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show region' })).toBeNull()
    choose(/^Skin/)
    await advance(10)
    expect(overlay(container)).not.toBeNull()
    expect(overlay(container)!.getAttribute('data-region')).toBe('skin')
    expect(overlay(container)!.getAttribute('aria-hidden')).toBe('true')
    const btn = screen.getByRole('button', { name: 'Show region' })
    expect(btn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(btn)
    expect(overlay(container)).toBeNull()
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(btn)
    choose(/^Background/)
    await advance(10)
    expect(overlay(container)!.getAttribute('data-region')).toBe('background')
    choose('Whole photo')
    await advance(10)
    expect(overlay(container)).toBeNull()
  })

  it('vẽ mặt nạ vào canvas phụ: Da theo skin, Nền = 1 − person; alpha tối đa 0,45', async () => {
    mount({ masks: { data: { width: 2, height: 1, skin: Float32Array.from([1, 0]), person: Float32Array.from([1, 0.5]), clothes: new Float32Array(2) } } })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    const skinPx = (putImageData.mock.calls.at(-1)![0] as { data: Uint8ClampedArray }).data
    expect([skinPx[3], skinPx[7]]).toEqual([Math.round(0.45 * 255), 0])
    choose(/^Background/)
    await advance(10)
    const bgPx = (putImageData.mock.calls.at(-1)![0] as { data: Uint8ClampedArray }).data
    expect([bgPx[3], bgPx[7]]).toEqual([0, Math.round(0.5 * 0.45 * 255)])
  })

  it('mờ khi đang kéo thanh, rõ lại khi thả; không hiện khi đang xem ảnh Trước và không nhận chuột', async () => {
    const { container } = mount()
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    expect(overlay(container)!.classList.contains('is-dim')).toBe(false)
    drag('Exposure', 1)
    await advance(10)
    expect(overlay(container)!.classList.contains('is-dim')).toBe(true)
    release('Exposure')
    await advance(10)
    expect(overlay(container)!.classList.contains('is-dim')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Before' }))
    await advance(10)
    expect(overlay(container)).toBeNull()
  })
})

describe('không có người và mặt nạ lỗi', () => {
  it('dưới 5% diện tích người: ba nút vùng khóa, về Toàn ảnh, có lời nhắn', async () => {
    mount({ masks: { data: masksOf(0, 0) } })
    await advance(10)
    for (const n of [/^Skin/, /^Background/, /^Person/]) expect(scope(n)).toBeDisabled()
    expect(scope('Whole photo')).not.toBeDisabled()
    expect(screen.getByText('No person found in this photo, so Skin, Background, Person and Clothes are off. Use Whole photo or draw a new area.')).toBeInTheDocument()
    expect(scope('Whole photo').checked).toBe(true)
  })

  it('đang ở một vùng mà mặt nạ cho thấy không có người thì tự về Toàn ảnh', async () => {
    const m = mount({ recipe: plain(), masks: { status: 'idle', data: null } })
    await advance(10)
    choose(/^Person/)
    await advance(10)
    expect(screen.getByText('Finding the region…')).toBeInTheDocument()
    m.setMasks({ status: 'ready', data: masksOf(0, 0), epoch: 1 })
    await advance(10)
    expect(scope('Whole photo').checked).toBe(true)
    expect(document.querySelector('details[data-group="basic"]')).not.toBeNull()
    expect(screen.getByText('No person found in this photo, so Skin, Background, Person and Clothes are off. Use Whole photo or draw a new area.')).toBeInTheDocument()
  })

  it('đúng 5% người thì không khóa; dưới 5% thì khóa', async () => {
    const at = (n: number): Masks => ({ width: 20, height: 1, skin: new Float32Array(20), person: Float32Array.from({ length: 20 }, (_, i) => (i < n ? 1 : 0)), clothes: new Float32Array(20) })
    const a = mount({ masks: { data: at(1) } })
    await advance(10)
    expect(scope(/^Skin/)).not.toBeDisabled()
    a.unmount()
    mount({ masks: { data: { width: 40, height: 1, skin: new Float32Array(40), person: Float32Array.from({ length: 40 }, (_, i) => (i < 1 ? 1 : 0)), clothes: new Float32Array(40) } } })
    await advance(10)
    expect(scope(/^Skin/)).toBeDisabled()
  })

  it('mặt nạ lỗi: ba nút vùng khóa; Recipe không lớp thì có lời nhắn, Recipe có lớp thì có biểu ngữ xem trước bỏ qua lớp', async () => {
    const a = mount({ recipe: plain(), masks: { status: 'failed', data: null } })
    await advance(10)
    expect(scope(/^Skin/)).toBeDisabled()
    expect(screen.getByText('The areas could not be found, so Skin, Background, Person and Clothes are unavailable. You can still draw a new area.')).toBeInTheDocument()
    expect(screen.queryByText(/area layers could not be loaded/)).toBeNull()
    a.unmount()
    mount({ masks: { status: 'failed', data: null } })
    await advance(10)
    expect(scope(/^Skin/)).toBeDisabled()
    expect(screen.getByText(/area layers could not be loaded/)).toBeInTheDocument()
  })
})

describe('tải mặt nạ tự động và render lại', () => {
  it('Recipe có lớp mà chưa có mặt nạ thì tự gọi load; đã có hoặc Recipe không lớp thì không gọi', async () => {
    const a = mount({ masks: { status: 'idle', data: null } })
    await advance(10)
    expect(a.load).toHaveBeenCalledTimes(1)
    a.unmount()
    const b = mount()
    await advance(10)
    expect(b.load).not.toHaveBeenCalled()
    b.unmount()
    const c = mount({ recipe: plain(), masks: { status: 'idle', data: null } })
    await advance(10)
    expect(c.load).not.toHaveBeenCalled()
  })

  it('Recipe đã có lớp (do chỉnh vùng, hoặc Undo, Redo, khôi phục đưa về bản có lớp) mà mặt nạ chưa có thì tự tải', async () => {
    const m = mount({ recipe: plain(), masks: { status: 'idle', data: null } })
    await advance(10)
    // tạo lớp khi mặt nạ đã sẵn sàng, rồi mô phỏng phiên chưa có mặt nạ (idle) với Recipe đã có lớp
    m.setMasks({ status: 'ready', data: masksOf(1), epoch: 1 })
    await advance(10)
    choose(/^Skin/)
    await advance(10)
    drag('Exposure', 0.8)
    release('Exposure')
    await advance(10)
    m.load.mockClear()
    m.setMasks({ status: 'idle', data: null, epoch: 1 })
    await advance(10)
    expect(m.load).toHaveBeenCalledTimes(1)
  })

  it('mặt nạ mới vào động cơ (epoch tăng) thì render lại dù Recipe không đổi', async () => {
    const m = mount({ masks: { epoch: 0 } })
    await advance(IDLE_FULL_MS + 50)
    const before = m.engine.calls.length
    expect(before).toBeGreaterThan(0)
    m.setMasks({ epoch: 1 })
    await advance(IDLE_FULL_MS + 50)
    expect(m.engine.calls.length).toBeGreaterThan(before)
  })
})

// ---------- phiên Editor: tải mặt nạ theo yêu cầu ----------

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
function binaryObjectMask(w: number, h: number): ArrayBuffer {
  const n = w * h
  const buf = new ArrayBuffer(32 + n * 2)
  const dv = new DataView(buf)
  'EDPOBJMS'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)))
  ;[1, w, h, 1, 1, 0].forEach((v, i) => dv.setUint32(8 + 4 * i, v, true))
  for (let i = 0; i < n; i++) dv.setUint16(32 + 2 * i, 0x3800, true)
  return buf
}

type Handler = (url: string) => Promise<Response> | Response
function stubFetch(handler: Handler) {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url)
      return handler(url)
    }),
  )
  return urls
}
const okBytes = (b: ArrayBuffer) => new Response(b, { status: 200 })
const factoryOf = (engine: EditorEngine): EngineFactory => ({ available: () => true, create: async () => engine })

describe('useEditorSession: mặt nạ theo yêu cầu', () => {
  it('Recipe không lớp: không gọi API mặt nạ lúc mở; load() gọi ?force=1, nạp vào động cơ, status ready, epoch 1; gọi lại không tải thêm', async () => {
    const urls = stubFetch((u) => (u.endsWith('/proxy') ? okBytes(binaryProxy(8, 6)) : u.includes('/masks') ? okBytes(binaryMasks(4, 4)) : new Response('[]')))
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const { result } = renderHook(() => useEditorSession('i1', plain(), factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const ready = () => (result.current as Extract<typeof result.current, { status: 'ready' }>).masks
    expect(ready().status).toBe('idle')
    expect(urls.some((u) => u.includes('/masks'))).toBe(false)
    act(() => ready().load())
    await waitFor(() => expect(ready().status).toBe('ready'))
    expect(urls.filter((u) => u.includes('/masks'))).toEqual(['/v1/images/i1/masks?force=1'])
    expect(engine.setMasks).toHaveBeenCalledTimes(1)
    expect((engine.setMasks as ReturnType<typeof vi.fn>).mock.calls[0].slice(0, 2)).toEqual([4, 4])
    expect(ready().epoch).toBe(1)
    expect(ready().data?.width).toBe(4)
    act(() => {
      ready().load()
      ready().load()
    })
    await advance(10)
    expect(urls.filter((u) => u.includes('/masks'))).toHaveLength(1)
  })

  it('hai lần load() liên tiếp trước khi xong chỉ tải một lần', async () => {
    let release: (r: Response) => void = () => {}
    const urls = stubFetch((u) => (u.endsWith('/proxy') ? okBytes(binaryProxy(8, 6)) : u.includes('/masks') ? new Promise<Response>((res) => (release = res)) : new Response('[]')))
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const { result } = renderHook(() => useEditorSession('i1', plain(), factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const m = () => (result.current as Extract<typeof result.current, { status: 'ready' }>).masks
    act(() => {
      m().load()
      m().load()
    })
    expect(m().status).toBe('loading')
    release(okBytes(binaryMasks(4, 4)))
    await waitFor(() => expect(m().status).toBe('ready'))
    expect(urls.filter((u) => u.includes('/masks'))).toHaveLength(1)
  })

  it('tải lỗi: status failed; thử lại được và thành công', async () => {
    let fail = true
    stubFetch((u) => (u.endsWith('/proxy') ? okBytes(binaryProxy(8, 6)) : u.includes('/masks') ? (fail ? new Response(JSON.stringify({ code: 'MODEL_UNAVAILABLE' }), { status: 503, headers: { 'Content-Type': 'application/json' } }) : okBytes(binaryMasks(4, 4))) : new Response('[]')))
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const { result } = renderHook(() => useEditorSession('i1', plain(), factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const m = () => (result.current as Extract<typeof result.current, { status: 'ready' }>).masks
    act(() => m().load())
    await waitFor(() => expect(m().status).toBe('failed'))
    expect(engine.setMasks).not.toHaveBeenCalled()
    fail = false
    act(() => m().load())
    await waitFor(() => expect(m().status).toBe('ready'))
    expect(engine.setMasks).toHaveBeenCalledTimes(1)
  })

  it('Recipe có lớp: nạp mặt nạ lúc mở (không force), status ready, epoch 0', async () => {
    const urls = stubFetch((u) => (u.endsWith('/proxy') ? okBytes(binaryProxy(8, 6)) : u.includes('/masks') ? okBytes(binaryMasks(4, 4)) : new Response('[]')))
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const recipe = layered()
    const { result } = renderHook(() => useEditorSession('i1', recipe, factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const m = (result.current as Extract<typeof result.current, { status: 'ready' }>).masks
    expect(m.status).toBe('ready')
    expect(m.epoch).toBe(0)
    expect(urls.filter((u) => u.includes('/masks'))).toEqual(['/v1/images/i1/masks'])
  })

  it('đổi ảnh khi đang tải: kết quả của ảnh cũ bị bỏ, ảnh mới bắt đầu ở idle', async () => {
    let releaseOld: (r: Response) => void = () => {}
    stubFetch((u) => {
      if (u.endsWith('/proxy')) return okBytes(binaryProxy(8, 6))
      if (u === '/v1/images/i1/masks?force=1') return new Promise<Response>((res) => (releaseOld = res))
      return new Response('[]')
    })
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const recipe = plain()
    const { result, rerender } = renderHook(({ id }) => useEditorSession(id, recipe, factory), { initialProps: { id: 'i1' } })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => (result.current as Extract<typeof result.current, { status: 'ready' }>).masks.load())
    rerender({ id: 'i2' })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    releaseOld(okBytes(binaryMasks(4, 4)))
    await advance(20)
    const m = (result.current as Extract<typeof result.current, { status: 'ready' }>).masks
    expect(m.status).toBe('idle')
    expect(engine.setMasks).not.toHaveBeenCalled()
  })
})

describe('useEditorSession: object mask thêm giữa phiên', () => {
  const api = (result: { current: ReturnType<typeof useEditorSession> }) => (result.current as Extract<ReturnType<typeof useEditorSession>, { status: 'ready' }>).masks

  it('loadObjects tải object mask còn thiếu vào động cơ, tăng epoch, không tải lại semantic đã có', async () => {
    const urls = stubFetch((u) => (u.endsWith('/proxy') ? okBytes(binaryProxy(8, 6)) : u.includes('/object-masks') ? okBytes(binaryObjectMask(4, 4)) : new Response('[]')))
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const { result } = renderHook(() => useEditorSession('i1', plain(), factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(api(result).epoch).toBe(0)
    act(() => api(result).loadObjects?.(['flower_bouquet']))
    await waitFor(() => expect(engine.setObjectMask).toHaveBeenCalledTimes(1))
    const call = (engine.setObjectMask as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call.slice(0, 3)).toEqual(['flower_bouquet', 4, 4])
    await waitFor(() => expect(api(result).epoch).toBe(1))
    act(() => api(result).loadObjects?.(['flower_bouquet']))
    await advance(10)
    expect(urls.filter((u) => u.includes('/object-masks'))).toHaveLength(1)
  })

  it('máy chủ trả 404 tạm thời (Editor chưa lưu revision): thử lại rồi thành công, không báo failed', async () => {
    let calls = 0
    stubFetch((u) => {
      if (u.endsWith('/proxy')) return okBytes(binaryProxy(8, 6))
      if (u.includes('/object-masks')) return ++calls < 3 ? new Response(JSON.stringify({ code: 'OBJECT_MASK_NOT_FOUND' }), { status: 404, headers: { 'Content-Type': 'application/json' } }) : okBytes(binaryObjectMask(4, 4))
      return new Response('[]')
    })
    const engine = fakeEngine()
    const factory = factoryOf(engine)
    const { result } = renderHook(() => useEditorSession('i1', plain(), factory))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => api(result).loadObjects?.(['flower_bouquet']))
    await advance(1500)
    await advance(1500)
    await waitFor(() => expect(engine.setObjectMask).toHaveBeenCalledTimes(1))
    expect(api(result).status).not.toBe('failed')
  })
})
