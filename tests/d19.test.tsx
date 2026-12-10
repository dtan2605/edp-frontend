import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BatchScreen, visionLine } from '../src/batch/BatchScreen'
import { BatchDialog } from '../src/library/BatchDialog'
import { I18nProvider } from '../src/i18n'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'
import type { ImageItem } from '../src/api/images'

type Reply = { status: number; body?: unknown } | undefined

/** Thay `fetch` (mẫu d7a): bộ xử lý trả phản hồi giả theo địa chỉ và phương thức; ghi lại mọi lần gọi. */
function mockFetch(handler: (url: string, method: string, body: unknown) => Reply) {
  const calls: Array<{ method: string; url: string; body: unknown }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body = init.body ? JSON.parse(init.body as string) : undefined
      calls.push({ method, url, body })
      const r = handler(url, method, body) ?? { status: 404, body: { code: 'NOT_FOUND' } }
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const user = () => userEvent.setup()
const themesList = [
  { id: 'studio-pro', version: 3, name: { en: 'Studio Pro', vi: 'Studio Pro' } },
  { id: 'elegant', version: 3, name: { en: 'Elegant', vi: 'Thanh lịch' } },
  { id: 'my-a', version: 1, name: { en: 'Mine', vi: 'Của tôi' }, kind: 'personal' },
]
const img = (n: number, over: Partial<ImageItem> = {}): ImageItem => ({
  id: `i${n}`,
  status: 'ready',
  filename: `IMG_${n}.CR3`,
  make: 'Canon',
  model: 'EOS R6',
  width: 100,
  height: 80,
  size_bytes: 1000,
  created_at: '2026-01-01T00:00:00Z',
  revision: 0,
  theme: null,
  ...over,
})

function dialog(images: ImageItem[], onStarted = vi.fn(), onClose = vi.fn()) {
  return render(
    <I18nProvider initial="en">
      <ToastProvider>
        <AuthProvider>
          <BatchDialog open images={images} onClose={onClose} onStarted={onStarted} />
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>,
  )
}

describe('hộp thoại Edit selected', () => {
  it('mặc định chọn chủ đề có sẵn đầu tiên, gửi đúng thân và chuyển sang lô mới', async () => {
    const calls = mockFetch((url, m) => {
      if (url === '/v1/themes') return { status: 200, body: themesList }
      if (url === '/v1/batches' && m === 'POST') return { status: 202, body: { batch_id: 'b9' } }
      return undefined
    })
    const onStarted = vi.fn()
    dialog([img(1), img(2)], onStarted)
    const sel = await screen.findByRole('combobox', { name: 'Theme' })
    await waitFor(() => expect(within(sel).getByRole('option', { name: 'Studio Pro' })).toBeInTheDocument())
    expect(within(sel).getByRole('option', { name: 'Keep current look' })).toBeInTheDocument()
    expect(within(sel).getByRole('option', { name: 'Mine' })).toBeInTheDocument()
    expect(screen.getByText('About 40 seconds per photo.', { exact: false })).toBeInTheDocument()
    const u = user()
    await u.type(screen.getByRole('textbox', { name: /What should change/ }), '  da sáng hơn  ')
    await u.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('b9'))
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.body).toEqual({ image_ids: ['i1', 'i2'], theme_id: 'studio-pro', command: 'da sáng hơn' })
  })

  it('chọn Giữ nguyên và không có câu thì nút Start tắt', async () => {
    mockFetch((url) => (url === '/v1/themes' ? { status: 200, body: themesList } : undefined))
    dialog([img(1)])
    const sel = await screen.findByRole('combobox', { name: 'Theme' })
    await user().selectOptions(sel, '')
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
  })

  it('hơn 25 ảnh thì tắt Start và báo giới hạn', async () => {
    mockFetch((url) => (url === '/v1/themes' ? { status: 200, body: themesList } : undefined))
    dialog(Array.from({ length: 26 }, (_, i) => img(i + 1)))
    expect(await screen.findByText('Up to 25 photos can be edited in one batch.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
  })

  it('422 BATCH_INVALID hiện từng mục theo mã và tên ảnh', async () => {
    mockFetch((url, m) => {
      if (url === '/v1/themes') return { status: 200, body: themesList }
      if (url === '/v1/batches' && m === 'POST')
        return { status: 422, body: { code: 'BATCH_INVALID', problems: [{ code: 'IMAGE_NOT_READY', image_id: 'i1' }, { code: 'THEME_NOT_FOUND' }] } }
      return undefined
    })
    dialog([img(1, { status: 'processing' as ImageItem['status'] })])
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Theme' })).toHaveValue('studio-pro'))
    await user().click(screen.getByRole('button', { name: 'Start' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('IMG_1.CR3 is not ready yet')
    expect(alert).toHaveTextContent('That theme is no longer available')
  })
})

/** Ảnh xem trước ở trang lô: thông tin tối thiểu. */
function batchDetail(over: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    status: 'running',
    theme_id: 'studio-pro',
    theme_version: 3,
    command: 'da sáng hơn',
    total: 3,
    done: 1,
    failed: 1,
    created_at: '2026-01-01T00:00:00Z',
    finished_at: null,
    items: [
      {
        image_id: 'i1',
        filename: 'IMG_1.CR3',
        position: 0,
        status: 'done',
        revision: 1,
        error_code: null,
        error_detail: null,
        report: {
          theme: { adapt: { rounds: [{}, {}] } },
          vision: { scene: 'portrait', time_of_day: '', main_light: 'window', subject: 'person', background: '', mood: 'calm' },
          ai: {
            understood: 'brighter skin',
            sliders: [{ scope: 'skin', key: 'exposure', from: 0, to: 0.5, reason: 'face is dark', applied: true }],
            effects: [],
            checks: [{ region: 'skin', metric: 'l_median', dir: 1, before: 0.4, after: 0.5, outcome: 'pass', source: 'auto' }],
            outside_warning: null,
          },
          attention: ['skin clipped'],
        },
      },
      { image_id: 'i2', filename: 'IMG_2.CR3', position: 1, status: 'failed', revision: null, error_code: 'RAW_DECODE_LIMIT', error_detail: null, report: null },
      { image_id: 'i3', filename: 'IMG_3.CR3', position: 2, status: 'running', revision: null, error_code: null, error_detail: null, report: null },
    ],
    ...over,
  }
}

function screenMount(routes: (url: string, m: string, body: unknown) => Reply) {
  const calls = mockFetch((url, m, body) => {
    if (url === '/v1/auth/me') return { status: 200, body: { id: 'u1', email: 'an@example.com', is_admin: false, must_change_password: false } }
    if (url === '/v1/themes') return { status: 200, body: themesList }
    return routes(url, m, body)
  })
  render(
    <I18nProvider initial="en">
      <MemoryRouter initialEntries={['/batches/b1']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/batches/:id" element={<BatchScreen />} />
              <Route path="/images/:id/result" element={<p>result page</p>} />
              <Route path="/export" element={<p>export page</p>} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
  return calls
}

describe('trang lô', () => {
  it('tiến độ, dấu Cần xem, mở một dòng thấy AI thấy và đã làm', async () => {
    screenMount((url, m) => (url === '/v1/batches/b1' && m === 'GET' ? { status: 200, body: batchDetail() } : undefined))
    expect(await screen.findByText('2 of 3 photos finished')).toBeInTheDocument()
    expect(screen.getByText('Needs a look')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Show details IMG_1.CR3' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user().click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('portrait · window · person · calm', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Automatic adjustments: 2 rounds')).toBeInTheDocument()
    expect(screen.getByText('skin clipped')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in editor' })).toHaveAttribute('href', '/images/i1/result')
  })

  it('Re-run ảnh lỗi gọi retry rồi chuyển sang lô mới', async () => {
    const calls = screenMount((url, m) => {
      if (url === '/v1/batches/b1' && m === 'GET') return { status: 200, body: batchDetail() }
      if (url === '/v1/batches/b1/items/i2/retry' && m === 'POST') return { status: 202, body: { batch_id: 'b2' } }
      return undefined
    })
    await screen.findByText('2 of 3 photos finished')
    await user().click(screen.getByRole('button', { name: 'Show details IMG_2.CR3' }))
    await user().click(screen.getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/v1/batches/b1/items/i2/retry')).toBe(true))
  })

  it('Cancel gửi yêu cầu hủy lô đang chạy', async () => {
    const calls = screenMount((url, m) => {
      if (url === '/v1/batches/b1' && m === 'GET') return { status: 200, body: batchDetail() }
      if (url === '/v1/batches/b1/cancel' && m === 'POST') return { status: 200, body: batchDetail({ status: 'cancelled' }) }
      return undefined
    })
    await user().click(await screen.findByRole('button', { name: 'Cancel batch' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/v1/batches/b1/cancel')).toBe(true))
  })
})

describe('báo cáo ảnh', () => {
  it('visionLine bỏ trường rỗng và đọc được báo cáo thiếu', () => {
    expect(visionLine(null)).toBe('')
    expect(visionLine(undefined)).toBe('')
    expect(visionLine({ scene: 'portrait', time_of_day: '  ', main_light: 'window' })).toBe('portrait · window')
  })
})
