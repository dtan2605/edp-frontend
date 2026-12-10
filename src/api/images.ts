import { api, apiUrl, ApiError, errorFrom } from './http'

export type ImageStatus = 'queued' | 'processing' | 'ready' | 'failed'

export interface ImageItem {
  id: string
  status: ImageStatus
  filename: string
  make: string | null
  model: string | null
  width: number | null
  height: number | null
  size_bytes: number
  created_at: string
  revision: number
  theme: { id: string; version: number } | null
  /** Thời điểm chỉnh gần nhất (máy chủ trả trong `GET /v1/images`); tùy chọn để fixture cũ vẫn hợp kiểu. */
  edited_at?: string | null
  /** Cách chỉnh gần nhất: `auto`, `manual`, `batch:<id>`, `restore:<n>`. */
  edit_label?: string | null
  /** Lô mới nhất chứa ảnh (`GET /v1/images/{id}`; GĐ1d24 mục 2.5). Danh sách và Thư viện không trả. */
  batch?: { id: string; total: number; status: string } | null
  error?: { code: string | null; message: string | null }
  job_id?: string
}

export interface ImagePage {
  items: ImageItem[]
  next_cursor: string | null
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024

export const listImages = (limit: number, cursor?: string | null) =>
  api<ImagePage>('GET', `/v1/images?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
export const getImage = (id: string) => api<ImageItem>('GET', `/v1/images/${encodeURIComponent(id)}`)
export const deleteImage = (id: string) => api<void>('DELETE', `/v1/images/${encodeURIComponent(id)}`)
export const retryImage = (id: string) => api<ImageItem>('POST', `/v1/images/${encodeURIComponent(id)}/retry`)
export const thumbnailUrl = (id: string) => apiUrl(`/v1/images/${encodeURIComponent(id)}/thumbnail`)

export type UploadOutcome = { image: ImageItem } | { error: { code: string } }

/**
 * Tải một tệp bằng XMLHttpRequest để có tiến độ byte (`fetch` chưa cho). Một yêu cầu cho mỗi tệp; máy chủ luôn trả 202 kèm kết quả từng tệp.
 * Lỗi toàn yêu cầu (401, 403, 400, 422) và lỗi mạng ném `ApiError`.
 */
export function uploadFile(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<UploadOutcome> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', apiUrl('/v1/images'))
    xhr.withCredentials = true
    xhr.setRequestHeader('X-EDP-Request', '1')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total))
    }
    xhr.onerror = () => reject(new ApiError('NETWORK', 0))
    xhr.onabort = () => reject(new ApiError('UPLOAD_ABORTED', 0))
    xhr.onload = () => {
      let data: unknown = null
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        data = null
      }
      if (xhr.status !== 202) return reject(errorFrom(xhr.status, data))
      const first = (data as { items?: Array<{ image?: ImageItem; error?: { code?: string } }> } | null)?.items?.[0]
      if (first?.image) return resolve({ image: first.image })
      resolve({ error: { code: first?.error?.code ?? 'UPLOAD_MALFORMED' } })
    }
    signal?.addEventListener('abort', () => xhr.abort())
    const form = new FormData()
    form.append('file', file, file.name)
    xhr.send(form)
  })
}
