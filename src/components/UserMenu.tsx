import { ChevronDown, KeyRound, LogOut, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'

/** Menu tài khoản: nút mở có `aria-expanded`; Esc hoặc bấm ra ngoài thì đóng và trả focus về nút. */
export function UserMenu({ email }: { email: string }) {
  const { t } = useI18n()
  const { state, signOut } = useAuth()
  const isAdmin = state.status === 'authed' && state.user.is_admin
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  return (
    <div className="user-menu" ref={root}>
      <button ref={button} type="button" className="button button-quiet" aria-expanded={open} aria-controls={menuId} aria-label={`${t('user.menu')}: ${email}`} onClick={() => setOpen((o) => !o)}>
        <span className="user-email">{email}</span>
        <ChevronDown aria-hidden="true" size={16} />
      </button>
      {open ? (
        <ul id={menuId} className="menu">
          <li>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setOpen(false)
                navigate('/account')
              }}
            >
              <ShieldCheck aria-hidden="true" size={16} />
              {t('user.account')}
            </button>
          </li>
          {isAdmin ? (
            <li>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setOpen(false)
                  navigate('/admin')
                }}
              >
                <Users aria-hidden="true" size={16} />
                {t('user.admin')}
              </button>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setOpen(false)
                navigate('/change-password')
              }}
            >
              <KeyRound aria-hidden="true" size={16} />
              {t('user.changePassword')}
            </button>
          </li>
          <li>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setOpen(false)
                void signOut().then(() => navigate('/login'))
              }}
            >
              <LogOut aria-hidden="true" size={16} />
              {t('user.signOut')}
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  )
}
