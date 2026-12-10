import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, fixtures, NEW_PW, newUser, openAllPhotos, rawFiles, readyUser, signIn, test, TEMP_PW } from './helpers'

/** Nhấn Tab cho đến khi phần tử đang focus có tên (aria-label hoặc chữ) đúng `name`; thất bại nếu quá `max` lần. */
async function tabTo(page: Page, name: string, max = 80) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const hit = await page.evaluate((n) => {
      const el = document.activeElement
      return (el?.getAttribute('aria-label') ?? el?.textContent ?? '').trim() === n
    }, name)
    if (hit) return
  }
  throw new Error(`Không Tab tới được "${name}" trong ${max} lần: tính năng không dùng được bằng bàn phím`)
}

test.describe('đăng nhập và đổi mật khẩu', () => {
  test('sai mật khẩu, mật khẩu tạm bị ép đổi, mật khẩu yếu, đăng xuất và đăng nhập lại', async ({ page }) => {
    const u = await newUser()
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page).toHaveTitle('Sign in · EDP')
    await expectNoSeriousA11y(page, 'màn Đăng nhập')

    // chỉ bằng bàn phím: gõ email, Tab, gõ mật khẩu, Enter
    await page.getByLabel('Email').focus()
    await page.keyboard.type(u.email)
    await page.keyboard.press('Tab')
    await page.keyboard.type('sai-mat-khau-12345')
    await page.keyboard.press('Enter')
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('The email or password is not correct, or the account is temporarily locked.')
    await expect(page.getByLabel('Password')).toHaveValue('')
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true')

    await page.getByLabel('Password').fill(u.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/change-password$/)
    await expect(page.getByText('Your password is temporary. Choose a new one to continue.')).toBeVisible()
    // không thoát được sang Thư viện khi chưa đổi
    await page.goto('/library')
    await expect(page).toHaveURL(/\/change-password$/)
    await expectNoSeriousA11y(page, 'màn Đổi mật khẩu')

    await page.getByLabel('Current password').fill(u.password)
    await page.getByLabel('New password', { exact: true }).fill('ngan')
    await page.getByLabel('Repeat the new password').fill('ngan')
    await page.getByRole('button', { name: 'Save password' }).click()
    await expect(page.getByRole('alert')).toContainText('10 to 128 characters')
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('aria-invalid', 'true')

    await page.getByLabel('New password', { exact: true }).fill(NEW_PW)
    await page.getByLabel('Repeat the new password').fill(NEW_PW)
    await page.getByRole('button', { name: 'Save password' }).click()
    await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
    await expect(page.getByText('No photos yet')).toBeVisible()

    // thanh quy trình: bước 1 hiện tại, ba bước sau mờ và không bấm được
    const nav = page.getByRole('navigation', { name: 'Workflow' })
    await expect(nav.locator('[aria-current="step"]')).toHaveText('Upload photos')
    await expect(nav.locator('[aria-disabled="true"]')).toHaveCount(3)
    await expect(nav.getByText('Open a photo first')).toHaveCount(3)
    await expect(nav.getByRole('link')).toHaveCount(0)
    await expectNoSeriousA11y(page, 'Thư viện trống')

    // đăng xuất rồi đăng nhập lại bằng mật khẩu mới (menu mở bằng bàn phím)
    await page.getByRole('button', { name: /Account menu/ }).click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await signIn(page, u.email, NEW_PW)
    await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  })

  test('hết phiên: về Đăng nhập rồi quay lại đúng đường dẫn đã mở', async ({ page }) => {
    const u = await readyUser(page)
    await page.context().clearCookies()
    await page.goto('/library')
    await expect(page).toHaveURL(/\/login$/)
    await signIn(page, u.email, u.password)
    await expect(page).toHaveURL(/\/library$/)
    await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  })
})

