import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../src/App'
import { DescribeTheme } from '../src/components/DescribeTheme'
import { mentionsRegion } from '../src/editor/commands/regionHint'
import { I18nProvider } from '../src/i18n'
import en from '../src/i18n/en.json'
import vi_ from '../src/i18n/vi.json'
import { AuthProvider } from '../src/state/AuthContext'
import { ToastProvider } from '../src/state/Toast'

type Reply = { status: number; body?: unknown } | undefined
type Handler = (url: string, init: RequestInit) => Reply

/** Thay `fetch` (mẫu d7a): bộ xử lý trả phản hồi giả theo địa chỉ; ghi lại mọi lần gọi. */
function mockFetch(handler: Handler) {
  const calls: Array<{ method: string; url: string; headers: Record<string, string>; body: unknown }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined })
      // GĐ1d7c: mọi lần Generate dò chủ đề có sẵn trước; mặc định không khớp
      const r = handler(url, init) ?? (url === '/v1/themes/match' ? { status: 200, body: { match: null } } : { status: 404, body: { code: 'NOT_FOUND' } })
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

const recipe = {
  version: 1,
  base: { exposure: 0, wb: { mode: 'as_shot', kelvin: 6500, tint: 0 } },
  tone: { contrast: 8, highlights: 0, shadows: 0, blacks: 0 },
  color: { saturation: 0, vibrance: 0, grade: { midtones: { hue: 40, sat: 6 }, shadows: { hue: 0, sat: 0 }, highlights: { hue: 0, sat: 0 } }, hsl: { red: { hue: 0, sat: 10, lum: 0 } } },
  detail: { clarity: 0 },
}

const gen = (over: Record<string, unknown> = {}) => ({
  understood: 'Autumn afternoon sun: warm with golden highlights.',
  name: { en: 'Autumn Glow', vi: 'Nắng thu' },
  levels: { monochrome: false },
  recipe,
  exposure_offset: 0.35,
  neutral: false,
  unsupported: [],
  cached: false,
  elapsed_ms: 6400,
  ...over,
})

const saved = { id: 'my-new', version: 1, name: { en: 'Renamed', vi: 'Đổi tên' }, kind: 'personal', dropped: [] }

const user = () => userEvent.setup()

function mountDescribe(lang: 'en' | 'vi' = 'en', onSaved = vi.fn(), onUseExisting = vi.fn()) {
  render(
    <I18nProvider initial={lang}>
      <DescribeTheme lang={lang} onSaved={onSaved} onUseExisting={onUseExisting} />
    </I18nProvider>,
  )
  return onSaved
}

const warmFilm = { id: 'warm-film', version: 3, name: { en: 'Warm Film', vi: 'Phim ấm' }, kind: 'builtin', covered: 4, total: 4 }

