import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/http'

export const JOB_POLL_MS = 2000

/**
 * Hỏi máy chủ định kỳ về một tài nguyên (job, gói xuất) cho đến khi `isDone` đúng (spec GĐ1d6b mục 4.3). `key` là mã tài nguyên (`null` thì không hỏi);
 * đổi `key` thì bắt đầu lại. Mất kết nối thì lặng lẽ thử lại ở nhịp sau; lỗi khác (kể cả hết phiên) thì dừng và trả lỗi. Không hỏi khi thẻ trình duyệt bị ẩn.
 */
export function usePolled<T>(key: string | null, fetcher: (key: string) => Promise<T>, isDone: (value: T) => boolean, ms = JOB_POLL_MS) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const fetchRef = useRef(fetcher)
  fetchRef.current = fetcher
  const doneRef = useRef(isDone)
  doneRef.current = isDone

  useEffect(() => {
    setData(null)
    setError(null)
    if (key === null) return
    let cancelled = false
    let timer: number | undefined
    const tick = async () => {
      if (cancelled) return
      if (document.visibilityState !== 'hidden') {
        try {
          const v = await fetchRef.current(key)
          if (cancelled) return
          setData(v)
          setError(null)
          if (doneRef.current(v)) return
        } catch (e) {
          if (cancelled) return
          if (!(e instanceof ApiError && e.code === 'NETWORK')) {
            setError(e instanceof ApiError ? e : new ApiError('NETWORK', 0))
            return
          }
        }
      }
      timer = window.setTimeout(() => void tick(), ms)
    }
    void tick()
    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [key, ms])

  return { data, error }
}
