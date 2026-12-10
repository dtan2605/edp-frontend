import type { LibraryItem } from '../api/library'
import { ImageCard } from '../components/ImageCard'
import { BatchCard } from './BatchCard'
import { ContinueCard } from './ContinueSection'

interface Props {
  item: LibraryItem
  /** Nhóm Đang chỉnh: thẻ ảnh lẻ dùng biến thể Continue (Open/Change theme). */
  edited: boolean
  selected: boolean
  batchSelection: 'all' | 'some' | 'none'
  onToggle: (id: string) => void
  onToggleBatch: (item: LibraryItem) => void
  onRetry: (id: string) => Promise<void>
  onDelete: (id: string) => void
  themeName: string | null
}

/** Một thẻ đã gộp: ảnh lẻ dùng thẻ cũ (`ContinueCard`/`ImageCard`), lô dùng `BatchCard` (spec GĐ1d24 mục 3.4). */
export function MergedCard({ item, edited, selected, batchSelection, onToggle, onToggleBatch, onRetry, onDelete, themeName }: Props) {
  if (item.kind === 'batch') return <BatchCard item={item} selection={batchSelection} onToggle={() => onToggleBatch(item)} themeName={themeName} />
  const image = item.image
  if (edited && image.status === 'ready') {
    return <ContinueCard image={image} selected={selected} onToggle={() => onToggle(image.id)} themeName={themeName} />
  }
  return <ImageCard image={image} selected={selected} onToggle={() => onToggle(image.id)} onRetry={() => onRetry(image.id)} onDelete={() => onDelete(image.id)} />
}

/** Đếm mức chọn của một thẻ lô theo `image_ids`. */
export function batchSelectionOf(selected: Set<string>, ids: string[]): 'all' | 'some' | 'none' {
  if (ids.length === 0) return 'none'
  const n = ids.reduce((acc, id) => acc + (selected.has(id) ? 1 : 0), 0)
  if (n === 0) return 'none'
  return n === ids.length ? 'all' : 'some'
}
