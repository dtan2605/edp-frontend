import { useId } from 'react'
import type { LibraryItem } from '../api/library'
import { EmptyState } from '../components/EmptyState'
import { useI18n } from '../i18n'
import type { GroupState } from '../state/useLibrary'
import { batchSelectionOf, MergedCard } from './MergedCard'
import { useThemeNames } from './useThemeNames'

interface Props {
  edited: GroupState; fresh: GroupState; selected: Set<string>; loadingMore: 'edited' | 'fresh' | null
  onToggle: (id: string) => void; onToggleBatch: (item: LibraryItem) => void; onToggleAll: (ids: string[]) => void
  onLoadMore: (group: 'edited' | 'fresh') => void; onRetry: (id: string) => Promise<void>; onDelete: (id: string) => void
}

function Group(props: Props & { group: GroupState; name: string; empty: string; isEdited: boolean }) {
  const { t } = useI18n(); const titleId = useId()
  const { group, name, empty } = props
  const ids = group.items.flatMap((item) => item.image_ids)
  const names = useThemeNames(group.items.flatMap((item) => item.image.theme ? [item.image.theme.id] : []))
  const section = props.isEdited ? 'edited' : 'fresh'
  return <section className="library-section" aria-labelledby={titleId}>
    <div className="section-head"><h2 id={titleId} className="section-title">{name}</h2>{ids.length > 0 ? <button type="button" className="button button-quiet" onClick={() => props.onToggleAll(ids)}>{t('selection.section')}</button> : null}</div>
    {group.items.length === 0 ? <p className="section-empty">{empty}</p> : <ul className="grid" aria-label={name}>{group.items.map((item) => <MergedCard key={item.batch ? `b:${item.batch.id}` : `i:${item.image.id}`} item={item} edited={props.isEdited} selected={props.selected.has(item.image.id)} batchSelection={batchSelectionOf(props.selected, item.image_ids)} onToggle={props.onToggle} onToggleBatch={props.onToggleBatch} onRetry={props.onRetry} onDelete={props.onDelete} themeName={item.image.theme ? names[item.image.theme.id] ?? null : null} />)}</ul>}
    {group.nextCursor ? <div className="more"><button type="button" className="button" disabled={props.loadingMore === section} onClick={() => props.onLoadMore(section)}>{props.loadingMore === section ? t('common.loading') : t('more.load')}</button></div> : null}
  </section>
}

export function AllPhotosTab(props: Props) {
  const { t } = useI18n(); const any = props.edited.items.length > 0 || props.fresh.items.length > 0 || props.edited.totalItems > 0 || props.fresh.totalItems > 0
  if (!any) return <EmptyState />
  return <div className="library-body"><Group {...props} group={props.edited} isEdited name={t('library.inProgress')} empty={t('library.inProgressEmpty')} /><Group {...props} group={props.fresh} isEdited={false} name={t('library.notEdited')} empty={t('library.notEditedEmpty')} /></div>
}
