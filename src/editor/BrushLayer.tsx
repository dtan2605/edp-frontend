import { useEffect, useMemo, useRef } from 'react'
import type { BrushSettings } from './useBrushSettings'
import { MAX_POINTS_PER_STROKE, pointToPt, ptDistance, sizeToRadius, type Stroke } from './regions'
import { useSpaceKey } from './ZoomStage'
import { OVERLAY_ALPHA, tintOf, type OverlayTint } from './RegionOverlay'

/** Mặt nạ đang có của vùng đang sửa, để khung vẽ tay tô nền bằng đúng màu lớp phủ (vùng Regions, GĐ1d6c3b). */
export interface MaskPreview {
  /** Mặt nạ hiện có (null: vùng chưa có gì để tô, chỉ vẽ nét mới). */
  plane: Float32Array | null
  width: number
  height: number
  tint: OverlayTint
}

interface Props {
  settings: BrushSettings
  /** Kích thước ảnh hiển thị (điểm ảnh của proxy, trước khi phóng thu): quy cỡ cọ và khoảng cách điểm. */
  imgW: number
  imgH: number
  /** Nét đang vẽ (điểm đã lọc): gọi lại mỗi khi nét dài thêm, kể cả lần đầu. */
  onStroke: (stroke: Stroke) => void
  /** Công cụ Remove (xóa vật thể): vẽ dấu cọ tạm màu hổ phách vì chưa có lớp phủ vùng. */
  strokePreview?: boolean
  /** Vùng Regions: vẽ thẳng nét vào lớp phủ thật (mặt nạ nền + nét) ngay khi kéo, không chờ WASM. */
  maskPreview?: MaskPreview | null
  /** Một nét đang được vẽ: cha ẩn `RegionOverlay` và giữ khung vẽ cho tới khi lớp phủ vẽ lại (không nháy). */
  stroking?: boolean
  /** Thả chuột: kết thúc nét (một nét là một bước Undo). */
  onCommit: () => void
}

/**
 * Đang vẽ trong vùng Regions thì Recipe và ảnh chỉ cần cập nhật ~11 lần/giây: nét cọ đã hiện ngay trên khung 2D nên nhìn vẫn liền tay,
 * còn mỗi khung ảnh (dựng mặt nạ + GPU + đọc ảnh về) tốn khoảng 35 ms trên luồng chính, phát 60 lần/giây thì con trỏ bị khựng
 * (chủ dự án báo 2026-12-07 "vẫn giật lag với con trỏ"). Đo được `render` 34–42 ms mỗi khung, `putImageData` chỉ 0,5 ms.
 */
export const STROKE_EMIT_MS = 90

/**
 * Lớp vẽ cọ (spec GĐ1d6c3b mục 6), đặt trong khung phóng thu cùng ảnh. Nhấn và kéo chuột trái để vẽ một nét; con trỏ là vòng tròn đúng cỡ cọ.
 * Giữ Space, nút chuột giữa hoặc nút chuột phải thì không vẽ mà nhường cho `ZoomStage` dịch ảnh. Điểm chỉ được thêm khi cách điểm trước tối thiểu một phần tư bán kính (đề xuất của trợ lý).
 */
