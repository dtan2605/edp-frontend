import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { PutResult, RecipeEnvelope } from '../src/api/recipe'
import { EditorWorkspace } from '../src/editor/EditorWorkspace'
import { EffectsPanel } from '../src/editor/EffectsPanel'
import type { EditorEngine } from '../src/editor/engine'
import { addEffect, addLook } from '../src/editor/effectsEdit'
import type { Recipe } from '../src/editor/recipeEdit'
import { AUTOSAVE_MS, type SaveApi } from '../src/editor/useAutosave'
import type { MasksApi } from '../src/editor/useEditorSession'
import { IDLE_FULL_MS } from '../src/editor/useRenderLoop'
import type { WbEstimate } from '../src/editor/wb'
import { I18nProvider } from '../src/i18n'
import enMsg from '../src/i18n/en.json'
import viMsg from '../src/i18n/vi.json'
import { ToastProvider } from '../src/state/Toast'

// Nhóm Effects trên giao diện (spec GĐ1d10a mục 5; Task 5b).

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
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const plain = (): Recipe => ({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })
const withFx = (...presets: Parameters<typeof addEffect>[1][]): Recipe => presets.reduce((r, p) => addEffect(r, p), plain())

// ---------- EffectsPanel ----------

function panel(recipe: Recipe, over: { personLocked?: boolean } = {}) {
  const cb = { onEdit: vi.fn(), onCommit: vi.fn(), onSelect: vi.fn() }
  const utils = render(
    <I18nProvider initial="en">
      <EffectsPanel recipe={recipe} personLocked={over.personLocked ?? false} selected={null} {...cb} />
    </I18nProvider>,
  )
  return { cb, ...utils }
}

/** Hàm sửa đã gửi lần gần nhất, áp lên `r` để xem Recipe kết quả. */
const applied = (fn: unknown, r: Recipe): Recipe => (fn as (x: Recipe) => Recipe)(r)
const lastFn = (cb: { onEdit: ReturnType<typeof vi.fn> }) => cb.onEdit.mock.calls[cb.onEdit.mock.calls.length - 1]
// GĐ1d16: dòng đóng sẵn (accordion); mở dòng rồi "Cài đặt thêm" và ô Color để thấy các điều khiển
const openRow = (id: string) => fireEvent.click(document.querySelector(`[data-effect="${id}"] .fx-row-toggle`) as HTMLElement)
const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'More settings' }))
const openColor = () => fireEvent.click(screen.getByRole('button', { name: 'Color' }))

describe('nhóm Effects: thêm từ menu', () => {
  // GĐ1d16: lưới cố định đã bỏ khỏi thẻ; "+ Add effect" mở bộ chọn (ngăn phủ) có nhóm Light và Look; chọn xong ngăn đóng
  it('bộ chọn có nhóm Light và Look; chọn Sunlight gửi một lần đặt (set) đúng JSON mẫu rồi ngăn đóng', () => {
    const { cb } = panel(plain())
    fireEvent.click(screen.getByRole('button', { name: '+ Add effect' }))
    const light = screen.getByRole('group', { name: 'Light' })
    expect(within(light).getByRole('button', { name: 'Sunlight' })).toBeInTheDocument()
    const look = screen.getByRole('group', { name: 'Look' })
    expect(within(look).getByRole('button', { name: 'Grain' })).toBeInTheDocument()
    fireEvent.click(within(light).getByRole('button', { name: 'Sunlight' }))
    expect(cb.onEdit).toHaveBeenCalledWith(expect.any(Function), 'set')
    const out = applied(lastFn(cb).at(0), plain()) as { effects: Array<Record<string, unknown>> }
    // GĐ1d13: Sunlight là nhóm ba hiệu ứng (chiếu sáng relight, bóng, glow)
    expect(out.effects.map((e) => e.name)).toEqual(['Sunlight light', 'Sunlight shade', 'Sunlight glow'])
    expect(out.effects[0]).toMatchObject({ id: 'fx1', enabled: true, type: 'radial', intensity: 100, blend: 'relight', shape: { x: 88, y: 0, radius: 100, softness: 100, follow: 75 } })
    expect(screen.queryByRole('dialog', { name: 'Add effect' })).toBeNull() // chọn xong ngăn đóng
  })

  it('bộ chọn: ô tìm lọc theo tên; Esc đóng và trả tiêu điểm về nút + Add effect', () => {
    panel(plain())
    const add = screen.getByRole('button', { name: '+ Add effect' })
    fireEvent.click(add)
    const search = screen.getByRole('searchbox', { name: 'Search effects' })
    fireEvent.change(search, { target: { value: 'glo' } })
    const dialog = screen.getByRole('dialog', { name: 'Add effect' })
    expect(within(dialog).getByRole('button', { name: 'Glow' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Vignette' })).toBeNull()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Add effect' })).toBeNull()
    expect(add).toHaveFocus()
  })

  it('danh sách rỗng: lối tắt Vignette thêm một hiệu ứng', () => {
    const { cb } = panel(plain())
    fireEvent.click(screen.getByRole('button', { name: 'Vignette' }))
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'set')
    expect(applied(lastFn(cb).at(0), plain())).toMatchObject({ effects: [expect.objectContaining({ name: 'Vignette' })] })
  })

  it('đủ 12 hiệu ứng thì nút + Add effect tắt và hiện giới hạn', () => {
    let r = plain()
    for (let i = 0; i < 12; i++) r = addEffect(r, 'fade')
    panel(r)
    expect(screen.getByRole('button', { name: '+ Add effect' })).toBeDisabled()
    expect(screen.getByText('Maximum 12 effects')).toBeInTheDocument()
  })
})

