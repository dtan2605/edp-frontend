import { useCallback, useEffect, useRef, useState } from 'react'
import { getBatch, type BatchDetail } from '../api/batches'
import { ApiError } from '../api/http'
import { deleteImage, getImage, retryImage, type ImageItem, type ImagePage } from '../api/images'
import { getLibrary, type LibraryGroup, type LibraryItem } from '../api/library'

export const PAGE_SIZE = 50
export const POLL_MS = 3000
export const DELETE_CONCURRENCY = 3

export type GroupName = 'edited' | 'fresh'

export interface LibraryApi {
  list: (...args: any[]) => Promise<Awaited<ReturnType<typeof getLibrary>> | ImagePage>
  get: typeof getImage
  remove: typeof deleteImage
  retry: typeof retryImage
  batch?: typeof getBatch
}

export const realApi: LibraryApi = { list: getLibrary, get: getImage, remove: deleteImage, retry: retryImage, batch: getBatch }

export interface GroupState {
  items: LibraryItem[]
  nextCursor: string | null
  totalImages: number
  totalItems: number
}

const emptyGroup = (): GroupState => ({ items: [], nextCursor: null, totalImages: 0, totalItems: 0 })

const toState = (g: LibraryGroup): GroupState => ({
  items: g.items,
  nextCursor: g.next_cursor,
  totalImages: g.total_images,
  totalItems: g.total_items,
})

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('NETWORK', 0))
const normalize = (r: Awaited<ReturnType<typeof getLibrary>> | ImagePage): Awaited<ReturnType<typeof getLibrary>> => {
  if ('edited' in r) return r
  const edited = r.items.filter((image) => image.revision >= 1).map((image) => ({ kind: 'image' as const, image, image_ids: [image.id], batch: null }))
  const fresh = r.items.filter((image) => image.revision < 1).map((image) => ({ kind: 'image' as const, image, image_ids: [image.id], batch: null }))
  return { edited: { total_images: edited.length, total_items: edited.length, items: edited, next_cursor: r.next_cursor }, fresh: { total_images: fresh.length, total_items: fresh.length, items: fresh, next_cursor: null } }
}

/** Khóa duy nhất của một thẻ: lô theo mã lô, ảnh lẻ theo mã ảnh. */
export const itemKey = (it: LibraryItem) => (it.batch ? `b:${it.batch.id}` : `i:${it.image.id}`)

const isPendingImage = (it: LibraryItem) => it.image.status === 'queued' || it.image.status === 'processing'
const isPendingBatch = (it: LibraryItem) => it.kind === 'batch' && it.batch !== null && (it.batch.status === 'queued' || it.batch.status === 'running')

export interface RemoveResult {
  ok: number
  failed: string[]
}

/**
 * Trạng thái Thư viện hai tab (GĐ1d24, spec mục 2.4 và 3.2–3.3): hai nhóm `edited`/`fresh` với con trỏ riêng,
 * chọn nhiều (một ảnh hoặc cả lô), xóa, thử lại, theo dõi tiến trình tại chỗ, đếm ảnh tải lên trong phiên.
 */
