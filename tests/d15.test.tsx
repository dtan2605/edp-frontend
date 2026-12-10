import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/http'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace, type HealApi } from '../src/editor/EditorWorkspace'
import type { EditorEngine } from '../src/editor/engine'
import type { Proxy } from '../src/editor/f16'
import { addHealOp, HEAL_MAX_OPS, healKey, removeHealOp, setHealMethod, toggleHealOp, type HealMethod } from '../src/editor/heal'
import { initialState, reducer } from '../src/editor/editorState'
import type { Recipe } from '../src/editor/recipeEdit'
import { sameRecipe } from '../src/editor/recipeEdit'
import type { Stroke } from '../src/editor/regions'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import { useHealedProxy, type ProxyLoader } from '../src/editor/useHealedProxy'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import { ToastProvider } from '../src/state/Toast'

// GĐ1d15 Task 3: công cụ Remove (xóa vật thể) trong Editor: hàm thuần, hook tải lại proxy, giao diện.

const stroke = (x = 2000, y = 3000): Stroke => ({ mode: 'add', radius: 40, hardness: 80, pts: [x, y, x + 300, y + 200] })
const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })
const withHeal = (method: HealMethod = 'smooth', enabled = true): Recipe => ({ ...plain(), heal: [{ id: 'h1', enabled, method, strokes: [stroke()] }] })
const proxyOf = (): Proxy => ({ width: 4, height: 4, data: new Float32Array(48) })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData: vi.fn() })) as unknown as HTMLCanvasElement['getContext'])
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
// effect đặt hẹn giờ tự lưu sau khi promise (máy chủ) trả về: một nhịp nhỏ trước để effect chạy, rồi mới qua thời gian lưu
const flushSave = async () => {
  await advance(10)
  await advance(AUTOSAVE_MS + 50)
}

describe('hàm thuần của xóa vật thể (heal.ts)', () => {
  it('thêm op với id h1, h2 và bỏ trường snap; Recipe rỗng bỏ khóa heal', () => {
    const r1 = addHealOp(plain(), [{ ...stroke(), snap: 50 }], 'lama')
    expect(r1.heal).toEqual([{ id: 'h1', enabled: true, method: 'lama', strokes: [{ mode: 'add', radius: 40, hardness: 80, pts: stroke().pts }] }])
    const r2 = addHealOp(r1, [stroke(100, 100)], 'smooth')
    expect((r2.heal as Array<{ id: string }>).map((o) => o.id)).toEqual(['h1', 'h2'])
    expect(removeHealOp(removeHealOp(r2, 'h1'), 'h2')).toEqual(plain())
    expect('heal' in removeHealOp(r1, 'h1')).toBe(false)
  })

  it('giới hạn 50 op và không có nét thì trả đúng Recipe cũ', () => {
    let r = plain()
    for (let i = 0; i < HEAL_MAX_OPS; i++) r = addHealOp(r, [stroke()], 'smooth')
    expect(addHealOp(r, [stroke()], 'smooth')).toBe(r)
    expect(addHealOp(plain(), [], 'smooth')).toEqual(plain())
  })

  it('bật/tắt và đổi phương pháp; không đổi gì thì trả cùng đối tượng', () => {
    const r = withHeal('smooth')
    expect(toggleHealOp(r, 'h1').heal).toEqual([{ ...(r.heal as object[])[0], enabled: false }])
    expect(setHealMethod(r, 'h1', 'smooth')).toBe(r)
    expect(setHealMethod(r, 'h1', 'lama').heal).toEqual([{ ...(r.heal as object[])[0], method: 'lama' }])
    expect(toggleHealOp(r, 'nope')).toBe(r)
  })

  it('healKey: chỉ op bật, theo phương pháp và nét; không đổi khi thứ tự khóa của nét khác', () => {
    expect(healKey(plain())).toBe('')
    expect(healKey(withHeal('smooth', false))).toBe('')
    expect(healKey(withHeal('smooth'))).not.toBe(healKey(withHeal('lama')))
    const shuffled = withHeal('smooth')
    const s = (shuffled.heal as Array<{ strokes: Stroke[] }>)[0].strokes[0]
    shuffled.heal = [{ ...(shuffled.heal as object[])[0], strokes: [{ pts: s.pts, hardness: s.hardness, radius: s.radius, mode: 'add' }] }]
    expect(healKey(shuffled)).toBe(healKey(withHeal('smooth')))
  })

  it('mỗi thay đổi là một bước Undo (reducer)', () => {
    const s0 = initialState(plain(), 1)
    const s1 = reducer(s0, { type: 'edit', recipe: addHealOp(plain(), [stroke()], 'smooth') })
    const s2 = reducer(s1, { type: 'undo' })
    expect(sameRecipe(s2.recipe, plain())).toBe(true)
    expect(s2.past).toHaveLength(0)
  })
})

