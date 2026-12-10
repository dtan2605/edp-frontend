import { api } from './http'

export interface AutoEditStarted {
  job_id: string
  image_id: string
  theme_id: string
  theme_version: number
}

/** Áp chủ đề (auto-edit): 202 kèm job. `force` đặt khi người dùng đồng ý thay chỉnh sửa tay (409 `RECIPE_HAS_MANUAL_EDITS`). */
export const startAutoEdit = (imageId: string, themeId: string, force = false) =>
  api<AutoEditStarted>('POST', `/v1/images/${encodeURIComponent(imageId)}/auto-edit`, { theme_id: themeId, force })
