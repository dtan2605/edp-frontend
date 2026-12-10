import { adminContext, adminLoginCode, expect, expectNoSeriousA11y, NEW_PW, readyUser, signIn, test } from './helpers'
import { codeAfter } from './totp'

/**
 * Xác thực v2 (GĐ1d23, CR-008): bốn màn hình mới — nhận lời mời, hai bước (MFA), tài khoản,
 * quản trị — chạy thật trên máy chủ và RAW thật qua `tools/web/run_e2e_web.ps1`.
 */
test('[d23] tài khoản: bật hai bước, đăng xuất, đăng nhập lại bằng mã', async ({ page }) => {
  page.setDefaultTimeout(60_000)
  const u = await readyUser(page)

  await page.getByRole('button', { name: `Account menu: ${u.email}` }).click()
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible()
  await expect(page.locator('#main').getByText(u.email)).toBeVisible()
  await expect(page.getByText('Off', { exact: true })).toBeVisible()
  await expectNoSeriousA11y(page, 'tài khoản')

  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const secret = (await page.locator('.mfa-secret').innerText()).trim()
  expect(secret.length).toBeGreaterThan(15)
  await expect(page.locator('.recovery-codes li')).toHaveCount(10)
  const codes = await page.locator('.recovery-codes li').allInnerTexts()
  expect(new Set(codes.map((c) => c.trim())).size).toBe(10)

  const first = await codeAfter(secret, 0)
  await page.getByLabel('Code', { exact: true }).fill(first.code)
  await page.getByRole('button', { name: 'Turn on two-step verification' }).click()
  await expect(page.getByRole('button', { name: 'Turn off', exact: true })).toBeVisible()
  await expect(page.getByText('On', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: `Account menu: ${u.email}` }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)

  await signIn(page, u.email, u.password)
  await expect(page).toHaveURL(/\/mfa$/)
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible()
  await expectNoSeriousA11y(page, 'hai bước')

  await page.getByLabel('Code', { exact: true }).fill('000000')
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('alert')).toBeVisible()

  const next = await codeAfter(secret, first.step)
  await page.getByLabel('Code', { exact: true }).fill(next.code)
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
})

test('[d23] nhận lời mời: liên kết tạo tài khoản', async ({ page }) => {
  page.setDefaultTimeout(60_000)
  const admin = await adminContext()
  const email = `invite${Date.now().toString(16)}@example.com`
  const made = await admin.post('/v1/admin/invites', { data: { email }, headers: { 'X-EDP-Request': '1' } })
  expect(made.status()).toBe(201)
  const { link } = (await made.json()) as { link: string }
  await admin.dispose()

  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await expectNoSeriousA11y(page, 'nhận lời mời')

  await page.getByLabel('Password', { exact: true }).fill('ngan')
  await page.getByLabel('Repeat the password').fill('ngan')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toContainText('10 to 128')

  await page.getByLabel('Password', { exact: true }).fill(NEW_PW)
  await page.getByLabel('Repeat the password').fill(NEW_PW)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  await expect(page.getByRole('button', { name: `Account menu: ${email}` })).toBeVisible()
})

test('[d23] quản trị: đăng nhập bằng mã, người dùng và lời mời', async ({ page }) => {
  page.setDefaultTimeout(60_000)
  const email = process.env.ADMIN_EMAIL ?? 'admin@example.com'
  await page.goto('/')
  await signIn(page, email, process.env.ADMIN_PASSWORD ?? '')
  await expect(page).toHaveURL(/\/mfa$/)
  await page.getByLabel('Code', { exact: true }).fill(await adminLoginCode())
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()

  await page.getByRole('button', { name: `Account menu: ${email}` }).click()
  await page.getByRole('button', { name: 'Administration', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible()
  await expect(page.getByRole('cell', { name: new RegExp(email) }).first()).toBeVisible()
  await expectNoSeriousA11y(page, 'quản trị')

  const invite = `adminui${Date.now().toString(16)}@example.com`
  await page.getByLabel('Email address').fill(invite)
  await page.getByRole('button', { name: 'Create invitation' }).click()
  await expect(page.locator('#main').getByText(`Invitation created for ${invite}.`)).toBeVisible()
  await expect(page.getByText('Email not sent').first()).toBeVisible()
  const link = (await page.locator('code.invite-link').innerText()).trim()
  expect(link).toMatch(/\/register#[A-Za-z0-9_-]{43}$/)

  const row = page.getByRole('row', { name: new RegExp(invite) })
  await row.getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click()
  await expect(row.getByText('Revoked')).toBeVisible()
})
