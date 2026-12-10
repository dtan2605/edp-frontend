/** Lớp gọi API chung (spec GĐ1d6a mục 4.5): tự thêm `X-EDP-Request`, đọc lỗi `{code, message, request_id}`, phát sự kiện hết phiên và ép đổi mật khẩu. */

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly requestId?: string,
    /** Thân JSON của phản hồi lỗi (để đọc trường kèm theo như `current` của 409 `REVISION_CONFLICT`). */
    public readonly body?: Record<string, unknown>,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

type Listener = () => void
const listeners: Record<'unauthorized' | 'passwordChange', Set<Listener>> = { unauthorized: new Set(), passwordChange: new Set() }

const apiOrigin = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '') ?? ''

/** Builds an API URL while keeping local development on the Vite proxy. */
export function apiUrl(path: string): string {
  return apiOrigin ? `${apiOrigin}${path}` : path
}

/** Đăng ký nghe sự kiện; trả hàm hủy đăng ký. */
export function onApiEvent(name: 'unauthorized' | 'passwordChange', fn: Listener): () => void {
  listeners[name].add(fn)
  return () => listeners[name].delete(fn)
}

function emit(name: 'unauthorized' | 'passwordChange') {
  listeners[name].forEach((f) => f())
}

/** Chuyển phản hồi lỗi thành `ApiError` và phát sự kiện toàn cục khi cần. */
export function errorFrom(status: number, body: unknown): ApiError {
  const b = (body && typeof body === 'object' ? body : {}) as { code?: unknown; request_id?: unknown }
  const code = typeof b.code === 'string' ? b.code : `HTTP_${status}`
  const err = new ApiError(code, status, typeof b.request_id === 'string' ? b.request_id : undefined, body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)
  if (code === 'AUTH_REQUIRED') emit('unauthorized')
  if (code === 'PASSWORD_CHANGE_REQUIRED') emit('passwordChange')
  return err
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') headers['X-EDP-Request'] = '1'
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(apiUrl(path), { method, headers, credentials: apiOrigin ? 'include' : 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError('NETWORK', 0)
  }
  if (res.status === 204) return undefined as T
  let data: unknown = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!res.ok) throw errorFrom(res.status, data)
  return data as T
}
