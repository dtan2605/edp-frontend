import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { AiPanel } from '../src/editor/AiPanel'
import { currentValues, editsToChanges, proposalsFromEdits } from '../src/editor/commands/aiEdits'
import type { CmdScope, Ctx } from '../src/editor/commands/interpret'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import type { EditorEngine } from '../src/editor/engine'
import type { Masks } from '../src/editor/f16'
import { clampControl, controlSpec, getControl, type ControlId, type Recipe } from '../src/editor/recipeEdit'
import { getRegionValue, regionSpec, type RegionKey } from '../src/editor/regions'
import type { SaveApi } from '../src/editor/useAutosave'
import type { MasksApi } from '../src/editor/useEditorSession'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import en from '../src/i18n/en.json'
import { ToastProvider } from '../src/state/Toast'

// Chế độ AI (spec GĐ1d8a mục 5, tiêu chí 3 và 4): đổi mức → đề xuất, Apply một lần, lỗi, công tắc chế độ.

const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })

/** Ngữ cảnh thật như Editor: toàn ảnh đọc Recipe, vùng đọc lớp vùng (rỗng ở đây). */
const ctxOf = (r: Recipe): Ctx => ({
  value: (sc: CmdScope, key: string) => (sc === 'whole' ? getControl(r, key as ControlId) : getRegionValue(r, sc, key as RegionKey)),
  spec: (sc: CmdScope, key: string) => (sc === 'whole' ? controlSpec(key as ControlId) : regionSpec(key as RegionKey)),
})

describe('đổi mức thành thay đổi (aiEdits)', () => {
  const ctx = ctxOf(plain())
  const edit = (scope: 'whole' | 'skin' | 'background' | 'subject', param: string, level: number, band: string | null = null, channel: 'hue' | 'sat' | 'lum' | null = null) => ({ scope, param, band, channel, level })

  it('bảng mức → thay đổi: ±1 là ×0,5, ±2 là ×1, ±3 là ×2 của bước; temp toàn ảnh dùng Kelvin; HSL theo kênh', () => {
    expect(editsToChanges([edit('whole', 'exposure', 1)])[0]).toMatchObject({ key: 'exposure', delta: 0.15 })
    expect(editsToChanges([edit('whole', 'exposure', 2)])[0].delta).toBeCloseTo(0.3)
    expect(editsToChanges([edit('whole', 'exposure', -3)])[0].delta).toBeCloseTo(-0.6)
    expect(editsToChanges([edit('whole', 'temp', 2)])[0]).toMatchObject({ key: 'kelvin', delta: 400 })
    expect(editsToChanges([edit('skin', 'temp', 1)])[0]).toMatchObject({ key: 'temp', delta: 7.5 })
    expect(editsToChanges([edit('whole', 'hsl', 2, 'red', 'hue')])[0]).toMatchObject({ key: 'hsl-red-hue', band: 'red', channel: 'hue', delta: 15 })
    expect(editsToChanges([edit('whole', 'hsl', 2, 'blue', 'lum')])[0]).toMatchObject({ key: 'hsl-blue-lum', delta: 20 })
    expect(editsToChanges([edit('skin', 'hsl', -3, 'red', 'sat')])[0]).toMatchObject({ key: 'hsl-red-sat', delta: -50 })
    expect(editsToChanges([edit('whole', 'tint', 1)])[0]).toMatchObject({ key: 'tint', delta: 5 })
  })

  it('đề xuất kẹp vào khoảng và đánh dấu biên; mức cộng trùng thanh được gộp', () => {
    const at5 = ctxOf({ ...plain(), base: { exposure: 5, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } } })
    const [p] = proposalsFromEdits([edit('whole', 'exposure', 3)], at5)
    expect(p).toMatchObject({ from: 5, to: 5, atLimit: true })
    const [q] = proposalsFromEdits([edit('whole', 'exposure', 1), edit('whole', 'exposure', 2)], ctx)
    expect(q.to).toBeCloseTo(0.45)
    const [r] = proposalsFromEdits([edit('whole', 'contrast', 1)], ctx)
    expect(r.to).toBe(clampControl(controlSpec('contrast'), 6 + 7.5))
    const [s] = proposalsFromEdits([edit('skin', 'contrast', 1)], ctx)
    expect(s.unsupported).toBe(true)
    const [t] = proposalsFromEdits([edit('skin', 'temp', 1)], ctx)
    expect(t.to).toBe(clampControl(regionSpec('temp'), 7.5))
  })

  it('currentValues đủ mười một thanh toàn ảnh', () => {
    expect(Object.keys(currentValues(ctx)).sort()).toEqual(['blacks', 'clarity', 'contrast', 'exposure', 'highlights', 'kelvin', 'saturation', 'shadows', 'tint', 'vibrance', 'whites'])
    expect(currentValues(ctx).contrast).toBe(6)
  })
})

