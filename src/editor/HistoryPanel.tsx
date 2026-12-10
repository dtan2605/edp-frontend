import type { HistoryItem } from '../api/recipe'
import { useI18n } from '../i18n'

interface Props {
  items: HistoryItem[] | null
  currentRevision: number
  busy: boolean
  onRestore: (revision: number) => void
}

/** Danh sách revision của ảnh (mới nhất trước) với nút Restore (spec GĐ1d6c1 mục 4.1). Khôi phục tạo revision mới, không xóa lịch sử. */
export function HistoryPanel({ items, currentRevision, busy, onRestore }: Props) {
  const { t, date } = useI18n()
  if (items === null) return <p role="status">{t('common.loading')}</p>
  if (items.length === 0) return <p className="hint">{t('editor.history.empty')}</p>
  const labelOf = (l: string) => (l === 'auto' ? t('editor.history.auto') : l === 'manual' ? t('editor.history.manual') : l.startsWith('restore:') ? t('editor.history.restored', { n: l.slice(8) }) : l)
  return (
    <ol className="history" aria-label={t('editor.history')}>
      {items.map((it) => (
        <li key={it.revision} className={`history-item${it.revision === currentRevision ? ' is-current' : ''}`}>
          <span className="history-rev">#{it.revision}</span>
          <span className="history-label">{labelOf(it.label)}</span>
          <time className="history-time" dateTime={it.created_at}>
            {date(it.created_at)}
          </time>
          {it.revision === currentRevision ? (
            <span className="badge badge-ready">{t('editor.history.current')}</span>
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => onRestore(it.revision)} aria-label={t('editor.history.restoreN', { n: it.revision })}>
              {t('editor.history.restore')}
            </button>
          )}
        </li>
      ))}
    </ol>
  )
}
