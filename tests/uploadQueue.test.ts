import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/http'
import type { ImageItem, UploadOutcome } from '../src/api/images'
import { UploadQueue } from '../src/state/uploadQueue'

const img = (id: string): ImageItem => ({ id, status: 'queued', filename: id, make: null, model: null, width: null, height: null, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null })
const file = (name: string, size = 10) => new File([new Uint8Array(Math.min(size, 10))], name, { type: 'application/octet-stream' })
const big = (name: string, size: number) => Object.defineProperty(file(name), 'size', { value: size })

interface Deferred {
  name: string
  resolve: (o: UploadOutcome) => void
  reject: (e: unknown) => void
  progress: (f: number) => void
}

function harness(concurrency = 3) {
  const started: Deferred[] = []
  const images: ImageItem[] = []
  const q = new UploadQueue(
    (f, onProgress) =>
      new Promise<UploadOutcome>((resolve, reject) => {
        started.push({ name: f.name, resolve, reject, progress: onProgress })
      }),
    (i) => images.push(i),
    concurrency,
  )
  const tick = () => new Promise((r) => setTimeout(r, 0))
  return { q, started, images, tick }
}

describe('hàng đợi tải lên', () => {
  it('tối đa 3 tệp cùng lúc, tệp còn lại chờ', async () => {
    const h = harness()
    h.q.add([1, 2, 3, 4, 5].map((n) => file(`f${n}`)))
    expect(h.started.map((s) => s.name)).toEqual(['f1', 'f2', 'f3'])
    expect(h.q.getSnapshot().map((e) => e.state)).toEqual(['uploading', 'uploading', 'uploading', 'waiting', 'waiting'])
    h.started[0].resolve({ image: img('a') })
    await h.tick()
    expect(h.started.map((s) => s.name)).toEqual(['f1', 'f2', 'f3', 'f4'])
  })

  it('lỗi của một tệp không dừng các tệp khác (AC-FR-005-02) và mã lỗi ở đúng dòng', async () => {
    const h = harness()
    h.q.add([file('ok1'), file('bad'), file('ok2')])
    h.started[1].resolve({ error: { code: 'UPLOAD_NOT_RAW' } })
    h.started[0].resolve({ image: img('i1') })
    h.started[2].resolve({ image: img('i2') })
    await h.tick()
    const s = h.q.getSnapshot()
    expect(s.map((e) => e.state)).toEqual(['done', 'error', 'done'])
    expect(s[1].errorCode).toBe('UPLOAD_NOT_RAW')
    expect(h.images.map((i) => i.id)).toEqual(['i1', 'i2'])
  })

  it('lỗi toàn yêu cầu và lỗi mạng thành lỗi của dòng đó', async () => {
    const h = harness()
    h.q.add([file('a'), file('b')])
    h.started[0].reject(new ApiError('QUOTA_EXCEEDED', 422))
    h.started[1].reject(new TypeError('network'))
    await h.tick()
    expect(h.q.getSnapshot().map((e) => e.errorCode)).toEqual(['QUOTA_EXCEEDED', 'NETWORK'])
  })

  it('tệp quá 200 MiB bị chặn ngay, không gửi đi', () => {
    const h = harness()
    h.q.add([big('huge', 200 * 1024 * 1024 + 1), file('small')])
    expect(h.started.map((s) => s.name)).toEqual(['small'])
    expect(h.q.getSnapshot()[0]).toMatchObject({ state: 'error', errorCode: 'UPLOAD_TOO_LARGE' })
  })

  it('tiến độ cập nhật và dọn các mục đã xong', async () => {
    const h = harness()
    h.q.add([file('a'), file('b')])
    h.started[0].progress(0.4)
    expect(h.q.getSnapshot()[0].progress).toBe(0.4)
    h.started[0].resolve({ image: img('x') })
    await h.tick()
    h.q.clearFinished()
    expect(h.q.getSnapshot().map((e) => e.name)).toEqual(['b'])
  })

  it('người nghe được báo mỗi lần đổi', () => {
    const h = harness()
    let n = 0
    const off = h.q.subscribe(() => n++)
    h.q.add([file('a')])
    expect(n).toBeGreaterThan(0)
    const before = n
    off()
    h.q.clearFinished()
    expect(n).toBe(before)
  })
})
