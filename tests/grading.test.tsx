import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { ControlsPanel } from '../src/editor/ControlsPanel'
import { CurveEditor, PLOT } from '../src/editor/CurveEditor'
import { setCurve, type Point } from '../src/editor/curve'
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

// Giao diện Color grading và đường cong (spec GĐ1d6c2b mục 3).
const rectOf = (w: number, h: number) => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ putImageData: vi.fn() })) as unknown as HTMLCanvasElement['getContext'])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })))
  try {
    window.localStorage.clear()
  } catch {
    // không có localStorage: bỏ qua
  }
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

const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }
const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })

// ---------- ControlsPanel: nhóm Color grading ----------

function panel(recipe: Recipe = plain()) {
  const cb = { onDrag: vi.fn(), onCommit: vi.fn(), onSet: vi.fn(), onReset: vi.fn(), onWbMode: vi.fn(), onEditMany: vi.fn(), onCurve: vi.fn() }
  const utils = render(
    <I18nProvider initial="en">
      <ControlsPanel recipe={recipe} estimate={estimate} wbNotice={false} {...cb} />
    </I18nProvider>,
  )
  return { cb, ...utils }
}
const openGrading = () => fireEvent.click(screen.getByText('Color grading'))
const discOf = (wheel: string) => document.querySelector(`[data-wheel="${wheel}"] .grade-disc`) as HTMLElement
const setRect = (el: Element, w: number, h: number) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rectOf(w, h))