describe('GĐ1d7c: mô tả khớp chủ đề có sẵn thì dùng, không thì tạo mới', () => {
  it('khớp: hiện chủ đề, không gọi sinh; "Use this theme" chọn thẻ và xóa ô nhập', async () => {
    const calls = mockFetch((url) => (url === '/v1/themes/match' ? { status: 200, body: { match: warmFilm } } : undefined))
    const onUse = vi.fn()
    mountDescribe('en', vi.fn(), onUse)
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'nắng chiều vàng ấm')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText('Your description matches the existing theme “Warm Film”.')).toBeInTheDocument()
    expect(calls.map((c) => c.url)).toEqual(['/v1/themes/match'])
    expect(calls[0].body).toEqual({ description: 'nắng chiều vàng ấm' })
    await u.click(screen.getByRole('button', { name: 'Use this theme' }))
    expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ id: 'warm-film' }))
    expect(screen.getByLabelText('Describe the look you want')).toHaveValue('')
    expect(screen.queryByText(/matches the existing theme/)).toBeNull()
  })

  it('khớp nhưng chọn "Create a new theme instead": mới gọi sinh', async () => {
    const calls = mockFetch((url) => {
      if (url === '/v1/themes/match') return { status: 200, body: { match: warmFilm } }
      if (url === '/v1/themes/generate') return { status: 200, body: gen() }
      return undefined
    })
    const onUse = vi.fn()
    mountDescribe('en', vi.fn(), onUse)
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'warm')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    await u.click(await screen.findByRole('button', { name: 'Create a new theme instead' }))
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    expect(calls.map((c) => c.url)).toEqual(['/v1/themes/match', '/v1/themes/generate'])
    expect(onUse).not.toHaveBeenCalled()
    expect(screen.queryByText(/matches the existing theme/)).toBeNull()
  })

  it('dò lỗi (máy chủ cũ trả 404) thì vẫn sinh chủ đề mới, không hiện lỗi sai', async () => {
    const calls = mockFetch((url) => {
      if (url === '/v1/themes/match') return { status: 404, body: { code: 'NOT_FOUND' } }
      if (url === '/v1/themes/generate') return { status: 200, body: gen() }
      return undefined
    })
    mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'autumn afternoon sun')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    expect(calls.map((c) => c.url)).toEqual(['/v1/themes/match', '/v1/themes/generate'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('tiếng Việt hiện tên tiếng Việt; chưa cài mô hình thì báo rõ nhưng việc dò vẫn không lỗi', async () => {
    mockFetch((url) => (url === '/v1/themes/match' ? { status: 200, body: { match: warmFilm } } : undefined))
    mountDescribe('vi')
    const u = user()
    await u.type(screen.getByLabelText(vi_['describe.label']), 'nắng chiều vàng ấm')
    await u.click(screen.getByRole('button', { name: vi_['describe.generate'] }))
    expect(await screen.findByText('Mô tả của bạn khớp với chủ đề có sẵn “Phim ấm”.')).toBeInTheDocument()
    expect(vi_['error.LLM_UNAVAILABLE']).toContain('vẫn dùng bình thường')
    expect(en['error.LLM_UNAVAILABLE']).toContain('Existing themes still work')
  })
})

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('nhận biết vùng (regionHint)', () => {
  it('bắt vùng da, nền, người; bỏ bầu trời và toàn ảnh', () => {
    expect(mentionsRegion('da đỏ quá')).toBe(true)
    expect(mentionsRegion('nền sáng')).toBe(true)
    expect(mentionsRegion('nguoi')).toBe(true)
    expect(mentionsRegion('làm da đỏ hơn và nền xanh hơn')).toBe(true)
    expect(mentionsRegion('bầu trời xanh')).toBe(false)
    expect(mentionsRegion('blue sky')).toBe(false)
    expect(mentionsRegion('clean bright Korean portrait')).toBe(false)
    expect(mentionsRegion('dam hon')).toBe(false)
  })
})

describe('i18n và mã lỗi', () => {
  it('EN và VI cùng số khóa và cùng tập khóa describe.* và error.*', () => {
    expect(Object.keys(vi_).length).toBe(Object.keys(en).length)
    const pick = (d: Record<string, string>) => Object.keys(d).filter((k) => k.startsWith('describe.') || k.startsWith('error.LLM') || k === 'error.DESCRIPTION_INVALID' || k === 'error.THEME_OFFSET_INVALID')
    expect(pick(vi_).sort()).toEqual(pick(en).sort())
    expect(pick(en).length).toBeGreaterThan(0)
  })
})

describe('DescribeTheme', () => {
  it('Generate gọi đúng yêu cầu có X-EDP-Request, hiện trạng thái chờ rồi "Understood as" và bảng chỉ dòng khác 0', async () => {
    let release!: (r: Response) => void
    const fetchMock = vi.fn((url: string) =>
      url === '/v1/themes/match' ? Promise.resolve(new Response(JSON.stringify({ match: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })) : new Promise<Response>((res) => (release = res)),
    )
    vi.stubGlobal('fetch', fetchMock)
    mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'autumn afternoon sun')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Generating')
    expect(screen.getByLabelText('Describe the look you want')).toBeDisabled()
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(2)) // 1) dò chủ đề có sẵn, 2) sinh mới
    expect(fetchMock.mock.calls[0][0]).toBe('/v1/themes/match')
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit]
    expect(url).toBe('/v1/themes/generate')
    expect((init.headers as Record<string, string>)['X-EDP-Request']).toBe('1')
    expect(JSON.parse(init.body as string)).toEqual({ description: 'autumn afternoon sun' })
    release(new Response(JSON.stringify(gen()), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    expect(await screen.findByText('Understood as:')).toBeInTheDocument()
    expect(screen.getByText('Exposure (EV)').nextElementSibling).toHaveTextContent('+0.35')
    expect(screen.getByText('Contrast').nextElementSibling).toHaveTextContent('+8')
    expect(screen.getByText('Warm/cool tone').nextElementSibling).toHaveTextContent('hue 40°, saturation 6')
    expect(screen.getByText('HSL Red').nextElementSibling).toHaveTextContent('hue 0, saturation 10, luminance 0')
    expect(screen.queryByText('Saturation')).toBeNull()
    expect(screen.queryByText('Vibrance')).toBeNull()
  })

  it('chưa gọi lưu trước khi bấm Save; Save gửi tên đã sửa và exposure_offset', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/v1/themes/generate' && init.method === 'POST') return { status: 200, body: gen() }
      if (url === '/v1/themes/personal' && init.method === 'POST') return { status: 201, body: saved }
      return undefined
    })
    const onSaved = mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'nắng chiều vàng ấm')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    const nameBox = await screen.findByLabelText('Theme name')
    expect(calls.some((c) => c.url === '/v1/themes/personal')).toBe(false)
    expect(nameBox).toHaveValue('Autumn Glow')
    await u.clear(nameBox)
    await u.type(nameBox, 'Nắng thu ấm')
    await u.click(screen.getByRole('button', { name: 'Save as my theme' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved))
    const post = calls.find((c) => c.url === '/v1/themes/personal')
    expect(post?.headers['X-EDP-Request']).toBe('1')
    expect(post?.body).toEqual({ name: 'Nắng thu ấm', recipe, exposure_offset: 0.35 })
  })

  it('kết quả neutral chỉ hiện "Nothing to apply", không có nút Save', async () => {
    mockFetch((url) => (url === '/v1/themes/generate' ? { status: 200, body: gen({ neutral: true, recipe: {}, exposure_offset: 0 }) } : undefined))
    mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'chào bạn')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText('Nothing to apply. Describe the look you want for the photo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save as my theme' })).toBeNull()
  })

  it('kết quả neutral cho câu nhắc vùng vẫn hiện cảnh báo vùng (giải thích vì sao không có gì để áp), câu thường thì không', async () => {
    mockFetch((url) => (url === '/v1/themes/generate' ? { status: 200, body: gen({ neutral: true, recipe: {}, exposure_offset: 0 }) } : undefined))
    mountDescribe()
    const u = user()
    const box = screen.getByLabelText('Describe the look you want')
    await u.type(box, 'chào bạn')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    await screen.findByText('Nothing to apply. Describe the look you want for the photo.')
    expect(screen.queryByRole('note')).toBeNull()
    await u.clear(box)
    await u.type(box, 'làm da đỏ hơn')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('note')).toHaveTextContent('adjusts the whole photo')
    expect(screen.queryByRole('button', { name: 'Save as my theme' })).toBeNull()
  })

  it('cảnh báo vùng khi mô tả nhắc da hoặc nền, không cảnh báo với "blue sky"', async () => {
    mockFetch((url) => (url === '/v1/themes/generate' ? { status: 200, body: gen() } : undefined))
    mountDescribe()
    const u = user()
    const box = screen.getByLabelText('Describe the look you want')
    await u.type(box, 'blue sky')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    await screen.findByText('Understood as:')
    expect(screen.queryByRole('note')).toBeNull()
    await u.clear(box)
    await u.type(box, 'làm da đỏ hơn và nền xanh hơn')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('note')).toHaveTextContent('adjusts the whole photo')
  })

  it('mã lỗi LLM_BUSY hiện thông điệp tiếng Anh', async () => {
    mockFetch((url) => (url === '/v1/themes/generate' ? { status: 503, body: { code: 'LLM_BUSY' } } : undefined))
    mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'warm')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The theme describer is busy. Try again in a minute.')
  })

  it('lưu trùng tên (409 THEME_NAME_EXISTS) hiện thông điệp, hộp vẫn còn kết quả', async () => {
    mockFetch((url, init) => {
      if (url === '/v1/themes/generate') return { status: 200, body: gen() }
      if (url === '/v1/themes/personal' && init.method === 'POST') return { status: 409, body: { code: 'THEME_NAME_EXISTS' } }
      return undefined
    })
    const onSaved = mountDescribe()
    const u = user()
    await u.type(screen.getByLabelText('Describe the look you want'), 'warm')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    await screen.findByText('Understood as:')
    await u.click(screen.getByRole('button', { name: 'Save as my theme' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You already have a theme with this name.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByText('Understood as:')).toBeInTheDocument()
  })

  it('bản VI điền tên VI và hiện thông điệp VI', async () => {
    mockFetch((url) => (url === '/v1/themes/generate' ? { status: 503, body: { code: 'LLM_TIMEOUT' } } : undefined))
    mountDescribe('vi')
    const u = user()
    await u.type(screen.getByLabelText('Mô tả phong cách bạn muốn'), 'nắng chiều')
    await u.click(screen.getByRole('button', { name: 'Tạo chủ đề' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tạo chủ đề mất quá lâu. Hãy thử lại.')
  })
})

describe('ThemeScreen nối khối mô tả', () => {
  it('sau khi lưu, chủ đề mới được chọn sẵn và có thông báo, chưa tự áp', async () => {
    const list = [
      { id: 'studio-pro', version: 3, name: { en: 'Studio Pro', vi: 'Studio Pro' } },
      { id: 'elegant', version: 3, name: { en: 'Elegant', vi: 'Elegant' } },
    ]
    const photo = { id: 'i1', status: 'ready', filename: 'IMG_1.CR3', make: 'Canon', model: 'EOS R6', width: 100, height: 80, size_bytes: 1000, created_at: '2026-01-01T00:00:00Z', revision: 0, theme: null }
    const calls = mockFetch((url, init) => {
      const m = init.method ?? 'GET'
      if (url === '/v1/auth/me') return { status: 200, body: { id: 'u1', email: 'an@example.com', is_admin: false, must_change_password: false } }
      if (url === '/v1/images/i1' && m === 'GET') return { status: 200, body: photo }
      if (url === '/v1/themes' && m === 'GET') return { status: 200, body: list }
      if (url === '/v1/themes/generate') return { status: 200, body: gen() }
      if (url === '/v1/themes/personal' && m === 'POST') {
        list.push({ ...saved, kind: 'personal' } as never)
        return { status: 201, body: saved }
      }
      return undefined
    })
    render(
      <I18nProvider initial="en">
        <MemoryRouter initialEntries={['/images/i1/theme']}>
          <ToastProvider>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </I18nProvider>,
    )
    const u = user()
    await u.type(await screen.findByLabelText('Describe the look you want'), 'nắng chiều')
    await u.click(screen.getByRole('button', { name: 'Generate' }))
    await screen.findByText('Understood as:')
    await u.click(screen.getByRole('button', { name: 'Save as my theme' }))
    await waitFor(() => expect(calls.some((c) => c.url === '/v1/themes/personal')).toBe(true))
    const radio = await waitFor(() => {
      const r = document.querySelector('li[data-theme-id="my-new"] input') as HTMLInputElement | null
      expect(r).not.toBeNull()
      return r as HTMLInputElement
    })
    expect(radio.checked).toBe(true)
    expect(await screen.findByText(/Select it and press Apply theme/)).toBeInTheDocument()
    expect(calls.some((c) => c.url === '/v1/images/i1/auto-edit')).toBe(false)
    expect(within(document.body).getByRole('button', { name: 'Apply theme' })).toBeEnabled()
  })
})