// ---------- Khung AI đứng riêng ----------

const ctx = ctxOf(plain())
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
// Phản hồi `ai-plan` (GĐ1d18): thanh đã áp, kết quả kiểm, recipe_after khác recipe hiện tại
const okBody = (over: Record<string, unknown> = {}) => ({
  understood: 'Brighten the photo.',
  scene: null,
  sliders: [{ scope: 'whole', key: 'exposure', from: 0, to: 0.3, reason: '', applied: true }],
  effects: [],
  skipped: [],
  unsupported: [],
  neutral: false,
  recipe_after: { ...plain(), base: { exposure: 0.3, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } },
  checks: [{ region: 'whole', metric: 'l_median', dir: 1, before: 0.4, after: 0.5, outcome: 'pass', source: 'whole:exposure' }],
  outside_warning: null,
  timings: {},
  ...over,
})

let fetchMock: ReturnType<typeof vi.fn>
function stubFetch(impl?: (url: string, init: RequestInit) => Promise<Response>) {
  fetchMock = vi.fn(impl ?? (async () => reply(okBody())))
  vi.stubGlobal('fetch', fetchMock)
}

function panel(onApply = vi.fn(), onNeedMasks = vi.fn(), onApplyRecipe = vi.fn()) {
  render(
    <I18nProvider initial="en">
      <AiPanel
        imageId="img-1"
        recipe={plain()}
        ctx={ctx}
        ai="ready"
        noPerson={false}
        canAddLayer
        hasLayer={() => true}
        onNeedMasks={onNeedMasks}
        onApply={onApply}
        onApplyRecipe={onApplyRecipe}
      />
    </I18nProvider>,
  )
  return { onApply, onNeedMasks, onApplyRecipe }
}
const describeBox = () => screen.getByLabelText('Describe the look you want')
const ask = (text: string) => {
  fireEvent.change(describeBox(), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }))
}

