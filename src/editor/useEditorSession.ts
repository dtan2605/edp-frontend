import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/http'
import { fetchMasks, fetchObjectMask, fetchProxy } from '../api/masks'
import type { EditorEngine, EngineFactory } from './engine'
import type { Masks } from './f16'
import type { Recipe } from './recipeEdit'
import { effectsNeedPerson } from './effectsEdit'
import { healOps } from './heal'
import { getNumber } from './recipeEdit'
import { needsAiMasks, objectMaskSemantics } from './regions'
import type { WbEstimate } from './wb'

/** Mặt nạ vùng của phiên (spec GĐ1d6c3a mục 4): `idle` chưa tải, `loading`, `ready` (đã nạp vào động cơ), `failed`. `epoch` tăng mỗi lần nạp thêm sau khi mở. */
export interface MasksApi {
  status: 'idle' | 'loading' | 'ready' | 'failed'
  data: Masks | null
  epoch: number
  /** Tải mặt nạ theo yêu cầu (luôn tính, kể cả khi Recipe chưa có lớp); không làm gì khi đang tải hoặc đã có. */
  load: () => void
  /** Tải lại mặt nạ đã nạp (khi ảnh proxy đổi do xóa vật thể, spec GĐ1d15 mục 5); không làm gì nếu chưa nạp. Test giả có thể bỏ qua. */
  reload?: () => void
  /** Tải object mask còn thiếu (lớp `object` mới thêm giữa phiên, vd sau khi áp lệnh tạo mask); test giả có thể bỏ qua. */
  loadObjects?: (semantics: string[]) => void
  /** Số object mask đang tải: giao diện ẩn lỗi render tạm thời trong lúc chờ mask vào động cơ. */
  objectsPending?: number
}

export type SessionState =
  | { status: 'nogpu' }
  | { status: 'loading'; step: 'engine' | 'proxy' | 'masks' }
  | { status: 'ready'; engine: EditorEngine; estimate: WbEstimate | null; sizes: number[]; masks: MasksApi }
  | { status: 'error'; error: ApiError }

type Core = Exclude<SessionState, { status: 'ready' }> | { status: 'ready'; engine: EditorEngine; estimate: WbEstimate | null; sizes: number[] }
interface MasksState {
  status: MasksApi['status']
  data: Masks | null
  epoch: number
}
const NO_MASKS: MasksState = { status: 'idle', data: null, epoch: 0 }

/**
 * Phiên Editor (spec GĐ1d6c1 mục 4.5): tạo động cơ, tải proxy, đặt kích thước ảnh gốc, tải mặt nạ AI nếu Recipe có lớp cần AI, ước lượng cân bằng trắng.
 * Chạy một lần cho mỗi ảnh (`imageId`); `initialRecipe` chỉ dùng lúc khởi tạo (EV cho mặt nạ và ước lượng, có lớp hay không).
 * Mặt nạ lỗi thì vẫn dùng được (`masks.status === 'failed'`: xem trước bỏ qua lớp vùng, giao diện báo). Từ GĐ1d6c3a mặt nạ cũng được tải theo yêu cầu (`masks.load`).
 */
