import { api, ApiError } from './http'
import type { Recipe } from '../editor/recipeEdit'

/** `GET /v1/images/{id}/recipe`: Recipe của revision mới nhất (revision 0 = Recipe rỗng, chưa auto-edit). */
export interface RecipeEnvelope {
  revision: number
  recipe: Recipe
  label: string | null
  theme: { id: string; version: number } | null
  created_at: string | null
}

export interface HistoryItem {
  revision: number
  label: string
  theme_id: string | null
  theme_version: number | null
  created_at: string
}

export interface PutResult {
  revision: number
  recipe: Recipe
  /** Trường bị kẹp về biên (đường dẫn), rỗng nếu không có. */
  clamped: string[]
}

const enc = encodeURIComponent

export const getRecipe = (id: string, revision?: number) => api<RecipeEnvelope>('GET', `/v1/images/${enc(id)}/recipe${revision !== undefined ? `?revision=${revision}` : ''}`)
export const getHistory = (id: string) => api<HistoryItem[]>('GET', `/v1/images/${enc(id)}/recipe/history`)

/** Tên các trường bị kẹp từ thân phản hồi (mỗi phần tử có `path` hoặc là chuỗi). */
export function clampedPaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.map((x) => (typeof x === 'string' ? x : typeof x === 'object' && x !== null && typeof (x as { path?: unknown }).path === 'string' ? (x as { path: string }).path : '')).filter(Boolean)
}

/** Lưu Recipe thành revision `manual` mới. 409 `REVISION_CONFLICT` ném `ApiError` có `body.current` (xem `conflictOf`). */
export async function putRecipe(id: string, recipe: Recipe, baseRevision: number): Promise<PutResult> {
  const r = await api<{ revision: number; recipe: Recipe; clamped?: unknown }>('PUT', `/v1/images/${enc(id)}/recipe`, { recipe, base_revision: baseRevision })
  return { revision: r.revision, recipe: r.recipe, clamped: clampedPaths(r.clamped) }
}

export async function restoreRevision(id: string, revision: number, baseRevision: number): Promise<{ revision: number; recipe: Recipe }> {
  const r = await api<{ revision: number; recipe: Recipe }>('POST', `/v1/images/${enc(id)}/recipe/restore`, { revision, base_revision: baseRevision })
  return { revision: r.revision, recipe: r.recipe }
}

/** Bản mới nhất kèm trong lỗi 409 `REVISION_CONFLICT` (`current: { revision, recipe }`), hoặc `null` nếu không phải lỗi đó. */
export function conflictOf(e: unknown): { revision: number; recipe: Recipe } | null {
  if (!(e instanceof ApiError) || e.code !== 'REVISION_CONFLICT') return null
  const cur = e.body?.current as { revision?: unknown; recipe?: unknown } | undefined
  if (!cur || typeof cur.revision !== 'number' || typeof cur.recipe !== 'object' || cur.recipe === null) return null
  return { revision: cur.revision, recipe: cur.recipe as Recipe }
}