export function BrushLayer({ settings, imgW, imgH, onStroke, strokePreview = true, maskPreview = null, stroking = false, onCommit }: Props) {
  const ref = useRef<HTMLDivElement | null>(null)
  const previewRef = useRef<HTMLCanvasElement | null>(null)
  /** Canvas ngoài màn hình giữ mặt nạ nền ở đúng lưới của nó: dựng một lần mỗi nét. */
  const baseRef = useRef<HTMLCanvasElement | null>(null)
  /** Số điểm của nét đã vẽ lên khung 2D: mỗi lần chỉ vẽ thêm phần mới. */
  const drawnPts = useRef(0)
  const space = useSpaceKey(true)
  const cursorRef = useRef<HTMLDivElement | null>(null)
  const stroke = useRef<{ id: number; pts: number[] } | null>(null)
  const previewFrame = useRef<number | null>(null)
  const emitTimer = useRef<number | null>(null)
  const lastEmit = useRef(0)
  const latest = useRef({ settings, imgW, imgH, onStroke, onCommit, strokePreview, maskPreview })
  latest.current = { settings, imgW, imgH, onStroke, onCommit, strokePreview, maskPreview }

  const radius = sizeToRadius(settings.size)
  const diameter = (2 * radius * Math.max(imgW, imgH)) / 10000
  const cursorSize = Math.max(8, Math.ceil(diameter + 4))
  // Windows (và Chrome/Edge) chỉ nhận ảnh con trỏ tới 128 điểm ảnh CSS; cọ lớn hơn thì dùng vòng tròn HTML như trước.
  // Ảnh con trỏ do hệ điều hành vẽ nên **không trễ** theo lúc luồng chính bận dựng ảnh — đây là con trỏ chính từ 2026-12-07.
  const nativeCursor = useMemo(() => ringCursor(cursorSize, diameter, settings.mode === 'erase'), [cursorSize, diameter, settings.mode])
  const showRing = nativeCursor === null

  const clearPreview = () => {
    const cv = previewRef.current
    const ctx = cv?.getContext('2d')
    if (cv && ctx) {
      ctx.save()
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, cv.width, cv.height)
      ctx.restore()
    }
    drawnPts.current = 0
  }

  useEffect(() => () => {
    if (previewFrame.current !== null) window.cancelAnimationFrame(previewFrame.current)
    if (emitTimer.current !== null) window.clearTimeout(emitTimer.current)
  }, [])

  // Nét xong: xoá khung vẽ sau khi `RegionOverlay` đã vẽ lại (nó đứng trước trong cây nên effect chạy trước) — không nháy lớp phủ.
  useEffect(() => {
    if (!stroking) clearPreview()
  }, [stroking])

  /** Trong lúc kéo hiện dấu cọ thường (nhanh); nét cuối (thả chuột) mang `snap` để cắt theo biên vật thể (spec GĐ1d6c3b2 mục 6). */
  const emit = (final = false) => {
    const s = stroke.current
    if (!s) return
    const { settings: st, onStroke: cb } = latest.current
    lastEmit.current = performance.now()
    cb({ mode: st.mode, radius: sizeToRadius(st.size), hardness: st.hardness, ...(final && st.smart ? { snap: st.sensitivity } : {}), pts: s.pts.slice() })
  }

  /** Chỉ phát một preview cho mỗi khung; vùng Regions thì gộp thêm theo thời gian (xem `STROKE_EMIT_MS`). */
  const schedulePreview = () => {
    if (latest.current.maskPreview) {
      const wait = STROKE_EMIT_MS - (performance.now() - lastEmit.current)
      if (wait <= 0) {
        flushPreview()
        emit()
      } else if (emitTimer.current === null) {
        emitTimer.current = window.setTimeout(() => {
          emitTimer.current = null
          emit()
        }, wait)
      }
      return
    }
    if (previewFrame.current !== null) return
    previewFrame.current = window.requestAnimationFrame(() => {
      previewFrame.current = null
      emit()
    })
  }

  const flushPreview = () => {
    if (previewFrame.current !== null) {
      window.cancelAnimationFrame(previewFrame.current)
      previewFrame.current = null
    }
    if (emitTimer.current !== null) {
      window.clearTimeout(emitTimer.current)
      emitTimer.current = null
    }
  }

  const drawPreview = (strokes: Stroke[]) => {
    if (!latest.current.strokePreview) return
    const cv = previewRef.current
    const host = ref.current
    if (!cv || !host) return
    const rect = host.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const ctx = cv.getContext('2d')
    if (!ctx || typeof ctx.clearRect !== 'function') return
    ctx.clearRect(0, 0, w, h)
    for (const s of strokes) {
      if (s.pts.length < 2) continue
      ctx.save()
      ctx.globalAlpha = Math.max(0.15, Math.min(0.55, s.hardness / 100 * 0.55))
      ctx.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over'
      ctx.strokeStyle = '#f5a623'
      ctx.lineWidth = Math.max(1, (s.radius / 10000) * Math.max(w, h) * 2)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo((s.pts[0] / 10000) * w, (s.pts[1] / 10000) * h)
      for (let i = 2; i < s.pts.length; i += 2) ctx.lineTo((s.pts[i] / 10000) * w, (s.pts[i + 1] / 10000) * h)
      ctx.stroke()
      ctx.restore()
    }
  }

  /** Cỡ khung 2D = cỡ hiển thị của lớp vẽ (điểm ảnh CSS) để nét cọ không bị nhoè. */
  const sizeCanvas = () => {
    const cv = previewRef.current
    const host = ref.current
    if (!cv || !host) return null
    const rect = host.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const ctx = cv.getContext('2d')
    return ctx ? { ctx, w, h } : null
  }

  /** Vẽ mặt nạ đang có vào khung 2D: cùng màu và cùng độ đậm với `RegionOverlay`, chỉ khác là ở cỡ hiển thị. */
  const drawBase = () => {
    const got = sizeCanvas()
    if (!got) return
    const { ctx, w, h } = got
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, w, h)
    ctx.restore()
    const p = latest.current.maskPreview
    if (!p?.plane || p.width < 1 || p.height < 1) return
    const off = (baseRef.current ??= document.createElement('canvas'))
    if (off.width !== p.width) off.width = p.width
    if (off.height !== p.height) off.height = p.height
    const octx = off.getContext('2d')
    if (!octx) return
    const [r, g, b] = tintOf(p.tint)
    const px = new Uint8ClampedArray(p.width * p.height * 4)
    for (let i = 0; i < p.width * p.height; i++) {
      px[4 * i] = r
      px[4 * i + 1] = g
      px[4 * i + 2] = b
      px[4 * i + 3] = Math.round(Math.min(1, Math.max(0, p.plane[i])) * OVERLAY_ALPHA * 255)
    }
    octx.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(off, 0, 0, w, h)
    ctx.restore()
  }

  const strokePath = (ctx: CanvasRenderingContext2D, pts: number[], w: number, h: number, r: number) => {
    ctx.lineWidth = Math.max(1, 2 * r)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (pts.length === 2) {
      ctx.beginPath()
      ctx.arc((pts[0] / 10000) * w, (pts[1] / 10000) * h, Math.max(0.5, r), 0, 2 * Math.PI)
      ctx.fill()
      return
    }
    ctx.beginPath()
    ctx.moveTo((pts[0] / 10000) * w, (pts[1] / 10000) * h)
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo((pts[i] / 10000) * w, (pts[i + 1] / 10000) * h)
    ctx.stroke()
  }

  /** Vẽ thêm phần nét từ điểm thứ `from` (kèm một điểm phía trước cho liền) vào lớp phủ 2D. */
  const paintSegment = (from: number) => {
    const s = stroke.current
    const p = latest.current.maskPreview
    if (!s || !p) return
    const got = sizeCanvas()
    if (!got) return
    const { ctx, w, h } = got
    const st = latest.current.settings
    const pts = s.pts.slice(Math.max(0, from - 1) * 2)
    if (pts.length < 2) return
    const r = (sizeToRadius(st.size) / 10000) * Math.max(w, h)
    ctx.save()
    // Xoá phần đã tô dưới nét rồi tô lại (Add) để chỗ đang có mặt nạ không bị đậm gấp đôi; Erase thì xoá hẳn.
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#000'
    strokePath(ctx, pts, w, h, r)
    if (st.mode !== 'erase') {
      ctx.globalCompositeOperation = 'source-over'
      const [cr, cg, cb] = tintOf(p.tint)
      const color = `rgba(${cr},${cg},${cb},${OVERLAY_ALPHA})`
      ctx.fillStyle = color
      ctx.strokeStyle = color
      strokePath(ctx, pts, w, h, r)
    }
    ctx.restore()
    drawnPts.current = s.pts.length / 2
  }

  /** Thêm điểm nếu đủ xa điểm cuối; trả true nếu nét đổi. */
  const addPoint = (pt: [number, number], force = false): boolean => {
    const s = stroke.current
    if (!s) return false
    const { settings: st, imgW: w, imgH: h } = latest.current
    if (s.pts.length / 2 >= MAX_POINTS_PER_STROKE) return false
    const last: [number, number] = [s.pts[s.pts.length - 2], s.pts[s.pts.length - 1]]
    const minDist = Math.max(1, (sizeToRadius(st.size) * Math.max(w, h)) / 10000 / 4)
    const d = ptDistance(last, pt, w, h)
    if (d === 0 || (!force && d < minDist)) return false
    s.pts.push(pt[0], pt[1])
    return true
  }

  const rectOf = () => (ref.current ? ref.current.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 })

  const moveCursor = (pt: [number, number]) => {
    if (!showRing || !cursorRef.current) return
    cursorRef.current.style.left = `${pt[0] / 100}%`
    cursorRef.current.style.top = `${pt[1] / 100}%`
    cursorRef.current.style.display = 'block'
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || space.current) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const pt = pointToPt(e.clientX, e.clientY, rectOf())
    moveCursor(pt)
    stroke.current = { id: e.pointerId, pts: [pt[0], pt[1]] }
    if (latest.current.maskPreview) {
      drawBase()
      drawnPts.current = 0
      paintSegment(0)
    } else {
      drawPreview([{ mode: latest.current.settings.mode, radius: sizeToRadius(latest.current.settings.size), hardness: latest.current.settings.hardness, pts: [pt[0], pt[1]] }])
    }
    emit()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = rectOf()
    if (rect.width > 0) moveCursor([((e.clientX - rect.left) / rect.width) * 10000, ((e.clientY - rect.top) / rect.height) * 10000])
    const s = stroke.current
    if (!s || s.id !== e.pointerId) return
    // gộp các sự kiện con trỏ trung gian của khung hình (nét mượt khi di chuyển nhanh); không hỗ trợ thì dùng sự kiện hiện tại
    const native = e.nativeEvent as PointerEvent
    const events = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const src: Array<{ clientX: number; clientY: number }> = events.length > 0 ? events : [{ clientX: e.clientX, clientY: e.clientY }]
    let changed = false
    for (const ev of src) changed = addPoint(pointToPt(ev.clientX, ev.clientY, rect)) || changed
    if (!changed) return
    if (latest.current.maskPreview) paintSegment(drawnPts.current)
    else drawPreview([{ mode: latest.current.settings.mode, radius: sizeToRadius(latest.current.settings.size), hardness: latest.current.settings.hardness, pts: s.pts.slice() }])
    schedulePreview()
  }

  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stroke.current
    if (!s || s.id !== e.pointerId) return
    flushPreview()
    addPoint(pointToPt(e.clientX, e.clientY, rectOf()), true)
    if (latest.current.maskPreview) paintSegment(drawnPts.current)
    emit(true)
    stroke.current = null
    // khung hổ phách của công cụ Remove xoá ngay (nét đang chờ do `HealOverlay` vẽ); khung vùng Regions giữ tới khi lớp phủ vẽ lại (effect `stroking`)
    if (!latest.current.maskPreview) drawPreview([])
    latest.current.onCommit()
  }

  return (
    <div ref={ref} className={`brush-layer is-${settings.mode}`} data-brush-layer="" style={{ cursor: nativeCursor ?? 'none' }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} onPointerLeave={() => { if (cursorRef.current) cursorRef.current.style.display = 'none' }}>
      <canvas ref={previewRef} className={`brush-preview-mask${maskPreview ? ' is-mask' : ''}`} aria-hidden="true" />
      <div ref={cursorRef} className="brush-cursor" aria-hidden="true" data-brush-cursor="" style={{ display: 'none', width: diameter, height: diameter }} />
    </div>
  )
}

