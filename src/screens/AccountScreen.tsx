import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { disableMfa } from '../api/auth'
import { apiErrorMessage } from '../api/errors'
import { AppShell } from '../components/AppShell'
import { MfaEnrollPanel } from '../components/MfaEnrollPanel'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { usePageTitle } from '../state/usePageTitle'
import { useToast } from '../state/Toast'

/** Tài khoản (FR-047): trạng thái MFA, tự bật/tắt; quản trị thấy ghi chú "bắt buộc". */
export function AccountScreen() {
  const { t, tk } = useI18n()
  const { state, refreshMe } = useAuth()
  const notify = useToast()
  const [enabling, setEnabling] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  usePageTitle(t('account.page'))

  if (state.status !== 'authed') return null
  const user = state.user

  const closeDisable = () => {
    setDisabling(false)
    setPassword('')
    setOtp('')
    setError(null)
  }

  const submitDisable = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await disableMfa(password, otp.trim())
      await refreshMe()
      closeDisable()
      notify(t('account.disabled'), 'success')
    } catch (err) {
      setError(apiErrorMessage(tk, err))
      setOtp('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppShell email={user.email}>
      <div className="page-head">
        <h1>{t('account.title')}</h1>
      </div>
      <section className="account-card" aria-labelledby="account-facts">
        <h2 id="account-facts" className="section-title">
          {t('account.title')}
        </h2>
        <dl className="facts">
          <dt>{t('account.email')}</dt>
          <dd>{user.email}</dd>
          <dt>{t('account.role')}</dt>
          <dd>{user.is_admin ? t('account.roleAdmin') : t('account.roleUser')}</dd>
          <dt>{t('account.mfa')}</dt>
          <dd>
            {user.mfa_enabled ? t('account.mfaOn') : t('account.mfaOff')}
            {user.is_admin ? <span className="hint"> · {t('account.mfaRequired')}</span> : null}
          </dd>
        </dl>
        <div className="account-actions">
          {user.mfa_enabled ? (
            user.is_admin ? (
              <p className="hint">{t('account.mfaRequired')}</p>
            ) : (
              <button type="button" className="button button-danger" onClick={() => setDisabling(true)}>
                {t('account.disable')}
              </button>
            )
          ) : (
            <button type="button" className="button button-primary" onClick={() => setEnabling(true)}>
              {t('account.enable')}
            </button>
          )}
          <Link className="button button-quiet" to="/library">
            {t('account.back')}
          </Link>
        </div>
      </section>

      {enabling ? (
        <section className="account-card" aria-labelledby="account-enroll">
          <h2 id="account-enroll" className="section-title">
            {t('account.enable')}
          </h2>
          <MfaEnrollPanel
            onCancel={() => setEnabling(false)}
            onDone={() => {
              setEnabling(false)
              void refreshMe()
              notify(t('account.enabled'), 'success')
            }}
          />
        </section>
      ) : null}

      {disabling ? (
        <section className="account-card" aria-labelledby="account-disable">
          <h2 id="account-disable" className="section-title">
            {t('account.disableTitle')}
          </h2>
          <p>{t('account.disableBody')}</p>
          <form onSubmit={submitDisable} noValidate>
            <div className="field">
              <label htmlFor="account-password">{t('account.password')}</label>
              <input
                id="account-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="account-otp">{t('account.otp')}</label>
              <input
                id="account-otp"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                required
              />
            </div>
            {error ? (
              <p id={errorId} className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="account-actions">
              <button type="submit" className="button button-danger" disabled={busy || !password || otp.trim().length < 6}>
                {busy ? t('account.disabling') : t('account.disable')}
              </button>
              <button type="button" className="button" disabled={busy} onClick={closeDisable}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </AppShell>
  )
}
