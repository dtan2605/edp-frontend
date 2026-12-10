import type { ColorSpace, ExportBody, ExportFormat } from '../api/exports'
import type { ImageItem } from '../api/images'

/** Quy tắc tùy chọn xuất (spec GĐ1d6b mục 4.4, theo API d5d và d1b). Thuần, không phụ thuộc giao diện. */

export const FORMATS: ExportFormat[] = ['jpeg', 'png8', 'png16', 'webp', 'tiff16']
export const SPACES: ColorSpace[] = ['srgb', 'display_p3', 'adobe_rgb', 'prophoto', 'rec2020']
const NARROW: ColorSpace[] = ['srgb', 'display_p3', 'adobe_rgb']

/** JPEG, PNG-8 và WebP chỉ nhận sRGB, Display P3, AdobeRGB; TIFF 16-bit và PNG-16 nhận mọi đích. */
export const spacesFor = (f: ExportFormat): ColorSpace[] => (f === 'png16' || f === 'tiff16' ? SPACES : NARROW)
export const hasQuality = (f: ExportFormat) => f === 'jpeg' || f === 'webp'
export const defaultQuality = (f: ExportFormat) => (f === 'jpeg' ? 92 : 90)
export const MIN_LONG_EDGE = 64
export const CUBE_SIZE_MIN = 2
export const CUBE_SIZE_MAX = 65

export interface ExportForm {
  format: ExportFormat
  colorSpace: ColorSpace
  quality: string
  maxLongEdge: string
  cube: boolean
  cubeSize: string
}

/** Mặc định: JPEG, sRGB (đề xuất của trợ lý, giống mặc định của `edp-auto`). */
export const DEFAULT_FORM: ExportForm = { format: 'jpeg', colorSpace: 'srgb', quality: '92', maxLongEdge: '', cube: false, cubeSize: '33' }

/** Đổi định dạng: không gian màu không hợp lệ về sRGB; chất lượng về mặc định của định dạng mới. */
export function setFormat(form: ExportForm, format: ExportFormat): ExportForm {
  const colorSpace = spacesFor(format).includes(form.colorSpace) ? form.colorSpace : 'srgb'
  const quality = hasQuality(format) ? String(defaultQuality(format)) : form.quality
  return { ...form, format, colorSpace, quality }
}

export type FormError = 'quality' | 'maxLongEdge' | 'cubeSize'

const isInt = (s: string) => /^\d+$/.test(s.trim())

export function validate(form: ExportForm): FormError[] {
  const errors: FormError[] = []
  if (hasQuality(form.format)) {
    const q = Number(form.quality)
    if (!isInt(form.quality) || q < 1 || q > 100) errors.push('quality')
  }
  if (form.maxLongEdge.trim() !== '' && (!isInt(form.maxLongEdge) || Number(form.maxLongEdge) < MIN_LONG_EDGE)) errors.push('maxLongEdge')
  if (form.cube) {
    const c = Number(form.cubeSize)
    if (!isInt(form.cubeSize) || c < CUBE_SIZE_MIN || c > CUBE_SIZE_MAX) errors.push('cubeSize')
  }
  return errors
}

/** Thân yêu cầu từ biểu mẫu đã hợp lệ: chỉ gửi trường áp dụng được cho định dạng. */
export function buildBody(imageIds: string[], form: ExportForm): ExportBody {
  const body: ExportBody = { image_ids: imageIds, format: form.format, color_space: form.colorSpace }
  if (hasQuality(form.format)) body.quality = Number(form.quality)
  if (form.maxLongEdge.trim() !== '') body.max_long_edge = Number(form.maxLongEdge)
  if (form.cube) {
    body.cube = true
    body.cube_size = Number(form.cubeSize)
  }
  return body
}

export type Exclusion = 'notFound' | 'notReady' | 'noRecipe'

/** Lý do một ảnh không xuất được (loại khỏi danh sách trước khi gửi, vì API từ chối cả yêu cầu nếu lẫn ảnh như vậy); `null` nếu xuất được. */
export function exclusionOf(img: ImageItem | null): Exclusion | null {
  if (!img) return 'notFound'
  if (img.status !== 'ready') return 'notReady'
  if (img.revision < 1) return 'noRecipe'
  return null
}

export const MAX_EXPORT_IMAGES = 100
