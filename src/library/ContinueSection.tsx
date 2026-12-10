import { Link } from 'react-router'
import { thumbnailUrl, type ImageItem } from '../api/images'
import { useI18n, type Key } from '../i18n'
import { relativeTime } from './relativeTime'

/** Cách chỉnh gần nhất theo nhãn máy chủ; nhãn lạ thì không hiện. */
export function editedBy(label: string | null | undefined, t: (key: Key) => string): string | null {
  if (!label) return null
  if (label === 'auto') return t('edit.auto')
  if (label === 'manual') return t('edit.manual')
  if (label.startsWith('batch:')) return t('edit.batch')
  if (label.startsWith('restore:')) return t('edit.restored')
  return null
}

interface Props {
  image: ImageItem
  selected: boolean
  onToggle: () => void
  themeName: string | null
}

/** Thẻ ảnh đã chỉnh (spec GĐ1d21 mục 2, giữ ở GĐ1d24): thumbnail, tên, nhãn chủ đề, dòng "Edited …", Open và Change theme. */
export function ContinueCard({ image, selected, onToggle, themeName }: Props) {
  const { t, lang, date } = useI18n()
  const when = image.edited_at ? (relativeTime(image.edited_at, lang) ?? date(image.edited_at)) : null
  const by = editedBy(image.edit_label, t)
  const edited = when ? (by ? t('continue.editedBy', { when, by }) : t('continue.edited', { when })) : null
  const id = encodeURIComponent(image.id)

  return (
    <li className={`card card-continue${selected ? ' is-selected' : ''}`} data-status="ready">
      <div className="card-media">
        <img src={`${thumbnailUrl(image.id)}?r=${image.revision}`} alt="" loading="lazy" decoding="async" width={320} height={214} />
        <label className="card-select">
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={t('card.select', { name: image.filename })} />
        </label>
      </div>
      <div className="card-body">
        <div className="card-name" title={image.filename}>
          {image.filename}
        </div>
        {themeName ? <div className="card-theme">{themeName}</div> : null}
        {edited ? (
          <div className="card-meta">
            <time dateTime={image.edited_at ?? undefined}>{edited}</time>
          </div>
        ) : null}
        <div className="card-actions">
          <Link className="button button-primary card-open" to={`/images/${id}/result`} aria-label={t('card.open', { name: image.filename })}>
            {t('card.openLabel')}
          </Link>
          <Link className="button" to={`/images/${id}/theme`}>
            {t('card.changeTheme')}
          </Link>
        </div>
      </div>
    </li>
  )
}

/** Tương thích với các bài kiểm thử/thành phần cũ trong khi tab Editing dùng MergedCard. */
export function ContinueSection({ items, selected, onToggle, onSelectSection }: { items: ImageItem[]; selected: Set<string>; onToggle: (id: string) => void; onSelectSection: (ids: string[]) => void }) {
  const { t } = useI18n()
  return <section className="library-section"><div className="section-head"><h2 className="section-title">{t('continue.title')}</h2><button type="button" className="button button-quiet" onClick={() => onSelectSection(items.map((i) => i.id))}>{t('selection.section')}</button></div><ul className="grid">{items.map((image) => <ContinueCard key={image.id} image={image} selected={selected.has(image.id)} onToggle={() => onToggle(image.id)} themeName={null} />)}</ul></section>
}