/**
 * Ảnh con trỏ PNG vẽ sẵn (vòng tròn đúng cỡ cọ). Chrome và Edge **không nhận con trỏ SVG** (chỉ hiện `crosshair` dự phòng),
 * nên trước 2026-12-07 vòng tròn là một `div` cập nhật trên luồng chính và trễ theo lúc dựng ảnh. Ảnh PNG do hệ điều hành vẽ.
 * Trả `null` khi không vẽ được (jsdom, trình duyệt lạ) hoặc cọ quá 126 px — lúc đó dùng `div` như trước.
 */
export function ringCursor(size: number, diameter: number, erase: boolean): string | null {
  if (size > 126) return null
  try {
    const cv = document.createElement('canvas')
    cv.width = size
    cv.height = size
    const ctx = cv.getContext('2d')
    if (!ctx || typeof cv.toDataURL !== 'function') return null
    const c = size / 2
    const r = Math.max(2, diameter / 2)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = 'rgba(0,0,0,.7)'
    ctx.beginPath()
    ctx.arc(c, c, r + 0.75, 0, 2 * Math.PI)
    ctx.stroke()
    ctx.strokeStyle = '#fff'
    if (erase) ctx.setLineDash([3, 2])
    ctx.beginPath()
    ctx.arc(c, c, r, 0, 2 * Math.PI)
    ctx.stroke()
    return `url(${cv.toDataURL('image/png')}) ${c} ${c}, none`
  } catch {
    return null
  }
}
