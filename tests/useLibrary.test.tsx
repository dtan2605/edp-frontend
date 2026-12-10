import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/http'
import type { ImageItem, ImagePage } from '../src/api/images'
import { POLL_MS, useLibrary, type LibraryApi } from '../src/state/useLibrary'

const img = (id: string, status: ImageItem['status'] = 'ready'): ImageItem => ({ id, status, filename: `${id}.raw`, make: null, model: null, width: 10, height: 8, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null })

function fakeApi(over: Partial<LibraryApi> = {}): LibraryApi {
  return {
    list: vi.fn(async (): Promise<ImagePage> => ({ items: [img('a'), img('b')], next_cursor: null })),
    get: vi.fn(async (id: string) => img(id)),
    remove: vi.fn(async () => undefined),
    retry: vi.fn(async (id: string) => img(id, 'queued')),
    ...over,
  }
}

/** `api` phải là cùng một đối tượng giữa các lần render (như `realApi` thật): tạo mới mỗi lần render sẽ làm hook nạp lại vô hạn. */
const renderLib = (api: LibraryApi) => renderHook(() => useLibrary(api))

afterEach(() => {
  vi.useRealTimers()
})

describe('useLibrary', () => {
  it('nạp trang đầu', async () => {
    const api = fakeApi()
    const { result } = renderHook(() => useLibrary(api))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.items.map((i) => i.id)).toEqual(['a', 'b'])
    expect(result.current.hasMore).toBe(false)
  })

  it('"Load more" ghép trang kế theo con trỏ và bỏ trùng', async () => {
    const list = vi.fn(async (_limit: number, cursor?: string | null): Promise<ImagePage> =>
      cursor ? { items: [img('b'), img('c')], next_cursor: null } : { items: [img('a'), img('b')], next_cursor: 'cur1' },
    )
    const { result } = renderLib(fakeApi({ list }))
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    await act(async () => result.current.loadMore())
    expect(list).toHaveBeenLastCalledWith(50, 'cur1')
    expect(result.current.items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(result.current.hasMore).toBe(false)
  })

  it('lỗi nạp trang đầu thành trạng thái lỗi và nạp lại được', async () => {
    let fail = true
    const list = vi.fn(async (): Promise<ImagePage> => {
      if (fail) throw new ApiError('NETWORK', 0)
      return { items: [img('a')], next_cursor: null }
    })
    const { result } = renderLib(fakeApi({ list }))
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.loadError?.code).toBe('NETWORK')
    fail = false
    await act(async () => result.current.load())
    expect(result.current.status).toBe('ready')
  })

  it('chọn, chọn tất cả, bỏ chọn', async () => {
    const { result } = renderLib(fakeApi())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.toggle('a'))
    expect([...result.current.selected]).toEqual(['a'])
    act(() => result.current.selectAll())
    expect(result.current.selected.size).toBe(2)
    act(() => result.current.clearSelection())
    expect(result.current.selected.size).toBe(0)
  })

  it('xóa nhiều ảnh: ảnh lỗi ở lại và vẫn được chọn, ảnh đã không còn tính là xong', async () => {
    const remove = vi.fn(async (id: string) => {
      if (id === 'b') throw new ApiError('INTERNAL', 500)
      if (id === 'c') throw new ApiError('NOT_FOUND', 404)
    })
    const list = vi.fn(async (): Promise<ImagePage> => ({ items: [img('a'), img('b'), img('c')], next_cursor: null }))
    const { result } = renderLib(fakeApi({ list, remove }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    let r = { ok: 0, failed: [] as string[] }
    await act(async () => {
      r = await result.current.remove(['a', 'b', 'c'])
    })
    expect(r.ok).toBe(2)
    expect(r.failed).toEqual(['b'])
    expect(result.current.items.map((i) => i.id)).toEqual(['b'])
    expect([...result.current.selected]).toEqual(['b'])
  })

  it('thử lại cập nhật ảnh về queued', async () => {
    const list = vi.fn(async (): Promise<ImagePage> => ({ items: [{ ...img('a', 'failed'), error: { code: 'RAW_UNSUPPORTED', message: 'x' } }], next_cursor: null }))
    const { result } = renderLib(fakeApi({ list }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => result.current.retry('a'))
    expect(result.current.items[0].status).toBe('queued')
  })

  it('ảnh mới tải lên đặt lên đầu, không trùng', async () => {
    const { result } = renderLib(fakeApi())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.addImage(img('n', 'queued')))
    expect(result.current.items.map((i) => i.id)).toEqual(['n', 'a', 'b'])
    act(() => result.current.addImage({ ...img('n', 'processing') }))
    expect(result.current.items.map((i) => i.id)).toEqual(['n', 'a', 'b'])
    expect(result.current.items[0].status).toBe('processing')
  })
})

describe('làm mới ảnh đang xử lý', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  it('chỉ hỏi các ảnh đang chờ hoặc xử lý, mỗi 3 giây, và dừng khi xong', async () => {
    let calls = 0
    const get = vi.fn(async (id: string) => {
      calls++
      return img(id, calls >= 2 ? 'ready' : 'processing')
    })
    const list = vi.fn(async (): Promise<ImagePage> => ({ items: [img('done'), img('p1', 'queued')], next_cursor: null }))
    const { result } = renderLib(fakeApi({ list, get }))
    await vi.waitFor(() => expect(result.current.status).toBe('ready'))
    expect(get).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith('p1')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.items.find((i) => i.id === 'p1')?.status).toBe('ready')
    const n = get.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    })
    expect(get.mock.calls.length).toBe(n) // không còn ảnh đang xử lý: không hỏi nữa
  })

  it('không làm mới khi thẻ trình duyệt bị ẩn', async () => {
    const get = vi.fn(async (id: string) => img(id, 'processing'))
    const list = vi.fn(async (): Promise<ImagePage> => ({ items: [img('p', 'processing')], next_cursor: null }))
    const { result } = renderLib(fakeApi({ list, get }))
    await vi.waitFor(() => expect(result.current.status).toBe('ready'))
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 2)
    })
    expect(get).not.toHaveBeenCalled()
    vis.mockRestore()
  })

  it('mất kết nối bật cờ offline rồi tự tắt; ảnh đã bị xóa thì biến khỏi danh sách', async () => {
    let mode: 'net' | 'ok' | 'gone' = 'net'
    const get = vi.fn(async (id: string) => {
      if (mode === 'net') throw new ApiError('NETWORK', 0)
      if (mode === 'gone') throw new ApiError('NOT_FOUND', 404)
      return img(id, 'processing')
    })
    const list = vi.fn(async (): Promise<ImagePage> => ({ items: [img('p', 'processing')], next_cursor: null }))
    const { result } = renderLib(fakeApi({ list, get }))
    await vi.waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.offline).toBe(true)
    mode = 'ok'
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.offline).toBe(false)
    mode = 'gone'
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })
    expect(result.current.items).toEqual([])
  })
})
