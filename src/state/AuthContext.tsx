import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as authApi from '../api/auth'
import { ApiError, onApiEvent } from '../api/http'

export type AuthState = { status: 'loading' } | { status: 'anon' } | { status: 'authed'; user: authApi.Me }

interface AuthCtx {
  state: AuthState
  /** Đăng nhập; trả `{kind:'mfa'}` khi còn bước hai (vé dùng một lần). */
  signIn: (email: string, password: string) => Promise<authApi.LoginResult>
  verifyMfa: (ticket: string, otp: string) => Promise<authApi.Me>
  /** Bắt đầu bật MFA; bỏ trống vé thì dùng phiên đang đăng nhập. */
  enrollMfa: (ticket?: string) => Promise<authApi.MfaEnrollment>
  confirmMfa: (ticket: string | undefined, otp: string) => Promise<authApi.Me>
  /** Nhận lời mời và tự mở phiên. */
  register: (token: string, password: string) => Promise<authApi.Me>
  /** Đọc lại trạng thái tài khoản (sau khi bật/tắt MFA). */
  refreshMe: () => Promise<authApi.Me>
  signOut: () => Promise<void>
  /** Sau khi đổi mật khẩu thành công. */
  markPasswordChanged: () => void
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    let alive = true
    authApi
      .getMe()
      .then((user) => alive && setState({ status: 'authed', user }))
      .catch((e: unknown) => {
        if (!alive) return
        // 401 là chưa đăng nhập; lỗi mạng cũng đưa về đăng nhập (màn đó có thông báo khi gửi)
        void e
        setState({ status: 'anon' })
      })
    const offUnauthorized = onApiEvent('unauthorized', () => setState({ status: 'anon' }))
    const offPassword = onApiEvent('passwordChange', () =>
      setState((s) => (s.status === 'authed' ? { status: 'authed', user: { ...s.user, must_change_password: true } } : s)),
    )
    return () => {
      alive = false
      offUnauthorized()
      offPassword()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await authApi.login(email, password)
    if (result.kind === 'ok') setState({ status: 'authed', user: result.user })
    return result
  }, [])

  const verifyMfa = useCallback(async (ticket: string, otp: string) => {
    const user = await authApi.verifyMfa(ticket, otp)
    setState({ status: 'authed', user })
    return user
  }, [])

  const enrollMfa = useCallback((ticket?: string) => authApi.enrollMfa(ticket), [])

  const confirmMfa = useCallback(async (ticket: string | undefined, otp: string) => {
    const user = await authApi.confirmMfa(ticket, otp)
    setState({ status: 'authed', user })
    return user
  }, [])

  const register = useCallback(async (token: string, password: string) => {
    const user = await authApi.register(token, password)
    setState({ status: 'authed', user })
    return user
  }, [])

  const refreshMe = useCallback(async () => {
    const user = await authApi.getMe()
    setState({ status: 'authed', user })
    return user
  }, [])

  const signOut = useCallback(async () => {
    try {
      await authApi.logout()
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
    }
    setState({ status: 'anon' })
  }, [])

  const markPasswordChanged = useCallback(() => {
    setState((s) => (s.status === 'authed' ? { status: 'authed', user: { ...s.user, must_change_password: false } } : s))
  }, [])

  const value = useMemo(
    () => ({ state, signIn, verifyMfa, enrollMfa, confirmMfa, register, refreshMe, signOut, markPasswordChanged }),
    [state, signIn, verifyMfa, enrollMfa, confirmMfa, register, refreshMe, signOut, markPasswordChanged],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth ngoài AuthProvider')
  return v
}
