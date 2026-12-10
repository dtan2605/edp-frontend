import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { I18nProvider } from '../src/i18n'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown } | undefined

/** Thay `fetch`: danh sách (phương thức, đường dẫn) → phản hồi giả; ghi lại mọi lần gọi. */
function mockFetch(handler: Handler) {
  const calls: Array<{ method: string; url: string; headers: Record<string, string>; body: unknown }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined })
      const r = handler(url, init) ?? { status: 404, body: { code: 'NOT_FOUND' } }
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

const me = { id: 'u1', email: 'an@example.com', is_admin: false, must_change_password: false }

const libraryResponse = (items: any[]) => {
  const wrap = (image: any) => ({ kind: 'image', image, image_ids: [image.id], batch: null })
  const edited = items.filter((image) => image.revision >= 1).map(wrap)
  const fresh = items.filter((image) => image.revision < 1).map(wrap)
  return {
    edited: { total_images: edited.length, total_items: edited.length, items: edited, next_cursor: null },
    fresh: { total_images: fresh.length, total_items: fresh.length, items: fresh, next_cursor: null },
  }
}

function mount(path: string) {
  return render(
    <I18nProvider initial="en">
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </I18nProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('đăng nhập', () => {
  it('chưa đăng nhập: vào /library bị chuyển sang Đăng nhập', async () => {
    mockFetch((url) => (url === '/v1/auth/me' ? { status: 401, body: { code: 'AUTH_REQUIRED' } } : undefined))
    mount('/library')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Sign in · EDP'))
  })

  it('sai mật khẩu: một thông điệp chung role=alert gần ô nhập, ô mật khẩu được xóa', async () => {
    const calls = mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/login') return { status: 401, body: { code: 'AUTH_INVALID', message: 'tiếng Việt', request_id: 'r' } }
    })
    mount('/login')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'an@example.com')
    await user.type(screen.getByLabelText('Password'), 'sai-mat-khau-123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The email or password is not correct, or the account is temporarily locked.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    const login = calls.find((c) => c.url === '/v1/auth/login')
    expect(login?.method).toBe('POST')
    expect(login?.headers['X-EDP-Request']).toBe('1')
  })

  it('đăng nhập đúng vào Thư viện và quay lại đường dẫn đã mở trước đó', async () => {
    let authed = false
    mockFetch((url) => {
      if (url === '/v1/auth/me') return authed ? { status: 200, body: me } : { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/login') {
        authed = true
        return { status: 200, body: me }
      }
      if (url.startsWith('/v1/library')) return { status: 200, body: libraryResponse([]) }
    })
    mount('/library')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'an@example.com')
    await user.type(screen.getByLabelText('Password'), 'mat-khau-dung-123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
    expect(await screen.findByText('Nothing in progress yet. Choose a theme for a new photo to start.')).toBeInTheDocument()
  })

  it('mật khẩu tạm: bị ép sang màn đổi mật khẩu, không vào được Thư viện', async () => {
    mockFetch((url) => (url === '/v1/auth/me' ? { status: 200, body: { ...me, must_change_password: true } } : undefined))
    mount('/library')
    expect(await screen.findByRole('heading', { name: 'Set a new password' })).toBeInTheDocument()
    expect(screen.getByText('Your password is temporary. Choose a new one to continue.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your photos' })).toBeNull()
  })
})

