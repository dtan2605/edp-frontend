import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { I18nProvider } from '../src/i18n'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown } | undefined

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

const me = { id: 'u1', email: 'an@example.com', is_admin: false, must_change_password: false, mfa_enabled: false }
const admin = { ...me, id: 'admin1', email: 'boss@example.com', is_admin: true, mfa_enabled: true }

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

function saveTicket(ticket: string, setup: boolean) {
  window.sessionStorage.setItem('edp.mfa', JSON.stringify({ ticket, setup }))
}

const emptyLibrary = { status: 200, body: { items: [], next_cursor: null } }

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
  window.sessionStorage.clear()
  window.location.hash = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.location.hash = ''
})

describe('đăng nhập hai bước', () => {
  it('máy chủ đòi MFA: chuyển sang bước hai và giữ vé trong sessionStorage', async () => {
    const calls = mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/login') return { status: 200, body: { mfa_required: true, ticket: 't-1', expires_in: 300 } }
    })
    mount('/login')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'boss@example.com')
    await user.type(screen.getByLabelText('Password'), 'mat-khau-dung-123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Two-step verification' })).toBeInTheDocument()
    expect(window.sessionStorage.getItem('edp.mfa')).toBe(JSON.stringify({ ticket: 't-1', setup: false }))
    expect(calls.find((c) => c.url === '/v1/auth/login')?.method).toBe('POST')
  })

  it('mã TOTP đúng: gọi /mfa/verify với vé rồi vào Thư viện', async () => {
    saveTicket('t-1', false)
    const calls = mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/mfa/verify') return { status: 200, body: me }
      if (url.startsWith('/v1/images?')) return emptyLibrary
    })
    mount('/mfa')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
    const verify = calls.find((c) => c.url === '/v1/auth/mfa/verify')
    expect(verify?.body).toEqual({ ticket: 't-1', otp: '123456' })
    expect(window.sessionStorage.getItem('edp.mfa')).toBeNull()
  })

  it('mã sai: báo lỗi cạnh ô, giữ vé để thử lại', async () => {
    saveTicket('t-1', false)
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/mfa/verify') return { status: 401, body: { code: 'MFA_INVALID' } }
    })
    mount('/mfa')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not correct')
    expect(screen.getByLabelText('Code')).toHaveValue('')
    expect(window.sessionStorage.getItem('edp.mfa')).not.toBeNull()
  })

  it('quản trị lần đầu: hiện khóa thiết lập và mã khôi phục, xác nhận thì vào Thư viện', async () => {
    saveTicket('t-2', true)
    const codes = ['AAAAA-BBBBB', 'CCCCC-DDDDD']
    const calls = mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/mfa/enroll') return { status: 200, body: { secret: 'JBSWY3DPEHPK3PXP', otpauth_url: 'otpauth://totp/EDP:boss@example.com', recovery_codes: codes } }
      if (url === '/v1/auth/mfa/enroll/confirm') return { status: 200, body: admin }
      if (url.startsWith('/v1/images?')) return emptyLibrary
    })
    mount('/mfa')
    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    expect(screen.getByText(codes[0])).toBeInTheDocument()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Code'), '654321')
    await user.click(screen.getByRole('button', { name: 'Turn on two-step verification' }))
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
    expect(calls.find((c) => c.url === '/v1/auth/mfa/enroll')?.body).toEqual({ ticket: 't-2' })
    expect(calls.find((c) => c.url === '/v1/auth/mfa/enroll/confirm')?.body).toEqual({ ticket: 't-2', otp: '654321' })
  })
})

describe('nhận lời mời', () => {
  it('hai mật khẩu khác nhau: báo lỗi, không gọi máy chủ', async () => {
    window.location.hash = 'inv-token'
    const calls = mockFetch((url) => (url === '/v1/auth/me' ? { status: 401, body: { code: 'AUTH_REQUIRED' } } : undefined))
    mount('/register')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Password'), 'mat-khau-moi-123')
    await user.type(screen.getByLabelText('Repeat the password'), 'mat-khau-moi-999')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The two passwords are not the same.')
    expect(calls.some((c) => c.url === '/v1/auth/register')).toBe(false)
  })

  it('mật khẩu khớp: gửi mã trong location.hash rồi vào Thư viện', async () => {
    window.location.hash = 'inv-token'
    const calls = mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 401, body: { code: 'AUTH_REQUIRED' } }
      if (url === '/v1/auth/register') return { status: 200, body: me }
      if (url.startsWith('/v1/images?')) return emptyLibrary
    })
    mount('/register')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Password'), 'mat-khau-moi-123')
    await user.type(screen.getByLabelText('Repeat the password'), 'mat-khau-moi-123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
    expect(calls.find((c) => c.url === '/v1/auth/register')?.body).toEqual({ token: 'inv-token', password: 'mat-khau-moi-123' })
  })

  it('không có mã trong hash: chỉ dẫn xin lời mời, không hiện ô mật khẩu', async () => {
    mockFetch((url) => (url === '/v1/auth/me' ? { status: 401, body: { code: 'AUTH_REQUIRED' } } : undefined))
    mount('/register')
    expect(await screen.findByText('This page needs an invitation link. Ask an administrator for one.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).toBeNull()
  })
})

