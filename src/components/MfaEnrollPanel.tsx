import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { Me, MfaEnrollment } from '../api/auth'
import { apiErrorMessage } from '../api/errors'
import { useI18n } from '../i18n'
import { copyText, downloadText } from '../lib/files'
import { useAuth } from '../state/AuthContext'

interface Props {
  /** Vé `enroll` của lần đăng nhập đầu (quản trị); bỏ trống khi dùng phiên đang đăng nhập. */
  ticket?: string
  onDone: (user: Me) => void
  onCancel?: () => void
}

/**
 * Bật MFA: hiện khóa thiết lập, liên kết `otpauth://` và 10 mã khôi phục (chỉ một lần),
 * rồi xác nhận bằng mã 6 chữ số. Dùng chung cho màn `/mfa` (quản trị lần đầu) và `/account`.
 */
export function MfaEnrollPanel({ ticket, onDone, onCancel }: Props) {
  const { t, tk } = useI18n()
  const { enrollMfa, confirmMfa } = useAuth()
  const [data, setData] = useState<MfaEnrollment | null>(null)
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const started = useRef(false)
  const errorId = useId()

  useEffect(() => {
    if (started.current) return
    started.current = true
    let alive = true
    enrollMfa(ticket)
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(apiErrorMessage(tk, e)))
    return () => {
      alive = false
    }
  }, [enrollMfa, ticket, tk])

  const copy = async (text: string) => {
    const ok = await copyText(text)
    setNotice(ok ? t('mfa.copied') : t('mfa.copyFailed'))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onDone(await confirmMfa(ticket, otp.trim()))
    } catch (err) {
      setError(apiErrorMessage(tk, err))
      setOtp('')
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div>
        <p className="hint">{error ? null : t('mfa.loading')}</p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {error && onCancel ? (
          <button type="button" className="button" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        ) : null}
      </div>
    )
  }

  const codesText = `${t('mfa.recoveryTitle')} — ${data.otpauth_url}\n\n${data.recovery_codes.join('\n')}\n`

  return (
    <div className="mfa-enroll">
      <p className="hint">{t('mfa.enrollIntro')}</p>
      <div className="field">
        <p className="field-label">{t('mfa.secretLabel')}</p>
        <code className="mfa-secret">{data.secret}</code>
        <div className="mfa-actions">
          <button type="button" className="button button-quiet" onClick={() => void copy(data.secret)}>
            {t('mfa.copySecret')}
          </button>
          <a className="button button-quiet" href={data.otpauth_url}>
            {t('mfa.otpauth')}
          </a>
        </div>
      </div>
      <div className="field">
        <span className="field-label">{t('mfa.recoveryTitle')}</span>
        <p className="field-hint">{t('mfa.recoveryHint')}</p>
        <ul className="recovery-codes">
          {data.recovery_codes.map((c) => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ul>
        <div className="mfa-actions">
          <button type="button" className="button button-quiet" onClick={() => void copy(data.recovery_codes.join('\n'))}>
            {t('mfa.copyCodes')}
          </button>
          <button type="button" className="button button-quiet" onClick={() => void downloadText('edp-recovery-codes.txt', codesText)}>
            {t('mfa.downloadCodes')}
          </button>
        </div>
      </div>
      {notice ? (
        <p className="hint" role="status">
          {notice}
        </p>
      ) : null}
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="mfa-enroll-code">{t('mfa.codeLabel')}</label>
          <input
            id="mfa-enroll-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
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
        <div className="mfa-actions">
          <button type="submit" className="button button-primary" disabled={busy || otp.trim().length < 6}>
            {busy ? t('mfa.confirming') : t('mfa.confirm')}
          </button>
          {onCancel ? (
            <button type="button" className="button" disabled={busy} onClick={onCancel}>
              {t('common.cancel')}
            </button>
          ) : null}
        </div>
      </form>
    </div>
  )
}
