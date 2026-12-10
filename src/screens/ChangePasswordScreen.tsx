import { useId, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { changePassword } from '../api/auth'
import { apiErrorMessage } from '../api/errors'
import { AuthLayout } from '../components/AuthLayout'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { useToast } from '../state/Toast'
import { usePageTitle } from '../state/usePageTitle'

/** Đổi mật khẩu: bắt buộc khi mật khẩu là mật khẩu tạm (AC-FR-003-04), tự nguyện khi mở từ menu tài khoản. */
export function ChangePasswordScreen() {
  const { t, tk } = useI18n()
  const { state, markPasswordChanged } = useAuth()
  const navigate = useNavigate()
  const notify = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ field: 'current' | 'new' | 'repeat'; text: string } | null>(null)
  const hintId = useId()
  const errId = useId()
  usePageTitle(t('password.page'))
  const forced = state.status === 'authed' && state.user.must_change_password

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (next !== repeat) {
      setError({ field: 'repeat', text: t('password.mismatch') })
      return
    }
    setBusy(true)
    try {
      await changePassword(current, next)
      markPasswordChanged()
      notify(t('password.saved'), 'success')
      navigate('/library', { replace: true })
    } catch (err) {
      const code = (err as { code?: string }).code
      setError({ field: code === 'PASSWORD_TOO_WEAK' ? 'new' : 'current', text: apiErrorMessage(tk, err) })
    } finally {
      setBusy(false)
    }
  }

  const bad = (f: 'current' | 'new' | 'repeat') => (error?.field === f ? true : undefined)
  const described = (f: 'current' | 'new' | 'repeat', extra?: string) => [extra, error?.field === f ? errId : undefined].filter(Boolean).join(' ') || undefined

  return (
    <AuthLayout>
      <h1 className="auth-title">{t('password.title')}</h1>
      {forced ? <p className="auth-subtitle">{t('password.intro')}</p> : null}
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="pw-current">{t('password.current')}</label>
          <input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} aria-invalid={bad('current')} aria-describedby={described('current')} />
        </div>
        <div className="field">
          <label htmlFor="pw-new">{t('password.new')}</label>
          <input id="pw-new" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} aria-invalid={bad('new')} aria-describedby={described('new', hintId)} />
          <p id={hintId} className="field-hint">
            {t('password.hint')}
          </p>
        </div>
        <div className="field">
          <label htmlFor="pw-repeat">{t('password.confirm')}</label>
          <input id="pw-repeat" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-invalid={bad('repeat')} aria-describedby={described('repeat')} />
        </div>
        {error ? (
          <p id={errId} className="form-error" role="alert">
            {error.text}
          </p>
        ) : null}
        <button type="submit" className="button button-primary button-block" disabled={busy || !current || !next || !repeat}>
          {busy ? t('password.submitting') : t('password.submit')}
        </button>
        {!forced ? (
          <p className="auth-back">
            <Link to="/library">{t('common.cancel')}</Link>
          </p>
        ) : null}
      </form>
    </AuthLayout>
  )
}
