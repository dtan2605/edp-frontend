import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../../i18n'
import { aspectRatio, cropPolygon, fitCrop, isIdentity, matchRatio, outputSize, rotatedDims, toFrame, toSrc, type AspectState, type Crop, type Geometry } from './geometry'

type Pt = [number, number]
const FULL: Crop = { cx: 0.5, cy: 0.5, w: 1, h: 1 }
/** Tám tay nắm: (hx, hy) với −1 trái/trên, 0 giữa, 1 phải/dưới. */
const HANDLES: Array<[number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
]
const MIN_PX = 1

interface Props {
  g: Geometry
  width: number
  height: number
  /** `edit`: khung kéo được (thẻ Cắt ảnh); `show`: chỉ tối ngoài khung (các thẻ khác), không nhận chuột. */
  mode: 'edit' | 'show'
  /**
   * `frame`: sân khấu đã xoay theo khung (thẻ Crop, GĐ1d22c): khung là hình chữ nhật song song trục trong hệ P, con trỏ đổi bằng phép tỷ lệ.
   * `source`: ảnh đứng yên, khung là đa giác theo ảnh gốc (các thẻ khác, GĐ1d22b).
   */
  view?: 'frame' | 'source'
  aspect?: AspectState
  onCrop?: (g: Geometry, mode: 'drag' | 'set') => void
  onCommit?: (g?: Geometry) => void
}

type Drag = { kind: 'move' } | { kind: 'resize'; hx: number; hy: number }
interface Active {
  drag: Drag
  startP: Pt
  base: Geometry
  /** Khung lúc bắt đầu kéo, trong hệ P (điểm ảnh sau xoay 90°, chưa nghiêng). */
  rect: { cx: number; cy: number; hw: number; hh: number }
  /** Tỷ lệ pixel cần giữ (null: tự do). */
  lock: number | null
}

/** Nhãn nhỏ ở góc sân khấu khi có cắt hoặc nghiêng (các thẻ khác): "Đã cắt 4:5 · 3,0°". */
export function CropChip({ g, width, height }: { g: Geometry; width: number; height: number }) {
  const { t } = useI18n()
  if (isIdentity(g) || width <= 0 || height <= 0) return null
  const [ow, oh] = outputSize(g, width, height)
  const ratio = matchRatio(ow, oh)
  const angle = g.angle.toFixed(1)
  return <p className="crop-chip">{ratio ? t('crop.chip', { ratio, angle }) : t('crop.chipDims', { w: ow, h: oh, angle })}</p>
}