describe('đổi mật khẩu', () => {
  it('hai mật khẩu mới khác nhau: báo lỗi cạnh ô, không gọi máy chủ', async () => {
    const calls = mockFetch((url) => (url === '/v1/auth/me' ? { status: 200, body: { ...me, must_change_password: true } } : undefined))
    mount('/change-password')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Current password'), 'mat-khau-tam-123')
    await user.type(screen.getByLabelText('New password'), 'mat-khau-moi-123')
    await user.type(screen.getByLabelText('Repeat the new password'), 'mat-khau-moi-999')
    await user.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The two new passwords are not the same.')
    expect(calls.some((c) => c.url === '/v1/auth/password')).toBe(false)
  })

  it('mật khẩu quá yếu (422): thông điệp theo mã gắn với ô mật khẩu mới; thành công vào Thư viện', async () => {
    let weak = true
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: { ...me, must_change_password: true } }
      if (url === '/v1/auth/password') return weak ? { status: 422, body: { code: 'PASSWORD_TOO_WEAK' } } : { status: 204 }
      if (url.startsWith('/v1/library')) return { status: 200, body: libraryResponse([]) }
    })
    mount('/change-password')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Current password'), 'mat-khau-tam-123')
    await user.type(screen.getByLabelText('New password'), 'mat-khau-moi-123')
    await user.type(screen.getByLabelText('Repeat the new password'), 'mat-khau-moi-123')
    await user.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('10 to 128 characters')
    expect(screen.getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true')
    weak = false
    await user.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
  })
})

describe('Thư viện', () => {
  const photos = [
    { id: 'a', status: 'ready', filename: 'A.CR3', make: 'Canon', model: 'EOS R6', width: 100, height: 80, size_bytes: 1000, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null },
    { id: 'b', status: 'failed', filename: 'B.NEF', make: 'Nikon', model: 'Z 30', width: null, height: null, size_bytes: 2000, created_at: '2026-01-01T00:00:01Z', revision: 0, theme: null, error: { code: 'RAW_UNSUPPORTED', message: 'x' } },
  ]

  it('hiện lưới ảnh với trạng thái; ảnh lỗi có nút Thử lại gọi POST /retry', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url.startsWith('/v1/library')) return { status: 200, body: libraryResponse(photos) }
      if (url === '/v1/images/b/retry' && init.method === 'POST') return { status: 202, body: { ...photos[1], status: 'queued', error: undefined } }
    })
    mount('/library/all')
    const grid = await screen.findByRole('list', { name: 'Not edited yet' })
    expect(within(grid).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('2 photos')).toBeInTheDocument()
    expect(screen.getByText('This file could not be read (camera: Nikon Z 30).')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Queued')).toBeInTheDocument())
    expect(calls.find((c) => c.url === '/v1/images/b/retry')?.headers['X-EDP-Request']).toBe('1')
  })

  it('xóa: bấm Delete mở hộp xác nhận (không xóa ngay); xác nhận mới gọi DELETE và báo kết quả', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url.startsWith('/v1/library')) return { status: 200, body: libraryResponse(photos) }
      if (url === '/v1/images/a' && init.method === 'DELETE') return { status: 204 }
    })
    mount('/library/all')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Select A.CR3' }))
    await user.click(screen.getByRole('button', { name: 'Delete (1)' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete photos?' })
    expect(within(dialog).getByText(/This cannot be undone/)).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/v1/images/a')).toBe(true))
    expect(await screen.findByText('Deleted 1 of 1.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select A.CR3' })).toBeNull()
  })

  it('hết phiên giữa chừng (401) đưa về Đăng nhập', async () => {
    let expired = false
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url.startsWith('/v1/library')) return expired ? { status: 401, body: { code: 'AUTH_REQUIRED' } } : { status: 200, body: libraryResponse([{ ...photos[0], status: 'processing' }]) }
      if (url === '/v1/images/a') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
    })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mount('/library/all')
      await screen.findByRole('list', { name: 'Not edited yet' })
      expired = true
      await vi.advanceTimersByTimeAsync(3100)
      expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('trang chủ không hiện thanh quy trình và vẫn đổi ngôn ngữ ngay', async () => {
    mockFetch((url) => (url === '/v1/auth/me' ? { status: 200, body: me } : url.startsWith('/v1/library') ? { status: 200, body: libraryResponse([]) } : undefined))
    mount('/library/all')
    await screen.findByRole('heading', { name: 'Your photos' })
    expect(screen.queryByRole('navigation', { name: 'Workflow' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tiếng Việt' }))
    expect(await screen.findByRole('heading', { name: 'Ảnh của bạn' })).toBeInTheDocument()
    expect(screen.getByText('Chưa có ảnh nào')).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Thư viện · EDP'))
  })
})
