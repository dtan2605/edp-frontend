import { useId } from 'react'
import type { ImageItem } from '../api/images'
import { ImageCard } from '../components/ImageCard'
import { useI18n } from '../i18n'

interface Props {
  items: ImageItem[]
  selected: Set<string>
  onToggle: (id: string) => void
  onSelectSection: (ids: string[]) => void
  onRetry: (id: string) => Promise<void>
  onDelete: (id: string) => void
}

/** Khu "New photos" (spec GĐ1d21 mục 2): ảnh chưa có Recipe, kể cả đang xử lý và lỗi. */
export function NewPhotosSection({ items, selected, onToggle, onSelectSection, onRetry, onDelete }: Props) {
  const { t } = useI18n()
  const titleId = useId()
  return (
    <section className="library-section" aria-labelledby={titleId}>
      <div className="section-head">
        <h2 id={titleId} className="section-title">
          {t('new.title')}
        </h2>
        {items.length > 0 ? (
          <button type="button" className="button button-quiet" onClick={() => onSelectSection(items.map((i) => i.id))}>
            {t('selection.section')}
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="section-empty">{t('new.empty')}</p>
      ) : (
        <ul className="grid" aria-label={t('new.title')}>
          {items.map((img) => (
            <ImageCard key={img.id} image={img} selected={selected.has(img.id)} onToggle={() => onToggle(img.id)} onRetry={() => onRetry(img.id)} onDelete={() => onDelete(img.id)} />
          ))}
        </ul>
      )}
    </section>
  )
}
