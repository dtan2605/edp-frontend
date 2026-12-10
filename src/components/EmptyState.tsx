import { Images } from 'lucide-react'
import { useI18n } from '../i18n'

export function EmptyState() {
  const { t } = useI18n()
  return (
    <div className="empty">
      <Images aria-hidden="true" size={40} />
      <h2 className="empty-title">{t('empty.title')}</h2>
      <p>{t('empty.body')}</p>
    </div>
  )
}
