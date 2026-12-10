import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router'
import * as adminApi from '../api/admin'
import { apiErrorMessage } from '../api/errors'
import { AppShell } from '../components/AppShell'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useI18n } from '../i18n'
import { copyText } from '../lib/files'
import { useAuth } from '../state/AuthContext'
import { usePageTitle } from '../state/usePageTitle'
import { useToast } from '../state/Toast'

/** Quản trị (FR-048): người dùng + đặt lại MFA; lời mời + liên kết + trạng thái email + thu hồi. */
export function AdminScreen() {
  const { t, tk, date } = useI18n()
  const { state } = useAuth()
  const notify = useToast()
  const [users, setUsers] = useState<adminApi.AdminUser[] | null>(null)
  const [invites, setInvites] = useState<adminApi.Invite[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<adminApi.CreatedInvite | null>(null)
  const [copied, setCopied] = useState(false)
  const [resetTarget, setResetTarget] = useState<adminApi.AdminUser | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<adminApi.Invite | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  usePageTitle(t('admin.page'))

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [u, i] = await Promise.all([adminApi.listUsers(), adminApi.listInvites()])
      setUsers(u.items)
      setInvites(i.items)
    } catch (err) {
      setLoadError(apiErrorMessage(tk, err))
    }
  }, [tk])

  const me = state.status === 'authed' ? state.user : null
  const isAdmin = me?.is_admin === true

  useEffect(() => {
    if (isAdmin) void load()
  }, [isAdmin, load])

  if (!me) return null
  if (!isAdmin) return <Navigate to="/library" replace />

  const submitInvite = async (e: FormEvent) => {
    e.preventDefault()
    setCreating(true)
    setError(null)
    setCreated(null)
    setCopied(false)
    try {
      const made = await adminApi.createInvite(email.trim())
      setCreated(made)
      setEmail('')
      setInvites((cur) => [
        { id: made.id, email: made.email, created_at: new Date().toISOString(), expires_at: made.expires_at, status: 'pending', email_sent: made.email_sent },
        ...(cur ?? []),
      ])
      notify(t('admin.inviteCreated', { email: made.email }), 'success')
    } catch (err) {
      setError(apiErrorMessage(tk, err))
    } finally {
      setCreating(false)
    }
  }

  const copyLink = async () => {
    if (!created) return
    setCopied(await copyText(created.link))
  }

  const confirmReset = async () => {
    if (!resetTarget) return
    setBusy(true)
    setError(null)
    try {
      await adminApi.resetMfa(resetTarget.id)
      notify(t('admin.resetDone', { email: resetTarget.email }), 'success')
      setResetTarget(null)
      await load()
    } catch (err) {
      setError(apiErrorMessage(tk, err))
    } finally {
      setBusy(false)
    }
  }

  const confirmRevoke = async () => {
    if (!revokeTarget) return
    setBusy(true)
    setError(null)
    try {
      await adminApi.revokeInvite(revokeTarget.id)
      setInvites((cur) => (cur ?? []).map((i) => (i.id === revokeTarget.id ? { ...i, status: 'revoked' } : i)))
      notify(t('admin.revoked'), 'success')
      setRevokeTarget(null)
    } catch (err) {
      setError(apiErrorMessage(tk, err))
    } finally {
      setBusy(false)
    }
  }

  const statusLabel = (s: adminApi.InviteStatus) => tk(`admin.status.${s}`)

  return (
    <AppShell email={me.email}>
      <div className="page-head">
        <h1>{t('admin.title')}</h1>
      </div>
      {loadError ? (
        <div className="banner banner-error" role="alert">
          {loadError}{' '}
          <button type="button" className="button button-quiet" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </div>
      ) : null}

      <section className="admin-card" aria-labelledby="admin-users">
        <h2 id="admin-users" className="section-title">
          {t('admin.users')}
        </h2>
        <p className="hint">{t('admin.usersHint')}</p>
        {users === null ? <p className="hint">{t('common.loading')}</p> : null}
        {users ? (
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.user')}</th>
                <th scope="col">{t('admin.mfa')}</th>
                <th scope="col">
                  <span className="visually-hidden">{t('admin.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.email}
                    {u.id === me.id ? <span className="hint"> · {t('admin.self')}</span> : null}
                    {u.is_admin ? <span className="badge"> {t('account.roleAdmin')}</span> : null}
                  </td>
                  <td>{u.mfa_enabled ? t('account.mfaOn') : t('account.mfaOff')}</td>
                  <td>
                    <button
                      type="button"
                      className="button button-quiet"
                      disabled={u.id === me.id || !u.mfa_enabled}
                      onClick={() => setResetTarget(u)}
                    >
                      {t('admin.resetMfa')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <section className="admin-card" aria-labelledby="admin-invites">
        <h2 id="admin-invites" className="section-title">
          {t('admin.invites')}
        </h2>
        <p className="hint">{t('admin.invitesHint')}</p>
        <form onSubmit={submitInvite} className="admin-invite-form" noValidate>
          <div className="field">
            <label htmlFor="admin-invite-email">{t('admin.inviteEmail')}</label>
            <input
              id="admin-invite-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              required
            />
          </div>
          <button type="submit" className="button button-primary" disabled={creating || !email.trim()}>
            {creating ? t('admin.inviting') : t('admin.invite')}
          </button>
        </form>
        {error ? (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        {created ? (
          <div className="invite-created">
            <p>{t('admin.inviteCreated', { email: created.email })}</p>
            <p className="hint">{created.email_sent ? t('admin.emailSent') : t('admin.emailNotSent')}</p>
            <div className="invite-link-row">
              <code className="invite-link">{created.link}</code>
              <button type="button" className="button button-quiet" onClick={() => void copyLink()}>
                {t('admin.copyLink')}
              </button>
            </div>
            {copied ? (
              <p className="hint" role="status">
                {t('mfa.copied')}
              </p>
            ) : null}
          </div>
        ) : null}

        {invites === null ? <p className="hint">{t('common.loading')}</p> : null}
        {invites && invites.length === 0 ? <p className="section-empty">{t('admin.noInvites')}</p> : null}
        {invites && invites.length > 0 ? (
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.email')}</th>
                <th scope="col">{t('admin.status')}</th>
                <th scope="col">{t('admin.expires')}</th>
                <th scope="col">
                  <span className="visually-hidden">{t('admin.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>
                    {statusLabel(i.status)}
                    <span className="hint"> · {i.email_sent ? t('admin.emailSent') : t('admin.emailNotSent')}</span>
                  </td>
                  <td>{date(i.expires_at)}</td>
                  <td>
                    <button type="button" className="button button-quiet" disabled={i.status !== 'pending'} onClick={() => setRevokeTarget(i)}>
                      {t('admin.revoke')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <ConfirmDialog
        open={resetTarget !== null}
        title={t('admin.resetTitle')}
        confirmLabel={t('admin.resetMfa')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        onCancel={() => setResetTarget(null)}
        onConfirm={() => void confirmReset()}
      >
        <p>{t('admin.resetBody', { email: resetTarget?.email ?? '' })}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={revokeTarget !== null}
        title={t('admin.revokeTitle')}
        confirmLabel={t('admin.revoke')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void confirmRevoke()}
      >
        <p>{t('admin.revokeBody')}</p>
      </ConfirmDialog>
    </AppShell>
  )
}
