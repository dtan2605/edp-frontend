import AxeBuilder from '@axe-core/playwright'
import { expect, request, test as base, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { adminStatePath, codeAfter, readTotpState, writeTotpState } from './totp'

export const TEMP_PW = 'mat-khau-tam-12345'
export const NEW_PW = 'mat-khau-moi-67890'

const baseURL = () => process.env.BASE_URL ?? 'http://127.0.0.1:18090'

/** Phiên quản trị dùng chung do `global-setup.ts` mở (cookie), không cần mã TOTP lại. */
export async function adminContext(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: baseURL(), storageState: adminStatePath() })
}

/** Mã TOTP kế tiếp của quản trị, cho bài đăng nhập quản trị qua giao diện. */
export async function adminLoginCode(): Promise<string> {
  const state = readTotpState()
  if (!state) throw new Error('thiếu secret TOTP quản trị (chạy qua tools/web/run_e2e_web.ps1)')
  const { code, step } = await codeAfter(state.secret, state.last_step ?? 0)
  writeTotpState({ ...state, last_step: step })
  return code
}

/** Tạo người dùng mới qua API quản trị (mật khẩu tạm: phải đổi ở lần đăng nhập đầu). */
export async function newUser(): Promise<{ email: string; password: string }> {
  const ctx = await adminContext()
  const me = await ctx.get('/v1/auth/me')
  expect(me.status(), 'phiên quản trị dùng chung (globalSetup) — chạy qua tools/web/run_e2e_web.ps1').toBe(200)
  const email = `web${Math.random().toString(16).slice(2, 10)}@example.com`
  const created = await ctx.post('/v1/admin/users', { data: { email, temp_password: TEMP_PW }, headers: { 'X-EDP-Request': '1' } })
  expect(created.status()).toBe(201)
  await ctx.dispose()
  return { email, password: TEMP_PW }
}

export async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Người dùng mới đã đổi xong mật khẩu tạm và đang ở Thư viện. */
export async function readyUser(page: Page): Promise<{ email: string; password: string }> {
  const u = await newUser()
  await page.goto('/')
  await signIn(page, u.email, u.password)
  await expect(page).toHaveURL(/\/change-password$/)
  await page.getByLabel('Current password').fill(u.password)
  await page.getByLabel('New password', { exact: true }).fill(NEW_PW)
  await page.getByLabel('Repeat the new password').fill(NEW_PW)
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  return { email: u.email, password: NEW_PW }
}

/** Quét khả năng tiếp cận (WCAG 2.x A và AA, gồm tương phản): không được có vi phạm mức serious hoặc critical (spec tiêu chí 9). */
export async function expectNoSeriousA11y(page: Page, where: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length} nút, ví dụ ${v.nodes[0]?.target.join(' ')})`), `axe ở ${where}`).toEqual([])
}

/** Tệp thử: không phải RAW (văn bản) và RAW cụt (đầu tệp TIFF hợp lệ nhưng không giải mã được). */
export function fixtures(): { notRaw: string; truncated: string } {
  const dir = mkdtempSync(join(tmpdir(), 'edp-web-e2e-'))
  const notRaw = join(dir, 'ghi-chu.txt')
  writeFileSync(notRaw, 'day khong phai tep RAW '.repeat(50))
  const truncated = join(dir, 'cut.nef')
  writeFileSync(truncated, Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]), Buffer.alloc(2048, 7)]))
  return { notRaw, truncated }
}

export function rawFiles(): string[] {
  const v = process.env.EDP_E2E_FILES
  if (!v) throw new Error('đặt EDP_E2E_FILES (mảng JSON các đường dẫn RAW)')
  return JSON.parse(v) as string[]
}

/** GÄ1d24: danh sÃ¡ch Ä‘áº§y Ä‘á»§ nÃ³i lÃ´n á»›i tab Editing; dÃ¹ng sau khi upload khi cáº§n tháº¥y nhÃ³m ChÆ°a chá»‰nh. */
export async function openAllPhotos(page: Page) {
  await page.goto('/library/all')
  await expect(page).toHaveURL(/\/library\/all$/)
}

/**
 * `test` mở rộng: mỗi trang tự kiểm (1) không yêu cầu nào tới nguồn gốc khác (NFR-011), (2) không vi phạm CSP, (3) không lỗi JavaScript chưa bắt.
 */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const problems: string[] = []
      const origin = new URL(baseURL()).origin
      page.on('request', (r) => {
        const u = r.url()
        if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) problems.push(`yêu cầu ra ngoài: ${u}`)
      })
      page.on('console', (m) => {
        if (/content security policy|refused to/i.test(m.text())) problems.push(`CSP: ${m.text()}`)
      })
      page.on('pageerror', (e) => problems.push(`lỗi JavaScript: ${e.message}`))
      await use()
      expect(problems, 'mạng ra ngoài, CSP và lỗi JavaScript').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** Thẻ của bảng Editor (spec GĐ1d11b). Thẻ không chọn bị ẩn, nên phải mở đúng thẻ trước khi tương tác với điều khiển của thẻ đó. */
export type EditorTab = 'Ask AI' | 'Adjust' | 'Crop' | 'Regions' | 'Effects' | 'History'

/** Mở một thẻ của Editor và chờ nội dung của thẻ hiện ra. */
export async function openTab(page: Page, name: EditorTab) {
  const tab = page.getByRole('tab', { name, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible()
}

/**
 * Mở mục "Quick command (works offline)" (ô lệnh từ khóa) ở cuối thẻ Ask AI (GĐ1d16 mục 3.3): mở thẻ Ask AI rồi mở mục nếu đang đóng.
 */
export async function openQuickCommand(page: Page) {
  await openTab(page, 'Ask AI')
  const group = page.locator('details.quick-command')
  if (!(await group.evaluate((el) => (el as HTMLDetailsElement).open))) await group.locator('> summary').click()
}

/** Mở dòng hiệu ứng (accordion, GĐ1d16) nếu thân đang ẩn. `row` là `.fx-row` của hiệu ứng. */
export async function expandRow(row: Locator) {
  if (!(await row.locator('.fx-row-body').isVisible())) await row.locator('.fx-row-toggle').click()
}

/** Mở "Cài đặt thêm" của một dòng hiệu ứng (GĐ1d16) nếu đang đóng: Blend, Area, Invert và các thanh còn lại nằm trong đó. */
export async function expandMore(row: Locator) {
  await expandRow(row)
  const more = row.locator('.fx-more-toggle', { hasText: 'More settings' })
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
}
/** Mở mọi nhóm thanh của thẻ Adjust (GĐ1d16: chỉ Basic mở sẵn); bấm tiêu đề của nhóm đang đóng. */
export async function openAllGroups(page: Page) {
  const details = page.locator('details.control-group[data-group]')
  const n = await details.count()
  for (let i = 0; i < n; i++) {
    const d = details.nth(i)
    if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator('> summary').click()
  }
}
