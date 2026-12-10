import { Maximize2, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { typingIn } from './typingIn'
import { clampPan, percent, resolveView, setScaleAt, STEP, wheelFactor, zoomAt, type Size, type UserView } from './zoom'

interface Props {
  /** Kích thước ảnh (điểm ảnh của bản proxy đầy đủ); canvas và ảnh "Trước" nằm trong khung cỡ này rồi được phóng thu cùng nhau. */
  imgW: number
  imgH: number
  /** Thuộc tính `data-*` thêm vào khung (cho test). */
  extra?: Record<string, string>
  /** Lớp phủ không bị phóng (chữ chờ). */
  overlay?: ReactNode
  /** Canvas và ảnh "Trước": đặt trong khung được phóng. */
  children: ReactNode
  /**
   * Đang vẽ cọ (spec GĐ1d6c3b mục 6): kéo chuột trái không dịch ảnh (để vẽ); dịch ảnh bằng giữ Space rồi kéo, nút chuột giữa hoặc nút chuột phải (GĐ1d6c3b2); nhấp đúp không đổi mức phóng thu.
   */
  drawing?: boolean
  /** Đổi giá trị thì đặt lại về Vừa khung (GĐ1d22c: vào và ra thẻ Crop); không gắn lại khung. */
  resetKey?: unknown
}

/** Theo dõi phím Space (giữ để dịch ảnh khi đang vẽ); `active` tắt thì không bắt phím. Trả ref để đọc trong trình xử lý sự kiện. */
export function useSpaceKey(active: boolean): React.MutableRefObject<boolean> {
  const held = useRef(false)
  useEffect(() => {
    if (!active) {
      held.current = false
      return
    }
    const down = (e: KeyboardEvent) => {
      if (e.key !== ' ' || typingIn(e.target)) return
      held.current = true
      e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') held.current = false
    }
    const release = () => {
      held.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
      held.current = false
    }
  }, [active])
  return held
}

/** Đo khung bằng `ResizeObserver` (jsdom không có thì đo một lần). */
function useStageSize(ref: React.RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

/**
 * Khung xem ảnh của Editor (điều chỉnh GĐ1d6c1 sau duyệt bằng mắt): ảnh vừa khung, không cao quá màn hình; lăn chuột hoặc chụm ngón (touchpad) trên ảnh thì **chỉ phóng ảnh,
 * không phóng trang**; kéo chuột (trái, hoặc **phải ở mọi chế độ**, GĐ1d6c3b2) để di chuyển khi đã phóng; nhấp đúp chuyển giữa Vừa khung và 100%; nút −, +, Fit, 100% và phím `+`, `-`, `0`, `1`.
 * Phóng thu bằng `transform` của CSS (không render lại): bản vẽ ở 1800 px nên 100% vẫn nét; phóng hơn chỉ là phóng to bản proxy.
 */
export function ZoomStage({ imgW, imgH, extra, overlay, children, drawing = false, resetKey }: Props) {
  const { t } = useI18n()
  const stageRef = useRef<HTMLDivElement | null>(null)
  const stage = useStageSize(stageRef)
  const img: Size = { w: imgW, h: imgH }
  const [user, setUser] = useState<UserView | null>(null)
  const [panning, setPanning] = useState(false)
  const view = resolveView(user, stage, img)

  // đổi `resetKey` (vào hoặc ra thẻ Crop): về Vừa khung
  useEffect(() => {
    setUser(null)
  }, [resetKey])

  // giá trị mới nhất cho các trình nghe sự kiện gắn ngoài React
  const latest = useRef({ view, stage, img })
  latest.current = { view, stage, img }

  const zoomBy = useCallback((factor: number, cx?: number, cy?: number) => {
    const { view: v, stage: s, img: i } = latest.current
    setUser(zoomAt(v, factor, cx ?? s.w / 2, cy ?? s.h / 2, s, i))
  }, [])
  const toFit = useCallback(() => setUser(null), [])
  const toActual = useCallback((cx?: number, cy?: number) => {
    const { view: v, stage: s, img: i } = latest.current
    setUser(setScaleAt(v, 1, cx ?? s.w / 2, cy ?? s.h / 2, s, i))
  }, [])

  // lăn chuột và chụm ngón: phải gắn bằng addEventListener không thụ động thì `preventDefault` mới chặn được việc trình duyệt phóng cả trang
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomBy(wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  // đang vẽ: giữ Space để dịch ảnh (không cuộn trang)
  const space = useSpaceKey(drawing)

  // phím tắt: + - 0 1 (không kèm Ctrl, Cmd, Alt; không khi đang gõ hay có hộp thoại mở)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector('dialog[open]')) return
      if (e.key === '+' || e.key === '=') zoomBy(STEP)
      else if (e.key === '-' || e.key === '_') zoomBy(1 / STEP)
      else if (e.key === '0') toFit()
      else if (e.key === '1') toActual()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomBy, toFit, toActual])

  // kéo để di chuyển (chỉ khi đã phóng)
  const drag = useRef<{ id: number; x: number; y: number; tx: number; ty: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // nút phải: luôn dịch ảnh; đang vẽ: chỉ nút giữa hoặc giữ Space (ngoài nút phải); bình thường: nút trái
    const panButton = e.button === 2 || (drawing ? e.button === 1 || (e.button === 0 && space.current) : e.button === 0)
    if (!panButton || view.fit) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setPanning(true)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const { stage: s, img: i, view: v } = latest.current
    setUser(clampPan({ scale: v.scale, tx: d.tx + e.clientX - d.x, ty: d.ty + e.clientY - d.y }, s, i))
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) {
      drag.current = null
      setPanning(false)
    }
  }
  // đã phóng thì nút phải để dịch ảnh nên chặn menu của trình duyệt; Vừa khung (không có gì để dịch) giữ menu mặc định
  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!view.fit) e.preventDefault()
  }
  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drawing) return
    const r = e.currentTarget.getBoundingClientRect()
    if (view.fit) toActual(e.clientX - r.left, e.clientY - r.top)
    else toFit()
  }

  const pct = percent(view)
  const atActual = Math.abs(view.scale - 1) < 0.005
  const style = { width: imgW, height: imgH, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})` }
  return (
    <div
      ref={stageRef}
      className={`editor-stage${view.fit ? '' : ' is-zoomed'}${panning ? ' is-panning' : ''}${drawing ? ' is-drawing' : ''}`}
      {...extra}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <div className="editor-zoom" style={imgW > 0 && imgH > 0 ? style : undefined}>
        {children}
      </div>
      {overlay}
      <div className="zoom-bar" role="group" aria-label={t('editor.zoom.group')} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" className="button" onClick={() => zoomBy(1 / STEP)} aria-label={t('editor.zoom.out')} title={t('editor.zoom.out')} disabled={view.fit}>
          <Minus aria-hidden="true" size={16} />
        </button>
        <output className="zoom-level" aria-label={t('editor.zoom.level', { n: pct })}>
          {pct}%
        </output>
        <button type="button" className="button" onClick={() => zoomBy(STEP)} aria-label={t('editor.zoom.in')} title={t('editor.zoom.in')}>
          <Plus aria-hidden="true" size={16} />
        </button>
        <button type="button" className="button" aria-pressed={view.fit} onClick={toFit}>
          <Maximize2 aria-hidden="true" size={14} />
          {t('editor.zoom.fit')}
        </button>
        <button type="button" className="button" aria-pressed={atActual} onClick={() => toActual()} title={t('editor.zoom.actual')}>
          100%
        </button>
      </div>
    </div>
  )
}
