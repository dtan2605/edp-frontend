import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { SaveThemeDialog } from '../src/components/SaveThemeDialog'
import { I18nProvider } from '../src/i18n'
import en from '../src/i18n/en.json'
import vi_ from '../src/i18n/vi.json'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

type Reply = { status: number; body?: unknown } | undefined
type Handler = (url: string, init: RequestInit) => Reply

/** Thay `fetch` (mẫu d6b): bộ xử lý trả phản hồi giả theo địa chỉ; ghi lại mọi lần gọi. */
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
const builtin = ['studio-pro', 'dreamy-muse', 'neutral-muse', 'elegant', 'warm-film'].map((id) => ({ id, version: 3, name: { en: id, vi: id } }))
const mineA = { id: 'my-a', version: 2, name: { en: 'Của tôi', vi: 'Của tôi' }, kind: 'personal' }
const mineB = { id: 'my-b', version: 1, name: { en: 'Thứ hai', vi: 'Thứ hai' }, kind: 'personal' }
const photo = (over: Record<string, unknown> = {}) => ({ id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 100, height: 80, size_bytes: 1000, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null, ...over })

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

const user = () => userEvent.setup()
const card = (id: string) => document.querySelector(`li[data-theme-id="${id}"]`) as HTMLElement
const radio = (id: string) => card(id).querySelector('input') as HTMLInputElement

/** Route máy chủ dùng chung cho bước ②: ảnh i1 sẵn sàng, danh sách chủ đề và xem trước. */
function themeRoutes(list: unknown[], extra?: (url: string, m: string) => Reply) {
  return (url: string, init: RequestInit): Reply => {
    const m = init.method ?? 'GET'
    if (url === '/v1/auth/me') return { status: 200, body: me }
    if (url === '/v1/themes' && m === 'GET') return { status: 200, body: list }
    if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo() }
    return extra?.(url, m)
  }
}

describe('bước ② chủ đề của tôi', () => {
  it('nhóm My themes hiện; thẻ cá nhân không tải xem trước cho đến khi bấm Preview; 5 thẻ có sẵn vẫn tự tải', async () => {
    const calls = mockFetch(themeRoutes([...builtin, mineA, mineB]))
    mount('/images/i1/theme')
    expect(await screen.findByText('My themes')).toBeInTheDocument()
    expect(document.querySelectorAll('.theme-media img')).toHaveLength(7)
    // thẻ có sẵn có src ngay; thẻ cá nhân chưa có src
    expect(card('elegant').querySelector('img')?.getAttribute('src')).toContain('/theme-preview/elegant')
    expect(card('my-a').querySelector('img')?.getAttribute('src')).toBeNull()
    expect(calls.filter((c) => c.url.includes('theme-preview/my-a'))).toHaveLength(0)
    await user().click(within(card('my-a')).getByRole('button', { name: 'Preview' }))
    expect(card('my-a').querySelector('img')?.getAttribute('src')).toContain('/v1/images/i1/theme-preview/my-a?size=640&v=2')
  })

  it('không có chủ đề cá nhân thì không có nhóm My themes', async () => {
    mockFetch(themeRoutes(builtin))
    mount('/images/i1/theme')
    expect(await screen.findAllByRole('radio')).toHaveLength(5)
    expect(screen.queryByText('My themes')).toBeNull()
  })

  it('đổi tên bằng Enter gọi PUT có X-EDP-Request rồi tải lại danh sách', async () => {
    const calls = mockFetch(
      themeRoutes([...builtin, mineA], (url, m) => {
        if (url === '/v1/themes/personal/my-a' && m === 'PUT') return { status: 200, body: { ...mineA, name: { en: 'Mới', vi: 'Mới' }, version: 2, kind: 'personal', dropped: [] } }
        return undefined
      }),
    )
    mount('/images/i1/theme')
    await screen.findByText('My themes')
    const u = user()
    await u.click(within(card('my-a')).getByRole('button', { name: 'Rename' }))
    const input = within(card('my-a')).getByRole('textbox', { name: 'Theme name' })
    await u.clear(input)
    await u.type(input, 'Mới{Enter}')
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = calls.find((c) => c.method === 'PUT')
    expect(put?.url).toBe('/v1/themes/personal/my-a')
    expect(put?.body).toEqual({ name: 'Mới' })
    expect(put?.headers['X-EDP-Request']).toBe('1')
    await waitFor(() => expect(calls.filter((c) => c.url === '/v1/themes' && c.method === 'GET').length).toBeGreaterThanOrEqual(2))
  })

  it('đổi tên trùng (409 THEME_NAME_EXISTS) hiện thông điệp tiếng Anh, ô nhập còn mở', async () => {
    mockFetch(
      themeRoutes([...builtin, mineA, mineB], (url, m) => {
        if (url === '/v1/themes/personal/my-a' && m === 'PUT') return { status: 409, body: { code: 'THEME_NAME_EXISTS', message: 'x' } }
        return undefined
      }),
    )
    mount('/images/i1/theme')
    await screen.findByText('My themes')
    const u = user()
    await u.click(within(card('my-a')).getByRole('button', { name: 'Rename' }))
    const input = within(card('my-a')).getByRole('textbox', { name: 'Theme name' })
    await u.clear(input)
    await u.type(input, 'Thứ hai{Enter}')
    expect(await within(card('my-a')).findByRole('alert')).toHaveTextContent('You already have a theme with this name.')
    expect(within(card('my-a')).getByRole('textbox', { name: 'Theme name' })).toBeInTheDocument()
  })

  it('xóa qua hộp xác nhận: DELETE có X-EDP-Request, thẻ biến mất; đang chọn thì Apply bị khóa lại', async () => {
    let list: unknown[] = [...builtin, mineA]
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo() }
      if (url === '/v1/themes' && m === 'GET') return { status: 200, body: list }
      if (url === '/v1/themes/personal/my-a' && m === 'DELETE') {
        list = builtin
        return { status: 204 }
      }
      return undefined
    })
    mount('/images/i1/theme')
    await screen.findByText('My themes')
    const u = user()
    await u.click(radio('my-a'))
    expect(screen.getByRole('button', { name: 'Apply theme' })).toBeEnabled()
    await u.click(within(card('my-a')).getByRole('button', { name: 'Delete' }))
    const dialog = card('my-a').querySelector('dialog') as HTMLElement
    expect(within(dialog).getByText('Delete this theme?')).toBeInTheDocument()
    expect(within(dialog).getByText(/“Của tôi” will be removed/)).toBeInTheDocument()
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(document.querySelector('li[data-theme-id="my-a"]')).toBeNull())
    const del = calls.find((c) => c.method === 'DELETE')
    expect(del?.url).toBe('/v1/themes/personal/my-a')
    expect(del?.headers['X-EDP-Request']).toBe('1')
    expect(screen.queryByText('My themes')).toBeNull()
    expect(screen.getByRole('button', { name: 'Apply theme' })).toBeDisabled()
  })
})

