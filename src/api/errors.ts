import { ApiError } from './http'

/** Mã lỗi đã có bản dịch (`error.<mã>`). Mã khác dùng thông điệp chung kèm mã và `request_id` để báo lỗi. */
const KNOWN = new Set([
  'AUTH_INVALID',
  'AUTH_REQUIRED',
  'PASSWORD_TOO_WEAK',
  'UPLOAD_TOO_LARGE',
  'QUOTA_EXCEEDED',
  'UPLOAD_NOT_RAW', 'UPLOAD_UNSUPPORTED_FORMAT',
  'STORAGE_FULL',
  'UPLOAD_ABORTED',
  'UPLOAD_MALFORMED',
  'UPLOAD_EMPTY',
  'RAW_UNSUPPORTED',
  'RAW_DECODE_LIMIT',
  'INGEST_IO',
  'RETRY_NOT_ALLOWED',
  'NOT_FOUND',
  'NETWORK',
  'IMAGE_NOT_READY',
  'THEME_NOT_FOUND',
  'THEME_NAME_INVALID',
  'THEME_NAME_EXISTS',
  'THEME_LIMIT_REACHED',
  'THEME_UPDATE_EMPTY',
  'RECIPE_INVALID',
  'MODEL_UNAVAILABLE',
  'AUTO_EDIT_IN_PROGRESS',
  'AUTO_EDIT_FAILED',
  'NO_RECIPE',
  'PREVIEW_SIZE_INVALID',
  'GPU_UNAVAILABLE',
  'EXPORT_NOT_READY',
  'EXPORT_FAILED',
  'EXPORT_EXPIRED',
  'EXPORT_TOO_LARGE',
  'EXPORT_OOM',
  'EXPORT_INVALID_COLORSPACE',
  'EXPORT_RECIPE_INVALID',
  'EXPORT_MASK',
  'EXPORT_RENDER',
  'EXPORT_CUBE',
  'EXPORT_TIMEOUT',
  'EXPORT_IO',
  'DESCRIPTION_INVALID',
  'LLM_UNAVAILABLE',
  'LLM_BUSY',
  'LLM_TIMEOUT',
  'LLM_BAD_OUTPUT',
  'THEME_OFFSET_INVALID',
  'COMMAND_INVALID',
  'AI_ENGINE_UNAVAILABLE',
  'RATE_LIMITED',
  'MFA_INVALID',
  'MFA_REQUIRED',
  'MFA_TICKET_INVALID',
  'MFA_LOCKED',
  'MFA_REQUIRED_FOR_ADMIN',
  'TOKEN_INVALID',
  'TOKEN_REUSED',
  'INVITE_INVALID',
  'INVITE_LIMIT',
  'EMAIL_EXISTS',
  'EMAIL_INVALID',
  'AUTH_NOT_CONFIGURED',
  'AUTH_INSECURE_TRANSPORT',
  'CANNOT_RESET_SELF_MFA',
  'FORBIDDEN',
])

type Tk = (key: string, params?: Record<string, string | number>) => string

export function errorMessage(tk: Tk, code: string, requestId?: string, camera?: string): string {
  if (code === 'RAW_UNSUPPORTED' && camera) return tk('error.RAW_UNSUPPORTED_CAMERA', { camera })
  if (KNOWN.has(code)) return tk(`error.${code}`)
  return requestId ? tk('error.GENERIC', { code, request: requestId }) : tk('error.GENERIC_NOREQ', { code })
}

export function apiErrorMessage(tk: Tk, e: unknown): string {
  if (e instanceof ApiError) return errorMessage(tk, e.code, e.requestId)
  return errorMessage(tk, 'NETWORK')
}
