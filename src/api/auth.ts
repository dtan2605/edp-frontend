import { api } from './http'

export interface Me {
  id: string
  email: string
  is_admin: boolean
  must_change_password: boolean
  mfa_enabled: boolean
}

/** Kết quả đăng nhập: xong ngay, hoặc phải qua bước hai (vé dùng một lần, không lên URL). */
export type LoginResult =
  | { kind: 'ok'; user: Me }
  | { kind: 'mfa'; ticket: string; setup: boolean; expiresIn: number }

export interface MfaEnrollment {
  secret: string
  otpauth_url: string
  recovery_codes: string[]
}

interface RawLogin extends Partial<Me> {
  mfa_required?: boolean
  mfa_setup_required?: boolean
  ticket?: string
  expires_in?: number
}

export const getMe = () => api<Me>('GET', '/v1/auth/me')

export async function login(email: string, password: string): Promise<LoginResult> {
  const raw = await api<RawLogin>('POST', '/v1/auth/login', { email, password })
  if (raw.mfa_required || raw.mfa_setup_required) {
    return { kind: 'mfa', ticket: raw.ticket ?? '', setup: raw.mfa_setup_required === true, expiresIn: raw.expires_in ?? 0 }
  }
  return { kind: 'ok', user: raw as Me }
}

/** Bước hai khi đăng nhập: mã TOTP 6 chữ số hoặc một mã khôi phục. */
export const verifyMfa = (ticket: string, otp: string) => api<Me>('POST', '/v1/auth/mfa/verify', { ticket, otp })

/** Bắt đầu bật MFA; không có vé thì dùng phiên đang đăng nhập (người dùng thường tự bật). */
export const enrollMfa = (ticket?: string) =>
  api<MfaEnrollment>('POST', '/v1/auth/mfa/enroll', ticket ? { ticket } : {})

export const confirmMfa = (ticket: string | undefined, otp: string) =>
  api<Me>('POST', '/v1/auth/mfa/enroll/confirm', ticket ? { ticket, otp } : { otp })

export const disableMfa = (password: string, otp: string) => api<void>('POST', '/v1/auth/mfa/disable', { password, otp })

/** Nhận lời mời: mã nằm trong `location.hash`, mật khẩu do người dùng đặt. */
export const register = (token: string, password: string) => api<Me>('POST', '/v1/auth/register', { token, password })

export const logout = () => api<void>('POST', '/v1/auth/logout')
export const changePassword = (current: string, next: string) => api<void>('POST', '/v1/auth/password', { current, new: next })
