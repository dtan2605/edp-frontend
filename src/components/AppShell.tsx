import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { LanguageSwitch } from './LanguageSwitch'
import { UserMenu } from './UserMenu'
import { WorkflowBar, type Steps } from './WorkflowBar'

/**
 * Khung chung khi đã đăng nhập: liên kết bỏ qua, tên ứng dụng, thanh quy trình ở các màn hình chi tiết, ngôn ngữ, menu người dùng.
 * `compact` (Editor, spec GĐ1d11b mục 3.1): khung cao đúng khung nhìn, đầu trang gọn; trang không cuộn.
 * Không truyền `current` (Thư viện, Lô, Xuất, Tài khoản, Quản trị): không vẽ thanh quy trình.
 */
export function AppShell({ email, current, steps, compact = false, children }: { email: string; current?: 1 | 2 | 3 | 4; steps?: Steps; compact?: boolean; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className={`shell${compact ? ' shell-compact' : ''}`}>
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <header className="topbar">
        <div className="brand">{t('app.name')}</div>
        {current ? <WorkflowBar current={current} steps={steps} /> : null}
        <div className="topbar-tools">
          <LanguageSwitch />
          <UserMenu email={email} />
        </div>
      </header>
      <main id="main" className={`main${compact ? ' main-compact' : ''}`} tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
