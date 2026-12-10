import { expect, request, type APIRequestContext } from '@playwright/test'
import { adminStatePath, codeAfter, readTotpState, totpFilePath, writeTotpState } from './totp'

/**
 * Đăng nhập quản trị **một lần** cho cả lượt e2e (GĐ1d23): quản trị bị ép MFA, mã TOTP chỉ
 * dùng được một lần mỗi bước 30 giây, nên không thể để từng bài tự đăng nhập.
 * Kết quả là tệp cookie (`admin-state.json`) cạnh tệp secret; `newUser()` dùng lại.
 */
const BASE_URL = () => process.env.BASE_URL ?? 'http://127.0.0.1:18090'

interface LoginBody {
  mfa_required?: boolean
  mfa_setup_required?: boolean
  ticket?: string
  code?: string
}

async function post(ctx: APIRequestContext, path: string, data: unknown) {
  const r = await ctx.post(path, { data, headers: { 'X-EDP-Request': '1' } })
  const body = (await r.json().catch(() => null)) as LoginBody | null
  return { status: r.status(), body }
}

async function enroll(ctx: APIRequestContext, ticket: string) {
  const made = await post(ctx, '/v1/auth/mfa/enroll', { ticket })
  expect(made.status, `bật MFA cho quản trị (${made.body?.code ?? ''})`).toBe(200)
  const detail = made.body as unknown as { secret?: string; recovery_codes?: string[] }
  if (!detail.secret) throw new Error('máy chủ không trả secret TOTP')
  const { code, step } = await codeAfter(detail.secret, 0)
  const done = await post(ctx, '/v1/auth/mfa/enroll/confirm', { ticket, otp: code })
  expect(done.status, `xác nhận MFA cho quản trị (${done.body?.code ?? ''})`).toBe(200)
  writeTotpState({ secret: detail.secret, last_step: step, recovery_codes: detail.recovery_codes ?? [] })
}

async function verify(ctx: APIRequestContext, ticket: string) {
  const state = readTotpState()
  if (!state) throw new Error(`tài khoản quản trị đang bật MFA nhưng thiếu secret ở ${totpFilePath()}`)
  let last = state.last_step ?? 0
  for (let attempt = 0; attempt < 3; attempt++) {
    const { code, step } = await codeAfter(state.secret, last)
    const r = await post(ctx, '/v1/auth/mfa/verify', { ticket, otp: code })
    if (r.status === 200) {
      writeTotpState({ ...state, last_step: step })
      return
    }
    if (r.body?.code !== 'MFA_INVALID' || attempt === 2) throw new Error(`xác minh MFA quản trị: HTTP ${r.status} ${r.body?.code ?? ''}`)
    last = step
    await new Promise((resolve) => setTimeout(resolve, 30_000))
  }
}

export default async function globalSetup() {
  const email = process.env.ADMIN_EMAIL ?? 'admin@example.com'
  const password = process.env.ADMIN_PASSWORD ?? ''
  if (!password) throw new Error('đặt ADMIN_PASSWORD (tools/web/run_e2e_web.ps1 làm việc này)')
  const ctx = await request.newContext({ baseURL: BASE_URL() })
  try {
    const first = await post(ctx, '/v1/auth/login', { email, password })
    if (first.body?.mfa_setup_required && first.body.ticket) {
      await enroll(ctx, first.body.ticket)
    } else if (first.body?.mfa_required && first.body.ticket) {
      await verify(ctx, first.body.ticket)
    } else if (first.status !== 200) {
      throw new Error(`đăng nhập quản trị thất bại: HTTP ${first.status} ${first.body?.code ?? ''}`)
    }
    const me = await ctx.get('/v1/auth/me')
    expect(me.status(), 'phiên quản trị sau bước xác thực').toBe(200)
    await ctx.storageState({ path: adminStatePath() })
  } finally {
    await ctx.dispose()
  }
}
