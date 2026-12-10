import type { ImageItem } from './images'
import { api } from './http'

/** Trạng thái lô như máy chủ trả ở `GET /v1/library` và `GET /v1/batches` (GĐ1d24). */
export type LibraryBatchStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'failed'

/** Thông tin lô của thẻ gộp (spec GĐ1d24 mục 2.4): `total/done/failed` máy chủ đếm lại từ `batch_item`. */
export interface LibraryBatch {
  id: string
  total: number
  done: number
  failed: number
  status: LibraryBatchStatus
  created_at: string
}

/** Một thẻ trong Thư viện hai tab: ảnh lẻ hoặc lô (ảnh đại diện ở `image`). */
export interface LibraryItem {
  kind: 'image' | 'batch'
  image: ImageItem
  /** Tất cả ảnh thành viên (mục ảnh lẻ chỉ có chính nó); dùng cho hộp chọn và xuất cả lô. */
  image_ids: string[]
  batch: LibraryBatch | null
}

/** Một nhóm (Đang chỉnh hoặc Chưa chỉnh) đã phân trang. */
export interface LibraryGroup {
  total_images: number
  total_items: number
  items: LibraryItem[]
  next_cursor: string | null
}

export interface LibraryResponse {
  edited: LibraryGroup
  fresh: LibraryGroup
}

/**
 * `GET /v1/library` (GĐ1d24): mục danh sách đã gộp lô, hai nhóm và con trỏ riêng.
 * `limit` áp cho **mỗi** nhóm; mỗi lần chỉ nên truyền con trỏ của nhóm đang tải thêm.
 */
export function getLibrary(opts: { limit?: number; editedCursor?: string | null; freshCursor?: string | null } = {}) {
  const q = new URLSearchParams()
  if (opts.limit) q.set('limit', String(opts.limit))
  if (opts.editedCursor) q.set('edited_cursor', opts.editedCursor)
  if (opts.freshCursor) q.set('fresh_cursor', opts.freshCursor)
  const s = q.toString()
  return api<LibraryResponse>('GET', `/v1/library${s ? `?${s}` : ''}`)
}
