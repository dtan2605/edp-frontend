import { apiUrl } from './http'

/** Địa chỉ ảnh xem trước do máy chủ render (spec GĐ1d6b mục 4.2). Dùng thẳng trong `<img src>`. */
export const PREVIEW_SIZE = 1280
export const THEME_PREVIEW_SIZE = 640

const enc = encodeURIComponent

/** Ảnh theo Recipe đã lưu (`revision` chỉ để đổi địa chỉ khi revision đổi) hoặc ảnh "Trước" (`base`). */
export function previewUrl(imageId: string, opts: { size?: number; base?: boolean; revision?: number } = {}): string {
  const size = opts.size ?? PREVIEW_SIZE
  let u = apiUrl(`/v1/images/${enc(imageId)}/preview?size=${size}`)
  if (opts.base) u += '&base=1'
  else if (opts.revision !== undefined) u += `&r=${opts.revision}`
  return u
}

/** Xem trước một chủ đề trên ảnh (không lưu); `version` để đổi địa chỉ khi chủ đề đổi version; `attempt` để thử lại. */
export function themePreviewUrl(imageId: string, themeId: string, version: number, attempt = 0, size = THEME_PREVIEW_SIZE): string {
  return apiUrl(`/v1/images/${enc(imageId)}/theme-preview/${enc(themeId)}?size=${size}&v=${version}${attempt ? `&t=${attempt}` : ''}`)
}
