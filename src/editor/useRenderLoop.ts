import { useEffect, useRef, type RefObject } from 'react'
import type { EditorEngine } from './engine'
import type { DetailPart, Recipe } from './recipeEdit'

/**
 * Bản Recipe dùng khi đang kéo thanh: bỏ phần `detail` (khử nhiễu, clarity, sharpen) cho khung xem tạm nhanh (S-10: khoảng 16 ms thay vì 57 ms ở 900 px, gần 60 hình/giây).
 * Nếu thanh đang kéo thuộc Chi tiết (`keep`) thì giữ đúng phần đó của `detail` (spec GĐ1d6c2a mục 4.4), nếu không thì không thấy hiệu ứng khi kéo.
 * Thả hoặc dừng `IDLE_FULL_MS` thì render lại đầy đủ như cũ nên ảnh cuối không đổi. Không phải Recipe đã lưu: chỉ là bản dùng để vẽ.
 */
export function withoutDetail(json: string, keep: DetailPart | null = null): string {
  if (!json.includes('"detail"')) return json
  try {
    const r = JSON.parse(json) as Record<string, unknown>
    if (r && typeof r === 'object' && 'detail' in r) {
      const d = r.detail
      if (keep && d && typeof d === 'object' && keep in (d as Record<string, unknown>)) r.detail = { [keep]: (d as Record<string, unknown>)[keep] }
      else delete r.detail
      return JSON.stringify(r)
    }
  } catch {
    // Recipe không phải JSON hợp lệ: để động cơ báo lỗi như thường
  }
  return json
}

/** Một lần render quá chừng này mili giây thì coi là treo và báo (bình thường mất vài chục đến vài trăm mili giây, S-10). */
export const STALL_MS = 8000

/** Sau chừng này mili giây không có thay đổi mới thì render lại đầy đủ ở độ phân giải đầy đủ (spec GĐ1d6c1 mục 4.1: "thả hoặc 150 ms"). */
export const IDLE_FULL_MS = 150

interface Options {
  engine: EditorEngine | null
  canvas: RefObject<HTMLCanvasElement | null>
  recipe: Recipe
  /** Đang kéo (cử chỉ chưa kết thúc): render bản thu nửa. */
  dragging: boolean
  /** Thanh đang kéo thuộc phần nào của `detail` (null: không phải Chi tiết); khung tạm chỉ giữ phần này. */
  keepDetail?: DetailPart | null
  /** Cạnh dài của ảnh gốc (từ `ImageItem`), để tính `scale` của sharpen. */
  fullLongEdge: number
  /** Tăng mỗi khi mặt nạ mới được nạp vào động cơ: render lại để các lớp vùng dùng mặt nạ mới (spec GĐ1d6c3a mục 4). */
  maskEpoch?: number
  /** Tăng mỗi khi ảnh proxy đổi (xóa vật thể, spec GĐ1d15 mục 5): render lại ảnh mới. */
  imageEpoch?: number
  /** Báo mỗi lần vẽ xong (để test và đo): `half` là bản thu nửa hay đầy đủ. */
  onDrawn?: (info: { half: boolean; width: number; height: number }) => void
  onError?: (e: unknown) => void
  /** Một lần render chạy quá `STALL_MS` mà chưa xong (có thể GPU hoặc trình duyệt bị treo): để giao diện báo thay vì im lặng. */
  onStall?: () => void
}

/**
 * Vòng render của Editor (spec GĐ1d6c1 mục 4.1): mỗi lần chỉ một lần render chạy; thay đổi mới đến trong lúc render thì **chỉ lần mới nhất** được render tiếp
 * và bản đầy đủ đã cũ bị bỏ (không vẽ ảnh lỗi thời); bản tạm khi kéo vẫn được vẽ để chuyển động liên tục. Đang kéo: bản thu nửa không có `detail` ngay; thả hoặc sau `IDLE_FULL_MS` không đổi: bản đầy đủ.
 */