describe('tài khoản', () => {
  it('bật MFA bằng phiên đang đăng nhập, rồi đổi trạng thái sang Đang bật', async () => {
    let enabled = false
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: { ...me, mfa_enabled: enabled } }
      if (url === '/v1/auth/mfa/enroll') return { status: 200, body: { secret: 'JBSWY3DPEHPK3PXP', otpauth_url: 'otpauth://totp/EDP:an', recovery_codes: ['AAAAA-BBBBB'] } }
      if (url === '/v1/auth/mfa/enroll/confirm') {
        enabled = true
        return { status: 200, body: { ...me, mfa_enabled: true } }
      }
    })
    mount('/account')
    const user = userEvent.setup()
    expect(await screen.findByText('Off')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Code'), '111111')
    await user.click(screen.getByRole('button', { name: 'Turn on two-step verification' }))
    expect(await screen.findByText('Two-step verification is on.')).toBeInTheDocument()
    expect(await screen.findByText('On')).toBeInTheDocument()
  })

  it('quản trị: thấy ghi chú bắt buộc và không có nút tắt', async () => {
    mockFetch((url) => (url === '/v1/auth/me' ? { status: 200, body: admin } : undefined))
    mount('/account')
    expect(await screen.findByText('Required for administrators')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull()
  })
})

describe('quản trị', () => {
  it('người dùng thường vào /admin bị chuyển về Thư viện', async () => {
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url.startsWith('/v1/images?')) return emptyLibrary
    })
    mount('/admin')
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
  })

  it('quản trị: danh sách người dùng, không tự đặt lại MFA của mình, phát lời mời hiện liên kết', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/v1/auth/me') return { status: 200, body: admin }
      if (url === '/v1/admin/users') return { status: 200, body: { items: [admin, me] } }
      if (url === '/v1/admin/invites' && init.method === 'GET') return { status: 200, body: { items: [] } }
      if (url === '/v1/admin/invites' && init.method === 'POST')
        return { status: 201, body: { id: 'i1', email: 'new@example.com', expires_at: '2026-12-11T00:00:00Z', email_sent: false, link: 'http://127.0.0.1:8080/register#tok-1' } }
    })
    mount('/admin')
    const user = userEvent.setup()
    const tables = await screen.findAllByRole('table')
    const usersTable = tables[0]
    expect(within(usersTable).getByText('boss@example.com')).toBeInTheDocument()
    expect(within(usersTable).getByText('an@example.com')).toBeInTheDocument()
    const selfRow = within(usersTable).getByText('boss@example.com').closest('tr') as HTMLElement
    expect(within(selfRow).getByRole('button', { name: 'Reset two-step' })).toBeDisabled()

    await user.type(screen.getByLabelText('Email address'), 'new@example.com')
    await user.click(screen.getByRole('button', { name: 'Create invitation' }))
    expect(await screen.findByText('http://127.0.0.1:8080/register#tok-1')).toBeInTheDocument()
    expect(screen.getByText('Email not sent')).toBeInTheDocument()
    expect(calls.find((c) => c.url === '/v1/admin/invites' && c.method === 'POST')?.body).toEqual({ email: 'new@example.com' })
  })

  it('thu hồi lời mời: hộp xác nhận rồi DELETE và đổi trạng thái', async () => {
    const invite = { id: 'i2', email: 'cu@example.com', created_at: '2026-12-04T00:00:00Z', expires_at: '2026-12-11T00:00:00Z', status: 'pending', email_sent: true }
    const calls = mockFetch((url, init) => {
      if (url === '/v1/auth/me') return { status: 200, body: admin }
      if (url === '/v1/admin/users') return { status: 200, body: { items: [admin] } }
      if (url === '/v1/admin/invites' && init.method === 'GET') return { status: 200, body: { items: [invite] } }
      if (url === '/v1/admin/invites/i2' && init.method === 'DELETE') return { status: 204 }
    })
    mount('/admin')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))
    const dialog = screen.getByRole('dialog', { name: 'Revoke this invitation?' })
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/v1/admin/invites/i2')).toBe(true))
    expect(await screen.findByText('Invitation revoked.')).toBeInTheDocument()
    expect(await screen.findByText('Revoked')).toBeInTheDocument()
  })
})