export function useEditorSession(imageId: string, initialRecipe: Recipe | null, factory: EngineFactory, sourceSize?: { width: number; height: number } | null): SessionState {
  const [core, setCore] = useState<Core>(() => (factory.available() ? { status: 'loading', step: 'engine' } : { status: 'nogpu' }))
  const [ms, setMs] = useState<MasksState>(NO_MASKS)
  /** Số lượt tải object mask đang chạy (để giao diện không báo lỗi render tạm thời). */
  const [objectsPending, setObjectsPending] = useState(0)
  const recipeRef = useRef(initialRecipe)
  recipeRef.current = initialRecipe
  const sizeRef = useRef(sourceSize)
  sizeRef.current = sourceSize
  const hasRecipe = initialRecipe !== null
  const engineRef = useRef<EditorEngine | null>(null)
  /** Trạng thái mặt nạ đồng bộ (tránh tải hai lần khi `load` được gọi liên tiếp trước khi React vẽ lại). */
  const statusRef = useRef<MasksApi['status']>('idle')
  /** Đổi mỗi lần phiên khởi tạo lại hoặc bị hủy: kết quả tải mặt nạ của phiên cũ bị bỏ. */
  const genRef = useRef(0)
  /** Semantic của object mask đã nạp vào động cơ trong phiên này. */
  const objectLoadedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const recipe = recipeRef.current
    if (!recipe) return
    if (!factory.available()) {
      setCore({ status: 'nogpu' })
      return
    }
    let cancelled = false
    let engine: EditorEngine | null = null
    ++genRef.current
    statusRef.current = 'idle'
    objectLoadedRef.current = new Set()
    engineRef.current = null
    setMs(NO_MASKS)
    setCore({ status: 'loading', step: 'engine' })
    ;(async () => {
      try {
        engine = await factory.create()
        if (cancelled) return engine.dispose()
        setCore({ status: 'loading', step: 'proxy' })
        // Recipe đã có thao tác xóa vật thể: lấy proxy đã xóa (máy chủ áp theo Recipe đã lưu); không có thì proxy gốc như trước
        const proxy = await fetchProxy(imageId, healOps(recipe).length > 0)
        if (cancelled) return engine.dispose()
        engine.setImage(proxy.width, proxy.height, proxy.data)
        const src = sizeRef.current
        if (src && src.width > 0 && src.height > 0) engine.setSourceSize(src.width, src.height)
        let initial: MasksState = NO_MASKS
        // mặt nạ AI chỉ cần khi có lớp bật thuộc loại AI (GĐ1d6c3b): Recipe chỉ có vùng tự vẽ thì không tải
        if (needsAiMasks(recipe) || effectsNeedPerson(recipe)) {
          setCore({ status: 'loading', step: 'masks' })
          try {
            const m = await fetchMasks(imageId)
            if (cancelled) return engine.dispose()
            if (m) {
              engine.setMasks(m.width, m.height, m.skin, m.person, m.clothes)
              initial = { status: 'ready', data: m, epoch: 0 }
            }
          } catch {
            // Object mask có endpoint riêng; không để thiếu skin model chặn Editor.
            if (objectMaskSemantics(recipe).length === 0) initial = { status: 'failed', data: null, epoch: 0 }
          }
        }
        for (const semantic of objectMaskSemantics(recipe)) {
          try {
            const m = await fetchObjectMask(imageId, semantic)
            if (cancelled) return engine.dispose()
            engine.setObjectMask?.(m.semantic, m.width, m.height, m.data)
            objectLoadedRef.current.add(semantic)
          } catch {
            initial = { status: 'failed', data: initial.data, epoch: initial.epoch }
          }
        }
        const ev = getNumber(recipe, ['base', 'exposure'], 0)
        let estimate: WbEstimate | null = null
        try {
          estimate = engine.estimateWb(ev)
        } catch {
          estimate = null
        }
        if (cancelled) return engine.dispose()
        engineRef.current = engine
        statusRef.current = initial.status
        setMs(initial)
        setCore({ status: 'ready', engine, estimate, sizes: engine.imageSizes() })
      } catch (e) {
        if (cancelled) return
        engine?.dispose()
        setCore({ status: 'error', error: e instanceof ApiError ? e : new ApiError('ENGINE_FAILED', 0) })
      }
    })()
    return () => {
      cancelled = true
      genRef.current++
      engineRef.current = null
      engine?.dispose()
    }
    // chỉ khởi tạo lại khi đổi ảnh hoặc khi Recipe vừa có (lần đầu)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageId, hasRecipe, factory])

  const load = useCallback(() => {
    const engine = engineRef.current
    if (!engine || statusRef.current === 'loading' || statusRef.current === 'ready') return
    const gen = genRef.current
    statusRef.current = 'loading'
    setMs((s) => ({ ...s, status: 'loading' }))
    fetchMasks(imageId, true)
      .then((m) => {
        if (genRef.current !== gen) return
        if (!m) throw new ApiError('MASKS_INVALID', 0)
        engine.setMasks(m.width, m.height, m.skin, m.person, m.clothes)
        statusRef.current = 'ready'
        setMs((s) => ({ status: 'ready', data: m, epoch: s.epoch + 1 }))
      })
      .catch(() => {
        if (genRef.current !== gen) return
        statusRef.current = 'failed'
        setMs((s) => ({ ...s, status: 'failed' }))
      })
  }, [imageId])

  // Lớp object mới thêm giữa phiên (áp lệnh tạo mask) không đi qua đường tải lúc mở:
  // tải bù để ảnh vẽ được, không báo "area layers could not be loaded".
  const loadObjects = useCallback((semantics: string[]) => {
    const engine = engineRef.current
    if (!engine) return
    const missing = semantics.filter((s) => !objectLoadedRef.current.has(s))
    if (missing.length === 0) return
    const gen = genRef.current
    for (const s of missing) objectLoadedRef.current.add(s)
    setObjectsPending((n) => n + 1)
    void (async () => {
      try {
        for (const semantic of missing) {
          let loaded = false
          // Editor tự lưu Recipe khoảng 1 giây sau thao tác: lớp mới có thể chưa nằm ở
          // revision mới nhất nên máy chủ trả 404/409 tạm thời. Thử lại trước khi báo lỗi.
          for (let attempt = 0; attempt < 6 && !loaded; attempt++) {
            if (genRef.current !== gen) return
            try {
              const m = await fetchObjectMask(imageId, semantic)
              if (genRef.current !== gen) return
              engine.setObjectMask?.(m.semantic, m.width, m.height, m.data)
              loaded = true
              setMs((s) => ({ ...s, status: s.status === 'failed' && s.data ? 'ready' : s.status === 'failed' ? 'idle' : s.status, epoch: s.epoch + 1 }))
            } catch {
              if (genRef.current !== gen) return
              if (attempt < 5) await new Promise((r) => setTimeout(r, 1000))
            }
          }
          if (!loaded) {
            objectLoadedRef.current.delete(semantic)
            setMs((s) => ({ ...s, status: 'failed' }))
            return
          }
        }
      } finally {
        setObjectsPending((n) => n - 1)
      }
    })()
  }, [imageId])

  // tải lại mặt nạ đã nạp (sau khi ảnh proxy đổi do xóa vật thể); chưa nạp lần nào thì để lần `load` sau tự tính trên ảnh mới
  const reload = useCallback(() => {
    const engine = engineRef.current
    if (!engine || statusRef.current !== 'ready') return
    const gen = genRef.current
    fetchMasks(imageId, true)
      .then((m) => {
        if (genRef.current !== gen || !m) return
        engine.setMasks(m.width, m.height, m.skin, m.person, m.clothes)
        setMs((s) => ({ status: 'ready', data: m, epoch: s.epoch + 1 }))
      })
      .catch(() => {
        if (genRef.current !== gen) return
        statusRef.current = 'failed'
        setMs((s) => ({ ...s, status: 'failed' }))
      })
  }, [imageId])

  return core.status === 'ready' ? { ...core, masks: { ...ms, load, reload, loadObjects, objectsPending } } : core
}
