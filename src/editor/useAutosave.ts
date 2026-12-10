import { useEffect, useRef, type Dispatch } from 'react'
import { ApiError } from '../api/http'
import { conflictOf, putRecipe, type PutResult } from '../api/recipe'
import { needsSave, type Action, type EditorState } from './editorState'

/** Chờ chừng này mili giây sau thay đổi cuối rồi lưu (spec GĐ1d6c1 mục 4.1; đề xuất của trợ lý). */
export const AUTOSAVE_MS = 1000
/** Khi ngoại tuyến: thử lại sau chừng này mili giây. */
export const RETRY_MS = 5000

export interface SaveApi {
  put: (id: string, recipe: EditorState['recipe'], baseRevision: number) => Promise<PutResult>
}

export const realSaveApi: SaveApi = { put: putRecipe }

/**
 * Tự lưu (spec GĐ1d6c1 mục 4.1): thay đổi chưa lưu và không đang kéo thì sau `AUTOSAVE_MS` gửi `PUT /recipe` với `base_revision`; **một yêu cầu một lúc**
 * (thay đổi trong lúc lưu được lưu ở lần kế vì trạng thái `saving` chặn `needsSave`); 409 thành `conflict`; mất kết nối thành `offline` và tự thử lại.
 */
export function useAutosave(imageId: string, state: EditorState, dispatch: Dispatch<Action>, api: SaveApi = realSaveApi) {
  const stateRef = useRef(state)
  stateRef.current = state
  const apiRef = useRef(api)
  apiRef.current = api

  // `error` (lỗi không phải mất kết nối, ví dụ 422) không tự thử lại mãi: lần sửa kế tiếp mới lưu lại
  const wants = needsSave(state) && state.save !== 'error'
  const stamp = state.save

  useEffect(() => {
    if (!wants) return
    const delay = stateRef.current.save === 'offline' ? RETRY_MS : AUTOSAVE_MS
    const t = window.setTimeout(async () => {
      const s = stateRef.current
      if (!needsSave(s)) return
      dispatch({ type: 'saveStarted' })
      try {
        const r = await apiRef.current.put(imageId, s.recipe, s.baseRevision)
        dispatch({ type: 'saveOk', revision: r.revision, recipe: r.recipe, clamped: r.clamped })
      } catch (e) {
        const c = conflictOf(e)
        if (c) dispatch({ type: 'conflict', current: c })
        else if (e instanceof ApiError && e.code === 'NETWORK') dispatch({ type: 'saveOffline' })
        else dispatch({ type: 'saveError' })
      }
    }, delay)
    return () => window.clearTimeout(t)
    // `state.recipe` đổi thì đặt lại bộ đếm (debounce)
  }, [wants, state.recipe, state.baseRevision, stamp, imageId, dispatch])

  // trình duyệt báo có mạng lại: thử ngay
  useEffect(() => {
    const onOnline = () => {
      const s = stateRef.current
      if (s.save === 'offline') dispatch({ type: 'retry' }) // thử lưu lại ngay thay vì chờ `RETRY_MS`
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [dispatch])

  // cảnh báo khi rời trang còn thay đổi chưa lưu
  useEffect(() => {
    const busy = state.save === 'saving' || (!state.conflict && wants) || state.save === 'offline'
    if (!busy) return
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [state.save, state.conflict, wants])
}
