import { Images } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { thumbnailUrl } from '../api/images'
import type { LibraryItem } from '../api/library'
import { useI18n } from '../i18n'

interface Props {
  item: LibraryItem
  /** `all` khi mọi ảnh thành viên đang được chọn, `some` khi chỉ một phần (hộp chọn `indeterminate`). */
  selection: 'all' | 'some' | 'none'
  onToggle: () => void
  themeName: string | null
}

/**
 * Thẻ lô đã gộp (spec GĐ1d24 mục 3.4): ảnh đại diện, huy hiệu số ảnh, ngày lô, trạng thái, liên kết phủ toàn thẻ
 * tới `/batches/:id`. Hộp chọn nằm trên lớp phủ nên không kích hoạt liên kết; chọn cả lô theo `image_ids`.
 */
export function BatchCard({ item, selection, onToggle, themeName }: Props) {
  const { t, tn, lang } = useI18n()
  const box = useRef<HTMLInputElement>(null)
  const batch = item.batch
  useEffect(() => {
    if (box.current) box.current.indeterminate = selection === 'some'
  }, [selection])
  if (!batch) return null

  const n = batch.total
  const dateText = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(batch.created_at))
  const status =
    batch.status === 'queued'
      ? t('library.batch.statusQueued')
      : batch.status === 'running'
        ? t('library.batch.progress', { done: batch.done, total: batch.total })
        : batch.status === 'done'
          ? batch.failed > 0
            ? t('library.batch.doneFailed', { n: batch.failed })
            : t('library.batch.statusDone')
          : batch.status === 'cancelled'
            ? t('library.batch.statusCancelled')
            : t('library.batch.statusFailed')

  return (
    <li className={`card card-batch${selection === 'none' ? '' : ' is-selected'}`} data-kind="batch" data-batch-id={batch.id} data-status={item.image.status}>
      <div className="card-media">
        {item.image.status === 'ready' ? (
          <img src={`${thumbnailUrl(item.image.id)}?r=${item.image.revision}`} alt="" loading="lazy" decoding="async" width={320} height={214} />
        ) : (
          <div className="card-placeholder">
            <Images aria-hidden="true" size={28} />
            <span>{t('card.noPreview')}</span>
          </div>
        )}
        <label className="card-select">
          <input ref={box} type="checkbox" checked={selection === 'all'} onChange={onToggle} aria-label={t('library.batch.select', { n })} />
        </label>
        <span className="badge badge-batch">{tn('library.batch.photos', n)}</span>
      </div>
      <div className="card-body">
        <div className="card-name">{t('library.batch.meta', { date: dateText })}</div>
        {themeName ? <div className="card-theme">{themeName}</div> : null}
        <div className="card-meta">{status}</div>
      </div>
      <Link className="card-link" to={`/batches/${encodeURIComponent(batch.id)}`} aria-label={t('library.batch.open', { n })} />
    </li>
  )
}