describe('thẻ hiệu ứng', () => {
  it('thanh Intensity: kéo gửi drag; thả gọi commit; hiện đúng giá trị mặc định của loại', () => {
    const { cb } = panel(withFx('sunlight'))
    const range = screen.getByLabelText('Intensity', { selector: 'input[type="range"]' })
    expect(range).toHaveValue('30')
    fireEvent.change(range, { target: { value: '60' } })
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'drag')
    expect((applied(lastFn(cb).at(0), withFx('sunlight')) as { effects: Array<Record<string, unknown>> }).effects[0].intensity).toBe(60)
    fireEvent.pointerUp(range)
    expect(cb.onCommit).toHaveBeenCalled()
  })

  it('đổi Blend (select) và Area (select) gửi set; Area khác whole hiện Invert và Feather', () => {
    const { cb } = panel(withFx('sunlight'))
    openRow('fx1')
    openMore()
    expect(screen.queryByLabelText('Invert')).toBeNull()
    fireEvent.change(screen.getByLabelText('Blend'), { target: { value: 'screen' } })
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'set')
    expect((applied(lastFn(cb).at(0), withFx('sunlight')) as { effects: Array<Record<string, unknown>> }).effects[0].blend).toBe('screen')
    fireEvent.change(screen.getByLabelText('Area'), { target: { value: 'skin' } })
    const after = applied(lastFn(cb).at(0), withFx('sunlight')) as { effects: Array<Record<string, unknown>> }
    expect(after.effects[0].mask).toEqual({ type: 'skin', invert: false, feather: 0, expand: 0 })
  })

  it('thanh Value nằm trong ngăn màu (mở ô Color)', () => {
    panel(withFx('gradient')) // normal
    openRow('fx1')
    openColor()
    expect(screen.getByLabelText('Value', { selector: 'input[type="range"]' })).toBeInTheDocument()
  })

  it('Grain: không có Intensity, Blend và ô Color; có Amount ở dòng và Size trong Cài đặt thêm', () => {
    panel(withFx('grain'))
    openRow('fx1')
    expect(screen.queryByLabelText('Intensity', { selector: 'input[type="range"]' })).toBeNull()
    expect(screen.queryByLabelText('Blend')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
    expect(screen.getByLabelText('Amount', { selector: 'input[type="range"]' })).toHaveValue('40')
    openMore()
    expect(screen.getByLabelText('Size', { selector: 'input[type="range"]' })).toHaveValue('30')
  })

  it('Radial có Invert shape; nút lên, xuống, xóa, Reset gửi set', () => {
    const { cb } = panel(withFx('vignette', 'sunlight'))
    openRow('fx1')
    openMore()
    expect(screen.getByLabelText('Invert shape')).toBeChecked()
    const first = document.querySelector('[data-effect="fx1"]') as HTMLElement
    fireEvent.click(within(first).getByRole('button', { name: 'Delete Vignette' }))
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'set')
    expect(applied(lastFn(cb).at(0), withFx('vignette', 'sunlight'))).toMatchObject({ effects: [expect.objectContaining({ id: 'fx2' })] })
    openRow('fx2')
    const second = document.querySelector('[data-effect="fx2"]') as HTMLElement
    fireEvent.click(within(second).getByRole('button', { name: 'Move up' }))
    expect(applied(lastFn(cb).at(0), withFx('vignette', 'sunlight'))).toMatchObject({ effects: [expect.objectContaining({ id: 'fx2' }), expect.objectContaining({ id: 'fx1' })] })
  })

  it('Màu: ô Color mở đĩa và thanh Hue; thanh Saturation gửi drag', () => {
    const { cb } = panel(withFx('spotlight'))
    openRow('fx1')
    openColor()
    expect(screen.getByLabelText('Hue', { selector: 'input[type="range"]' })).toHaveValue('40')
    fireEvent.change(screen.getByLabelText('Saturation', { selector: 'input[type="range"]' }), { target: { value: '10' } })
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'drag')
  })
})