describe('useHealedProxy', () => {
  const engineStub = () => ({ setImage: vi.fn() }) as unknown as EditorEngine & { setImage: ReturnType<typeof vi.fn> }

  it('không tải khi khóa không đổi; khóa đổi thì tải có heal=true, nạp ảnh, tải lại mặt nạ', async () => {
    const engine = engineStub()
    const load = vi.fn(async () => proxyOf())
    const reloadMasks = vi.fn()
    const { rerender, result } = renderHook(({ saved }: { saved: Recipe }) => useHealedProxy({ imageId: 'i1', engine, saved, initial: plain(), reloadMasks, load: load as ProxyLoader }), {
      initialProps: { saved: plain() },
    })
    await advance(10)
    expect(load).not.toHaveBeenCalled()
    rerender({ saved: withHeal() })
    expect(result.current.pending).toBe(true)
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(load).toHaveBeenCalledWith('i1', true, expect.any(AbortSignal))
    expect(engine.setImage).toHaveBeenCalledWith(4, 4, expect.any(Float32Array))
    expect(result.current.imageEpoch).toBe(1)
    expect(reloadMasks).toHaveBeenCalledTimes(1)
    rerender({ saved: withHeal() })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('khi không còn op bật thì tải proxy gốc (heal=false)', async () => {
    const engine = engineStub()
    const load = vi.fn(async () => proxyOf())
    const { rerender, result } = renderHook(({ saved }: { saved: Recipe }) => useHealedProxy({ imageId: 'i1', engine, saved, initial: withHeal(), load: load as ProxyLoader }), {
      initialProps: { saved: withHeal() },
    })
    rerender({ saved: plain() })
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(load).toHaveBeenLastCalledWith('i1', false, expect.any(AbortSignal))
  })

  it('yêu cầu mới hơn hủy yêu cầu cũ; kết quả cũ đến sau bị bỏ', async () => {
    const engine = engineStub()
    const calls: Array<{ signal: AbortSignal; resolve: (p: Proxy) => void }> = []
    const load: ProxyLoader = (_id, _heal, signal) => new Promise<Proxy>((resolve) => calls.push({ signal, resolve }))
    const { rerender, result } = renderHook(({ saved }: { saved: Recipe }) => useHealedProxy({ imageId: 'i1', engine, saved, initial: plain(), load }), {
      initialProps: { saved: plain() },
    })
    rerender({ saved: withHeal('smooth') })
    rerender({ saved: withHeal('lama') })
    expect(calls[0].signal.aborted).toBe(true)
    calls[1].resolve(proxyOf())
    await waitFor(() => expect(result.current.pending).toBe(false))
    calls[0].resolve(proxyOf())
    await advance(10)
    expect(engine.setImage).toHaveBeenCalledTimes(1)
  })

  it('lỗi 503 INPAINT_MODEL_UNAVAILABLE: báo lỗi, không còn đang chờ', async () => {
    const engine = engineStub()
    const load = vi.fn(async () => {
      throw new ApiError('INPAINT_MODEL_UNAVAILABLE', 503)
    })
    const { rerender, result } = renderHook(({ saved }: { saved: Recipe }) => useHealedProxy({ imageId: 'i1', engine, saved, initial: plain(), load: load as ProxyLoader }), {
      initialProps: { saved: plain() },
    })
    rerender({ saved: withHeal() })
    await waitFor(() => expect(result.current.error?.code).toBe('INPAINT_MODEL_UNAVAILABLE'))
    expect(result.current.pending).toBe(false)
    expect(engine.setImage).not.toHaveBeenCalled()
  })
})

// ---- giao diện: công cụ Remove trong thẻ Chỉnh ----

const image = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 800, height: 600, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: null } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: null, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }

function fakeEngine(): EditorEngine {
  return {
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: () => new Float32Array(16),
    maskGrid: () => [4, 4],
    render: async (_json, half) => new Uint8Array(half ? 48 : 96),
    imageSizes: () => [800, 600, 400, 300],
    estimateWb: () => estimate,
    dispose: vi.fn(),
  }
}

function fakeSave() {
  const puts: Array<{ recipe: Recipe }> = []
  let revision = 4
  const api: SaveApi = {
    put: async (_id, recipe): Promise<PutResult> => {
      puts.push({ recipe })
      revision += 1
      return { revision, recipe, clamped: [] }
    },
  }
  return { api, puts, last: () => puts[puts.length - 1]?.recipe }
}

function mount(opts: { recipe?: Recipe; heal?: Partial<HealApi> } = {}) {
  const engine = fakeEngine()
  const save = fakeSave()
  const healApi: HealApi = {
    method: vi.fn(async () => 'smooth' as HealMethod),
    proxy: vi.fn(async () => proxyOf()),
    ...opts.heal,
  }
  const masks = { status: 'idle' as const, data: null, epoch: 0, load: vi.fn() }
  render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(opts.recipe ?? plain())} themeLabel="Elegant" engine={engine} estimate={estimate} masks={masks} saveApi={save.api} healApi={healApi} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return { engine, save, healApi }
}

