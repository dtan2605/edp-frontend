import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/http'
import { listThemes, type Theme } from '../api/themes'

/** Danh sách chủ đề (5 chủ đề có sẵn, thứ tự cố định theo máy chủ); nạp một lần mỗi lần mở màn hình. */
export function useThemes() {
  const [themes, setThemes] = useState<Theme[] | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    setError(null)
    listThemes().then(
      (t) => {
        if (!cancelled) setThemes(t)
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof ApiError ? e : new ApiError('NETWORK', 0))
      },
    )
    return () => {
      cancelled = true
    }
  }, [tick])
  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { themes, error, reload }
}
