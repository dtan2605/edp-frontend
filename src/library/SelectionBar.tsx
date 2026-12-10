import { Download, Pencil, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { BATCH_MAX_IMAGES } from '../api/batches'
import { useI18n } from '../i18n'

interface Props {
  ids: string[]
  onClear: () => void
  onEdit: () => void
  onDelete: () => void
}

/** Thanh hành động dính ở đầu khu khi có ảnh được chọn (spec GĐ1d21 mục 2.4). Xóa tách riêng bên phải. */
export function SelectionBar({ ids, onClear, onEdit, onDelete }: Props) {
  const { t, tn } = useI18n()
  const count = ids.length
  return (
    <div className="selection-bar" role="region" aria-label={t('selection.bar')}>
      <div className="selection-actions">
        <span className="selection-count" aria-live="polite">
          {tn('selection.count', count)}
        </span>
        {count > BATCH_MAX_IMAGES ? <span className="field-hint">{t('batch.limit')}</span> : null}
        <button type="button" className="button" disabled={count > BATCH_MAX_IMAGES} onClick={onEdit}>
          <Pencil aria-hidden="true" size={16} />
          {t('batch.editSelected', { n: count })}
        </button>
        <Link className="button button-primary" to={`/export?${ids.map((i) => `image=${encodeURIComponent(i)}`).join('&')}`}>
          <Download aria-hidden="true" size={16} />
          {t('selection.export', { n: count })}
        </Link>
        <button type="button" className="button button-quiet" onClick={onClear}>
          {t('selection.clear')}
        </button>
      </div>
      <button type="button" className="button button-danger selection-danger" onClick={onDelete}>
        <Trash2 aria-hidden="true" size={16} />
        {t('selection.delete', { n: count })}
      </button>
    </div>
  )
}