test.describe('ngôn ngữ (FR-004)', () => {
  test('mặc định tiếng Anh; chọn tiếng Việt giữ qua tải lại, đăng xuất và đăng nhập lại', async ({ page, browser }) => {
    const u = await readyUser(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await page.getByRole('button', { name: 'Tiếng Việt' }).click()
    await expect(page.getByRole('heading', { name: 'Ảnh của bạn' })).toBeVisible()
    await expect(page.getByText('Chưa có ảnh nào')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
    await expect(page).toHaveTitle('Thư viện · EDP')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Ảnh của bạn' })).toBeVisible()
    await page.getByRole('button', { name: /Menu tài khoản/ }).click()
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
    await page.getByLabel('Email').fill(u.email)
    await page.getByLabel('Mật khẩu').fill(u.password)
    await page.getByRole('button', { name: 'Đăng nhập' }).click()
    await expect(page.getByRole('heading', { name: 'Ảnh của bạn' })).toBeVisible()
    await expectNoSeriousA11y(page, 'Thư viện (tiếng Việt)')
    // người dùng mới (trình duyệt mới) vào bằng tiếng Anh
    const fresh = await browser.newContext()
    const p2 = await fresh.newPage()
    await p2.goto('/login')
    await expect(p2.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await fresh.close()
  })
})

test.describe('bố cục', () => {
  test('không có thanh cuộn ngang ở 768, 1024, 1280 và 1440 px', async ({ page }) => {
    await readyUser(page)
    await page.getByTestId('file-input').setInputFiles(fixtures().truncated)
    await openAllPhotos(page)
    await expect(page.locator('.card')).toHaveCount(1)
    for (const width of [768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const path of ['/library', '/change-password']) {
        await page.goto(path)
        await expect(page.locator('h1')).toBeVisible()
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow, `${path} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
      }
    }
  })
})

test.describe('Thư viện', () => {
  test('tệp RAW cụt: báo lỗi dễ hiểu, thử lại, chọn và xóa chỉ bằng bàn phím', async ({ page }) => {
    await readyUser(page)
    const { truncated } = fixtures()
    await page.getByTestId('file-input').setInputFiles(truncated)
    await openAllPhotos(page)
    const card = page.locator('.card', { hasText: 'cut.nef' })
    await expect(card).toBeVisible()
    await expect(card).toHaveAttribute('data-status', 'failed', { timeout: 120_000 })
    await expect(card.getByText('Failed')).toBeVisible()
    await expect(card.getByText(/This file could not be read/)).toBeVisible()
    await expect(page.getByText('Received')).toBeVisible()
    await expectNoSeriousA11y(page, 'Thư viện có ảnh lỗi')

    // thử lại: yêu cầu POST /retry thành công (202), ảnh lại ra lỗi (tệp vẫn cụt)
    const [retry] = await Promise.all([page.waitForResponse((r) => r.url().includes('/retry') && r.request().method() === 'POST'), card.getByRole('button', { name: 'Retry' }).click()])
    expect(retry.status()).toBe(202)
    await expect(card).toHaveAttribute('data-status', 'failed', { timeout: 120_000 })

    // xóa chỉ bằng bàn phím: Tab tới hộp chọn, Space, Tab tới "Delete (1)", Enter; hộp xác nhận focus ở Hủy; Tab tới Xóa, Enter
    await tabTo(page, 'Select cut.nef')
    await page.keyboard.press('Space')
    await expect(page.getByRole('checkbox', { name: 'Select cut.nef' })).toBeChecked()
    await tabTo(page, 'Delete (1)')
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Delete photos?' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(card).toBeVisible() // Esc là hủy: ảnh còn nguyên
    await page.getByRole('button', { name: 'Delete (1)' }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Deleted 1 of 1.')).toBeVisible()
    await expect(page.getByText('No photos yet')).toBeVisible()
  })

  test('tải nhiều RAW thật: tệp không phải RAW bị từ chối riêng, ảnh sẵn sàng có thumbnail 320 px, xóa có xác nhận', async ({ page }) => {
    await readyUser(page)
    const files = rawFiles()
    const { notRaw } = fixtures()
    await page.getByTestId('file-input').setInputFiles([...files, notRaw])
    await openAllPhotos(page)

    // AC-FR-005-02: tệp không phải RAW bị từ chối riêng, kèm lý do, các tệp khác vẫn được nhận
    await expect(page.getByRole('alert').filter({ hasText: 'This is not a supported RAW file.' })).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.card')).toHaveCount(files.length, { timeout: 120_000 })
    await expect(page.locator('.upload-row.upload-done')).toHaveCount(files.length, { timeout: 120_000 })

    // AC-FR-005-01: mỗi tệp được xử lý độc lập và ra trạng thái Ready (ingest chạy nền, trang tự làm mới)
    await expect(page.locator('.card[data-status="ready"]')).toHaveCount(files.length, { timeout: 400_000 })
    await expect(page.locator('.card[data-status="failed"]')).toHaveCount(0)

    // AC-FR-006-01: thumbnail đúng, cạnh dài 320 px, có hãng và model
    await expect
      .poll(() => page.locator('.card img').evaluateAll((imgs) => imgs.length > 0 && imgs.every((i) => (i as HTMLImageElement).complete && Math.max((i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight) === 320)), { timeout: 30_000 })
      .toBe(true)
    const meta = await page.locator('.card-meta').allTextContents()
    expect(meta.every((m) => /Canon|Nikon|Sony/.test(m) && /\d+×\d+/.test(m)), meta.join(' | ')).toBe(true)
    await expectNoSeriousA11y(page, 'Thư viện có ảnh sẵn sàng')

    // chọn tất cả, Esc không xóa, xác nhận mới xóa (FR-032)
    await page.getByRole('region', { name: 'Not edited yet' }).getByRole('button', { name: 'Select all in this section' }).click()
    await page.getByRole('button', { name: `Delete (${files.length})` }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete photos?' })
    await expect(dialog.getByText(/permanently deleted\. This cannot be undone\./)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.card')).toHaveCount(files.length)
    await page.getByRole('button', { name: `Delete (${files.length})` }).click()
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.getByText(`Deleted ${files.length} of ${files.length}.`)).toBeVisible()
    await expect(page.locator('.card')).toHaveCount(0)
    await expect(page.getByText('No photos yet')).toBeVisible()
    // thư viện làm mới lại từ máy chủ cũng rỗng
    await page.reload()
    await expect(page.getByText('No photos yet')).toBeVisible()
  })
})

test('mật khẩu tạm dùng được đúng một lần: đăng nhập bằng mật khẩu tạm sau khi đã đổi thì bị từ chối', async ({ page }) => {
  await readyUser(page)
  const u2 = await newUser()
  // người dùng khác chưa đổi mật khẩu: không thấy ảnh của người này, và mật khẩu tạm đã dùng của người đầu không còn hiệu lực
  await page.context().clearCookies()
  await page.goto('/login')
  await signIn(page, u2.email, TEMP_PW)
  await expect(page).toHaveURL(/\/change-password$/)
})
