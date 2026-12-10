import { useEffect, useRef, useState } from 'react'
import { fetchProxy } from '../api/masks'
import { ApiError } from '../api/http'
import type { Proxy } from './f16'
import type { EditorEngine } from './engine'
import { healKey } from './heal'
import type { Recipe } from './recipeEdit'

/** Nguồn proxy (thay được khi test). `heal` = có thao tác xóa: máy chủ áp chúng lên proxy. */
export type ProxyLoader = (id: string, heal: boolean, signal: AbortSignal) => Promise<Proxy>

export interface HealedProxyOptions {
  imageId: string
  engine: EditorEngine | null
  /** Recipe ĐÃ LƯU của máy chủ (`state.saved`): proxy đã xóa theo khóa của nó (spec GĐ1d15 mục 5). */
  saved: Recipe
  /** Recipe lúc mở Editor: proxy đã nạp lúc đầu có khóa này. */
  initial: Recipe
  /** Tải lại mặt nạ đã nạp sau khi ảnh đổi (mặt nạ AI tính trên ảnh đã xóa). */
  reloadMasks?: () => void
  load?: ProxyLoader
}

export interface HealedProxy {
  /** Khóa của Recipe đã lưu khác khóa proxy đang vẽ: đang chờ máy chủ và nạp ảnh mới. */
  pending: boolean
  /** Lỗi của lần tải gần nhất ứng với khóa hiện tại (ví dụ 503 `INPAINT_MODEL_UNAVAILABLE`); null nếu không có. */
  error: ApiError | null
  /** Tăng mỗi lần nạp ảnh proxy mới (đưa vào `useRenderLoop` để vẽ lại). */
  imageEpoch: number
}

const defaultLoad: ProxyLoader = (id, heal, signal) => fetchProxy(id, heal, signal)

/**
 * Tải lại proxy đã xóa khi Recipe ĐÃ LƯU đổi khóa (spec GĐ1d15 mục 5). Chỉ tải sau khi revision chứa thay đổi đã được lưu (vì máy chủ áp theo Recipe đã lưu);
 * yêu cầu mới hơn hủy yêu cầu cũ; khóa không đổi thì không tải. Thành công: `engine.setImage` với ảnh mới và tải lại mặt nạ.
 */
export function useHealedProxy({ imageId, engine, saved, initial, reloadMasks, load = defaultLoad }: HealedProxyOptions): HealedProxy {
  const key = healKey(saved)
  const [loaded, setLoaded] = useState(() => healKey(initial))
  const [failed, setFailed] = useState<{ key: string; error: ApiError } | null>(null)
  const [imageEpoch, setImageEpoch] = useState(0)
  const loadedRef = useRef(loaded)
  const seq = useRef(0)
  const reloadRef = useRef(reloadMasks)
  reloadRef.current = reloadMasks
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    if (!engine) return
    if (key === loadedRef.current) {
      setFailed(null)
      return
    }
    const ctl = new AbortController()
    const n = ++seq.current
    setFailed(null)
    loadRef.current(imageId, key !== '', ctl.signal)
      .then((p) => {
        if (n !== seq.current) return
        engine.setImage(p.width, p.height, p.data)
        loadedRef.current = key
        setLoaded(key)
        setImageEpoch((e) => e + 1)
        reloadRef.current?.()
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted || n !== seq.current) return
        setFailed({ key, error: e instanceof ApiError ? e : new ApiError('NETWORK', 0) })
      })
    return () => ctl.abort()
  }, [key, engine, imageId])

  const pending = engine !== null && key !== loaded && failed?.key !== key
  const error = failed && failed.key === key ? failed.error : null
  return { pending, error, imageEpoch }
}