export function useRenderLoop({ engine, canvas, recipe, dragging, keepDetail = null, fullLongEdge, maskEpoch = 0, imageEpoch = 0, onDrawn, onError, onStall }: Options) {
  const pending = useRef<{ json: string; half: boolean; fast: boolean } | null>(null)
  const busy = useRef(false)
  const alive = useRef(true)
  const firstDone = useRef(false)
  const cb = useRef({ onDrawn, onError, onStall })
  cb.current = { onDrawn, onError, onStall }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const run = useRef(async () => {})
  run.current = async () => {
    if (busy.current || !engine) return
    busy.current = true
    try {
      while (pending.current && alive.current) {
        const job = pending.current
        pending.current = null
        let px: Uint8Array
        // giám sát: nếu lần render này không xong sau STALL_MS thì báo một lần (không hủy được lần render đang chạy trong WASM)
        const watchdog = window.setTimeout(() => {
          console.warn(`[editor] lần render chạy quá ${STALL_MS / 1000} giây mà chưa xong (half=${job.half})`)
          cb.current.onStall?.()
        }, STALL_MS)
        // mốc đo (User Timing): tách thời gian động cơ (dựng mặt nạ + GPU + đọc ảnh về) khỏi thời gian chép lên canvas.
        // Xem bằng DevTools Performance hoặc `performance.getEntriesByType('measure')`; e2e `d6c3b` đọc để chẩn đoán độ mượt.
        performance.mark('edp-render-start')
        try {
          px = await engine.render(job.json, job.half, fullLongEdge)
          performance.measure('edp-render', 'edp-render-start')
        } catch (e) {
          cb.current.onError?.(e)
          continue
        } finally {
          window.clearTimeout(watchdog)
        }
        if (!alive.current) continue
        // Bản đầy đủ đã cũ (có yêu cầu mới hơn) thì bỏ để ảnh không nháy về bản lỗi thời. Bản tạm khi kéo thì **luôn vẽ** dù đã có yêu cầu mới hơn: kéo liên tục thì sự kiện đến
        // nhanh hơn thời gian render, nếu bỏ hết kết quả cũ thì ảnh chỉ đổi khi người dùng ngừng tay (cảm giác giật, nhận xét của chủ dự án 2026-11-16).
        // Bỏ bản full đã lỗi thời, nhưng luôn cho bản preview half lên canvas:
        // canvas cần ít nhất một frame tạm để không bị trống/mất mask khi đang
        // kéo. Preview half nhẹ hơn và là đường phản hồi realtime.
        if (pending.current && !job.fast) continue
        const sizes = engine.imageSizes()
        const [w, h] = job.half ? [sizes[2], sizes[3]] : [sizes[0], sizes[1]]
        const cv = canvas.current
        const ctx = cv?.getContext('2d')
        if (cv && ctx && w && h) {
          // đặt lại kích thước xóa và cấp lại bộ nhớ canvas: chỉ làm khi kích thước đổi (kéo liên tục ở cùng cỡ thì không)
          if (cv.width !== w) cv.width = w
          if (cv.height !== h) cv.height = h
          performance.mark('edp-draw-start')
          ctx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
          performance.measure('edp-draw', 'edp-draw-start')
          firstDone.current = true
          cb.current.onDrawn?.({ half: job.fast, width: w, height: h })
        }
      }
    } finally {
      busy.current = false
    }
  }

  const json = JSON.stringify(recipe)
  useEffect(() => {
    if (!engine) return
    if (dragging) {
      pending.current = { json: withoutDetail(json, keepDetail), half: true, fast: true }
      void run.current()
      return
    }
    // không kéo: render đầy đủ sau khoảng nghỉ ngắn (ngay lần đầu và sau khi thả)
    const t = window.setTimeout(
      () => {
        pending.current = { json, half: false, fast: false }
        void run.current()
      },
      firstDone.current ? IDLE_FULL_MS : 0,
    )
    return () => window.clearTimeout(t)
  }, [engine, json, dragging, keepDetail, maskEpoch, imageEpoch])
}