describe('hộp thoại Lưu thành chủ đề của tôi', () => {
  const recipe = { tone: { exposure: 0 }, base: { exposure: 1 }, layers: [{ id: 'l1' }], theme: null }

  function renderDialog(r: Record<string, unknown>, onClose = vi.fn()) {
    return render(
      <I18nProvider initial="en">
        <SaveThemeDialog open recipe={r} onClose={onClose} />
      </I18nProvider>,
    )
  }

  it('lưu mới gọi POST {name, recipe} và báo phần không gồm; không có dòng không gồm khi dropped rỗng', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/v1/themes' && (init.method ?? 'GET') === 'GET') return { status: 200, body: builtin }
      if (url === '/v1/themes/personal' && init.method === 'POST') return { status: 201, body: { id: 'my-x', version: 1, name: { en: 'Ấm', vi: 'Ấm' }, kind: 'personal', dropped: ['base', 'layers'] } }
      return undefined
    })
    const u = user()
    renderDialog(recipe)
    await u.type(await screen.findByLabelText('Theme name'), 'Ấm')
    await u.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved “Ấm”. You can pick it at the theme step.')).toBeInTheDocument()
    expect(screen.getByText('Not included (these belong to this photo only): exposure and white balance, regions.')).toBeInTheDocument()
    const post = calls.find((c) => c.method === 'POST' && c.url === '/v1/themes/personal')
    expect(post?.body).toEqual({ name: 'Ấm', recipe })
    expect(post?.headers['X-EDP-Request']).toBe('1')
  })

  it('không có dòng không gồm khi dropped rỗng', async () => {
    mockFetch((url, init) => {
      if (url === '/v1/themes' && (init.method ?? 'GET') === 'GET') return { status: 200, body: builtin }
      if (url === '/v1/themes/personal') return { status: 201, body: { id: 'my-x', version: 1, name: { en: 'Ấm', vi: 'Ấm' }, kind: 'personal', dropped: [] } }
      return undefined
    })
    const u = user()
    renderDialog({ tone: {}, theme: null })
    await u.type(await screen.findByLabelText('Theme name'), 'Ấm')
    await u.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved “Ấm”. You can pick it at the theme step.')).toBeInTheDocument()
    expect(screen.queryByText(/Not included/)).toBeNull()
  })

  it('lỗi 409 THEME_LIMIT_REACHED hiện thông điệp, hộp vẫn mở; Recipe đang dùng chủ đề cá nhân thì có lựa chọn cập nhật', async () => {
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/themes' && m === 'GET') return { status: 200, body: [...builtin, mineA] }
      if (url === '/v1/themes/personal' && m === 'POST') return { status: 409, body: { code: 'THEME_LIMIT_REACHED', message: 'x' } }
      if (url === '/v1/themes/personal/my-a' && m === 'PUT') return { status: 200, body: { id: 'my-a', version: 3, name: mineA.name, kind: 'personal', dropped: [] } }
      return undefined
    })
    const u = user()
    const { rerender } = renderDialog({ tone: {}, theme: null })
    expect(await screen.findByLabelText('Theme name')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
    await u.type(screen.getByLabelText('Theme name'), 'Thêm')
    await u.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You have reached the limit of 50 personal themes. Delete one first.')
    expect(screen.getByLabelText('Theme name')).toBeInTheDocument()

    rerender(
      <I18nProvider initial="en">
        <SaveThemeDialog open recipe={{ tone: {}, theme: { id: 'my-a', version: 2 } }} onClose={vi.fn()} />
      </I18nProvider>,
    )
    const update = await screen.findByRole('radio', { name: 'Update “Của tôi”' })
    await u.click(update)
    expect(screen.queryByLabelText('Theme name')).toBeNull()
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = calls.find((c) => c.method === 'PUT')
    expect(put?.url).toBe('/v1/themes/personal/my-a')
    expect(put?.body).toEqual({ recipe: { tone: {}, theme: { id: 'my-a', version: 2 } } })
  })
})

describe('khóa dịch', () => {
  it('en.json và vi.json có cùng tập khóa', () => {
    expect(Object.keys(vi_).sort()).toEqual(Object.keys(en).sort())
  })
})
