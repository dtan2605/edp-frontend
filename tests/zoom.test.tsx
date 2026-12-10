import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZoomStage } from '../src/editor/ZoomStage'
import { clampPan, fitScale, fitView, MAX_SCALE, resolveView, setScaleAt, STEP, wheelFactor, zoomAt } from '../src/editor/zoom'
import { I18nProvider } from '../src/i18n'

const stage = { w: 800, h: 600 }
const img = { w: 1800, h: 1200 }

describe('zoom: số học', () => {
  it('vừa khung: tỷ lệ nhỏ nhất của hai cạnh, ảnh căn giữa; chưa biết kích thước thì 1 (không NaN)', () => {
    expect(fitScale(stage, img)).toBeCloseTo(800 / 1800, 6)
    const v = fitView(stage, img)
    expect(v.fit).toBe(true)
    expect(v.tx).toBeCloseTo(0, 6)
    expect(v.ty).toBeCloseTo((600 - 1200 * (800 / 1800)) / 2, 6)
    expect(fitScale({ w: 0, h: 0 }, img)).toBe(1)
    expect(fitView({ w: 0, h: 0 }, { w: 0, h: 0 })).toMatchObject({ scale: 1, fit: true })
  })

  it('phóng quanh con trỏ: điểm ảnh dưới con trỏ đứng yên', () => {
    const v = fitView(stage, img)
    const cx = 300
    const cy = 200
    const before = { x: (cx - v.tx) / v.scale, y: (cy - v.ty) / v.scale }
    const u = zoomAt(v, 2, cx, cy, stage, img)
    expect(u).not.toBeNull()
    const after = { x: (cx - u!.tx) / u!.scale, y: (cy - u!.ty) / u!.scale }
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
    expect(u!.scale).toBeCloseTo(v.scale * 2, 6)
  })

  it('thu nhỏ tới mức vừa khung thì về null (vừa khung); không phóng quá 400%', () => {
    const v = resolveView({ scale: 1, tx: -100, ty: -100 }, stage, img)
    expect(v.fit).toBe(false)
    expect(zoomAt(v, 0.01, 400, 300, stage, img)).toBeNull()
    const big = zoomAt(v, 1000, 400, 300, stage, img)
    expect(big?.scale).toBe(MAX_SCALE)
  })

  it('giữ ảnh trong khung: lớn hơn khung thì không lộ khoảng trống, nhỏ hơn thì căn giữa', () => {
    const c = clampPan({ scale: 1, tx: 500, ty: 500 }, stage, img)
    expect(c.tx).toBe(0)
    expect(c.ty).toBe(0)
    const d = clampPan({ scale: 1, tx: -5000, ty: -5000 }, stage, img)
    expect(d.tx).toBe(800 - 1800)
    expect(d.ty).toBe(600 - 1200)
    const small = clampPan({ scale: 0.2, tx: 99, ty: 99 }, stage, img)
    expect(small.tx).toBeCloseTo((800 - 360) / 2, 6)
    expect(small.ty).toBeCloseTo((600 - 240) / 2, 6)
  })

  it('đặt 100% quanh một điểm; khung đổi cỡ thì kẹp lại lựa chọn của người dùng', () => {
    const u = setScaleAt(fitView(stage, img), 1, 400, 300, stage, img)
    expect(u?.scale).toBe(1)
    // khung thu nhỏ: vị trí được kẹp lại, tỷ lệ giữ nguyên
    const v = resolveView(u, { w: 500, h: 400 }, img)
    expect(v.scale).toBe(1)
    expect(v.tx).toBeLessThanOrEqual(0)
    expect(v.tx).toBeGreaterThanOrEqual(500 - 1800)
    // khung lớn tới mức vừa khung ≥ tỷ lệ đã chọn: về vừa khung
    expect(resolveView({ scale: 0.1, tx: 0, ty: 0 }, stage, img).fit).toBe(true)
  })

  it('hệ số lăn: lăn lên phóng to, lăn xuống thu nhỏ; chụm ngón (ctrl) nhạy hơn; chế độ dòng', () => {
    expect(wheelFactor(-100, 0, false)).toBeGreaterThan(1)
    expect(wheelFactor(100, 0, false)).toBeLessThan(1)
    expect(wheelFactor(-5, 0, true)).toBeGreaterThan(wheelFactor(-5, 0, false))
    expect(wheelFactor(-3, 1, false)).toBeCloseTo(wheelFactor(-48, 0, false), 10)
    expect(STEP).toBeGreaterThan(1)
  })
})