describe('khóa khi không có người', () => {
  it('Rim và Halo bị khóa kèm chú thích; hiệu ứng khác thì không', () => {
    panel(withFx('rim', 'sunlight'), { personLocked: true })
    const rim = document.querySelector('[data-effect="fx1"]') as HTMLElement
    const sun = document.querySelector('[data-effect="fx2"]') as HTMLElement
    expect(within(rim).getByLabelText('Intensity', { selector: 'input[type="range"]' })).toBeDisabled()
    expect(within(rim).getByText('Needs a person in the photo')).toBeInTheDocument()
    expect(within(sun).getByLabelText('Intensity', { selector: 'input[type="range"]' })).not.toBeDisabled()
  })

  it('vùng AI bị khóa ở tùy chọn; Chủ thể là lựa chọn AI nên tắt khi không có người', () => {
    panel(withFx('sunlight'), { personLocked: true })
    openRow('fx1')
    openMore()
    expect(screen.getByRole('option', { name: 'Subject' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'Skin' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'Whole photo' })).not.toBeDisabled()
  })
})

// ---------- Editor: đường nối và một bước Undo ----------

const image = (): ImageItem => ({ id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 5000, height: 3333, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 4, theme: { id: 'elegant', version: 3 } })
const envelope = (r: Recipe): RecipeEnvelope => ({ revision: 4, recipe: r, label: 'auto', theme: { id: 'elegant', version: 3 }, created_at: '2026-01-01T00:00:00Z' })
const estimate: WbEstimate = { applied: true, clamped: false, reason: 'Applied', kelvin: 6039, tint: -40, raw_kelvin: 6100, raw_tint: -45, neutral_count: 5000, neutral_fraction: 0.2 }
const fakeMasks = (over: Partial<MasksApi> = {}): MasksApi => ({ status: 'idle', data: null, epoch: 0, load: vi.fn(), ...over })

function fakeEngine() {
  const calls: Array<{ recipe: Recipe }> = []
  const engine: EditorEngine & { calls: typeof calls } = {
    calls,
    setImage: vi.fn(),
    setMasks: vi.fn(),
    setSourceSize: vi.fn(),
    layerMask: () => new Float32Array(16),
    maskGrid: () => [4, 4],
    render: async (json) => {
      calls.push({ recipe: JSON.parse(json) as Recipe })
      return new Uint8Array(8 * 6 * 4)
    },
    imageSizes: () => [8, 6, 4, 3],
    estimateWb: () => estimate,
    dispose: vi.fn(),
  }
  return engine
}

function fakeSave(): SaveApi {
  let revision = 4
  return {
    put: async (_id, recipe) => {
      revision += 1
      return { revision, recipe, clamped: [] } satisfies PutResult
    },
  }
}

function mountEditor(r: Recipe) {
  const engine = fakeEngine()
  render(
    <I18nProvider initial="en">
      <MemoryRouter>
        <ToastProvider>
          <EditorWorkspace image={image()} initial={envelope(r)} themeLabel="Elegant" engine={engine} estimate={estimate} masks={fakeMasks()} saveApi={fakeSave()} />
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return engine
}
const lastRecipe = (e: ReturnType<typeof fakeEngine>) => e.calls[e.calls.length - 1].recipe

describe('Editor: nhóm Effects là các bước Undo riêng', () => {
  it('thêm mẫu là một bước Undo; kéo thanh là bản tạm rồi thả là một bước Undo', async () => {
    const engine = mountEditor(plain())
    await advance(IDLE_FULL_MS + 20)
    fireEvent.click(screen.getByText('Effects'))
    fireEvent.click(screen.getByRole('button', { name: '+ Add effect' }))
    // Spotlight (một hiệu ứng, cường độ 60): Sunlight giờ là nhóm ba hiệu ứng nên không dùng ở đây
    fireEvent.click(within(screen.getByRole('group', { name: 'Light' })).getByRole('button', { name: 'Spotlight' }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(engine).effects as unknown[]).length).toBe(1)

    const range = screen.getByLabelText('Intensity', { selector: 'input[type="range"]' })
    fireEvent.change(range, { target: { value: '70' } })
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(engine).effects as Array<{ intensity: number }>)[0].intensity).toBe(70)
    fireEvent.pointerUp(range)

    await advance(AUTOSAVE_MS + 50)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect((lastRecipe(engine).effects as Array<{ intensity: number }>)[0].intensity).toBe(60)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await advance(IDLE_FULL_MS + 20)
    expect(lastRecipe(engine).effects).toBeUndefined()
  })
})

