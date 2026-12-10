import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CropPanel } from '../src/editor/crop/CropPanel'
import { CropOverlay } from '../src/editor/crop/CropOverlay'
import { RotatedLayer } from '../src/editor/crop/RotatedLayer'
import { fitCrop, matchRatio, outputSize, readGeometry, setGeometry, type AspectState, type Geometry } from '../src/editor/crop/geometry'
import { canRedo, canUndo, initialState, reducer } from '../src/editor/editorState'
import type { Recipe } from '../src/editor/recipeEdit'
import { I18nProvider } from '../src/i18n'

// GĐ1d22b (spec mục 4, 5.4) và GĐ1d22c (mục 7): thẻ Cắt ảnh, ô chọn tỷ lệ, khung trên sân khấu, lớp xoay, Undo và Redo qua editorState.

const plain = (): Recipe => ({ version: 1, tone: {} })
const select = () => screen.getByRole('combobox', { name: 'Aspect ratio' })

function panel(recipe: Recipe, onGeo = vi.fn(), onAspect = vi.fn(), aspect: AspectState = { id: 'original', swapped: false }) {
  const utils = render(
    <I18nProvider initial="en">
      <CropPanel recipe={recipe} width={6000} height={4000} aspect={aspect} onAspect={onAspect} onGeo={onGeo} onCommit={vi.fn()} />
    </I18nProvider>,
  )
  return { ...utils, onGeo, onAspect }
}

