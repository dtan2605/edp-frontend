import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listBatches, type BatchSummary } from '../api/batches'
import { useI18n, type Key } from '../i18n'

const RECENT_LIMIT = 5

/** Năm lô gần nhất ở Thư viện (spec GĐ1d19 mục 5), thu gọn mặc định (spec GĐ1d21 mục 2.5). Lỗi tải thì ẩn khối, không làm Thư viện hỏng. */
export function RecentBatches() {
  const { t, date } = useI18n()
  const [items, setItems] = useState<BatchSummary[] | null>(null)

  useEffect(() => {
    let alive = true
    listBatches().then(
      (r) => {
        if (alive) setItems(r.items.slice(0, RECENT_LIMIT))
      },
      () => {
        if (alive) setItems([])
      },
    )
    return () => {
      alive = false
    }
  }, [])

  if (!items || items.length === 0) return null
  return (
    <details className="recent-batches">
      <summary>
        {t('batch.recent')} ({items.length})
      </summary>
      <ul className="batch-recent-list">
        {items.map((b) => (
          <li key={b.id}>
            <Link to={`/batches/${encodeURIComponent(b.id)}`}>{date(b.created_at)}</Link>
            <span className="field-hint">
              {' · '}
              {t(`batch.status.${b.status}` as Key)} · {t('batch.progressText', { done: b.done + b.failed, total: b.total })}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
