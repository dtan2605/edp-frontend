import { Link, useLocation } from 'react-router'
import { useI18n } from '../i18n'

/**
 * Thanh tab của Thư viện (spec GĐ1d24 mục 3.1): hai **liên kết điều hướng** `/library` và `/library/all`,
 * không phải tabpanel nên không cần roving tabindex. Chỉ `LibraryScreen` dựng thanh này.
 */
export function LibraryTabs() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const onAll = pathname.startsWith('/library/all')
  return (
    <nav className="library-tabs" aria-label={t('library.tabs')}>
      <Link to="/library" className={`library-tab${onAll ? '' : ' is-active'}`} aria-current={onAll ? undefined : 'page'}>
        {t('library.tabEditing')}
      </Link>
      <Link to="/library/all" className={`library-tab${onAll ? ' is-active' : ''}`} aria-current={onAll ? 'page' : undefined}>
        {t('library.tabAll')}
      </Link>
    </nav>
  )
}
