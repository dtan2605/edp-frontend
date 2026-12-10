import { useEffect, useRef } from 'react'

/** Màu lớp phủ từng vùng (RGB) và độ đậm tối đa: đề xuất của trợ lý, chủ dự án duyệt bằng mắt (spec GĐ1d6c3a mục 3, GĐ1d6c3b mục 6). Vùng tự vẽ dùng màu hổ phách. */
export type OverlayTint = 'skin' | 'background' | 'subject' | 'clothes' | 'area'
const TINT: Record<OverlayTint, [number, number, number]> = {
  skin: [233, 61, 130],
  background: [0, 145, 255],
  subject: [48, 164, 108],
  clothes: [150, 90, 230],
  area: [245, 166, 35],
}
export const OVERLAY_ALPHA = 0.45
/** Màu RGB của một vùng, để khung vẽ tay dùng cùng màu với lớp phủ (GĐ1d6c3b, 2026-12-07). */
export const tintOf = (t: OverlayTint): [number, number, number] => TINT[t]

interface Props {
  /** Mặt phẳng mặt nạ (`width × height`, hàng trước, giá trị [0, 1]) đã tính `invert` nếu có. */
  plane: Float32Array
  width: number
  height: number
  tint: OverlayTint
  /** Đang kéo thanh: mờ đi để thấy màu thật. */
  dim: boolean
}

/**
 * Lớp phủ vùng (spec GĐ1d6c3a): mặt nạ tô một màu mờ, đặt trong khung phóng thu cùng ảnh và được trình duyệt kéo giãn về đúng khung ảnh
 * (engine cũng kéo giãn mặt nạ lên cả ảnh). Chỉ là hình vẽ phụ: không vào canvas WebGPU, Recipe, ảnh xuất hay phép đo, và không nhận chuột.
 * Mặt nạ AI thô là 256×256; mặt nạ cuối của lớp có chỉnh sửa (GĐ1d6c3b) ở lưới 1024.
 */
export function RegionOverlay({ plane, width, height, tint, dim }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const cv = ref.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    if (cv.width !== width) cv.width = width
    if (cv.height !== height) cv.height = height
    const [r, g, b] = TINT[tint]
    const px = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      px[4 * i] = r
      px[4 * i + 1] = g
      px[4 * i + 2] = b
      px[4 * i + 3] = Math.round(Math.min(1, Math.max(0, plane[i])) * OVERLAY_ALPHA * 255)
    }
    ctx.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
  }, [plane, width, height, tint])
  return <canvas ref={ref} className={`region-overlay${dim ? ' is-dim' : ''}`} data-region={tint} aria-hidden="true" />
}
