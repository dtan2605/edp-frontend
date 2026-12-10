import { useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { ApiError } from '../api/http'
import { apiErrorMessage } from '../api/errors'
import { AuthLayout } from '../components/AuthLayout'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { usePageTitle } from '../state/usePageTitle'

/** Mã lời mời nằm trong `location.hash` (không gửi lên máy chủ dưới dạng truy vấn, không vào log). */
function tokenFromHash(): string {
  return window.location.hash.replace(/^#/, '').trim()
}

/** Nhận lời mời (FR-046): đặt mật khẩu hai lần rồi tự đăng nhập. */
export function RegisterScreen() {
  const { t, tk } = useI18n()
  const { state, register } = useAuth()
  const navigate = useNavigate()
  const [token] = useState(tokenFromHash)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const hintId = useId()
  usePageTitle(t('register.page'))

  if (state.status === 'authed') return <Navigate to={state.user.must_change_password ? '/change-password' : '/library'} replace />

  if (!token) {
    return (
      <AuthLayout>
        <h1 className="auth-title">{t('register.title')}</h1>
        <p className="auth-subtitle">{t('register.missing')}</p>
        <Link className="button button-primary button-block" to="/login">
          {t('mfa.backToLogin')}
        </Link>
      </AuthLayout>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== repeat) {
      setError(t('register.mismatch'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const user = await register(token, password)
      navigate(user.must_change_password ? '/change-password' : '/library', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'INVITE_INVALID' ? t('register.invalid') : apiErrorMessage(tk, err))
      setPassword('')
      setRepeat('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">{t('register.title')}</h1>
      <p className="auth-subtitle">{t('register.intro')}</p>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="register-password">{t('register.password')}</label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ''}`}
            aria-invalid={error ? true : undefined}
          />
          <p id={hintId} className="field-hint">
            {t('register.hint')}
          </p>
        </div>
        <div className="field">
          <label htmlFor="register-repeat">{t('register.confirm')}</label>
          <input
            id="register-repeat"
            type="password"
            autoComplete="new-password"
            required
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        </div>
        {error ? (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="button button-primary button-block" disabled={busy || !password || !repeat}>
          {busy ? t('register.submitting') : t('register.submit')}
        </button>
      </form>
    </AuthLayout>
  )
}
