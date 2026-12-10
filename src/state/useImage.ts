import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/http'
import { getImage, type ImageItem } from '../api/images'

export type ImageState = { status: 'loading' } | { status: 'ready'; image: ImageItem } | { status: 'missing' } | { status: 'error'; error: ApiError }

/** Một ảnh theo mã (spec GĐ1d6b mục 4.3): nạp một lần, `reload` để nạp lại (ví dụ sau khi áp chủ đề, revision đã đổi). 404 là `missing`. */
export function useImage(id: string) {
  const [state, setState] = useState<ImageState>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })
    getImage(id).then(
      (image) => {
        if (!cancelled) setState({ status: 'ready', image })
      },
      (e: unknown) => {
        if (cancelled) return
        if (e instanceof ApiError && e.code === 'NOT_FOUND') setState({ status: 'missing' })
        else setState({ status: 'error', error: e instanceof ApiError ? e : new ApiError('NETWORK', 0) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, tick])
  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { state, reload }
}