describe('CropPanel', () => {
  it('chọn 4:5 đặt khung đúng tỷ lệ và báo kích thước xuất', () => {
    const { onGeo, onAspect } = panel(plain())
    fireEvent.change(select(), { target: { value: '4:5' } })
    expect(onAspect).toHaveBeenCalledWith({ id: '4:5', swapped: false })
    const [g, mode] = onGeo.mock.calls[0] as [Geometry, string]
    expect(mode).toBe('set')
    expect(outputSize(g, 6000, 4000)).toEqual([3200, 4000])
  })

  it('Story 9:16 đặt khung có tỷ lệ 0,5625 (sai số pixel)', () => {
    const { onGeo } = panel(plain())
    fireEvent.change(select(), { target: { value: '9:16' } })
    const [g] = onGeo.mock.calls[0] as [Geometry, string]
    const [w, h] = outputSize(g, 6000, 4000)
    expect(Math.abs(w / h - 0.5625)).toBeLessThan(0.001)
  })

  it('1.91:1 và 9:19.5 đặt đúng tỷ lệ', () => {
    const { onGeo } = panel(plain())
    fireEvent.change(select(), { target: { value: '1.91:1' } })
    const [w1, h1] = outputSize((onGeo.mock.calls[0] as [Geometry])[0], 6000, 4000)
    expect(Math.abs(w1 / h1 - 1.91)).toBeLessThan(0.002)
    fireEvent.change(select(), { target: { value: '9:19.5' } })
    const [w2, h2] = outputSize((onGeo.mock.calls[1] as [Geometry])[0], 6000, 4000)
    expect(Math.abs(w2 / h2 - 9 / 19.5)).toBeLessThan(0.002)
  })

  it('ô chọn có các nhóm và tên tỷ lệ mới', () => {
    panel(plain())
    expect(screen.getByRole('group', { name: 'Social' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Screens and wallpapers' })).toBeTruthy()
    expect(screen.getByRole('option', { name: '9:20 · Android wallpaper' })).toBeTruthy()
  })

  it('Free không đổi Recipe', () => {
    const { onGeo, onAspect } = panel(plain())
    fireEvent.change(select(), { target: { value: 'free' } })
    expect(onAspect).toHaveBeenCalledWith({ id: 'free', swapped: false })
    expect(onGeo).not.toHaveBeenCalled()
  })

  it('xoay phải đưa rotate90 lên 1, xoay trái lên 3', () => {
    const { onGeo } = panel(plain())
    fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }))
    expect((onGeo.mock.calls[0][0] as Geometry).rotate90).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Rotate left' }))
    expect((onGeo.mock.calls[1][0] as Geometry).rotate90).toBe(3)
  })

  it('kéo thanh nghiêng gửi angle và mode drag', () => {
    const { onGeo } = panel(plain())
    const range = screen.getByRole('slider', { name: 'Straighten' })
    fireEvent.change(range, { target: { value: '3' } })
    const [g, mode] = onGeo.mock.calls[0] as [Geometry, string]
    expect(mode).toBe('drag')
    expect(g.angle).toBe(3)
  })

  it('Reset gửi null (về toàn khung, 0°)', () => {
    const { onGeo, onAspect } = panel(setGeometry(plain(), { rotate90: 1, angle: 5 }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(onGeo).toHaveBeenLastCalledWith(null, 'set')
    expect(onAspect).toHaveBeenLastCalledWith({ id: 'original', swapped: false })
  })

  it('nhãn kích thước xuất theo Recipe', () => {
    panel(setGeometry(plain(), { rotate90: 0, angle: 0, crop: { cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 } }))
    expect(screen.getByRole('status').textContent).toBe('Output 3000 × 2000 px')
  })
})

describe('matchRatio tỷ lệ mới', () => {
  it('nhận 9:16, 1.91:1, 9:19.5 và 9:20; khác thì null', () => {
    expect(matchRatio(2250, 4000)).toBe('9:16')
    expect(matchRatio(1910, 1000)).toBe('1.91:1')
    expect(matchRatio(923, 2000)).toBe('9:19.5')
    expect(matchRatio(900, 2000)).toBe('9:20')
    expect(matchRatio(1233, 997)).toBeNull()
  })
})

describe('CropOverlay', () => {
  it('kéo góc giữ tỷ lệ khung hiện tại nhưng kéo cạnh là free', () => {
    const callback = vi.fn()
    const view = render(<I18nProvider initial="en"><CropOverlay g={readGeometry(setGeometry(plain(), { rotate90: 0, angle: 0, crop: { cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 } }))} width={600} height={400} mode="edit" aspect={{ id: 'free', swapped: false }} onCrop={callback} onCommit={vi.fn()} /></I18nProvider>)
    const svg = view.container.querySelector('.crop-shade') as SVGSVGElement
    Object.defineProperty(svg, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) })
    const nextHandles = view.container.querySelectorAll('.crop-handle')
    fireEvent.pointerDown(nextHandles[0], { pointerId: 1, clientX: 150, clientY: 100 })
    fireEvent.pointerMove(nextHandles[0], { pointerId: 1, clientX: 50, clientY: 50 })
    const corner = callback.mock.calls.at(-1)?.[0] as Geometry
    expect((corner.crop!.w * 600) / (corner.crop!.h * 400)).toBeCloseTo(1.5, 2)
    callback.mockClear()
    fireEvent.pointerDown(nextHandles[7], { pointerId: 2, clientX: 150, clientY: 200 })
    fireEvent.pointerMove(nextHandles[7], { pointerId: 2, clientX: 50, clientY: 200 })
    const edge = callback.mock.calls.at(-1)?.[0] as Geometry
    expect((edge.crop!.w * 600) / (edge.crop!.h * 400)).toBeCloseTo(2, 2)
  })

  it('chỉ commit crop sau 2 giây kể từ khi thả kéo', () => {
    vi.useFakeTimers()
    const onCrop = vi.fn()
    const onCommit = vi.fn()
    const { container } = render(<I18nProvider initial="en"><CropOverlay g={readGeometry(plain())} width={600} height={400} mode="edit" onCrop={onCrop} onCommit={onCommit} /></I18nProvider>)
    const svg = container.querySelector('.crop-shade') as SVGSVGElement
    Object.defineProperty(svg, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) })
    const body = container.querySelector('.crop-body')!
    fireEvent.pointerDown(body, { pointerId: 1, clientX: 300, clientY: 200 })
    fireEvent.pointerMove(body, { pointerId: 1, clientX: 320, clientY: 200 })
    fireEvent.pointerUp(body, { pointerId: 1, clientX: 320, clientY: 200 })
    expect(onCommit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1999)
    expect(onCommit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onCommit).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('chế độ xem chỉ hiện khi có cắt hoặc nghiêng, không nhận chuột', () => {
    const { container, rerender } = render(<I18nProvider initial="en"><CropOverlay g={{ rotate90: 0, angle: 0 }} width={600} height={400} mode="show" /></I18nProvider>)
    expect(container.querySelector('.crop-overlay')).toBeNull()
    rerender(<I18nProvider initial="en"><CropOverlay g={{ rotate90: 0, angle: 2 }} width={600} height={400} mode="show" /></I18nProvider>)
    expect(container.querySelector('.crop-overlay-show')).not.toBeNull()
  })

  it('chế độ sửa là nhóm có nhãn và có tiêu điểm; Esc không lỗi khi không kéo', () => {
    const onCrop = vi.fn()
    render(<I18nProvider initial="en"><CropOverlay g={readGeometry(plain())} width={600} height={400} mode="edit" onCrop={onCrop} /></I18nProvider>)
    const group = screen.getByRole('group', { name: 'Crop frame' })
    fireEvent.keyDown(group, { key: 'ArrowRight' })
    expect(onCrop).toHaveBeenCalledTimes(1)
    expect(onCrop.mock.calls[0][1]).toBe('set')
    fireEvent.keyDown(group, { key: 'Escape' })
    expect(onCrop).toHaveBeenCalledTimes(1)
  })

  it('view frame vẽ khung hình chữ nhật song song trục trong hệ khung', () => {
    const { container } = render(
      <I18nProvider initial="en">
        <CropOverlay g={readGeometry(setGeometry(plain(), { rotate90: 0, angle: 0, crop: { cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 } }))} width={6000} height={4000} mode="edit" view="frame" onCrop={vi.fn()} />
      </I18nProvider>,
    )
    expect(container.querySelector('.crop-shade-line')?.getAttribute('points')).toBe('0.25,0.25 0.75,0.25 0.75,0.75 0.25,0.75')
  })

  it('view frame với nghiêng: phím đẩy khung đi qua fitCrop nên khung vẫn vừa trong ảnh xoay', () => {
    const onCrop = vi.fn()
    const g: Geometry = { rotate90: 1, angle: 30 }
    render(<I18nProvider initial="en"><CropOverlay g={g} width={6000} height={4000} mode="edit" view="frame" onCrop={onCrop} /></I18nProvider>)
    fireEvent.keyDown(screen.getByRole('group', { name: 'Crop frame' }), { key: 'ArrowRight', shiftKey: true })
    const next = onCrop.mock.calls[0][0] as Geometry
    expect(next.crop!.w).toBeLessThan(1)
    const again = fitCrop(next, 6000, 4000).crop!
    expect(again.cx).toBeCloseTo(next.crop!.cx, 9)
    expect(again.w).toBeCloseTo(next.crop!.w, 9)
  })
})

