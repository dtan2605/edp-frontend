import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ImageItem } from '../src/api/images'
import { ConfirmDialog } from '../src/components/ConfirmDialog'
import { ImageCard } from '../src/components/ImageCard'
import { LanguageSwitch } from '../src/components/LanguageSwitch'
import { UploadList } from '../src/components/UploadList'
import { UploadZone } from '../src/components/UploadZone'
import { stepsForImage, WorkflowBar } from '../src/components/WorkflowBar'
import { I18nProvider, type Lang } from '../src/i18n'

const wrap = (ui: ReactElement, lang: Lang = 'en') =>
  render(
    <I18nProvider initial={lang}>
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nProvider>,
  )

const image = (over: Partial<ImageItem> = {}): ImageItem => ({ id: 'i1', status: 'ready', filename: 'IMG_0001.CR3', make: 'Canon', model: 'EOS R6', width: 5472, height: 3648, size_bytes: 25 * 1024 * 1024, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null, ...over })

describe('WorkflowBar', () => {
  it('chưa có ảnh: bước hiện tại có aria-current; ba bước còn lại mờ, không bấm được, ghi lý do "Open a photo first"', () => {
    wrap(<WorkflowBar current={1} />)
    const nav = screen.getByRole('navigation', { name: 'Workflow' })
    expect(nav.querySelectorAll('[aria-current="step"]')).toHaveLength(1)
    expect(screen.getByText('Upload photos')).toHaveAttribute('aria-current', 'step')
    expect(nav.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3)
    expect(screen.getAllByText('Open a photo first')).toHaveLength(3)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('theo ngôn ngữ', () => {
    wrap(<WorkflowBar current={1} />, 'vi')
    expect(screen.getByRole('navigation', { name: 'Quy trình' })).toBeInTheDocument()
    expect(screen.getByText('Tải ảnh')).toHaveAttribute('aria-current', 'step')
    expect(screen.getAllByText('Hãy mở một ảnh trước')).toHaveLength(3)
  })

  it('ảnh chưa có Recipe: ① và ② là liên kết, ③ và ④ mờ kèm "Apply a theme first"', () => {
    wrap(<WorkflowBar current={2} steps={stepsForImage({ id: 'a b', status: 'ready', revision: 0 })} />)
    const nav = screen.getByRole('navigation', { name: 'Workflow' })
    expect(screen.getByText('Choose theme')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('link', { name: 'Upload photos' })).toHaveAttribute('href', '/library')
    expect(nav.querySelectorAll('[aria-disabled="true"]')).toHaveLength(2)
    expect(screen.getAllByText('Apply a theme first')).toHaveLength(2)
  })

  it('ảnh đã có Recipe: ①, ③ và ④ là liên kết đúng đích (mã ảnh được mã hóa)', () => {
    wrap(<WorkflowBar current={3} steps={stepsForImage({ id: 'a b', status: 'ready', revision: 2 })} />)
    expect(screen.getByRole('link', { name: 'Choose theme' })).toHaveAttribute('href', '/images/a%20b/theme')
    expect(screen.getByRole('link', { name: 'Export' })).toHaveAttribute('href', '/export?image=a%20b')
    expect(screen.getByText('Review & edit')).toHaveAttribute('aria-current', 'step')
    expect(document.querySelectorAll('[aria-disabled="true"]')).toHaveLength(0)
  })

  it('ảnh chưa sẵn sàng hoặc không có ảnh: không bật thêm bước nào', () => {
    expect(stepsForImage(null)).toEqual({})
    expect(stepsForImage({ id: 'x', status: 'processing', revision: 0 })).toEqual({})
  })
})

describe('LanguageSwitch', () => {
  it('đổi ngôn ngữ, lưu lại và đặt <html lang>', async () => {
    wrap(<LanguageSwitch />)
    const user = userEvent.setup()
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Tiếng Việt' }))
    expect(screen.getByRole('button', { name: 'Tiếng Việt' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.lang).toBe('vi')
    expect(window.localStorage.getItem('edp.lang')).toBe('vi')
    expect(screen.getByRole('group', { name: 'Ngôn ngữ' })).toBeInTheDocument()
  })
})

describe('ConfirmDialog', () => {
  const props = { title: 'Delete photos?', confirmLabel: 'Delete', cancelLabel: 'Cancel' }

  it('mở thì focus ở nút Hủy; Esc là hủy; nút xác nhận gọi onConfirm', async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <ConfirmDialog open={false} {...props} onConfirm={onConfirm} onCancel={onCancel}>
        <p>This cannot be undone.</p>
      </ConfirmDialog>,
    )
    rerender(
      <ConfirmDialog open {...props} onConfirm={onConfirm} onCancel={onCancel}>
        <p>This cannot be undone.</p>
      </ConfirmDialog>,
    )
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveFocus()
    expect(screen.getByRole('dialog', { name: 'Delete photos?' })).toBeInTheDocument()
    fireEvent(document.querySelector('dialog') as HTMLDialogElement, new Event('cancel', { cancelable: true }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('đang xử lý thì khóa cả hai nút và Esc không đóng', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog open busy {...props} onConfirm={() => {}} onCancel={onCancel}>
        <p>x</p>
      </ConfirmDialog>,
    )
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    fireEvent(document.querySelector('dialog') as HTMLDialogElement, new Event('cancel', { cancelable: true }))
    expect(onCancel).not.toHaveBeenCalled()
  })
})

describe('ImageCard', () => {
  it('ảnh sẵn sàng: thumbnail tải lười, trạng thái bằng chữ, chọn được bằng hộp tick có nhãn', async () => {
    const onToggle = vi.fn()
    const { container } = wrap(<ImageCard image={image()} selected={false} onToggle={onToggle} onRetry={async () => {}} onDelete={() => {}} />)
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/v1/images/i1/thumbnail')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('alt', '')
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByText('Canon EOS R6 · 5472×3648 · 25 MiB')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('checkbox', { name: 'Select IMG_0001.CR3' }))
    expect(onToggle).toHaveBeenCalled()
  })

  it('ảnh sẵn sàng khu New photos có Choose theme sang bước chọn chủ đề; ảnh chưa xong thì không có liên kết', () => {
    const { unmount } = wrap(<ImageCard image={image({ revision: 0 })} selected={false} onToggle={() => {}} onRetry={async () => {}} onDelete={() => {}} />)
    expect(screen.getByRole('link', { name: 'Choose theme' })).toHaveAttribute('href', '/images/i1/theme')
    unmount()
    wrap(<ImageCard image={image({ status: 'processing' })} selected={false} onToggle={() => {}} onRetry={async () => {}} onDelete={() => {}} />)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('ảnh đang xử lý không có thumbnail, chỉ khung giữ chỗ', () => {
    const { container } = wrap(<ImageCard image={image({ status: 'processing' })} selected onToggle={() => {}} onRetry={async () => {}} onDelete={() => {}} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('Processing')).toBeInTheDocument()
    expect(screen.getByText('No preview yet')).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('ảnh lỗi: thông điệp theo mã kèm máy ảnh và nút Thử lại (FR-007)', async () => {
    const onRetry = vi.fn(async () => {})
    const onDelete = vi.fn()
    wrap(<ImageCard image={image({ status: 'failed', error: { code: 'RAW_UNSUPPORTED', message: 'tiếng Việt của máy chủ' } })} selected={false} onToggle={() => {}} onRetry={onRetry} onDelete={onDelete} />)
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('This file could not be read (camera: Canon EOS R6).')).toBeInTheDocument()
    expect(screen.queryByText(/tiếng Việt của máy chủ/)).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})

describe('UploadZone', () => {
  it('nút "Upload photos" luôn có; chọn tệp gọi onFiles; thả tệp gọi onFiles', () => {
    const onFiles = vi.fn()
    wrap(<UploadZone onFiles={onFiles} />)
    expect(screen.getByRole('button', { name: 'Upload photos' })).toBeInTheDocument()
    expect(screen.getByText('Drag RAW files here or use Upload photos')).toBeInTheDocument()
    const input = screen.getByTestId('file-input') as HTMLInputElement
    const f = new File(['x'], 'a.nef')
    fireEvent.change(input, { target: { files: [f] } })
    expect(onFiles).toHaveBeenCalledWith([f])
    const zone = screen.getByRole('region', { name: 'Upload photos' })
    fireEvent.drop(zone, { dataTransfer: { files: [f] } })
    expect(onFiles).toHaveBeenCalledTimes(2)
  })
})

describe('UploadList', () => {
  it('mỗi dòng có thanh tiến độ có nhãn; lỗi hiện cạnh tệp với role=alert', () => {
    wrap(
      <UploadList
        onClear={() => {}}
        entries={[
          { id: 1, name: 'a.nef', size: 1024, state: 'uploading', progress: 0.5 },
          { id: 2, name: 'b.jpg', size: 2048, state: 'error', progress: 0, errorCode: 'UPLOAD_NOT_RAW' },
          { id: 3, name: 'c.arw', size: 4096, state: 'done', progress: 1, imageId: 'x' },
        ]}
      />,
    )
    expect(screen.getByRole('progressbar', { name: 'Upload progress for a.nef' })).toHaveAttribute('value', '50')
    expect(screen.getByRole('alert')).toHaveTextContent('This is not a supported RAW file.')
    expect(screen.getByText('Received')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear finished' })).toBeInTheDocument()
  })

  it('không có mục nào thì không hiện gì', () => {
    const { container } = wrap(<UploadList entries={[]} onClear={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})
