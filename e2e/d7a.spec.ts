import { request, type Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, newUser, NEW_PW, openAllPhotos, openTab, rawFiles, readyUser, test, TEMP_PW } from './helpers'

// GĐ1d7a: chủ đề cá nhân trên RAW thật, máy chủ thật, chuột thật
// (spec docs/superpowers/specs/2026-11-20-edp-gd1d7a-personal-themes-design.md mục 7, tiêu chí 7).
// Hai ảnh: ảnh A để lưu chủ đề từ Editor, ảnh B để xem trước, áp, đổi tên, xóa.

const BASE = () => process.env.BASE_URL ?? 'http://127.0.0.1:18090'
const SAVED_NAME = 'Thử nghiệm e2e'
const RENAMED = 'Đổi tên e2e'

const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const recipeOf = async (page: Page, id: string) => (await page.request.get(`/v1/images/${id}/recipe`)).json()
const myCards = (page: Page) => page.locator('li[data-theme-id^="my-"]')

const settled = async (page: Page) => {
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  await expect(toolbarOf(page)).toContainText(/Saved · revision \d+/, { timeout: 60_000 })
}

function rangeOf(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
}

/** Đặt giá trị thanh kéo bằng sự kiện input thật (như d6c3c), qua vài khung hình. */
async function dragSlider(page: Page, label: string, to: number, frames: number) {
  return rangeOf(page, label).evaluate(
    async (el, o) => {
      const input = el as HTMLInputElement
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
      const from = Number(input.value)
      for (let k = 1; k <= o.frames; k++) {
        set.call(input, String(from + ((o.to - from) * k) / o.frames))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await frame()
      }
      input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    },
    { to, frames },
  )
}

/** Mở ảnh thứ `index` (0 hoặc 1) ở Thư viện tới bước ② rồi áp neutral-muse và chờ Editor. */
async function applyBuiltinAndOpenEditor(page: Page, index: number) {
  await page.goto('/library/all')
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(2, { timeout: 60_000 })
  await page.locator('.card').nth(index).getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await settled(page)
}