describe('nhóm Color grading', () => {
  it('có ba bánh xe và hai thanh toàn nhóm, mỗi thanh có nhãn riêng; nhóm đóng sẵn', () => {
    panel()
    expect(document.querySelector('[data-group="grade"]')).not.toHaveAttribute('open')
    openGrading()
    for (const w of ['Shadows', 'Midtones', 'Highlights']) {
      for (const p of ['hue', 'saturation', 'luminance']) expect(screen.getByLabelText(`${w}: ${p}`, { selector: 'input[type="range"]' })).toBeInTheDocument()
    }
    expect(screen.getByLabelText('Blending', { selector: 'input[type="range"]' })).toHaveValue('50')
    expect(screen.getByLabelText('Balance', { selector: 'input[type="range"]' })).toHaveValue('0')
    expect(screen.getByRole('button', { name: 'Reset Shadows' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset color grading' })).toBeInTheDocument()
  })

  it('kéo thanh Hue gửi onDrag với mã grade-shadows-hue; nhập số gửi onSet', () => {
    const { cb } = panel()
    openGrading()
    fireEvent.change(screen.getByLabelText('Shadows: hue', { selector: 'input[type="range"]' }), { target: { value: '210' } })
    expect(cb.onDrag).toHaveBeenCalledWith('grade-shadows-hue', 210)
    const box = screen.getByLabelText(/^Highlights: saturation \(0 … 100\)$/)
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: '35' } })
    fireEvent.blur(box)
    expect(cb.onSet).toHaveBeenCalledWith('grade-highlights-sat', 35)
  })

  it('đĩa màu: nhấn ở hướng đông viền = hue 0 sat 100, kéo lên hướng bắc = hue 90; thả gọi onCommit; nhấp đúp đặt hue và sat về 0', () => {
    const { cb } = panel()
    openGrading()
    const disc = discOf('shadows')
    setRect(disc, 128, 128)
    fireEvent.pointerDown(disc, { pointerId: 1, button: 0, clientX: 128, clientY: 64 })
    expect(cb.onEditMany).toHaveBeenLastCalledWith(
      [
        ['grade-shadows-hue', 0],
        ['grade-shadows-sat', 100],
      ],
      'drag',
    )
    fireEvent.pointerMove(disc, { pointerId: 1, clientX: 64, clientY: 0 })
    expect(cb.onEditMany).toHaveBeenLastCalledWith(
      [
        ['grade-shadows-hue', 90],
        ['grade-shadows-sat', 100],
      ],
      'drag',
    )
    expect(cb.onCommit).not.toHaveBeenCalled()
    fireEvent.pointerUp(disc, { pointerId: 1 })
    expect(cb.onCommit).toHaveBeenCalledTimes(1)
    fireEvent.pointerMove(disc, { pointerId: 1, clientX: 0, clientY: 64 })
    expect(cb.onEditMany).toHaveBeenCalledTimes(2) // đã thả: di chuyển không gửi nữa
    fireEvent.doubleClick(disc)
    expect(cb.onEditMany).toHaveBeenLastCalledWith(
      [
        ['grade-shadows-hue', 0],
        ['grade-shadows-sat', 0],
      ],
      'set',
    )
  })

  it('chuột phải không làm đĩa nhận kéo; đĩa là phần bổ sung nên ẩn với trình đọc màn hình', () => {
    const { cb } = panel()
    openGrading()
    const disc = discOf('midtones')
    expect(disc).toHaveAttribute('aria-hidden', 'true')
    fireEvent.pointerDown(disc, { pointerId: 1, button: 2, clientX: 100, clientY: 64 })
    expect(cb.onEditMany).not.toHaveBeenCalled()
  })

  it('Reset của bánh đặt ba giá trị về 0; Reset color grading đặt cả 11 giá trị về mặc định (Blending 50)', () => {
    const { cb } = panel({ ...plain(), color: { grade: { shadows: { hue: 200, sat: 40, lum: 5 }, blending: 80 } } })
    openGrading()
    fireEvent.click(screen.getByRole('button', { name: 'Reset Shadows' }))
    expect(cb.onEditMany).toHaveBeenLastCalledWith(
      [
        ['grade-shadows-hue', 0],
        ['grade-shadows-sat', 0],
        ['grade-shadows-lum', 0],
      ],
      'set',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reset color grading' }))
    const [updates, mode] = cb.onEditMany.mock.calls.at(-1)!
    expect(mode).toBe('set')
    expect(updates).toHaveLength(11)
    expect(updates.find((u: [string, number]) => u[0] === 'gradeBlending')).toEqual(['gradeBlending', 50])
    expect(updates.every((u: [string, number]) => u[0] === 'gradeBlending' || u[1] === 0)).toBe(true)
  })

  it('chấm "has changes" ở nhóm Color grading và nhóm Tone (đường cong), chỉ khi có giá trị khác mặc định', () => {
    const a = panel()
    expect(document.querySelector('[data-group="grade"] .group-dot')).toBeNull()
    a.unmount()
    panel({ ...plain(), color: { grade: { highlights: { sat: 10 } } }, tone: { curve: { points: [[0, 0], [0.5, 0.6], [1, 1]] } } })
    expect(document.querySelector('[data-group="grade"] .group-dot')).not.toBeNull()
    expect(document.querySelector('[data-group="tone"] .group-dot')).not.toBeNull()
  })

  it('đĩa hiện chấm đánh dấu đúng vị trí theo hue và saturation của Recipe', () => {
    panel({ ...plain(), color: { grade: { midtones: { hue: 90, sat: 50 } } } })
    const m = document.querySelector('[data-marker="midtones"]') as HTMLElement
    expect(m.style.left).toBe('64px')
    expect(m.style.top).toBe('32px')
  })
})

// ---------- CurveEditor (có trạng thái) ----------

function Harness({ initial, onCommit }: { initial: Recipe; onCommit?: () => void }) {
  const [r, setR] = useState<Recipe>(initial)
  return (
    <I18nProvider initial="en">
      <CurveEditor recipe={r} onCurve={(p: Point[] | null) => setR((x) => setCurve(x, p))} onCommit={onCommit ?? (() => {})} />
      <output data-testid="recipe">{JSON.stringify(r)}</output>
    </I18nProvider>
  )
}
const curveOf = (): Point[] | undefined => ((JSON.parse(screen.getByTestId('recipe').textContent!) as Recipe).tone as { curve?: { points: Point[] } } | undefined)?.curve?.points
const plot = () => screen.getByRole('group', { name: 'Tone curve graph' })
const handles = () => screen.getAllByRole('slider', { name: /^Curve point/ })
const at = (x: number, y: number) => ({ clientX: x * PLOT, clientY: (1 - y) * PLOT })

describe('trình sửa đường cong', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rectOf(PLOT, PLOT))
  })

  it('đường chéo: hai điểm, không có khóa curve; Delete point và Reset curve bị khóa', () => {
    render(<Harness initial={plain()} />)
    expect(handles()).toHaveLength(2)
    expect(curveOf()).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Reset curve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete point' })).toBeDisabled()
  })

  it('nhấn chỗ trống thêm điểm tại đó và chọn nó; kéo đổi vị trí; thả gọi onCommit', () => {
    const commit = vi.fn()
    render(<Harness initial={plain()} onCommit={commit} />)
    fireEvent.pointerDown(plot(), { pointerId: 1, button: 0, ...at(0.5, 0.7) })
    expect(curveOf()).toEqual([[0, 0], [0.5, 0.7], [1, 1]])
    expect(handles()).toHaveLength(3)
    fireEvent.pointerMove(plot(), { pointerId: 1, ...at(0.4, 0.8) })
    expect(curveOf()![1]).toEqual([0.4, 0.8])
    fireEvent.pointerUp(plot(), { pointerId: 1 })
    expect(commit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Reset curve' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Delete point' })).toBeEnabled()
  })

  it('kéo một điểm có sẵn: điểm đầu giữ x chỉ đổi y; điểm giữa không vượt hàng xóm (khoảng cách 0,01)', () => {
    render(<Harness initial={{ ...plain(), tone: { curve: { points: [[0, 0], [0.5, 0.5], [1, 1]] } } }} />)
    const [first, mid] = handles()
    fireEvent.pointerDown(first, { pointerId: 1, button: 0 })
    fireEvent.pointerMove(plot(), { pointerId: 1, ...at(0.3, 0.2) })
    fireEvent.pointerUp(plot(), { pointerId: 1 })
    expect(curveOf()![0]).toEqual([0, 0.2])
    fireEvent.pointerDown(mid, { pointerId: 2, button: 0 })
    fireEvent.pointerMove(plot(), { pointerId: 2, ...at(1.4, 0.6) })
    fireEvent.pointerUp(plot(), { pointerId: 2 })
    expect(curveOf()![1]).toEqual([0.99, 0.6])
  })

  it('phím mũi tên đổi điểm 0,01 (Shift 0,05); điểm đầu chỉ lên xuống; Delete xóa điểm giữa; không xóa điểm đầu', () => {
    render(<Harness initial={{ ...plain(), tone: { curve: { points: [[0, 0], [0.5, 0.5], [1, 1]] } } }} />)
    const [first, mid] = handles()
    fireEvent.keyDown(mid, { key: 'ArrowRight' })
    expect(curveOf()![1]).toEqual([0.51, 0.5])
    fireEvent.keyDown(mid, { key: 'ArrowUp', shiftKey: true })
    expect(curveOf()![1]).toEqual([0.51, 0.55])
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(curveOf()![0]).toEqual([0, 0])
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(curveOf()![0]).toEqual([0, 0.01])
    fireEvent.keyDown(first, { key: 'Delete' })
    expect(handles()).toHaveLength(3)
    fireEvent.keyDown(handles()[1], { key: 'Delete' })
    expect(handles()).toHaveLength(2)
    expect(curveOf()).toEqual([[0, 0.01], [1, 1]])
  })

  it('nhấp đúp điểm giữa xóa nó; Reset curve xóa khóa curve và về đường chéo', () => {
    render(<Harness initial={{ ...plain(), tone: { contrast: 6, curve: { points: [[0, 0], [0.5, 0.7], [1, 1]] } } }} />)
    fireEvent.doubleClick(handles()[1])
    expect(handles()).toHaveLength(2)
    fireEvent.pointerDown(plot(), { pointerId: 1, button: 0, ...at(0.3, 0.6) })
    fireEvent.pointerUp(plot(), { pointerId: 1 })
    expect(curveOf()).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Reset curve' }))
    expect(curveOf()).toBeUndefined()
    expect(handles()).toHaveLength(2)
    expect(JSON.parse(screen.getByTestId('recipe').textContent!).tone).toEqual({ contrast: 6 })
  })

  it('ô Input và Output của điểm đang chọn nhập chính xác; điểm đầu chỉ đọc ô Input; đủ 32 điểm thì báo và không thêm', () => {
    render(<Harness initial={{ ...plain(), tone: { curve: { points: [[0, 0], [0.5, 0.5], [1, 1]] } } }} />)
    fireEvent.focus(handles()[1])
    const input = screen.getByLabelText('Input') as HTMLInputElement
    const output = screen.getByLabelText('Output') as HTMLInputElement
    expect(input).not.toHaveAttribute('readonly')
    fireEvent.focus(output)
    fireEvent.change(output, { target: { value: '0.72' } })
    fireEvent.keyDown(output, { key: 'Enter' })
    expect(curveOf()![1]).toEqual([0.5, 0.72])
    fireEvent.focus(handles()[0])
    expect(screen.getByLabelText('Input')).toHaveAttribute('readonly')
  })

  it('aria: mỗi điểm có nhãn "Curve point N of M" và giá trị đọc được', () => {
    render(<Harness initial={{ ...plain(), tone: { curve: { points: [[0, 0], [0.5, 0.62], [1, 1]] } } }} />)
    const mid = screen.getByRole('slider', { name: 'Curve point 2 of 3' })
    expect(mid).toHaveAttribute('aria-valuetext', 'input 0.50, output 0.62')
    expect(within(plot()).getAllByRole('slider')).toHaveLength(3)
  })

  it('đủ 32 điểm: nhấn thêm không thêm điểm và báo giới hạn', () => {
    const pts: Point[] = Array.from({ length: 32 }, (_, i) => [i / 31, i / 31])
    render(<Harness initial={{ ...plain(), tone: { curve: { points: pts } } }} />)
    fireEvent.pointerDown(plot(), { pointerId: 1, button: 0, ...at(0.5001, 0.5) })
    expect(handles()).toHaveLength(32)
    expect(screen.getByText('The curve has the maximum of 32 points.')).toBeInTheDocument()
  })
})

