import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import { AllPhotosTab } from '../src/library/AllPhotosTab'
import { EditingTab } from '../src/library/EditingTab'
import { editedBy } from '../src/library/ContinueSection'
import { relativeTime } from '../src/library/relativeTime'
import { I18nProvider } from '../src/i18n'
import type { GroupState } from '../src/state/useLibrary'

const image = (id: string, revision = 0): ImageItem => ({
  id,
  status: 'ready',
  filename: `${id}.CR3`,
  make: 'Canon',
  model: 'EOS R6',
  width: 100,
  height: 80,
  size_bytes: 1000,
  created_at: '2026-01-01T00:00:00Z',
  revision,
  theme: null,
})

const group = (items: GroupState['items'], totalImages = items.length, nextCursor: string | null = null): GroupState => ({ items, totalImages, totalItems: items.length, nextCursor })
const renderTab = (ui: React.ReactNode) => render(<I18nProvider initial="en"><MemoryRouter>{ui}</MemoryRouter></I18nProvider>)
const callbacks = { onToggle: vi.fn(), onToggleBatch: vi.fn(), onToggleAll: vi.fn(), onLoadMore: vi.fn(), onRetry: vi.fn(async () => undefined), onDelete: vi.fn() }

describe('Thư viện hai tab (GĐ1d24)', () => {
  it('All photos hiển thị hai nhóm với nhãn mới', () => {
    renderTab(<AllPhotosTab edited={group([{ kind: 'image', image: image('edited', 2), image_ids: ['edited'], batch: null }])} fresh={group([{ kind: 'image', image: image('fresh'), image_ids: ['fresh'], batch: null }])} selected={new Set()} loadingMore={null} {...callbacks} />)
    expect(screen.getByRole('list', { name: 'In progress' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Not edited yet' })).toBeInTheDocument()
    expect(screen.getByText('edited.CR3')).toBeInTheDocument()
    expect(screen.getByText('fresh.CR3')).toBeInTheDocument()
  })

  it('Load more gọi đúng nhóm', async () => {
    const onLoadMore = vi.fn()
    const user = userEvent.setup()
    renderTab(<AllPhotosTab edited={group([], 0, 'edited_cursor')} fresh={group([{ kind: 'image', image: image('fresh'), image_ids: ['fresh'], batch: null }])} selected={new Set()} loadingMore={null} {...callbacks} onLoadMore={onLoadMore} />)
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onLoadMore).toHaveBeenCalledWith('edited')
  })

  it('Editing chỉ hiện tối đa 5 mục và liên kết All photos', () => {
    const items = Array.from({ length: 6 }, (_, n) => ({ kind: 'image' as const, image: image(`i${n}`, 1), image_ids: [`i${n}`], batch: null }))
    renderTab(<EditingTab edited={group(items)} totalItems={6} uploaded={0} selected={new Set()} onToggle={callbacks.onToggle} onToggleBatch={callbacks.onToggleBatch} onSelectSection={callbacks.onToggleAll} onRetry={callbacks.onRetry} onDelete={callbacks.onDelete} onDismissNotice={vi.fn()} onFiles={vi.fn()} uploads={[]} onClearUploads={vi.fn()} />)
    expect(within(screen.getByRole('list', { name: 'Continue editing' })).getAllByRole('listitem')).toHaveLength(5)
    expect(screen.getByRole('link', { name: 'All photos (6)' })).toHaveAttribute('href', '/library/all')
  })

  it('hàm nhãn chỉnh sửa và thời gian giữ đúng quy ước cũ', () => {
    const t = (key: string) => ({ 'edit.auto': 'Auto', 'edit.manual': 'By hand', 'edit.batch': 'Batch', 'edit.restored': 'Restored' })[key] ?? key
    expect(editedBy('auto', t as never)).toBe('Auto')
    expect(editedBy('manual', t as never)).toBe('By hand')
    expect(editedBy('batch:b1', t as never)).toBe('Batch')
    expect(editedBy('restore:2', t as never)).toBe('Restored')
    expect(relativeTime('2026-01-10T10:00:00Z', 'en', Date.parse('2026-01-10T12:00:00Z'))).toBe('2 hours ago')
  })
})
