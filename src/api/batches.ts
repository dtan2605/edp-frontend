import type { AiPlanResult, PlanCheck, PlanEffect, PlanSlider } from './aiEdit'
import { api } from './http'

/** Lô xử lý nhiều ảnh (GĐ1d19, spec mục 4 và 5). Trường của `report` có thể thiếu: đọc phòng thủ. */
export type BatchStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'failed'
export type BatchItemStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped'

export interface BatchSummary {
  id: string
  status: BatchStatus
  theme_id: string | null
  theme_version: number | null
  command: string | null
  total: number
  done: number
  failed: number
  created_at: string
  finished_at: string | null
}

/** Báo cáo của một ảnh trong lô; mọi trường tùy chọn, `null` khi chưa có. */
export interface BatchReport {
  theme?: { adapt?: { rounds?: unknown[]; out_of_range?: unknown[] } | null } | null
  vision?: Partial<{ scene: string; time_of_day: string; main_light: string; people: number; subject: string; background: string; mood: string }> | null
  ai?: Partial<BatchAi> | null
  attention?: string[] | null
}

/** Phần AI của báo cáo: cùng hình với `AiPlanResult` ở phía máy chủ, chỉ các trường dùng để hiển thị. */
export interface BatchAi {
  understood: string
  sliders: PlanSlider[]
  effects: PlanEffect[]
  checks: PlanCheck[]
  outside_warning: string | null
}

export interface BatchItem {
  image_id: string
  filename: string
  position: number
  status: BatchItemStatus
  revision: number | null
  error_code: string | null
  error_detail: string | null
  report: BatchReport | null
}

export interface BatchDetail extends BatchSummary {
  items: BatchItem[]
}

/** Lỗi 422 `BATCH_INVALID`: `body.problems` liệt kê từng lỗi, có `image_id` với lỗi theo ảnh. */
export interface BatchProblem {
  code: string
  image_id?: string
}

export const BATCH_MAX_IMAGES = 25
export const BATCH_COMMAND_MAX = 300

export const createBatch = (body: { image_ids: string[]; theme_id?: string; command?: string }) => api<{ batch_id: string }>('POST', '/v1/batches', body)
export const listBatches = () => api<{ items: BatchSummary[] }>('GET', '/v1/batches')
export const getBatch = (id: string) => api<BatchDetail>('GET', `/v1/batches/${encodeURIComponent(id)}`)
export const cancelBatch = (id: string) => api<BatchDetail>('POST', `/v1/batches/${encodeURIComponent(id)}/cancel`)
export const retryBatchItem = (batchId: string, imageId: string) =>
  api<{ batch_id: string }>('POST', `/v1/batches/${encodeURIComponent(batchId)}/items/${encodeURIComponent(imageId)}/retry`)

export const isBatchFinished = (b: BatchSummary) => b.status === 'done' || b.status === 'cancelled' || b.status === 'failed'

/** Đưa phần AI của báo cáo về `AiPlanResult` để dùng lại `AiPlanView` (mảng vắng thì thành rỗng). */
export function toPlan(ai: Partial<BatchAi>): AiPlanResult {
  return {
    understood: ai.understood ?? '',
    scene: null,
    sliders: Array.isArray(ai.sliders) ? ai.sliders : [],
    effects: Array.isArray(ai.effects) ? ai.effects : [],
    skipped: [],
    unsupported: [],
    neutral: false,
    recipe_after: {},
    checks: Array.isArray(ai.checks) ? ai.checks : [],
    outside_warning: ai.outside_warning ?? null,
    timings: {},
  }
}