const rect = (w: number, h: number) => ({ width: w, height: h, left: 0, top: 0, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(800, 600))
})
afterEach(() => vi.restoreAllMocks())

function mount() {
  const utils = render(
    <I18nProvider initial="en">
      <ZoomStage imgW={1800} imgH={1200} extra={{ 'data-drawn': 'full' }}>
        <canvas data-testid="cv" />
      </ZoomStage>
      <input aria-label="gõ" type="text" />
    </I18nProvider>,
  )
  const stageEl = utils.container.querySelector('.editor-stage') as HTMLElement
  const zoomEl = utils.container.querySelector('.editor-zoom') as HTMLElement
  const level = () => screen.getByRole('status', { hidden: true }).textContent // <output>
  return { ...utils, stageEl, zoomEl, level }
}

describe('ZoomStage: giao diện', () => {
  it('ban đầu vừa khung (44%): nút − bị khóa, Fit bật; ảnh nằm trong khung cỡ proxy', () => {
    const { level, zoomEl } = mount()
    expect(level()).toBe('44%')
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Fit/ })).toHaveAttribute('aria-pressed', 'true')
    expect(zoomEl.style.width).toBe('1800px')
    expect(zoomEl.style.height).toBe('1200px')
    expect(zoomEl.style.transform).toContain('scale(0.4444')
  })

  it('lăn chuột và chụm ngón (Ctrl) trên ảnh: chặn hành vi mặc định (không phóng trang) và phóng ảnh quanh con trỏ', () => {
    const { stageEl, level } = mount()
    const notPrevented = fireEvent.wheel(stageEl, { deltaY: -100, ctrlKey: true, clientX: 400, clientY: 300 })
    expect(notPrevented).toBe(false) // preventDefault đã gọi
    const a = parseInt(level() ?? '0')
    expect(a).toBeGreaterThan(44)
    expect(fireEvent.wheel(stageEl, { deltaY: -100, clientX: 400, clientY: 300 })).toBe(false)
    expect(parseInt(level() ?? '0')).toBeGreaterThan(a)
    // lăn xuống nhiều lần về vừa khung
    for (let i = 0; i < 40; i++) fireEvent.wheel(stageEl, { deltaY: 100, clientX: 400, clientY: 300 })
    expect(level()).toBe('44%')
    expect(stageEl.className).not.toContain('is-zoomed')
  })

  it('nút 100%, Fit, + và −; nhấp đúp chuyển Fit và 100%', () => {
    const { stageEl, level } = mount()
    fireEvent.click(screen.getByRole('button', { name: '100%' }))
    expect(level()).toBe('100%')
    expect(screen.getByRole('button', { name: '100%' })).toHaveAttribute('aria-pressed', 'true')
    expect(stageEl.className).toContain('is-zoomed')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(parseInt(level() ?? '0')).toBeLessThan(100)
    fireEvent.click(screen.getByRole('button', { name: /Fit/ }))
    expect(level()).toBe('44%')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(parseInt(level() ?? '0')).toBeGreaterThan(44)
    fireEvent.click(screen.getByRole('button', { name: /Fit/ }))
    fireEvent.doubleClick(stageEl, { clientX: 200, clientY: 150 })
    expect(level()).toBe('100%')
    fireEvent.doubleClick(stageEl)
    expect(level()).toBe('44%')
  })

  it('phím + - 0 1: hoạt động; bị bỏ qua khi gõ chữ, khi kèm Ctrl hoặc khi có hộp thoại mở', () => {
    const { level } = mount()
    fireEvent.keyDown(window, { key: '1' })
    expect(level()).toBe('100%')
    fireEvent.keyDown(window, { key: '-' })
    expect(parseInt(level() ?? '0')).toBeLessThan(100)
    fireEvent.keyDown(window, { key: '+' })
    fireEvent.keyDown(window, { key: '+' })
    expect(parseInt(level() ?? '0')).toBeGreaterThan(100)
    fireEvent.keyDown(window, { key: '0' })
    expect(level()).toBe('44%')
    // gõ trong ô văn bản: không đổi
    fireEvent.keyDown(screen.getByLabelText('gõ'), { key: '1' })
    expect(level()).toBe('44%')
    // Ctrl+1 (phím của trình duyệt): không đổi và không chặn
    expect(fireEvent.keyDown(window, { key: '1', ctrlKey: true })).toBe(true)
    expect(level()).toBe('44%')
    // hộp thoại đang mở: không đổi
    const dlg = document.createElement('dialog')
    dlg.setAttribute('open', '')
    document.body.appendChild(dlg)
    fireEvent.keyDown(window, { key: '1' })
    expect(level()).toBe('44%')
    dlg.remove()
  })

  it('kéo để di chuyển khi đã phóng; ở chế độ vừa khung thì không di chuyển', () => {
    const { stageEl, zoomEl } = mount()
    const move = (dx: number, dy: number) => {
      fireEvent.pointerDown(stageEl, { pointerId: 1, button: 0, clientX: 400, clientY: 300 })
      fireEvent.pointerMove(stageEl, { pointerId: 1, clientX: 400 + dx, clientY: 300 + dy })
      fireEvent.pointerUp(stageEl, { pointerId: 1 })
    }
    const before = zoomEl.style.transform
    move(-50, -50)
    expect(zoomEl.style.transform).toBe(before) // vừa khung: không di chuyển
    fireEvent.click(screen.getByRole('button', { name: '100%' }))
    const t0 = zoomEl.style.transform
    move(-50, -40)
    expect(zoomEl.style.transform).not.toBe(t0)
  })

  it('nút chuột phải kéo để dịch ảnh khi đã phóng (cả khi đang vẽ); menu ngữ cảnh bị chặn khi đã phóng và không bị chặn khi vừa khung', () => {
    for (const drawing of [false, true]) {
      const utils = render(
        <I18nProvider initial="en">
          <ZoomStage imgW={1800} imgH={1200} drawing={drawing}>
            <canvas />
          </ZoomStage>
        </I18nProvider>,
      )
      const stageEl = utils.container.querySelector('.editor-stage') as HTMLElement
      const zoomEl = utils.container.querySelector('.editor-zoom') as HTMLElement
      const rightDrag = (dx: number, dy: number) => {
        fireEvent.pointerDown(stageEl, { pointerId: 1, button: 2, clientX: 400, clientY: 300 })
        fireEvent.pointerMove(stageEl, { pointerId: 1, clientX: 400 + dx, clientY: 300 + dy })
        fireEvent.pointerUp(stageEl, { pointerId: 1 })
      }
      // vừa khung: không dịch, menu mặc định không bị chặn
      const fit = zoomEl.style.transform
      rightDrag(-50, -40)
      expect(zoomEl.style.transform).toBe(fit)
      expect(fireEvent.contextMenu(stageEl)).toBe(true)
      // đã phóng: dịch được bằng nút phải, menu bị chặn
      fireEvent.click(utils.getByRole('button', { name: '100%' }))
      const t0 = zoomEl.style.transform
      rightDrag(-50, -40)
      expect(zoomEl.style.transform, `drawing=${drawing}`).not.toBe(t0)
      expect(fireEvent.contextMenu(stageEl)).toBe(false)
      utils.unmount()
    }
  })

  it('thanh công cụ zoom không bắt đầu kéo và không nhận nhấp đúp của khung', () => {
    const { level } = mount()
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Zoom in' }))
    // nhấp đúp lên nút: hai lần click của nút (không có) và không kích hoạt chuyển Fit/100%
    expect(level()).toBe('44%')
  })
})
