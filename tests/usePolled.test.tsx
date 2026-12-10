import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/http'
import { JOB_POLL_MS, usePolled } from '../src/state/usePolled'

type Job = { n: number; done: boolean }

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
})

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

describe('usePolled', () => {
  it('key null thì không hỏi gì', async () => {
    const fetcher = vi.fn(async () => ({ n: 0, done: false }))
    renderHook(() => usePolled<Job>(null, fetcher, (j) => j.done))
    await advance(JOB_POLL_MS * 3)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('hỏi ngay, rồi mỗi nhịp, và dừng khi xong', async () => {
    let n = 0
    const fetcher = vi.fn(async () => ({ n: ++n, done: n >= 3 }))
    const { result } = renderHook(() => usePolled<Job>('j1', fetcher, (j) => j.done))
    await advance(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith('j1')
    await advance(JOB_POLL_MS)
    await advance(JOB_POLL_MS)
    expect(result.current.data).toEqual({ n: 3, done: true })
    const calls = fetcher.mock.calls.length
    await advance(JOB_POLL_MS * 5)
    expect(fetcher.mock.calls.length).toBe(calls)
    expect(result.current.error).toBeNull()
  })

  it('mất kết nối thì lặng lẽ thử lại; lỗi khác (kể cả hết phiên) thì dừng và trả lỗi', async () => {
    let mode: 'net' | 'ok' | 'bad' = 'net'
    const fetcher = vi.fn(async () => {
      if (mode === 'net') throw new ApiError('NETWORK', 0)
      if (mode === 'bad') throw new ApiError('AUTH_REQUIRED', 401)
      return { n: 1, done: false }
    })
    const { result } = renderHook(() => usePolled<Job>('j1', fetcher, (j) => j.done))
    await advance(1)
    expect(result.current.error).toBeNull()
    mode = 'ok'
    await advance(JOB_POLL_MS)
    expect(result.current.data).toEqual({ n: 1, done: false })
    mode = 'bad'
    await advance(JOB_POLL_MS)
    expect(result.current.error?.code).toBe('AUTH_REQUIRED')
    const calls = fetcher.mock.calls.length
    await advance(JOB_POLL_MS * 3)
    expect(fetcher.mock.calls.length).toBe(calls)
  })

  it('không hỏi khi thẻ trình duyệt bị ẩn', async () => {
    const fetcher = vi.fn(async () => ({ n: 1, done: false }))
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    renderHook(() => usePolled<Job>('j1', fetcher, (j) => j.done))
    await advance(JOB_POLL_MS * 3)
    expect(fetcher).not.toHaveBeenCalled()
    vis.mockReturnValue('visible')
    await advance(JOB_POLL_MS)
    expect(fetcher).toHaveBeenCalled()
    vis.mockRestore()
  })

  it('đổi key thì bắt đầu lại và xóa dữ liệu cũ; gỡ hook thì dừng hẳn', async () => {
    const fetcher = vi.fn(async (k: string) => ({ n: k === 'a' ? 1 : 2, done: false }))
    const { result, rerender, unmount } = renderHook(({ k }) => usePolled<Job>(k, fetcher, (j) => j.done), { initialProps: { k: 'a' as string | null } })
    await advance(1)
    expect(result.current.data?.n).toBe(1)
    rerender({ k: 'b' })
    expect(result.current.data).toBeNull()
    await advance(1)
    expect(result.current.data?.n).toBe(2)
    unmount()
    const calls = fetcher.mock.calls.length
    await advance(JOB_POLL_MS * 3)
    expect(fetcher.mock.calls.length).toBe(calls)
  })
})
