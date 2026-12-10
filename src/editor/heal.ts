import type { Recipe } from './recipeEdit'
import type { Stroke } from './regions'

/**
 * Xóa vật thể (spec GĐ1d15 mục 2 và 5, FR-040): các thao tác `heal` nằm trong Recipe, theo thứ tự áp.
 * Thuần: không gọi mạng; mọi hàm trả Recipe mới và giữ nguyên các trường khác. Recipe không còn op nào thì bỏ khóa `heal` (Recipe giống hệt trước khi có xóa).
 */

export type HealMethod = 'lama' | 'smooth'
export const HEAL_METHODS: HealMethod[] = ['lama', 'smooth']
/** Tối đa 50 thao tác mỗi Recipe (spec mục 2; máy chủ kiểm lại). */
export const HEAL_MAX_OPS = 50

export interface HealOp {
  id: string
  enabled: boolean
  method: HealMethod
  strokes: Stroke[]
}

/** Các thao tác của Recipe (rỗng nếu không có khóa `heal`). */
export function healOps(r: Recipe): HealOp[] {
  return Array.isArray(r.heal) ? (r.heal as HealOp[]) : []
}

/** Ghi lại danh sách op; danh sách rỗng thì bỏ khóa `heal`. */
function withOps(r: Recipe, ops: HealOp[]): Recipe {
  const next = { ...r }
  if (ops.length === 0) delete next.heal
  else next.heal = ops
  return next
}

/** Thêm một op (bật, id `h<n>` với n lớn nhất cộng 1). Nét chỉ giữ `mode`, `radius`, `hardness`, `pts` (không `snap`). Đã đủ 50 op hoặc không có nét thì trả Recipe cũ. */
export function addHealOp(r: Recipe, strokes: Stroke[], method: HealMethod): Recipe {
  const ops = healOps(r)
  if (ops.length >= HEAL_MAX_OPS || strokes.length === 0) return r
  const max = ops.reduce((m, o) => {
    const k = /^h(\d+)$/.exec(o.id)
    return k ? Math.max(m, Number(k[1])) : m
  }, 0)
  const clean = strokes.map((s) => ({ mode: 'add' as const, radius: s.radius, hardness: s.hardness, pts: s.pts }))
  return withOps(r, [...ops, { id: `h${max + 1}`, enabled: true, method, strokes: clean }])
}

export function removeHealOp(r: Recipe, id: string): Recipe {
  const ops = healOps(r)
  if (!ops.some((o) => o.id === id)) return r
  return withOps(r, ops.filter((o) => o.id !== id))
}

export function toggleHealOp(r: Recipe, id: string): Recipe {
  const ops = healOps(r)
  if (!ops.some((o) => o.id === id)) return r
  return withOps(r, ops.map((o) => (o.id === id ? { ...o, enabled: !o.enabled } : o)))
}

export function setHealMethod(r: Recipe, id: string, method: HealMethod): Recipe {
  const ops = healOps(r)
  if (!ops.some((o) => o.id === id && o.method !== method)) return r
  return withOps(r, ops.map((o) => (o.id === id ? { ...o, method } : o)))
}

/**
 * Khóa ổn định của các op BẬT (có nét), theo thứ tự: đổi nó là đổi ảnh proxy đã xóa, nên giao diện tải lại proxy (spec mục 5).
 * Thứ tự JSON cố định (không phụ thuộc thứ tự khóa của đối tượng từ máy chủ). Không có op bật thì trả chuỗi rỗng.
 */
export function healKey(r: Recipe): string {
  return healOps(r)
    .filter((o) => o.enabled && o.strokes.length > 0)
    .map((o) => JSON.stringify([o.id, o.method, o.strokes.map((s) => [s.mode, s.radius, s.hardness, s.pts])]))
    .join('|')
}