beforeEach(() => {
  stubFetch()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AiPanel', () => {
  it('gọi đúng POST /v1/images/<id>/ai-plan với X-EDP-Request, command và recipe hiện tại; chờ rồi hiện Hiểu là, thay đổi và kết quả kiểm; chưa áp', async () => {
    let finish!: (r: Response) => void
    stubFetch(() => new Promise<Response>((r) => (finish = r)))
    const { onApply, onApplyRecipe } = panel()
    ask('make it look like a dream')
    expect(screen.getByText('Thinking… (about 10 seconds)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask AI' })).toBeDisabled()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/v1/images/img-1/ai-plan')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['X-EDP-Request']).toBe('1')
    expect(JSON.parse(init.body as string)).toEqual({ command: 'make it look like a dream', recipe: plain() })
    await act(async () => finish(reply(okBody())))
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    expect(screen.getByText('Brighten the photo.')).toBeInTheDocument()
    expect(screen.getByText(/Exposure 0 → 0.3/, { selector: 'li' })).toBeInTheDocument()
    expect(screen.getByText(/median brightness: 0.4 → 0.5/, { selector: 'li' })).toBeInTheDocument()
    expect(screen.getByText('passed')).toBeInTheDocument()
    expect(onApply).not.toHaveBeenCalled()
    expect(onApplyRecipe).not.toHaveBeenCalled()
  })

  it('Apply đặt recipe_after trong MỘT lần gọi onApplyRecipe (một bước Undo), không gọi onApply', async () => {
    const { onApply, onApplyRecipe } = panel()
    ask('brighter')
    const apply = await screen.findByRole('button', { name: 'Apply (1)' })
    fireEvent.click(apply)
    expect(onApplyRecipe).toHaveBeenCalledTimes(1)
    expect(onApplyRecipe).toHaveBeenCalledWith(okBody().recipe_after)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('kết quả kiểm: đã sửa, chưa đạt, dòng không áp (applied=false) kèm lý do, cảnh báo vùng ngoài', async () => {
    stubFetch(async () =>
      reply(
        okBody({
          sliders: [
            { scope: 'skin', key: 'exposure', from: 0, to: 0.5, reason: 'skin too dark', applied: true },
            { scope: 'whole', key: 'contrast', from: 6, to: 6, reason: 'at limit', applied: false },
          ],
          checks: [
            { region: 'skin', metric: 'l_median', dir: 1, before: 0.2, after: 0.31, outcome: 'fixed', source: 'skin:exposure' },
            { region: 'background', metric: 'chroma', dir: -1, before: 0.1, after: 0.12345, outcome: 'fail', source: 'whole:saturation' },
          ],
          outside_warning: 'Vùng ngoài da đổi 12%',
        }),
      ),
    )
    panel()
    ask('brighter skin')
    expect(await screen.findByText(/Exposure 0 → 0.5/, { selector: 'li' })).toBeInTheDocument()
    expect(screen.getByText('fixed')).toBeInTheDocument()
    expect(screen.getByText('not met')).toBeInTheDocument()
    expect(screen.getByText(/colourfulness: 0.1 → 0.123/, { selector: 'li' })).toBeInTheDocument()
    expect(screen.getByText('at limit')).toBeInTheDocument()
    expect(screen.getByText('Vùng ngoài da đổi 12%')).toBeInTheDocument()
  })

  it('503 khi ai-plan: dự phòng bằng từ khóa cục bộ, không gọi onApplyRecipe', async () => {
    const { onApplyRecipe } = panel()
    stubFetch(async () => reply({ code: 'LLM_UNAVAILABLE', message: 'x', request_id: 'r1' }, 503))
    ask('make it look like a dream')
    expect(await screen.findByText(en['ai.fallback'])).toBeInTheDocument()
    expect(onApplyRecipe).not.toHaveBeenCalled()
  })

  it('Enter gửi, Shift+Enter không gửi; Apply đếm số thanh đã áp và chỉ gọi onApplyRecipe một lần', async () => {
    const { onApply, onApplyRecipe } = panel()
    stubFetch(async () =>
      reply(
        okBody({
          sliders: [
            { scope: 'whole', key: 'exposure', from: 0, to: 0.15, reason: '', applied: true },
            { scope: 'whole', key: 'contrast', from: 6, to: 3, reason: '', applied: true },
          ],
        }),
      ),
    )
    fireEvent.change(describeBox(), { target: { value: 'darker and softer' } })
    fireEvent.keyDown(describeBox(), { key: 'Enter', shiftKey: true })
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.keyDown(describeBox(), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('button', { name: 'Apply (2)' }))
    expect(onApplyRecipe).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('passes effect name to the AI plan translation placeholder', async () => {
    stubFetch(async () => reply(okBody({
      sliders: [],
      effects: [{ op: 'add', what: 'vignette', reason: 'darker corners for the celebratory feel' }],
      recipe_after: { ...plain(), effects: [{ id: 'vignette-1', type: 'vignette' }] },
      checks: [],
    })))
    panel()
    ask('add a celebratory look')
    const row = await screen.findByRole('listitem')
    expect(row).toHaveTextContent('Add Vignette')
    expect(row).not.toHaveTextContent('{name}')
  })

  it('hiện trạng thái sinh mask object và cho phép Apply kế hoạch chỉ có mask', async () => {
    const onApplyRecipe = vi.fn()
    const recipeAfter = { ...plain(), layers: [{ id: 'object-1', enabled: true, opacity: 100, mask: { type: 'object', semantic: 'graduation cap' }, adjust: {} }] }
    stubFetch(async () => reply(okBody({ sliders: [], effects: [], recipe_after: recipeAfter, timings: { mask_cache_hit: 0 }, checks: [] })))
    panel(vi.fn(), vi.fn(), onApplyRecipe)
    ask('add a mask for the graduation cap')
    expect(await screen.findByTestId('object-mask-status')).toHaveTextContent('New object mask: graduation cap')
    const apply = screen.getByRole('button', { name: 'Apply (1)' })
    expect(apply).toBeEnabled()
    fireEvent.click(apply)
    expect(onApplyRecipe).toHaveBeenCalledWith(recipeAfter)
  })

  it('hiện trạng thái tái sử dụng mask object từ cache', async () => {
    const recipeAfter = { ...plain(), layers: [{ id: 'object-1', enabled: true, opacity: 100, mask: { type: 'object', semantic: 'graduation cap' }, adjust: {} }] }
    stubFetch(async () => reply(okBody({ sliders: [], effects: [], recipe_after: recipeAfter, timings: { mask_cache_hit: 1 }, checks: [] })))
    panel()
    ask('use the graduation cap mask again')
    expect(await screen.findByTestId('object-mask-status')).toHaveTextContent('Reused object mask: graduation cap')
  })

  it('hiện trạng thái thất bại khi SAM3 không tạo được mask object', async () => {
    stubFetch(async () => reply(okBody({ sliders: [], effects: [], recipe_after: plain(), timings: { mask_cache_hit: 0 }, unsupported: ['Object mask was not applied: SAM3 unavailable'], checks: [] })))
    panel()
    ask('mask the graduation cap')
    expect(await screen.findByTestId('object-mask-status')).toHaveTextContent('The object mask could not be created.')
    expect(screen.getByRole('button', { name: 'Apply (0)' })).toBeDisabled()
  })

  it('neutral: báo không có gì để đổi, không có Apply; unsupported hiện Không áp dụng', async () => {
    stubFetch(async () => reply(okBody({ understood: '', sliders: [], checks: [], recipe_after: plain(), unsupported: ['Not a photo edit request'], neutral: true })))
    panel()
    ask('hello there')
    expect(await screen.findByText(en['ai.neutral'])).toBeInTheDocument()
    expect(screen.getByText('Not applied')).toBeInTheDocument()
    expect(screen.getByText('Not a photo edit request')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull()
  })

  // GĐ1d11a mục 2.3: 503 không còn là banner lỗi mà là dự phòng bằng bộ từ khóa, kèm thông báo rõ (không có alert)
  it('lỗi 503 LLM_UNAVAILABLE: dự phòng bằng từ khóa, hiện thông báo dùng bộ từ khóa trên máy, không báo lỗi', async () => {
    stubFetch(async () => reply({ code: 'LLM_UNAVAILABLE', message: 'x', request_id: 'r1' }, 503))
    panel()
    ask('make it look like a dream')
    expect(await screen.findByText(en['ai.fallback'])).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Esc và Cancel xóa đề xuất, không gọi onApply', async () => {
    const { onApply } = panel()
    ask('brighter')
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    fireEvent.keyDown(describeBox(), { key: 'Escape' })
    expect(screen.queryByText('Understood as:')).toBeNull()
    ask('brighter')
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Understood as:')).toBeNull()
    expect(onApply).not.toHaveBeenCalled()
  })
})

// ---------- Công tắc chế độ trong Editor ----------

const image: ImageItem = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }
const masks: MasksApi = { status: 'ready', data: { width: 4, height: 4, skin: new Float32Array(16).fill(0.5), person: new Float32Array(16).fill(1) } as Masks, epoch: 0, load: vi.fn() }

function fakeEngine(): EditorEngine {
  return {
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: () => new Float32Array(16),
    maskGrid: () => [4, 4],
    render: async (_json: string, half: boolean) => new Uint8Array(half ? 4 * 3 * 4 : 8 * 6 * 4),
    imageSizes: () => [800, 600, 400, 300],
    estimateWb: () => estimate,
    dispose: vi.fn(),
  } as unknown as EditorEngine
}
const saveApi: SaveApi = {
  put: async (_id, recipe, base) => ({ revision: base + 1, recipe, clamped: [] }) satisfies PutResult,
}

function mountEditor() {
  render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(plain())} themeLabel="Elegant" engine={fakeEngine()} estimate={estimate} masks={masks} saveApi={saveApi} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
}

describe('công tắc Thủ công | AI', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', undefined)
    vi.stubGlobal('ImageData', class {
      constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData: vi.fn() })) as unknown as HTMLCanvasElement['getContext'])
    stubFetch(async () => reply([]))
    window.localStorage.clear()
  })

  // GĐ1d11b vòng 2: công tắc chế độ đã bỏ. Thẻ Ask AI luôn có khung AI; ô Command từ khóa nằm cuối thẻ Ask AI, thu gọn (GĐ1d16: chuyển từ thẻ Chỉnh).
  it('thẻ Ask AI mặc định có khung AI; ô Command nằm trong "Quick command (works offline)" của thẻ Ask AI', () => {
    mountEditor()
    expect(screen.getByLabelText('Describe the look you want')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Quick command (works offline)'))
    expect(screen.getByLabelText('Command')).toBeInTheDocument()
  })

  it('không còn công tắc chế độ "Edit mode"', () => {
    mountEditor()
    expect(screen.queryByRole('radiogroup', { name: 'Edit mode' })).toBeNull()
  })
})
