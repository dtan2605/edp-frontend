import type { ReactNode } from 'react'
import { cropPolygon, type Crop, type Geometry } from './geometry'

interface Props {
  /** Thẻ Cắt ảnh đang mở: lớp được xoay theo `rotate90` và `angle`; các thẻ khác: không xoay. */
  active: boolean
  rotate90: number
  angle: number
  /** Kích thước sân khấu (điểm ảnh proxy); ở thẻ Crop đã là kích thước sau `rotate90`. */
  w: number
  h: number
  /** Khung đã áp dụng; cắt phần ngoài khung mà không kéo dãn nội dung. */
  crop?: Crop
  /** Geometry đã commit; dùng để clip đúng đa giác sau rotate90/straighten. */
  geometry?: Geometry
  children: ReactNode
}

/**
 * Lớp chứa canvas WebGPU và ảnh "Trước". LUÔN hiện diện ở cùng vị trí trong cây (không đổi khi đổi thẻ), để canvas không bị gắn lại và
 * không mất ngữ cảnh WebGPU; khi `active`, chỉ đổi style: kích thước theo hướng gốc (k lẻ thì đổi rộng/cao) rồi căn giữa và xoay quanh tâm.
 * `ponytail:` không đo khung bằng ResizeObserver: sân khấu có kích thước đã biết (`w`×`h` theo đơn vị CSS của `.editor-zoom`).
 */
export function RotatedLayer({ active, rotate90, angle, w, h, crop, geometry, children }: Props) {
  const odd = rotate90 % 2 !== 0
  const clip = geometry?.crop
    ? `polygon(${cropPolygon(geometry, w, h).map(([x, y]) => `${(x / w) * 100}% ${(y / h) * 100}%`).join(', ')})`
    : crop
      ? `inset(${crop.cy * 100 - crop.h * 50}% ${(1 - crop.cx) * 100 - crop.w * 50}% ${(1 - crop.cy) * 100 - crop.h * 50}% ${crop.cx * 100 - crop.w * 50}%)`
      : undefined
  const style = {
    ...(active
      ? {
          left: '50%',
          top: '50%',
          width: odd ? h : w,
          height: odd ? w : h,
          transform: `translate(-50%, -50%) rotate(${(rotate90 % 4) * 90 + angle}deg)`,
        }
      : {}),
    ...(clip ? { clipPath: clip } : {}),
  }
  return (
    <div className={`editor-rotated${active ? ' is-rotated' : ''}`} style={style}>
      {children}
    </div>
  )
}