// ---------- GĐ1d16: accordion, nhóm một dòng, Quick command và thẻ Remove ----------

describe('GĐ1d16: danh sách gọn', () => {
  it('accordion: chỉ một mục mở; mở mục khác thì mục cũ đóng', () => {
    panel(withFx('glow', 'bgblur'))
    const body = (id: string) => document.querySelector(`[data-effect="${id}"] .fx-row-body`) as HTMLElement
    expect(body('fx1').hidden).toBe(true)
    openRow('fx1')
    expect(body('fx1').hidden).toBe(false)
    openRow('fx2')
    expect(body('fx2').hidden).toBe(false)
    expect(body('fx1').hidden).toBe(true)
  })

  it('nhóm mẫu là một dòng; mắt nhóm tắt mọi lớp trong một bước; Xóa cả nhóm bỏ cả nhóm', () => {
    let r = plain()
    r = addLook(r, 'backlight')
    const { cb } = panel(r)
    expect(document.querySelectorAll('[data-look="backlight"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-effect]')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show or hide the whole group' }))
    expect(cb.onEdit).toHaveBeenLastCalledWith(expect.any(Function), 'set')
    const off = applied(lastFn(cb).at(0), r) as { effects: Array<{ enabled: boolean }> }
    expect(off.effects.every((e) => e.enabled === false)).toBe(true)
    fireEvent.click(document.querySelector('[data-look="backlight"] .fx-row-toggle') as HTMLElement) // mở nhóm để thấy nút trong thân
    fireEvent.click(screen.getByRole('button', { name: 'Remove group' }))
    expect(applied(lastFn(cb).at(0), r)).toEqual({ version: 1, base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } }, tone: { contrast: 6 } })
  })

  it('Chỉnh từng lớp là mục lồng: mở ra thì mỗi lớp là một dòng gọn', () => {
    panel(addLook(plain(), 'backlight'))
    fireEvent.click(document.querySelector('[data-look="backlight"] .fx-row-toggle') as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: 'Fine-tune layers' }))
    expect(document.querySelectorAll('[data-effect]')).toHaveLength(5)
  })

  it('trạng thái trống có bốn lối tắt', () => {
    panel(plain())
    for (const name of ['Sunlight', 'Backlight', 'Vignette', 'Background blur']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  })
})

describe('GĐ1d16: Quick command ở Ask AI, thẻ Remove ở đầu Adjust', () => {
  it('ô Quick command nằm trong thẻ Ask AI; thẻ Adjust mở đầu bằng khung Xóa vật thể', () => {
    window.localStorage.setItem('edp.editor.tab', 'adjust')
    mountEditor(plain())
    const quick = document.querySelector('details.quick-command') as HTMLElement
    expect(quick.closest('[role="tabpanel"]')?.id).toMatch(/-panel-ask$/)
    const adjust = document.querySelector('[role="tabpanel"][id$="-panel-adjust"]') as HTMLElement
    expect(adjust.querySelector('.retouch-card')).not.toBeNull()
    expect(adjust.querySelector('.retouch-card')?.compareDocumentPosition(adjust.querySelector('.controls') as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })
})

// ---------- i18n ----------

describe('i18n của nhóm Effects', () => {
  const keys = Object.keys(enMsg).filter((k) => k.startsWith('editor.fx.') || k === 'editor.group.effects')
  it('mọi khóa EN có bản VI và không rỗng', () => {
    expect(keys).toEqual(expect.arrayContaining(['editor.group.effects', 'editor.fx.add', 'editor.fx.shape.angle', 'editor.fx.preset.grain', 'editor.fx.needsPerson']))
    for (const k of keys) {
      expect((viMsg as Record<string, string>)[k], k).toBeTruthy()
    }
  })
  it('tên mẫu và nhãn chính đúng chữ đã duyệt', () => {
    expect(enMsg['editor.fx.preset.rim']).toBe('Rim light')
    expect(viMsg['editor.fx.preset.rim']).toBe('Viền sáng (rim light)')
    expect(viMsg['editor.fx.preset.grain']).toBe('Hạt phim')
    expect(enMsg['editor.fx.needsPerson']).toBe('Needs a person in the photo')
    expect(viMsg['editor.fx.limit']).toBe('Tối đa 12 hiệu ứng')
  })
})