test('Chủ đề cá nhân thật: lưu từ Editor, trùng tên, xem trước và áp sang ảnh khác, đổi tên, xóa, cổng quyền, axe, không mạng ngoài', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước
  const files = rawFiles().slice(0, 2)
  expect(files.length, 'cần hai ảnh RAW').toBe(2)
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(files)
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(2, { timeout: 300_000 })

  // ---- 1. ảnh A: chỉnh Contrast +20 và Saturation −10, lưu thành chủ đề cá nhân
  await applyBuiltinAndOpenEditor(page, 0)
  const idA = imageId(page)
  await dragSlider(page, 'Contrast', 20, 8)
  await dragSlider(page, 'Saturation', -10, 8)
  await settled(page)

  await openTab(page, 'Ask AI') // (GĐ1d11b) nút + Theme nằm ở dòng chủ đề của thẻ Ask AI
  await page.getByRole('button', { name: '+ Theme', exact: true }).click()
  const dlg = page.getByRole('dialog', { name: 'Save as my theme' })
  await expect(dlg).toBeVisible()
  await expectNoSeriousA11y(page, 'hộp thoại Save as my theme đang mở')
  await dlg.getByLabel('Theme name', { exact: true }).fill(SAVED_NAME)
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dlg.getByRole('status')).toContainText(SAVED_NAME)
  await dlg.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dlg).toBeHidden()

  // ---- 2. tên trùng (khác hoa thường) bị từ chối tại hộp thoại
  await openTab(page, 'Ask AI')
  await page.getByRole('button', { name: '+ Theme', exact: true }).click()
  await expect(dlg).toBeVisible()
  await dlg.getByLabel('Theme name', { exact: true }).fill('THỬ NGHIỆM E2E')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dlg.getByRole('alert')).toContainText('You already have a theme with this name.')
  await dlg.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dlg).toBeHidden()

  // ---- 3. ảnh B: nhóm "My themes" có thẻ, chưa có ảnh xem trước; Preview; chọn và áp; Recipe B có chủ đề my-*
  await page.goto('/library/all')
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(2, { timeout: 60_000 })
  await page.locator('.card').nth(1).getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  const idB = imageId(page)
  expect(idB).not.toBe(idA)
  const group = page.getByRole('group', { name: 'My themes' })
  await expect(group).toBeVisible()
  const card = myCards(page).filter({ hasText: SAVED_NAME })
  await expect(card).toHaveCount(1)
  const themeId = (await card.getAttribute('data-theme-id')) as string
  expect(themeId.startsWith('my-')).toBe(true)
  await expect(card.locator('img')).not.toHaveAttribute('src', /.+/)
  await expectNoSeriousA11y(page, 'bước ② với nhóm My themes')

  await card.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(card.locator('img')).not.toHaveClass(/is-hidden/, { timeout: 120_000 })
  await card.getByRole('radio').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await settled(page)
  const rB = await recipeOf(page, idB)
  expect(String(rB.theme?.id ?? ''), 'Recipe B có chủ đề cá nhân').toMatch(/^my-/)
  expect(rB.recipe?.tone?.contrast ?? 0, 'Recipe B có Contrast từ chủ đề').not.toBe(0)
  const snapshotB = JSON.stringify(rB)

  // ---- 4. quay lại bước ②: đổi tên, rồi xóa; Recipe B không đổi
  await page.goto(`/images/${idB}/theme`)
  await expect(page.getByRole('heading', { name: 'Choose a theme' })).toBeVisible()
  const renameCard = myCards(page).filter({ hasText: SAVED_NAME })
  await renameCard.getByRole('button', { name: 'Rename', exact: true }).click()
  await renameCard.getByLabel('Theme name', { exact: true }).fill(RENAMED)
  await renameCard.getByLabel('Theme name', { exact: true }).press('Enter')
  await expect(myCards(page).filter({ hasText: RENAMED })).toHaveCount(1)
  await expect(myCards(page).filter({ hasText: SAVED_NAME })).toHaveCount(0)

  // ---- 5. cổng quyền: người dùng thứ hai không thấy, không sửa, không xóa chủ đề của người đầu
  const other = await newUser()
  const ctx = await request.newContext({ baseURL: BASE() })
  const login = await ctx.post('/v1/auth/login', { data: { email: other.email, password: other.password }, headers: { 'X-EDP-Request': '1' } })
  expect(login.status(), 'người dùng thứ hai đăng nhập').toBe(200)
  const changed = await ctx.post('/v1/auth/password', { data: { current: TEMP_PW, new: NEW_PW }, headers: { 'X-EDP-Request': '1' } })
  expect(changed.status(), 'người dùng thứ hai đổi mật khẩu tạm').toBe(204)
  const list = (await (await ctx.get('/v1/themes')).json()) as Array<{ id: string }>
  expect(list.map((t) => t.id), 'người dùng khác không thấy chủ đề cá nhân').not.toContain(themeId)
  const put = await ctx.put(`/v1/themes/personal/${themeId}`, { data: { name: 'Lấy trộm' }, headers: { 'X-EDP-Request': '1' } })
  expect(put.status(), 'người dùng khác không sửa được').toBe(404)
  const del = await ctx.delete(`/v1/themes/personal/${themeId}`, { headers: { 'X-EDP-Request': '1' } })
  expect(del.status(), 'người dùng khác không xóa được').toBe(404)
  await ctx.dispose()

  // ---- 6. xóa có xác nhận; Recipe B không đổi
  await myCards(page).filter({ hasText: RENAMED }).getByRole('button', { name: 'Delete', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete this theme?' })
  await expect(confirm).toBeVisible()
  await expectNoSeriousA11y(page, 'hộp xác nhận xóa chủ đề')
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(myCards(page)).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'My themes' })).toHaveCount(0)
  expect(JSON.stringify(await recipeOf(page, idB)), 'xóa chủ đề không đổi Recipe đã lưu của ảnh B (R7)').toBe(snapshotB)

  // ---- 7. axe trên nhóm My themes khi còn thẻ đã lưu: lưu lại một thẻ tạm rồi kiểm (không lặp lại luồng trên)
  await page.goto(`/images/${idA}/result`)
  await settled(page)
  await openTab(page, 'Ask AI')
  await page.getByRole('button', { name: '+ Theme', exact: true }).click()
  await expect(dlg).toBeVisible()
  await dlg.getByLabel('Theme name', { exact: true }).fill('Tạm e2e')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dlg.getByRole('status')).toContainText('Tạm e2e')
  await dlg.getByRole('button', { name: 'Close', exact: true }).click()
  await page.goto(`/images/${idB}/theme`)
  await expect(page.getByRole('group', { name: 'My themes' })).toBeVisible()
  await expectNoSeriousA11y(page, 'bước ② với nhóm My themes (có thẻ)')
  await expect(myCards(page)).toHaveCount(1)
})
