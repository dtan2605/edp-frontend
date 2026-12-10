import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { I18nProvider } from '../src/i18n'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

type Reply = { status: number; body?: unknown } | undefined
type Handler = (url: string, init: RequestInit) => Reply

/** Thay `fetch`: bộ xử lý trả phản hồi giả theo địa chỉ; ghi lại mọi lần gọi (phương thức, địa chỉ, tiêu đề, thân JSON). */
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
const themes = ['studio-pro', 'dreamy-muse', 'neutral-muse', 'elegant', 'warm-film'].map((id) => ({ id, version: 3, name: { en: id === 'elegant' ? 'Elegant' : id, vi: id === 'elegant' ? 'Thanh lịch' : id } }))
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

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
const radio = (id: string) => document.querySelector(`li[data-theme-id="${id}"] input`) as HTMLInputElement

describe('bước ② chọn chủ đề', () => {
  it('5 thẻ xem trước trên chính ảnh; Apply bị khóa đến khi chọn; chọn rồi Apply thì theo dõi job và sang kết quả', async () => {
    let image = photo()
    let polls = 0
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: image }
      if (url === '/v1/images/i1/auto-edit' && m === 'POST') return { status: 202, body: { job_id: 'j1', image_id: 'i1', theme_id: 'elegant', theme_version: 3 } }
      if (url === '/v1/jobs/j1') {
        polls++
        if (polls < 2) return { status: 200, body: { id: 'j1', image_id: 'i1', kind: 'auto_edit', status: 'running', attempt: 1, error_code: null } }
        image = photo({ revision: 1, theme: { id: 'elegant', version: 3 } })
        return { status: 200, body: { id: 'j1', image_id: 'i1', kind: 'auto_edit', status: 'done', attempt: 1, error_code: null, result: { revision: 1 } } }
      }
    })
    mount('/images/i1/theme')
    expect(await screen.findAllByRole('radio')).toHaveLength(5)
    const srcs = Array.from(document.querySelectorAll('.theme-media img')).map((i) => i.getAttribute('src'))
    expect(srcs).toEqual(themes.map((t) => `/v1/images/i1/theme-preview/${t.id}?size=640&v=3`))
    const apply = screen.getByRole('button', { name: 'Apply theme' })
    expect(apply).toBeDisabled()
    expect(screen.getByText('Choose a theme to continue.')).toBeInTheDocument()
    expect(screen.getByText('Choose theme', { selector: '[aria-current="step"]' })).toBeInTheDocument()
    const u = user()
    await u.click(radio('elegant'))
    expect(apply).toBeEnabled()
    await u.click(apply)
    expect(await screen.findByText(/Applying the theme/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply theme' })).toBeDisabled()
    expect(radio('warm-film')).toBeDisabled()
    await advance(2100)
    await advance(2100)
    expect(await screen.findByRole('heading', { name: 'Review result' })).toBeInTheDocument()
    const post = calls.find((c) => c.url === '/v1/images/i1/auto-edit')
    expect(post?.method).toBe('POST')
    expect(post?.headers['X-EDP-Request']).toBe('1')
    expect(post?.body).toEqual({ theme_id: 'elegant', force: false })
  })

  it('ảnh đã có chỉnh tay (409): hỏi xác nhận, Hủy thì không gửi lại, Replace thì gửi lại với force', async () => {
    let posts = 0
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo({ revision: 2, theme: { id: 'neutral-muse', version: 3 } }) }
      if (url === '/v1/images/i1/auto-edit' && m === 'POST') {
        posts++
        const force = (JSON.parse(init.body as string) as { force: boolean }).force
        return force ? { status: 202, body: { job_id: 'j2', image_id: 'i1', theme_id: 'elegant', theme_version: 3 } } : { status: 409, body: { code: 'RECIPE_HAS_MANUAL_EDITS', current_revision: 2 } }
      }
      if (url === '/v1/jobs/j2') return { status: 200, body: { id: 'j2', status: 'running', error_code: null } }
    })
    mount('/images/i1/theme')
    await screen.findAllByRole('radio')
    const u = user()
    await u.click(radio('elegant'))
    await u.click(screen.getByRole('button', { name: 'Apply theme' }))
    const dialog = await screen.findByRole('dialog', { name: 'Replace manual edits?' })
    expect(within(dialog).getByText(/replaces them/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(posts).toBe(1)
    await u.click(screen.getByRole('button', { name: 'Apply theme' }))
    await u.click(await screen.findByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(posts).toBe(3))
    expect(calls.filter((c) => c.url === '/v1/images/i1/auto-edit').map((c) => (c.body as { force: boolean }).force)).toEqual([false, false, true])
  })

  it('job thất bại: thông báo kèm mã, mở khóa để thử lại', async () => {
    mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo() }
      if (url === '/v1/images/i1/auto-edit' && m === 'POST') return { status: 202, body: { job_id: 'j3', image_id: 'i1', theme_id: 'elegant', theme_version: 3 } }
      if (url === '/v1/jobs/j3') return { status: 200, body: { id: 'j3', status: 'failed', error_code: 'RAW_DECODE_LIMIT' } }
    })
    mount('/images/i1/theme')
    await screen.findAllByRole('radio')
    const u = user()
    await u.click(radio('elegant'))
    await u.click(screen.getByRole('button', { name: 'Apply theme' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The theme could not be applied (code RAW_DECODE_LIMIT).')
    expect(screen.getByRole('button', { name: 'Apply theme' })).toBeEnabled()
    expect(radio('elegant')).toBeEnabled()
  })

  it('đang auto-edit rồi (409) hoặc lỗi khác: thông báo theo mã, không treo', async () => {
    mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo() }
      if (url === '/v1/images/i1/auto-edit' && m === 'POST') return { status: 409, body: { code: 'AUTO_EDIT_IN_PROGRESS' } }
    })
    mount('/images/i1/theme')
    await screen.findAllByRole('radio')
    const u = user()
    await u.click(radio('studio-pro'))
    await u.click(screen.getByRole('button', { name: 'Apply theme' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A theme is already being applied to this photo.')
    expect(screen.getByRole('button', { name: 'Apply theme' })).toBeEnabled()
  })

  it('chủ đề đang áp được chọn sẵn và có nhãn "Applied"', async () => {
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1') return { status: 200, body: photo({ revision: 2, theme: { id: 'neutral-muse', version: 3 } }) }
    })
    mount('/images/i1/theme')
    await screen.findAllByRole('radio')
    await waitFor(() => expect(radio('neutral-muse')).toBeChecked())
    expect(within(document.querySelector('li[data-theme-id="neutral-muse"]') as HTMLElement).getByText('Applied')).toBeInTheDocument()
    expect(screen.getAllByText('Applied')).toHaveLength(1)
    // ảnh có Recipe: ③ và ④ trên thanh quy trình là liên kết
    expect(screen.getByRole('link', { name: 'Review & edit' })).toHaveAttribute('href', '/images/i1/result')
    expect(screen.getByRole('link', { name: 'Export' })).toHaveAttribute('href', '/export?image=i1')
  })

  it('thẻ xem trước: chờ có chữ, xong thì hết chữ chờ; lỗi thì có Thử lại đổi địa chỉ ảnh', async () => {
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1') return { status: 200, body: photo() }
    })
    mount('/images/i1/theme')
    await screen.findAllByRole('radio')
    const card = (id: string) => document.querySelector(`li[data-theme-id="${id}"]`) as HTMLElement
    expect(within(card('elegant')).getByText('Rendering preview…')).toBeInTheDocument()
    fireEvent.load(card('elegant').querySelector('img') as HTMLImageElement)
    expect(within(card('elegant')).queryByText('Rendering preview…')).toBeNull()
    await advance(20500)
    expect(within(card('warm-film')).getByText('Still working…')).toBeInTheDocument()
    const bad = card('studio-pro').querySelector('img') as HTMLImageElement
    fireEvent.error(bad)
    expect(within(card('studio-pro')).getByText('Preview failed')).toBeInTheDocument()
    await user().click(within(card('studio-pro')).getByRole('button', { name: 'Retry' }))
    expect((card('studio-pro').querySelector('img') as HTMLImageElement).getAttribute('src')).toBe('/v1/images/i1/theme-preview/studio-pro?size=640&v=3&t=1')
    expect(within(card('studio-pro')).getByText('Rendering preview…')).toBeInTheDocument()
  })

  it('ảnh chưa xong hoặc không tồn tại: về Thư viện', async () => {
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url === '/v1/themes') return { status: 200, body: themes }
      if (url === '/v1/images/i1') return { status: 200, body: photo({ status: 'processing' }) }
      if (url.startsWith('/v1/images?')) return { status: 200, body: { items: [], next_cursor: null } }
    })
    mount('/images/i1/theme')
    expect(await screen.findByRole('heading', { name: 'Your photos' })).toBeInTheDocument()
    expect(await screen.findByText('This photo is still being processed.')).toBeInTheDocument()
  })
})