export function useLibrary(api: LibraryApi = realApi) {
  const [edited, setEdited] = useState<GroupState>(emptyGroup)
  const [fresh, setFresh] = useState<GroupState>(emptyGroup)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [loadingMore, setLoadingMore] = useState<GroupName | null>(null)
  const [offline, setOffline] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [uploaded, setUploaded] = useState(0)
  const alive = useRef(true)
  const seq = useRef(0)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const run = useCallback(
    async (quiet: boolean) => {
      const id = ++seq.current
      if (!quiet) setStatus('loading')
      try {
        const r = normalize(await (api.list.length >= 2 ? api.list(PAGE_SIZE, undefined) : api.list({ limit: PAGE_SIZE })))
        if (!alive.current || id !== seq.current) return
        setEdited(toState(r.edited))
        setFresh(toState(r.fresh))
        setStatus('ready')
        setLoadError(null)
      } catch (e) {
        if (!alive.current || id !== seq.current) return
        setLoadError(asError(e))
        if (!quiet) setStatus('error')
      }
    },
    [api],
  )

  const load = useCallback(() => run(false), [run])
  /** Nạp lại cả hai nhóm mà không đổi trạng thái trang (dùng sau khi tải lên hoặc xóa). */
  const reload = useCallback(() => run(true), [run])

  useEffect(() => {
    void load()
  }, [load])

  const loadMore = useCallback(
    async (group: GroupName = 'fresh') => {
      const legacy = api.list.length >= 2
      const cur = legacy
        ? { items: [...edited.items, ...fresh.items], nextCursor: edited.nextCursor ?? fresh.nextCursor, totalImages: edited.totalImages + fresh.totalImages, totalItems: edited.totalItems + fresh.totalItems }
        : group === 'edited' ? edited : fresh
      if (!cur.nextCursor || loadingMore) return
      setLoadingMore(group)
      try {
        const r = normalize(await (api.list.length >= 2
          ? api.list(PAGE_SIZE, cur.nextCursor)
          : api.list({ limit: PAGE_SIZE, editedCursor: group === 'edited' ? cur.nextCursor : null, freshCursor: group === 'fresh' ? cur.nextCursor : null })))
        if (!alive.current) return
        const incoming = toState(r[group])
        const merge = (old: GroupState): GroupState => {
          const have = new Set(old.items.map(itemKey))
          return {
            items: [...old.items, ...incoming.items.filter((it) => !have.has(itemKey(it)))],
            nextCursor: incoming.nextCursor,
            totalImages: incoming.totalImages,
            totalItems: incoming.totalItems,
          }
        }
        if (legacy) { setEdited((old) => ({ ...old, nextCursor: null })); setFresh((old) => ({ ...old, items: merge({ ...old, items: [...edited.items, ...old.items] }).items, nextCursor: incoming.nextCursor })) }
        else if (group === 'edited') setEdited(merge)
        else setFresh(merge)
      } catch (e) {
        if (alive.current) setLoadError(asError(e))
      } finally {
        if (alive.current) setLoadingMore(null)
      }
    },
    [api, edited, fresh, loadingMore],
  )

  /** Thay một ảnh đã biết ở mọi thẻ (ảnh lẻ hoặc ảnh đại diện của lô). */
  const applyImage = useCallback((img: ImageItem) => {
    const patch = (g: GroupState): GroupState => ({ ...g, items: g.items.map((it) => (it.image.id === img.id ? { ...it, image: img } : it)) })
    setEdited(patch)
    setFresh(patch)
  }, [])

  /** Thay trạng thái lô đã biết mà không đụng thứ tự hay phân trang (spec Task 3.3). */
  const applyBatch = useCallback((d: BatchDetail) => {
    const patch = (g: GroupState): GroupState => ({
      ...g,
      items: g.items.map((it) =>
        it.batch && it.batch.id === d.id ? { ...it, batch: { ...it.batch, total: d.total, done: d.done, failed: d.failed, status: d.status, created_at: d.created_at } } : it,
      ),
    })
    setEdited(patch)
    setFresh(patch)
  }, [])

  const forgetImage = useCallback((id: string) => {
    const patch = (g: GroupState): GroupState => ({
      ...g,
      items: g.items
        .map((it) => (it.kind === 'batch' ? { ...it, image_ids: it.image_ids.filter((x) => x !== id) } : it))
        .filter((it) => (it.kind === 'batch' ? it.image_ids.length > 0 : it.image.id !== id)),
    })
    setEdited(patch)
    setFresh(patch)
    setSelected((s) => {
      if (!s.has(id)) return s
      const n = new Set(s)
      n.delete(id)
      return n
    })
  }, [])

  // Theo dõi tiến trình tại chỗ: ảnh đang chờ/xử lý (kể cả ảnh đại diện của lô) và lô đang chạy.
  const pendingImages = [...edited.items, ...fresh.items].filter(isPendingImage).map((it) => it.image.id)
  const pendingBatches = [...edited.items, ...fresh.items].filter(isPendingBatch).map((it) => it.batch!.id)
  const pendingKey = [...pendingImages, ...pendingBatches].join(',')
  useEffect(() => {
    if (!pendingKey) return
    const tick = async () => {
      if (document.visibilityState === 'hidden') return
      let online = true
      for (const id of pendingImages) {
        try {
          const img = await api.get(id)
          if (!alive.current) return
          applyImage(img)
        } catch (e) {
          if (!alive.current) return
          if (e instanceof ApiError && e.code === 'NOT_FOUND') forgetImage(id)
          else if (e instanceof ApiError && e.status === 0) online = false
        }
      }
      for (const id of pendingBatches) {
        try {
          if (!api.batch) continue
          const d = await api.batch(id)
          if (!alive.current) return
          applyBatch(d)
        } catch (e) {
          if (!alive.current) return
          if (e instanceof ApiError && e.status === 0) online = false
        }
      }
      if (alive.current) setOffline(!online)
    }
    const h = window.setInterval(() => void tick(), POLL_MS)
    return () => window.clearInterval(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- khóa đã gói danh sách chờ; danh sách mới chỉ đổi khi khóa đổi
  }, [pendingKey, api, applyImage, applyBatch, forgetImage])

  const toggle = useCallback((id: string) => {
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }, [])

  /** Chọn hoặc bỏ chọn toàn bộ ảnh của một thẻ (thẻ lô chọn cả lô; spec 3.3 điều 4). */
  const toggleBatch = useCallback((item: LibraryItem) => {
    setSelected((s) => {
      const all = item.image_ids.length > 0 && item.image_ids.every((id) => s.has(id))
      const n = new Set(s)
      for (const id of item.image_ids) {
        if (all) n.delete(id)
        else n.add(id)
      }
      return n
    })
  }, [])

  /** Nếu mọi mã đã chọn thì bỏ chọn, ngược lại chọn hết. */
  const toggleAll = useCallback((ids: string[]) => {
    setSelected((s) => {
      const all = ids.length > 0 && ids.every((id) => s.has(id))
      const n = new Set(s)
      for (const id of ids) {
        if (all) n.delete(id)
        else n.add(id)
      }
      return n
    })
  }, [])

  const selectIds = useCallback((ids: string[]) => setSelected((s) => new Set([...s, ...ids])), [])
  const replaceSelection = useCallback((ids: string[]) => setSelected(new Set(ids)), [])
  const clearSelection = useCallback(() => setSelected(new Set()), [])

  const remove = useCallback(
    async (ids: string[]): Promise<RemoveResult> => {
      const failed: string[] = []
      let ok = 0
      const queue = [...ids]
      const worker = async () => {
        for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
          try {
            await api.remove(id)
            ok++
            if (alive.current) forgetImage(id)
          } catch (e) {
            // đã không còn thì coi như xóa xong
            if (e instanceof ApiError && e.code === 'NOT_FOUND') {
              ok++
              if (alive.current) forgetImage(id)
            } else failed.push(id)
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(DELETE_CONCURRENCY, ids.length) }, worker))
      if (alive.current) {
        setSelected(new Set(failed))
        // tính lại tổng của nhóm và bỏ lô rỗng (máy chủ là nguồn sự thật)
      }
      return { ok, failed }
    },
    [api, forgetImage, reload],
  )

  const retry = useCallback(
    async (id: string) => {
      const img = await api.retry(id)
      if (alive.current) applyImage(img)
    },
    [api, applyImage],
  )

  /** Một tệp vừa được nhận (202): tăng bộ đếm của phiên và nạp lại nhóm Chưa chỉnh. */
  const noteUpload = useCallback(() => {
    if (!alive.current) return
    setUploaded((n) => n + 1)
    void reload()
  }, [reload])
  const dismissNotice = useCallback(() => setUploaded(0), [])
  const items = [...edited.items, ...fresh.items].map((item) => item.image)
  const selectAll = useCallback(() => toggleAll(items.map((image) => image.id)), [items, toggleAll])
  const addImage = useCallback((image: ImageItem) => {
    const item: LibraryItem = { kind: 'image', image, image_ids: [image.id], batch: null }
    if (image.revision >= 1) setEdited((g) => ({ ...g, items: [item, ...g.items.filter((x) => x.image.id !== image.id)] }))
    else setFresh((g) => ({ ...g, items: [item, ...g.items.filter((x) => x.image.id !== image.id)] }))
  }, [])

  return {
    edited,
    fresh,
    items,
    status,
    loadError,
    offline,
    loadingMore,
    hasMore: edited.nextCursor !== null || fresh.nextCursor !== null,
    selected,
    uploaded,
    load,
    reload,
    loadMore,
    noteUpload,
    dismissNotice,
    toggle,
    toggleBatch,
    toggleAll,
    selectAll,
    addImage,
    selectIds,
    replaceSelection,
    clearSelection,
    remove,
    retry,
  }
}
