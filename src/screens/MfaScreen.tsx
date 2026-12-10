import { useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { ApiError } from '../api/http'
import { apiErrorMessage } from '../api/errors'
import { AuthLayout } from '../components/AuthLayout'
import { MfaEnrollPanel } from '../components/MfaEnrollPanel'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { clearPendingMfa, readPendingMfa } from '../state/mfaTicket'
import { usePageTitle } from '../state/usePageTitle'

/**
 * Bước hai khi đăng nhập (spec GĐ1d23 mục 9): nhập mã TOTP hoặc mã khôi phục;
 * lần đầu của quản trị thì hiện khóa thiết lập và 10 mã khôi phục trước khi xác nhận.
 * Vé nằm trong `sessionStorage`, không lên URL.
 */
export function MfaScreen() {
  const { t, tk } = useI18n()
  const { state, verifyMfa } = useAuth()
  const navigate = useNavigate()
  const [pending] = useState(readPendingMfa)
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  usePageTitle(t('mfa.page'))

  const done = (mustChange: boolean) => {
    clearPendingMfa()
    navigate(mustChange ? '/change-password' : '/library', { replace: true })
  }

  if (state.status === 'authed') return <Navigate to={state.user.must_change_password ? '/change-password' : '/library'} replace />

  if (!pending) {
    return (
      <AuthLayout>
        <h1 className="auth-title">{t('mfa.title')}</h1>
        <p className="auth-subtitle">{t('mfa.ticketExpired')}</p>
        <Link className="button button-primary button-block" to="/login">
          {t('mfa.backToLogin')}
        </Link>
      </AuthLayout>
    )
  }

  if (pending.setup) {
    return (
      <AuthLayout>
        <h1 className="auth-title">{t('mfa.enrollTitle')}</h1>
        <MfaEnrollPanel ticket={pending.ticket} onDone={(u) => done(u.must_change_password)} />
      </AuthLayout>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const user = await verifyMfa(pending.ticket, otp.trim())
      done(user.must_change_password)
    } catch (err) {
      setError(apiErrorMessage(tk, err))
      if (err instanceof ApiError && (err.code === 'MFA_TICKET_INVALID' || err.code === 'AUTH_REQUIRED')) clearPendingMfa()
      setOtp('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">{t('mfa.title')}</h1>
      <p className="auth-subtitle">{t('mfa.verifyIntro')}</p>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="mfa-code">{t('mfa.codeLabel')}</label>
          <input
            id="mfa-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            aria-describedby={`${errorId}-hint${error ? ` ${errorId}` : ''}`}
            aria-invalid={error ? true : undefined}
            required
          />
          <p id={`${errorId}-hint`} className="field-hint">
            {t('mfa.codeHint')}
          </p>
        </div>
        {error ? (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="button button-primary button-block" disabled={busy || otp.trim().length < 6}>
          {busy ? t('mfa.verifying') : t('mfa.verify')}
        </button>
      </form>
      <p className="auth-back">
        <Link to="/login" onClick={() => clearPendingMfa()}>
          {t('mfa.backToLogin')}
        </Link>
      </p>
    </AuthLayout>
  )
}
