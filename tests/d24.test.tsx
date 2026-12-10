import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import type { LibraryItem } from '../src/api/library'
import { BatchBackLink } from '../src/library/BatchBackLink'
import { BatchCard } from '../src/library/BatchCard'
import { LibraryTabs } from '../src/library/LibraryTabs'
import { AllPhotosTab } from '../src/library/AllPhotosTab'
import { I18nProvider } from '../src/i18n'

const image = (id: string, revision = 0): ImageItem => ({ id, status: 'ready', filename: `${id}.CR3`, make: null, model: null, width: 100, height: 80, size_bytes: 10, created_at: '2026-01-01T00:00:00Z', revision, theme: revision ? { id: 'warm-film', version: 1 } : null })
const batchItem = (): LibraryItem => ({ kind: 'batch', image: image('rep', 1), image_ids: ['a', 'b'], batch: { id: 'b1', total: 2, done: 2, failed: 0, status: 'done', created_at: '2026-01-01T00:00:00Z' } })
const group = (items: LibraryItem[], next_cursor: string | null = null) => ({ items, nextCursor: next_cursor, totalImages: items.reduce((n, item) => n + item.image_ids.length, 0), totalItems: items.length })
const wrap = (ui: React.ReactNode, initialEntries = ['/library']) => render(<I18nProvider initial="en"><MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter></I18nProvider>)

describe('[d24] Library tabs and merged batches', () => {
  it('renders two links and marks the current tab', () => {
    wrap(<LibraryTabs />, ['/library/all'])
    expect(screen.getByRole('link', { name: 'Editing' })).toHaveAttribute('href', '/library')
    expect(screen.getByRole('link', { name: 'All photos' })).toHaveAttribute('aria-current', 'page')
  })

  it('renders one batch card with count, status and stretched link', () => {
    wrap(<BatchCard item={batchItem()} selection="none" onToggle={() => {}} themeName={null} />)
    expect(screen.getByText('2 photos')).toBeInTheDocument()
    expect(screen.getByText('Done')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open batch of 2 photos' })).toHaveAttribute('href', '/batches/b1')
  })

  it('selects all image_ids of a batch and exposes indeterminate state', async () => {
    const onToggle = vi.fn()
    const { rerender } = wrap(<BatchCard item={batchItem()} selection="some" onToggle={onToggle} themeName={null} />)
    const box = screen.getByRole('checkbox', { name: 'Select batch of 2 photos' }) as HTMLInputElement
    expect(box.indeterminate).toBe(true)
    await userEvent.setup().click(box)
    expect(onToggle).toHaveBeenCalledOnce()
    rerender(<I18nProvider initial="en"><MemoryRouter><BatchCard item={batchItem()} selection="all" onToggle={onToggle} themeName={null} /></MemoryRouter></I18nProvider>)
    expect(screen.getByRole('checkbox', { name: 'Select batch of 2 photos' })).toBeChecked()
  })

  it('keeps load more scoped to one group', async () => {
    const onLoadMore = vi.fn()
    wrap(<AllPhotosTab edited={group([batchItem()], 'edited-next')} fresh={group([ { kind: 'image', image: image('fresh'), image_ids: ['fresh'], batch: null } ], 'fresh-next')} selected={new Set()} loadingMore={null} onToggle={() => {}} onToggleBatch={() => {}} onToggleAll={() => {}} onLoadMore={onLoadMore} onRetry={async () => {}} onDelete={() => {}} />)
    const buttons = screen.getAllByRole('button', { name: 'Load more' })
    await userEvent.setup().click(buttons[1])
    expect(onLoadMore).toHaveBeenCalledWith('fresh')
  })

  it('renders Back to batch only when image has a batch', () => {
    wrap(<BatchBackLink image={{ ...image('a'), batch: { id: 'b1', total: 2, status: 'done' } }} />)
    expect(screen.getByRole('link', { name: 'Back to batch (2)' })).toHaveAttribute('href', '/batches/b1')
  })
})