describe('bước ③ xem kết quả', () => {
  const resultHandler = (image: unknown): Handler => (url) => {
    if (url === '/v1/auth/me') return { status: 200, body: me }
    if (url === '/v1/themes') return { status: 200, body: themes }
    if (url === '/v1/images/i1') return { status: 200, body: image }
  }

  it('ảnh lớn theo revision, thumbnail làm ảnh tạm, Trước/Sau đổi địa chỉ và aria-pressed, thông tin chủ đề, liên kết đổi chủ đề và xuất', async () => {
    mockFetch(resultHandler(photo({ revision: 2, theme: { id: 'elegant', version: 3 } })))
    mount('/images/i1/result')
    const big = (await screen.findByAltText('IMG_1.CR3 with theme Elegant')) as HTMLImageElement
    expect(big.getAttribute('src')).toBe('/v1/images/i1/preview?size=1280&r=2')
    expect(document.querySelector('.result-placeholder')?.getAttribute('src')).toBe('/v1/images/i1/thumbnail')
    expect(screen.getByText('Rendering the preview…')).toBeInTheDocument()
    fireEvent.load(big)
    expect(screen.queryByText('Rendering the preview…')).toBeNull()
    expect(document.querySelector('.result-placeholder')).toBeNull()
    const facts = document.querySelector('.facts') as HTMLElement
    expect(within(facts).getByText('Elegant')).toBeInTheDocument()
    expect(within(facts).getByText('2')).toBeInTheDocument()
    expect(within(facts).getByText('3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'After' })).toHaveAttribute('aria-pressed', 'true')
    await user().click(screen.getByRole('button', { name: 'Before' }))
    expect(screen.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'After' })).toHaveAttribute('aria-pressed', 'false')
    expect((await screen.findByAltText('IMG_1.CR3 before editing')).getAttribute('src')).toBe('/v1/images/i1/preview?size=1280&base=1')
    expect(screen.getByRole('link', { name: 'Change theme' })).toHaveAttribute('href', '/images/i1/theme')
    expect(screen.getAllByRole('link', { name: 'Export' }).some((a) => a.getAttribute('href') === '/export?image=i1')).toBe(true)
    expect(screen.getByText('Review & edit', { selector: '[aria-current="step"]' })).toBeInTheDocument()
  })

  it('chờ lâu: đổi chữ chờ; lỗi: thông báo và Thử lại', async () => {
    mockFetch(resultHandler(photo({ revision: 1, theme: { id: 'elegant', version: 3 } })))
    mount('/images/i1/result')
    const big = (await screen.findByAltText('IMG_1.CR3 with theme Elegant')) as HTMLImageElement
    await advance(20500)
    expect(screen.getByText(/Still rendering/)).toBeInTheDocument()
    fireEvent.error(big)
    expect(await screen.findByRole('alert')).toHaveTextContent('The preview could not be rendered.')
    await user().click(screen.getByRole('button', { name: 'Retry' }))
    expect((await screen.findByAltText('IMG_1.CR3 with theme Elegant')).getAttribute('src')).toBe('/v1/images/i1/preview?size=1280&r=1&t=1')
  })

  it('chưa có Recipe: chuyển sang bước chọn chủ đề', async () => {
    mockFetch((url, init) => (init.method ?? 'GET') === 'GET' && url === '/v1/images/i1' ? { status: 200, body: photo({ revision: 0 }) } : resultHandler(null)(url, init))
    mount('/images/i1/result')
    expect(await screen.findByRole('heading', { name: 'Choose a theme' })).toBeInTheDocument()
  })
})