/** Khung cắt trên sân khấu (spec GĐ1d22 mục 4, điều chỉnh mục 7). Mọi thay đổi qua `fitCrop` với xoay và nghiêng thật, nên khung luôn vừa trong ảnh đã xoay. */
export function CropOverlay({ g, width, height, mode, view = 'source', aspect, onCrop, onCommit }: Props) {
  const { t } = useI18n()
  const svg = useRef<SVGSVGElement | null>(null)
  const frame = useRef<HTMLDivElement | null>(null)
  const active = useRef<Active | null>(null)
  const commitTimer = useRef<number | null>(null)
  const lastGeometry = useRef<Geometry>(g)
  lastGeometry.current = g
  useEffect(() => () => {
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
  }, [])
  if (width <= 0 || height <= 0) return null
  if (mode === 'show' && isIdentity(g)) return null

  const frameView = view === 'frame'
  const [wp, hp] = rotatedDims(g.rotate90 % 4, width, height)
  const base: Geometry = { ...g, crop: g.crop ? { ...g.crop } : { ...FULL } }
  const c = base.crop as Crop
  const cx = c.cx * wp
  const cy = c.cy * hp
  const hw = (c.w * wp) / 2
  const hh = (c.h * hp) / 2
  const norm = (p: Pt): Pt => [p[0] / width, p[1] / height]
  // điểm trong hệ P về tọa độ chuẩn hóa của sân khấu (khung: P chính là sân khấu; nguồn: qua phép ngược của mục 2)
  const unit = (p: Pt): Pt => (frameView ? [p[0] / wp, p[1] / hp] : norm(toSrc(g, width, height, p)))
  const shade: Pt[] = frameView
    ? (
        [
          [cx - hw, cy - hh],
          [cx + hw, cy - hh],
          [cx + hw, cy + hh],
          [cx - hw, cy + hh],
        ] as Pt[]
      ).map(unit)
    : cropPolygon(g, width, height).map(norm)
  const d = `M0 0H1V1H0Z M${shade.map((p) => p.join(' ')).join(' L')} Z`
  const grid: Array<[Pt, Pt]> = []
  for (const k of [1, 2]) {
    const x = cx - hw + (k * 2 * hw) / 3
    const y = cy - hh + (k * 2 * hh) / 3
    grid.push([unit([x, cy - hh]), unit([x, cy + hh])])
    grid.push([unit([cx - hw, y]), unit([cx + hw, y])])
  }

  const pointer = (e: PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect()
    const u = (e.clientX - r.left) / r.width
    const v = (e.clientY - r.top) / r.height
    return frameView ? [u * wp, v * hp] : toFrame(g, width, height, [u * width, v * height])
  }
  /** Gửi khung mới: trung tâm và cỡ trong hệ P, rồi `fitCrop` (luôn với xoay và nghiêng thật). */
  const emit = (a: Active, nx: number, ny: number, nw: number, nh: number, mode: 'drag' | 'set') => {
    const next = fitCrop({ ...a.base, crop: { cx: nx / wp, cy: ny / hp, w: nw / wp, h: nh / hp } }, width, height)
    lastGeometry.current = next
    onCrop?.(next, mode)
  }

  /** Crop chỉ commit sau khi người dùng dừng kéo 2 giây; kéo tiếp sẽ đặt lại bộ hẹn giờ. */
  const scheduleCommit = () => {
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null
      onCommit?.(lastGeometry.current)
    }, 2000)
  }

  const start = (e: PointerEvent, drag: Drag) => {
    if (!onCrop) return
    e.stopPropagation()
    frame.current?.focus()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const lock = drag.kind === 'resize' && drag.hx !== 0 && drag.hy !== 0
      ? aspectRatio(aspect ?? { id: 'free', swapped: false }, g, width, height) ?? (2 * hw) / (2 * hh)
      : null
    active.current = { drag, startP: pointer(e), base, rect: { cx, cy, hw, hh }, lock }
  }
  const move = (e: PointerEvent) => {
    const a = active.current
    if (!a) return
    const p = pointer(e)
    if (a.drag.kind === 'move') {
      const dx = p[0] - a.startP[0]
      const dy = p[1] - a.startP[1]
      emit(a, a.rect.cx + dx, a.rect.cy + dy, 2 * a.rect.hw, 2 * a.rect.hh, 'drag')
      return
    }
    const { hx, hy } = a.drag
    let L = a.rect.cx - a.rect.hw
    let R = a.rect.cx + a.rect.hw
    let T = a.rect.cy - a.rect.hh
    let B = a.rect.cy + a.rect.hh
    if (hx === -1) L = Math.min(p[0], R - MIN_PX)
    if (hx === 1) R = Math.max(p[0], L + MIN_PX)
    if (hy === -1) T = Math.min(p[1], B - MIN_PX)
    if (hy === 1) B = Math.max(p[1], T + MIN_PX)
    let nw = R - L
    let nh = B - T
    const lock = a.lock
    if (lock !== null) {
      if (hx !== 0 && hy !== 0) {
        // góc: chọn kích thước lớn hơn (theo chiều rộng hoặc chiều cao) rồi neo cạnh đối diện
        const fromW = [nw, nw / lock]
        const fromH = [nh * lock, nh]
        const pick = fromW[0] * fromW[1] >= fromH[0] * fromH[1] ? fromW : fromH
        nw = pick[0]
        nh = pick[1]
        if (hx === -1) L = R - nw
        else R = L + nw
        if (hy === -1) T = B - nh
        else B = T + nh
      } else if (hx !== 0) {
        nh = nw / lock
        const my = (T + B) / 2
        T = my - nh / 2
        B = my + nh / 2
      } else {
        nw = nh * lock
        const mx = (L + R) / 2
        L = mx - nw / 2
        R = mx + nw / 2
      }
    }
    if (nw < MIN_PX || nh < MIN_PX) return
    emit(a, (L + R) / 2, (T + B) / 2, nw, nh, 'drag')
  }
  const end = (e: PointerEvent) => {
    if (!active.current) return
    active.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    scheduleCommit()
  }

  // bàn phím (khung có tiêu điểm): mũi tên dời 1 điểm ảnh (Shift 10), `[` `]` nghiêng 0,1°, Esc hủy cử chỉ đang kéo
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onCrop) return
    const step = e.shiftKey ? 10 : 1
    const moves: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (e.key === 'Escape' && active.current) {
      onCrop(active.current.base, 'drag')
      active.current = null
      onCommit?.()
    } else if (moves[e.key]) {
      const [dx, dy] = moves[e.key]
      emit({ drag: { kind: 'move' }, startP: [0, 0], base, rect: { cx, cy, hw, hh }, lock: null }, cx + dx, cy + dy, 2 * hw, 2 * hh, 'set')
    } else if (e.key === '[' || e.key === ']') {
      const angle = Math.min(45, Math.max(-45, Math.round((base.angle + (e.key === ']' ? 0.1 : -0.1)) * 10) / 10))
      onCrop(fitCrop({ ...base, angle }, width, height), 'set')
    } else return
    e.preventDefault()
  }

  const shadeSvg = (
    <svg ref={svg} className="crop-shade" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className="crop-shade-fill" d={d} />
      <polygon className="crop-shade-line" points={shade.map((p) => p.join(',')).join(' ')} />
      {mode === 'edit' ? (
        <g className="crop-grid">
          {grid.map(([a, b], i) => (
            <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
          ))}
        </g>
      ) : null}
    </svg>
  )

  if (mode === 'show') {
    return <div className="crop-overlay crop-overlay-show" aria-hidden="true">{shadeSvg}</div>
  }

  return (
    <div ref={frame} className="crop-overlay" role="group" aria-label={t('crop.frame')} tabIndex={0} onKeyDown={onKey}>
      {shadeSvg}
      <svg className="crop-body-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <polygon
          className="crop-body"
          points={shade.map((p) => p.join(',')).join(' ')}
          onPointerDown={(e) => start(e, { kind: 'move' })}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        />
      </svg>
      {HANDLES.map(([hx, hy]) => {
        // hx = 0 hoặc hy = 0 cho tay nắm giữa cạnh (trung điểm), vì nhân với 0
        const [x, y] = unit([cx + hx * hw, cy + hy * hh])
        return (
          <div
            key={`${hx},${hy}`}
            className="crop-handle"
            aria-hidden="true"
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            onPointerDown={(e) => start(e, { kind: 'resize', hx, hy })}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        )
      })}
    </div>
  )
}
