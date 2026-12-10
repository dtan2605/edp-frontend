import { api } from './http'

/** Một mức thay đổi do mô hình chọn (spec GĐ1d8a mục 3): mức −3…+3, không phải số tuyệt đối. */
export interface AiEdit {
  scope: 'whole' | 'skin' | 'background' | 'subject'
  param: string
  band: string | null
  channel: 'hue' | 'sat' | 'lum' | null
  level: number
  /** Lý do ngắn của mô hình (v4, ≤ 60 ký tự); vắng ở phản hồi cũ. */
  reason?: string
}

/** Một đề xuất hiệu ứng do mô hình chọn (prompt v2); server đã kiểm hợp lệ. */
export interface AiFx {
  preset: string
  action: 'add' | 'remove' | 'stronger' | 'weaker'
  color: string
  from: string
  amount: 'slight' | 'moderate' | 'strong'
  /** Lý do ngắn của mô hình (v4); vắng ở phản hồi cũ. */
  reason?: string
}

/** Người trong khung (v4). `null` khi ảnh không có người. */
export interface AiPeople {
  frame_pct: number
  skin_vs_frame_stops: number
  background_vs_frame_stops: number
}

/** Chẩn đoán ảnh mà mô hình đã thấy (v4). Các nhãn là chuỗi như server trả (ví dụ `dark`, `low`, `normal`). */
export interface AiReport {
  brightness: string
  exposure_stops: number
  contrast: string
  highlights_clipped_pct: number
  shadows_clipped_pct: number
  saturation: string
  cast: string
  cast_strength: string
  people: AiPeople | null
}

/** Kết quả `POST /v1/images/{id}/ai-edit`. `neutral` nghĩa là không có gì để đổi. `effects` vắng thì coi là rỗng; `report` vắng ở phản hồi cũ. */
export interface AiEditResult {
  analysis: string
  edits: AiEdit[]
  effects?: AiFx[]
  unsupported: string[]
  neutral: boolean
  report?: AiReport | null
  photo: Record<string, unknown>
  elapsed_ms: number
}

/** Thanh đã áp (hoặc bỏ qua) trong `ai-plan` (GĐ1d18). `applied` false kèm `reason`. */
export interface PlanSlider {
  scope: string
  key: string
  from: number
  to: number
  reason: string
  applied: boolean
}

/** Hiệu ứng đã áp trong `ai-plan`; `op` là add, remove hoặc edit, `what` là tên mẫu hoặc look. */
export interface PlanEffect {
  op: string
  what: string
  reason: string
}

/** Một dòng kiểm sau khi áp; `before`/`after` là số đo, `null` khi vùng quá nhỏ để đo. */
export interface PlanCheck {
  region: string
  metric: string
  dir: number
  before: number | null
  after: number | null
  outcome: 'pass' | 'fixed' | 'fail'
  source: string
}

/** Mô tả cảnh mô hình thị giác thấy (GĐ1d18); `null` khi không có. */
export interface PlanScene {
  scene: string
  time_of_day: string
  main_light: string
  people: number
  subject: string
  background: string
  mood: string
}

/** Kết quả `POST /v1/images/{id}/ai-plan`. `recipe_after` là Recipe đã áp và kiểm, chỉ đặt vào Editor khi người dùng bấm Apply. */
export interface AiPlanResult {
  understood: string
  scene: PlanScene | null
  sliders: PlanSlider[]
  effects: PlanEffect[]
  skipped: string[]
  unsupported: string[]
  neutral: boolean
  recipe_after: Record<string, unknown>
  checks: PlanCheck[]
  outside_warning: string | null
  timings: Record<string, number>
  /** Cụm object mask mà câu lệnh này vừa tạo (CR-012); vắng thì suy từ `recipe_after`. */
  object_mask?: string | null
}

/** Nhờ máy chủ lập kế hoạch chỉnh cho một ảnh từ câu lệnh và Recipe hiện tại (GĐ1d18); không lưu gì, Editor đặt `recipe_after` khi người dùng bấm Apply. */
export const aiPlan = (imageId: string, command: string, recipe: Record<string, unknown>) =>
  api<AiPlanResult>('POST', `/v1/images/${encodeURIComponent(imageId)}/ai-plan`, { command, recipe })

/** Nhờ mô hình cục bộ đổi lệnh câu chữ thành mức thay đổi thanh; không đổi Recipe (việc áp do giao diện làm khi người dùng bấm Apply). */
export const aiEdit = (imageId: string, command: string, current: Record<string, number>) =>
  api<AiEditResult>('POST', `/v1/images/${encodeURIComponent(imageId)}/ai-edit`, { command, current, engine: 'local' })