describe('bước ④ xuất', () => {
  const imageOf: Record<string, unknown> = {
    a: photo({ id: 'a', filename: 'A.CR3', revision: 2, theme: { id: 'elegant', version: 3 } }),
    b: photo({ id: 'b', filename: 'B.NEF', revision: 0 }),
    p: photo({ id: 'p', filename: 'P.ARW', status: 'processing' }),
  }
  const base: Handler = (url, init) => {
    const m = init.method ?? 'GET'
    if (url === '/v1/auth/me') return { status: 200, body: me }
    const one = /^\/v1\/images\/([a-z0-9]+)$/.exec(url)
    if (one && m === 'GET') return imageOf[one[1]] ? { status: 200, body: imageOf[one[1]] } : { status: 404, body: { code: 'NOT_FOUND' } }
  }

  it('loại khỏi danh sách ảnh chưa có Recipe, chưa xong và không tồn tại, kèm lý do và liên kết chọn chủ đề', async () => {
    mockFetch(base)
    mount('/export?image=a&image=b&image=p&image=zz&image=a')
    expect(await screen.findByText('Photos to export (1)')).toBeInTheDocument()
    const list = document.querySelector('.export-list') as HTMLElement
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['A.CR3'])
    const ex = document.querySelector('.export-excluded') as HTMLElement
    expect(within(ex).getByText(/B\.NEF/).closest('li')).toHaveTextContent('No theme applied yet')
    expect(within(ex).getByRole('link', { name: 'Choose theme' })).toHaveAttribute('href', '/images/b/theme')
    expect(within(ex).getByText(/P\.ARW/).closest('li')).toHaveTextContent('Still processing')
    expect(within(ex).getByText(/zz/).closest('li')).toHaveTextContent('Photo not found')
    expect(screen.getByText('1 to export')).toBeInTheDocument()
  })

  it('không có ảnh xuất được: hướng dẫn và không có biểu mẫu', async () => {
    mockFetch(base)
    mount('/export?image=b')
    expect(await screen.findByText('There is nothing to export. Open a photo and apply a theme first.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Back to library' })).toBeInTheDocument()
  })

  it('tùy chọn theo quy tắc: đổi định dạng đổi không gian màu và chất lượng; giá trị sai khóa nút Export', async () => {
    mockFetch(base)
    mount('/export?image=a')
    await screen.findByText('Photos to export (1)')
    const u = user()
    const space = screen.getByLabelText('Color space') as HTMLSelectElement
    expect(screen.getByRole('radio', { name: 'JPEG' })).toBeChecked()
    expect(screen.getByLabelText('Quality (1–100)')).toHaveValue(92)
    expect(Array.from(space.options).filter((o) => o.disabled).map((o) => o.value)).toEqual(['prophoto', 'rec2020'])
    expect(screen.getByText(/support only sRGB, Display P3 and Adobe RGB/)).toBeInTheDocument()
    await u.click(screen.getByRole('radio', { name: 'TIFF 16-bit' }))
    expect(screen.queryByLabelText('Quality (1–100)')).toBeNull()
    expect(Array.from(space.options).some((o) => o.disabled)).toBe(false)
    await u.selectOptions(space, 'prophoto')
    await u.click(screen.getByRole('radio', { name: 'WebP' }))
    expect(space.value).toBe('srgb')
    expect(screen.getByLabelText('Quality (1–100)')).toHaveValue(90)
    const q = screen.getByLabelText('Quality (1–100)')
    await u.clear(q)
    await u.type(q, '150')
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
    expect(q).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Enter a whole number from 1 to 100.')).toBeInTheDocument()
    await u.clear(q)
    await u.type(q, '75')
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()
    await u.type(screen.getByLabelText('Longest side in pixels (optional)'), '30')
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
    expect(screen.getByText('Enter a whole number of at least 64, or leave it empty.')).toBeInTheDocument()
    await u.click(screen.getByRole('checkbox', { name: 'Also export a .cube LUT with a base image' }))
    expect(screen.getByLabelText('LUT size (2–65)')).toHaveValue(33)
  })

  it('xuất: gửi đúng thân yêu cầu, theo dõi tiến độ, hiện liên kết tải khi xong, "Export again" đặt lại', async () => {
    let polls = 0
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/exports' && m === 'POST') return { status: 202, body: { export_id: 'e1', status: 'running', expires_at: '2026-12-01T00:00:00Z' } }
      if (url === '/v1/exports/e1') {
        polls++
        const items = [{ image_id: 'a', filename: 'A.CR3', recipe_revision: 2, status: polls < 2 ? 'running' : 'done', error: null }]
        return polls < 2
          ? { status: 200, body: { id: 'e1', status: 'running', expires_at: '2026-12-01T00:00:00Z', file_name: null, size_bytes: null, image_count: 1, progress: { done: 0, failed: 0, total: 1 }, items } }
          : { status: 200, body: { id: 'e1', status: 'done', expires_at: '2026-12-01T00:00:00Z', file_name: 'A_edp.jpg', size_bytes: 5242880, image_count: 1, progress: { done: 1, failed: 0, total: 1 }, items, download_url: '/v1/exports/e1/download' } }
      }
      return base(url, init)
    })
    mount('/export?image=a')
    await screen.findByText('Photos to export (1)')
    const u = user()
    await u.click(screen.getByRole('button', { name: 'Export' }))
    const post = calls.find((c) => c.url === '/v1/exports')
    expect(post?.headers['X-EDP-Request']).toBe('1')
    expect(post?.body).toEqual({ image_ids: ['a'], format: 'jpeg', color_space: 'srgb', quality: 92 })
    expect(await screen.findByText(/Exporting… 0 of 1 finished/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
    await advance(2100)
    expect(await screen.findByText('Your export is ready')).toBeInTheDocument()
    expect(screen.getByText(/A_edp\.jpg \(5 MiB\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/v1/exports/e1/download')
    await u.click(screen.getByRole('button', { name: 'Export again' }))
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()
  })

  it('nhiều ảnh, một ảnh lỗi (partial): vẫn tải được, liệt kê ảnh lỗi theo mã', async () => {
    imageOf.c = photo({ id: 'c', filename: 'C.CR3', revision: 1 })
    mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/exports' && m === 'POST') return { status: 202, body: { export_id: 'e2', status: 'running', expires_at: '2026-12-01T00:00:00Z' } }
      if (url === '/v1/exports/e2') {
        return {
          status: 200,
          body: {
            id: 'e2', status: 'partial', expires_at: '2026-12-01T00:00:00Z', file_name: 'package.zip', size_bytes: 2048, image_count: 2, progress: { done: 1, failed: 1, total: 2 },
            items: [
              { image_id: 'a', filename: 'A.CR3', recipe_revision: 2, status: 'done', error: null },
              { image_id: 'c', filename: 'C.CR3', recipe_revision: 1, status: 'failed', error: { code: 'EXPORT_OOM', message: 'tiếng Việt' } },
            ],
          },
        }
      }
      return base(url, init)
    })
    mount('/export?image=a&image=c')
    await screen.findByText('Photos to export (2)')
    await user().click(screen.getByRole('button', { name: 'Export' }))
    expect(await screen.findByText('Your export is ready')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download' })).toBeInTheDocument()
    const failed = screen.getByText('These photos could not be exported:').nextElementSibling as HTMLElement
    expect(failed).toHaveTextContent('C.CR3')
    expect(failed).toHaveTextContent('The server ran out of memory. Reduce the size and try again.')
    expect(failed).not.toHaveTextContent('tiếng Việt')
  })

  it('thiếu GPU (503) thông báo rõ; gói thất bại hoàn toàn cho xuất lại', async () => {
    let first = true
    mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/exports' && m === 'POST') {
        if (first) {
          first = false
          return { status: 503, body: { code: 'GPU_UNAVAILABLE', request_id: 'r1' } }
        }
        return { status: 202, body: { export_id: 'e3', status: 'running', expires_at: '2026-12-01T00:00:00Z' } }
      }
      if (url === '/v1/exports/e3') return { status: 200, body: { id: 'e3', status: 'failed', expires_at: '2026-12-01T00:00:00Z', file_name: null, size_bytes: null, image_count: 1, progress: { done: 0, failed: 1, total: 1 }, items: [{ image_id: 'a', filename: 'A.CR3', recipe_revision: 2, status: 'failed', error: { code: 'EXPORT_RENDER', message: 'x' } }] } }
      return base(url, init)
    })
    mount('/export?image=a')
    await screen.findByText('Photos to export (1)')
    const u = user()
    await u.click(screen.getByRole('button', { name: 'Export' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The server graphics card is not available, so exporting does not work right now.')
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()
    await u.click(screen.getByRole('button', { name: 'Export' }))
    expect(await screen.findByText('Nothing could be exported.', { selector: '.banner' })).toBeInTheDocument()
    expect(screen.getByText(/The image could not be rendered\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull()
  })
})

describe('Thư viện (d6b)', () => {
  it('chọn ảnh thì có liên kết Export (N) tới trang xuất với đúng các mã', async () => {
    const items = [photo({ id: 'a', filename: 'A.CR3' }), photo({ id: 'b', filename: 'B.NEF' })]
    mockFetch((url) => {
      if (url === '/v1/auth/me') return { status: 200, body: me }
      if (url.startsWith('/v1/library')) {
        const wrapped = items.map((image) => ({ kind: 'image', image, image_ids: [image.id], batch: null }))
        return { status: 200, body: { edited: { total_images: 0, total_items: 0, items: [], next_cursor: null }, fresh: { total_images: wrapped.length, total_items: wrapped.length, items: wrapped, next_cursor: null } } }
      }
    })
    mount('/library/all')
    const u = user()
    await u.click(await screen.findByRole('checkbox', { name: 'Select A.CR3' }))
    await u.click(screen.getByRole('checkbox', { name: 'Select B.NEF' }))
    expect(screen.getByRole('link', { name: 'Export (2)' })).toHaveAttribute('href', '/export?image=a&image=b')
    // GĐ1d24: ảnh chưa chỉnh nằm ở /library/all, trong khu Not edited yet.
    expect(screen.getAllByRole('link', { name: 'Choose theme' })[0]).toHaveAttribute('href', '/images/a/theme')
  })
})