// ---------- Editor giả: một thao tác kéo là một bước Undo ----------

const image: ImageItem = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } } as unknown as ImageItem
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })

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
const masks: MasksApi = { status: 'ready', data: { width: 4, height: 4, skin: new Float32Array(16), person: new Float32Array(16) } as Masks, epoch: 0, load: vi.fn() }

function mountEditor(recipe: Recipe) {
  const engine = fakeEngine()
  const save = fakeSave()
  render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image} initial={envelope(recipe)} themeLabel="Elegant" engine={engine} estimate={estimate} masks={masks} saveApi={save.api} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return { engine, save }
}
const lastRecipe = (e: ReturnType<typeof fakeEngine>) => e.calls[e.calls.length - 1].recipe

describe('Editor: Color grading và đường cong là một bước Undo, đi qua cùng đường kéo và lưu', () => {
  it('kéo đĩa Shadows: bản tạm khi kéo, thả là một bước Undo; tự lưu đúng đường color.grade; Undo trả về', async () => {
    const m = mountEditor(plain())
    await advance(10)
    openGrading()
    const disc = discOf('shadows')
    setRect(disc, 128, 128)
    fireEvent.pointerDown(disc, { pointerId: 1, button: 0, clientX: 128, clientY: 64 })
    fireEvent.pointerMove(disc, { pointerId: 1, clientX: 64, clientY: 0 })
    fireEvent.pointerMove(disc, { pointerId: 1, clientX: 96, clientY: 32 })
    fireEvent.pointerUp(disc, { pointerId: 1 })
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(m.engine).color as { grade: { shadows: { hue: number; sat: number } } }).grade.shadows).toEqual({ hue: 45, sat: 71 })
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.puts).toHaveLength(1)
    expect((m.save.puts[0].recipe.color as { grade: { shadows: { hue: number } } }).grade.shadows.hue).toBe(45)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(lastRecipe(m.engine).color).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled() // chỉ một bước
  })

  it('thêm điểm vào đường cong rồi kéo: một bước Undo; Reset curve là bước riêng; Recipe đường chéo không có khóa curve', async () => {
    const m = mountEditor(plain())
    await advance(10)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rectOf(PLOT, PLOT))
    const g = screen.getByRole('group', { name: 'Tone curve graph' })
    fireEvent.pointerDown(g, { pointerId: 1, button: 0, ...at(0.5, 0.7) })
    fireEvent.pointerMove(g, { pointerId: 1, ...at(0.45, 0.75) })
    fireEvent.pointerUp(g, { pointerId: 1 })
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(m.engine).tone as { curve: { points: Point[] } }).curve.points).toEqual([[0, 0], [0.45, 0.75], [1, 1]])
    fireEvent.click(screen.getByRole('button', { name: 'Reset curve' }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(m.engine).tone as Record<string, unknown>).curve).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(m.engine).tone as { curve: { points: Point[] } }).curve.points).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(m.engine).tone as Record<string, unknown>).curve).toBeUndefined()
  })

  it('Recipe nạp từ chủ đề có sẵn grading và đường cong: hiện đúng giá trị, không đổi Recipe khi chưa chỉnh', async () => {
    const r: Recipe = { ...plain(), color: { grade: { shadows: { hue: 220, sat: 30, lum: 0 }, blending: 60, balance: -10 } }, tone: { contrast: 6, curve: { points: [[0, 0.05], [0.5, 0.52], [1, 1]] } } }
    const m = mountEditor(r)
    await advance(IDLE_FULL_MS + 20)
    openGrading()
    expect(screen.getByLabelText('Shadows: hue', { selector: 'input[type="range"]' })).toHaveValue('220')
    expect(screen.getByLabelText('Blending', { selector: 'input[type="range"]' })).toHaveValue('60')
    expect(screen.getByLabelText('Balance', { selector: 'input[type="range"]' })).toHaveValue('-10')
    expect(screen.getAllByRole('slider', { name: /^Curve point/ })).toHaveLength(3)
    await advance(AUTOSAVE_MS + 50)
    expect(m.save.puts).toHaveLength(0)
    expect(lastRecipe(m.engine)).toEqual(r)
  })
})
