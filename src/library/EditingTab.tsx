import { X } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import type { LibraryItem } from '../api/library'
import { UploadList } from '../components/UploadList'
import { UploadZone } from '../components/UploadZone'
import { useI18n } from '../i18n'
import type { UploadEntry } from '../state/uploadQueue'
import type { GroupState } from '../state/useLibrary'
import { batchSelectionOf, MergedCard } from './MergedCard'
import { RecentBatches } from './RecentBatches'
import { useThemeNames } from './useThemeNames'

/** Số thẻ "Continue editing" ở tab Chỉnh ảnh (spec GĐ1d24 mục 3.2 điều 4). */
export const CONTINUE_LIMIT = 5

interface Props {
  edited: GroupState
  /** Tổng số thẻ của cả hai nhóm (N trong liên kết "All photos (N)"). */
  totalItems: number
  uploaded: number
  selected: Set<string>
  onToggle: (id: string) => void
  onToggleBatch: (item: LibraryItem) => void
  onSelectSection: (ids: string[]) => void
  onRetry: (id: string) => Promise<void>
  onDelete: (id: string) => void
  onDismissNotice: () => void
  onFiles: (files: File[]) => void
  uploads: UploadEntry[]
  onClearUploads: () => void
}

/**
 * Tab Chỉnh ảnh (`/library`, spec GĐ1d24 mục 3.2): dải tải lên, dòng báo ảnh mới, "Continue editing" tối đa 5 thẻ gộp,
 * liên kết lớn sang tab Tất cả ảnh, lô gần đây. Đây là bàn làm việc, không phải danh sách đầy đủ.
 */
export function EditingTab(props: Props) {
  const { t, tn } = useI18n()
  const titleId = useId()
  const shown = props.edited.items.slice(0, CONTINUE_LIMIT)
  const names = useThemeNames(shown.flatMap((it) => (it.image.theme ? [it.image.theme.id] : [])))
  const themeOf = (it: LibraryItem) => (it.image.theme ? (names[it.image.theme.id] ?? null) : null)

  return (
    <div className="library-body">
      <UploadZone onFiles={props.onFiles} />
      <UploadList entries={props.uploads} onClear={props.onClearUploads} />

      {props.uploaded > 0 ? (
        <div className="banner banner-info" role="status">
          <span>{tn('library.newNotice', props.uploaded)}</span>
          <Link to="/library/all">{t('library.seeAll')}</Link>
          <button type="button" className="button button-quiet notice-close" onClick={props.onDismissNotice} aria-label={t('common.close')}>
            <X aria-hidden="true" size={16} />
          </button>
        </div>
      ) : null}

      <section className="library-section" aria-labelledby={titleId}>
        <div className="section-head">
          <h2 id={titleId} className="section-title">
            {t('continue.title')}
          </h2>
          {shown.length > 0 ? (
            <button type="button" className="button button-quiet" onClick={() => props.onSelectSection(shown.flatMap((it) => it.image_ids))}>
              {t('selection.section')}
            </button>
          ) : null}
        </div>
        {shown.length === 0 ? (
          <p className="section-empty">{t('continue.empty')}</p>
        ) : (
          <ul className="grid" aria-label={t('continue.title')}>
            {shown.map((it) => (
              <MergedCard
                key={it.batch ? `b:${it.batch.id}` : `i:${it.image.id}`}
                item={it}
                edited
                selected={props.selected.has(it.image.id)}
                batchSelection={batchSelectionOf(props.selected, it.image_ids)}
                onToggle={props.onToggle}
                onToggleBatch={props.onToggleBatch}
                onRetry={props.onRetry}
                onDelete={props.onDelete}
                themeName={themeOf(it)}
              />
            ))}
          </ul>
        )}
      </section>

      {props.totalItems > 0 ? (
        <Link className="button library-all-link" to="/library/all">
          {t('library.allLink', { n: props.totalItems })}
        </Link>
      ) : null}

      <RecentBatches />
    </div>
  )
}