function fakeRect() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ left: 100, top: 50, width: 800, height: 600, right: 900, bottom: 650, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect)
}
const ptr = (el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number) => fireEvent[type](el, { clientX: x, clientY: y, pointerId: 1, button: 0 })
const brushLayer = () => document.querySelector('[data-brush-layer]') as HTMLElement
const removeBtn = () => screen.getByRole('button', { name: 'Remove' })
const list = () => document.querySelector('.heal-list') as HTMLElement

/** Tô một nét trên ảnh (vùng giữa, khung ảnh 800 × 600 đặt ở (100, 50)). */
function paintOnce() {
  fakeRect()
  const el = brushLayer()
  ptr(el, 'pointerDown', 300, 200)
  ptr(el, 'pointerMove', 360, 230)
  ptr(el, 'pointerUp', 360, 230)
}

describe('công cụ Remove (giao diện)', () => {
  it('bật Remove hiện cọ; thả chuột gọi heal/method, thêm đúng một thao tác, tự lưu, tải proxy đã xóa; Undo bỏ thao tác và tải proxy gốc', async () => {
    const m = mount()
    await advance(10)
    fireEvent.click(removeBtn())
    expect(removeBtn()).toHaveAttribute('aria-pressed', 'true')
    expect(brushLayer()).not.toBeNull()
    paintOnce()
    await flushSave()
    expect(m.healApi.method).toHaveBeenCalledWith('i1', [expect.objectContaining({ mode: 'add', pts: expect.any(Array) })])
    expect(m.save.last()?.heal).toEqual([expect.objectContaining({ id: 'h1', enabled: true, method: 'smooth' })])
    expect(m.healApi.proxy).toHaveBeenLastCalledWith('i1', true, expect.any(AbortSignal))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await flushSave()
    expect(m.save.last()?.heal).toBeUndefined()
    expect(m.healApi.proxy).toHaveBeenLastCalledWith('i1', false, expect.any(AbortSignal))
  })

  it('trong lúc chờ phủ vùng đang xóa và hiện dòng trạng thái; xong thì hết', async () => {
    let answer: (m: HealMethod) => void = () => {}
    const m = mount({ heal: { method: vi.fn(() => new Promise<HealMethod>((res) => (answer = res))) } })
    await advance(10)
    fireEvent.click(removeBtn())
    paintOnce()
    await advance(10)
    expect(document.querySelector('[data-heal-overlay]')).not.toBeNull()
    expect(screen.getByText('Removing… (about 15 s)')).toBeInTheDocument()
    // các thao tác khác vẫn dùng được trong lúc chờ
    expect(screen.getByRole('button', { name: 'Before' })).toBeEnabled()
    answer('lama')
    await flushSave()
    expect(m.save.last()?.heal).toEqual([expect.objectContaining({ method: 'lama' })])
    expect(document.querySelector('[data-heal-overlay]')).toBeNull()
  })

  it('503 khi nạp ảnh đã xóa: báo thiếu mô hình và bỏ đúng thao tác vừa thêm', async () => {
    const m = mount({
      heal: {
        proxy: vi.fn(async (_id, heal) => {
          if (heal) throw new ApiError('INPAINT_MODEL_UNAVAILABLE', 503)
          return proxyOf()
        }),
      },
    })
    await advance(10)
    fireEvent.click(removeBtn())
    paintOnce()
    await flushSave()
    await flushSave()
    expect(screen.getByText(/Object removal is not available \(model missing\)/)).toBeInTheDocument()
    expect(m.save.last()?.heal).toBeUndefined()
  })

  it('danh sách: đổi phương pháp, tắt/bật và xóa, mỗi thao tác một bước Undo', async () => {
    const m = mount({ recipe: withHeal('smooth') })
    await advance(10)
    expect(within(list()).getByText('#1')).toBeInTheDocument()
    fireEvent.change(within(list()).getByRole('combobox', { name: 'Method of #1' }), { target: { value: 'lama' } })
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.last()?.heal).toEqual([expect.objectContaining({ method: 'lama', enabled: true })])
    fireEvent.click(within(list()).getByRole('checkbox'))
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.last()?.heal).toEqual([expect.objectContaining({ enabled: false })])
    expect(m.healApi.proxy).toHaveBeenLastCalledWith('i1', false, expect.any(AbortSignal))
    fireEvent.click(within(list()).getByRole('button', { name: 'Delete' }))
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.last()?.heal).toBeUndefined()
    // không còn thao tác nào thì ẩn cả danh sách
    expect(list()).toBeNull()
  })
})
