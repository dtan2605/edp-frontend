import { sameRecipe, type Recipe } from './recipeEdit'

/**
 * Máy trạng thái của Editor (spec GĐ1d6c1 mục 4.1 và 4.5): Recipe đang chỉnh, ngăn xếp hoàn tác và làm lại, trạng thái lưu, xung đột.
 * Thuần (reducer): không gọi mạng, không đếm giờ; `useAutosave` đọc trạng thái này để quyết định khi nào lưu.
 */

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'error'

export interface Conflict {
  revision: number
  recipe: Recipe
}

export interface EditorState {
  /** Recipe đang chỉnh (có thể chưa lưu). */
  recipe: Recipe
  /** Revision mới nhất của máy chủ mà client biết; dùng làm `base_revision` khi lưu. */
  baseRevision: number
  /** Recipe của `baseRevision` (đã lưu). */
  saved: Recipe
  past: Recipe[]
  future: Recipe[]
  /** Recipe trước khi bắt đầu một cử chỉ kéo (null khi không đang kéo). */
  gesture: Recipe | null
  save: SaveStatus
  /** Recipe đang được gửi (để biết người dùng có sửa thêm trong lúc lưu không). */
  inFlight: Recipe | null
  conflict: Conflict | null
  /** Trường bị máy chủ kẹp ở lần lưu gần nhất (rỗng nếu không). */
  clamped: string[]
}

export const HISTORY_LIMIT = 100

export type Action =
  | { type: 'load'; recipe: Recipe; revision: number }
  /** Sửa trong lúc kéo: không ghi lịch sử; `gesture` giữ Recipe trước khi kéo. */
  | { type: 'drag'; recipe: Recipe }
  /** Kết thúc cử chỉ kéo: ghi một bước hoàn tác nếu Recipe đã đổi. */
  | { type: 'commit' }
  /** Sửa một lần (nhập số, phím, nhấp đúp, đổi chế độ): một bước hoàn tác. */
  | { type: 'edit'; recipe: Recipe }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saveStarted' }
  | { type: 'saveOk'; revision: number; recipe: Recipe; clamped: string[] }
  | { type: 'saveOffline' }
  | { type: 'saveError' }
  | { type: 'conflict'; current: Conflict }
  | { type: 'keepMine' }
  | { type: 'useLatest' }
  /** Khôi phục một revision (đã gọi API): Recipe mới là kết quả, revision mới là `revision`. */
  | { type: 'restored'; revision: number; recipe: Recipe }
  | { type: 'dismissClamped' }
  /** Thử lưu lại ngay sau khi ngoại tuyến (trình duyệt báo có mạng). */
  | { type: 'retry' }

export function initialState(recipe: Recipe, revision: number): EditorState {
  return { recipe, baseRevision: revision, saved: recipe, past: [], future: [], gesture: null, save: 'saved', inFlight: null, conflict: null, clamped: [] }
}

const pushPast = (past: Recipe[], r: Recipe): Recipe[] => [...past, r].slice(-HISTORY_LIMIT)

/** Trạng thái lưu sau khi Recipe đổi: `dirty` nếu khác bản đã lưu, ngược lại `saved` (trừ khi đang lưu, ngoại tuyến hay xung đột). */
function afterChange(s: EditorState, recipe: Recipe): SaveStatus {
  if (s.save === 'saving' || s.save === 'conflict') return s.save
  if (sameRecipe(recipe, s.saved)) return 'saved'
  return s.save === 'offline' ? 'offline' : 'dirty'
}

export function reducer(s: EditorState, a: Action): EditorState {
  switch (a.type) {
    case 'load':
      return initialState(a.recipe, a.revision)
    case 'drag': {
      if (sameRecipe(a.recipe, s.recipe)) return s
      return { ...s, gesture: s.gesture ?? s.recipe, recipe: a.recipe, save: afterChange(s, a.recipe) }
    }
    case 'commit': {
      if (!s.gesture) return s
      const changed = !sameRecipe(s.gesture, s.recipe)
      return { ...s, gesture: null, past: changed ? pushPast(s.past, s.gesture) : s.past, future: changed ? [] : s.future, save: afterChange(s, s.recipe) }
    }
    case 'edit': {
      if (sameRecipe(a.recipe, s.recipe)) return s
      return { ...s, past: pushPast(s.past, s.recipe), future: [], gesture: null, recipe: a.recipe, save: afterChange(s, a.recipe) }
    }
    case 'undo': {
      if (s.past.length === 0) return s
      const prev = s.past[s.past.length - 1]
      return { ...s, past: s.past.slice(0, -1), future: [s.recipe, ...s.future], gesture: null, recipe: prev, save: afterChange(s, prev) }
    }
    case 'redo': {
      if (s.future.length === 0) return s
      const [next, ...rest] = s.future
      return { ...s, past: pushPast(s.past, s.recipe), future: rest, gesture: null, recipe: next, save: afterChange(s, next) }
    }
    case 'saveStarted':
      return { ...s, save: 'saving', inFlight: s.recipe }
    case 'saveOk': {
      const sent = s.inFlight
      const unchanged = sent !== null && sameRecipe(sent, s.recipe)
      // máy chủ có thể kẹp giá trị: nếu người dùng không sửa thêm thì lấy bản đã kẹp
      const recipe = unchanged ? a.recipe : s.recipe
      return { ...s, baseRevision: a.revision, saved: a.recipe, recipe, inFlight: null, save: sameRecipe(recipe, a.recipe) ? 'saved' : 'dirty', clamped: a.clamped }
    }
    case 'saveOffline':
      return { ...s, save: 'offline', inFlight: null }
    case 'saveError':
      return { ...s, save: 'error', inFlight: null }
    case 'conflict':
      return { ...s, save: 'conflict', inFlight: null, conflict: a.current }
    case 'keepMine': {
      if (!s.conflict) return s
      return { ...s, baseRevision: s.conflict.revision, saved: s.conflict.recipe, conflict: null, save: sameRecipe(s.recipe, s.conflict.recipe) ? 'saved' : 'dirty' }
    }
    case 'useLatest': {
      if (!s.conflict) return s
      return initialState(s.conflict.recipe, s.conflict.revision)
    }
    case 'restored':
      return { ...s, past: pushPast(s.past, s.recipe), future: [], gesture: null, recipe: a.recipe, saved: a.recipe, baseRevision: a.revision, save: 'saved', inFlight: null, conflict: null, clamped: [] }
    case 'dismissClamped':
      return s.clamped.length ? { ...s, clamped: [] } : s
    case 'retry':
      return s.save === 'offline' ? { ...s, save: 'dirty' } : s
  }
}

export const canUndo = (s: EditorState) => s.past.length > 0 && !s.gesture
export const canRedo = (s: EditorState) => s.future.length > 0 && !s.gesture

/** Có thay đổi cần lưu và nên bắt đầu lưu (không đang kéo, không đang lưu, không xung đột). `offline` và `error` được thử lại khi gọi tiếp. */
export function needsSave(s: EditorState): boolean {
  return !s.gesture && !s.conflict && s.save !== 'saving' && !sameRecipe(s.recipe, s.saved)
}
