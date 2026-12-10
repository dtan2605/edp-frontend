import { useId, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { apiErrorMessage } from '../api/errors'
import { AuthLayout } from '../components/AuthLayout'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { savePendingMfa } from '../state/mfaTicket'
import { usePageTitle } from '../state/usePageTitle'

/** Đăng nhập (UC-001): một thông điệp lỗi chung gần ô nhập (`AUTH_INVALID`), không tiết lộ tài khoản có tồn tại hay đang bị khóa. */
export function LoginScreen() {
  const { t, tk } = useI18n()
  const { state, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/library'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  usePageTitle(t('login.page'))

  if (state.status === 'authed') return <Navigate to={state.user.must_change_password ? '/change-password' : from} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await signIn(email.trim(), password)
      if (result.kind === 'mfa') {
        savePendingMfa({ ticket: result.ticket, setup: result.setup })
        navigate('/mfa', { replace: true })
        return
      }
      navigate(result.user.must_change_password ? '/change-password' : from, { replace: true })
    } catch (err) {
      setError(apiErrorMessage(tk, err))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">{t('login.title')}</h1>
      <p className="auth-subtitle">{t('login.subtitle')}</p>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="login-email">{t('login.email')}</label>
          <input id="login-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
        </div>
        <div className="field">
          <label htmlFor="login-password">{t('login.password')}</label>
          <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
        </div>
        {error ? (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="button button-primary button-block" disabled={busy || !email || !password}>
          {busy ? t('login.submitting') : t('login.submit')}
        </button>
      </form>
    </AuthLayout>
  )
}
