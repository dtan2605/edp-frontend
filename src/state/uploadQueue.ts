import { ApiError } from '../api/http'
import { MAX_UPLOAD_BYTES, type ImageItem, type UploadOutcome } from '../api/images'

export type UploadState = 'waiting' | 'uploading' | 'done' | 'error'

export interface UploadEntry {
  id: number
  name: string
  size: number
  state: UploadState
  /** 0 đến 1 */
  progress: number
  errorCode?: string
  imageId?: string
}

export type Uploader = (file: File, onProgress: (fraction: number) => void) => Promise<UploadOutcome>

/** Hàng đợi tải lên: tối đa `concurrency` tệp cùng lúc; lỗi một tệp không dừng các tệp khác (AC-FR-005-02). Có thể dùng với `useSyncExternalStore`. */
export class UploadQueue {
  private entries: UploadEntry[] = []
  private files = new Map<number, File>()
  private listeners = new Set<() => void>()
  private nextId = 1
  private running = 0

  constructor(
    private readonly uploader: Uploader,
    private readonly onImage: (image: ImageItem) => void,
    private readonly concurrency = 3,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  getSnapshot = (): UploadEntry[] => this.entries

  private set(next: UploadEntry[]) {
    this.entries = next
    this.listeners.forEach((f) => f())
  }

  private patch(id: number, p: Partial<UploadEntry>) {
    this.set(this.entries.map((e) => (e.id === id ? { ...e, ...p } : e)))
  }

  add(files: File[]) {
    const added: UploadEntry[] = files.map((f) => {
      const id = this.nextId++
      // chặn ngay ở trình duyệt tệp quá giới hạn (máy chủ vẫn là nguồn kiểm chính)
      if (f.size > MAX_UPLOAD_BYTES) return { id, name: f.name, size: f.size, state: 'error', progress: 0, errorCode: 'UPLOAD_TOO_LARGE' }
      this.files.set(id, f)
      return { id, name: f.name, size: f.size, state: 'waiting', progress: 0 }
    })
    this.set([...this.entries, ...added])
    this.pump()
  }

  /** Bỏ các mục đã xong hoặc lỗi khỏi danh sách. */
  clearFinished() {
    this.set(this.entries.filter((e) => e.state === 'waiting' || e.state === 'uploading'))
  }

  private pump() {
    while (this.running < this.concurrency) {
      const next = this.entries.find((e) => e.state === 'waiting')
      if (!next) return
      this.running++
      this.patch(next.id, { state: 'uploading' })
      const file = this.files.get(next.id) as File
      this.uploader(file, (p) => this.patch(next.id, { progress: p }))
        .then((out) => {
          if ('image' in out) {
            this.patch(next.id, { state: 'done', progress: 1, imageId: out.image.id })
            this.onImage(out.image)
          } else {
            this.patch(next.id, { state: 'error', errorCode: out.error.code })
          }
        })
        .catch((e: unknown) => this.patch(next.id, { state: 'error', errorCode: e instanceof ApiError ? e.code : 'NETWORK' }))
        .finally(() => {
          this.files.delete(next.id)
          this.running--
          this.pump()
        })
    }
  }
}
