import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { LanguageSwitch } from './LanguageSwitch'

/** Khung cho các màn chưa vào ứng dụng (Đăng nhập, Đổi mật khẩu): một thẻ ở giữa, ngôn ngữ ở góc, không có thanh quy trình. */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className="auth-layout">
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <header className="auth-top">
        <div className="brand">{t('app.name')}</div>
        <LanguageSwitch />
      </header>
      <main id="main" className="auth-main" tabIndex={-1}>
        <div className="auth-card">{children}</div>
      </main>
    </div>
  )
}