describe('RotatedLayer', () => {
  it('không ở thẻ Crop: không có transform, phủ kín khung', () => {
    const { container } = render(<RotatedLayer active={false} rotate90={1} angle={3} w={4000} h={6000}><span /></RotatedLayer>)
    const el = container.querySelector('.editor-rotated') as HTMLElement
    expect(el.style.transform).toBe('')
    expect(el.style.width).toBe('')
  })

  it('ở thẻ Crop: góc là rotate90·90 + angle và kích thước đổi khi rotate90 lẻ', () => {
    const { container } = render(<RotatedLayer active rotate90={1} angle={3} w={4000} h={6000}><span /></RotatedLayer>)
    const el = container.querySelector('.editor-rotated') as HTMLElement
    expect(el.style.transform).toContain('rotate(93deg)')
    expect(el.style.width).toBe('6000px')
    expect(el.style.height).toBe('4000px')
  })

  it('đổi thẻ không gắn lại canvas: cùng một nút DOM', () => {
    const tree = (active: boolean) => (
      <RotatedLayer active={active} rotate90={0} angle={0} w={600} h={400}>
        <canvas data-testid="cv" />
      </RotatedLayer>
    )
    const { rerender } = render(tree(false))
    const before = screen.getByTestId('cv')
    rerender(tree(true))
    expect(screen.getByTestId('cv')).toBe(before)
    rerender(tree(false))
    expect(screen.getByTestId('cv')).toBe(before)
  })

  it('clip phần ngoài crop sau khi geometry đã commit', () => {
    const { container } = render(<RotatedLayer active={false} rotate90={0} angle={0} w={600} h={400} crop={{ cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 }}><span /></RotatedLayer>)
    expect((container.querySelector('.editor-rotated') as HTMLElement).style.clipPath).toBe('inset(25%)')
  })

  it('clip theo đa giác đúng khi crop có rotate90 và straighten', () => {
    const geometry: Geometry = { rotate90: 1, angle: 10, crop: { cx: 0.5, cy: 0.5, w: 0.6, h: 0.5 } }
    const { container } = render(<RotatedLayer active rotate90={1} angle={10} w={600} h={400} geometry={geometry}><span /></RotatedLayer>)
    expect((container.querySelector('.editor-rotated') as HTMLElement).style.clipPath).toContain('polygon(')
    expect((container.querySelector('.editor-rotated') as HTMLElement).style.transform).toContain('rotate(100deg)')
  })
})

describe('Undo và Redo của thẻ Cắt ảnh', () => {
  it('một cử chỉ là một bước Undo; Redo lấy lại khung', () => {
    const start = initialState(plain(), 1)
    const cut = setGeometry(plain(), { rotate90: 0, angle: 0, crop: { cx: 0.5, cy: 0.5, w: 0.5, h: 0.5 } })
    let s = reducer(start, { type: 'edit', recipe: cut })
    expect(canUndo(s)).toBe(true)
    s = reducer(s, { type: 'undo' })
    expect(s.recipe).toEqual(plain())
    expect(canRedo(s)).toBe(true)
    s = reducer(s, { type: 'redo' })
    expect(s.recipe).toEqual(cut)
  })
})
