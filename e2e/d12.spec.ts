import type { Page } from '@playwright/test'
import { expandMore, expandRow, expect, openAllPhotos, openQuickCommand, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d12: mẫu Backlight (một lần bấm thêm hiệu ứng nhóm; GĐ1d13: nay 5 hiệu ứng rim, rim sheen, halo, radial sun, glow) trên RAW thật, máy chủ thật. RAW thứ nhất (có người).
const BACKLIGHT_TYPES = ['rim', 'rim', 'halo', 'radial', 'glow']
const BACKLIGHT_NAMES = ['Backlight rim', 'Backlight sheen', 'Backlight halo', 'Backlight sun', 'Backlight glow']

const THEME = 'neutral-muse'

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const effectsOf = async (page: Page) => ((await savedRecipe(page)).effects ?? []) as Array<Record<string, any>>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
// GĐ1d16: mỗi hiệu ứng là dòng `.fx-row`; nhóm Backlight là một dòng, các lớp nằm trong "Chỉnh từng lớp"
const cardOf = (page: Page, type: string) => page.locator(`.fx-row[data-type="${type}"]`)
const commandBox = (page: Page) => page.getByLabel('Command', { exact: true })
const backlightTile = (page: Page) => page.locator('.fx-picker').getByRole('button', { name: 'Backlight', exact: true })

async function openEditor(page: Page) {
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles([rawFiles()[0]])
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator(`li[data-theme-id="${THEME}"] input`).check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
}

const settled = async (page: Page) => {
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  await expect(toolbarOf(page)).toContainText(/Saved · revision \d+/, { timeout: 60_000 })
}

/** Chụp điểm ảnh của canvas Editor vào `window.__snaps[name]` (để so hai ảnh). */
const snap = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, Uint8ClampedArray> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = new Uint8ClampedArray(d)
  }, name)

/** Số điểm ảnh (lấy mẫu mỗi 2 điểm) đổi quá `minDiff` bậc ở một kênh giữa hai ảnh chụp. */
const changedPixels = (page: Page, a: string, b: string, minDiff: number) =>
  page.evaluate(
    ({ a, b, minDiff }) => {
      const s = (window as unknown as { __snaps: Record<string, Uint8ClampedArray> }).__snaps
      const A = s[a]
      const B = s[b]
      let n = 0
      for (let p = 0; p < A.length; p += 8) {
        if (Math.max(Math.abs(A[p] - B[p]), Math.abs(A[p + 1] - B[p + 1]), Math.abs(A[p + 2] - B[p + 2])) > minDiff) n++
      }
      return n
    },
    { a, b, minDiff },
  )

/** Chờ ảnh đổi so với `a` (mặt nạ Người tải lười, lần đầu khoảng 25 giây). */
async function waitChanged(page: Page, a: string) {
  await expect
    .poll(
      async () => {
        await snap(page, 'B')
        return changedPixels(page, a, 'B', 12)
      },
      { timeout: 120_000, intervals: [3000] },
    )
    .toBeGreaterThan(200)
}

test('[d12] Backlight: một bấm thêm đúng 5 hiệu ứng (GĐ1d13), ảnh đổi, thẻ Rim không có vùng và có thanh Lit areas only; Undo và Redo một bước', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước thay vì chờ hết thời gian của cả bài
  await openEditor(page)
  await openTab(page, 'Effects')
  await settled(page)
  expect(await effectsOf(page), 'Recipe chưa có hiệu ứng').toHaveLength(0)
  await snap(page, 'A')

  // ---- bước 1: một bấm thêm đúng 5 hiệu ứng theo thứ tự rim, rim sheen, halo, radial sun, glow
  await page.getByRole('button', { name: '+ Add effect' }).click()
  await backlightTile(page).click()
  await settled(page)
  const fx = await effectsOf(page)
  expect(fx.map((e) => e.type), 'Backlight thêm 5 hiệu ứng đúng thứ tự').toEqual(BACKLIGHT_TYPES)
  expect(fx.map((e) => e.name), 'tên 5 hiệu ứng Backlight').toEqual(BACKLIGHT_NAMES)
  expect(fx[0].mask.type, 'rim luôn áp lên người').toBe('subject')
  expect(fx[2].mask.type, 'halo luôn áp lên người').toBe('subject')
  expect(fx[0].shape.follow, 'rim có Lit areas only 20').toBe(20)

  // ---- bước 2: mặt nạ Người tải xong thì ảnh đổi
  await waitChanged(page, 'A')
  expect(await changedPixels(page, 'A', 'B', 12), 'Backlight làm đổi ảnh').toBeGreaterThan(200)

  // ---- bước 4: một bước Undo bỏ cả 4 hiệu ứng, Redo trả lại
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await effectsOf(page), 'Undo bỏ cả nhóm').toHaveLength(0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await effectsOf(page)).map((e) => e.type), 'Redo trả lại 5 hiệu ứng').toEqual(BACKLIGHT_TYPES)

  // ---- bước 3: thẻ Rim không có bộ chọn vùng, có ghi chú cố định, thanh Lit areas only đổi được (thẻ đầu là rim light)
  // GĐ1d16: mở "Chỉnh từng lớp" của nhóm rồi mở dòng rim, và "Cài đặt thêm" của rim (Area, Lit areas only)
  const fine = page.getByRole('button', { name: 'Fine-tune layers' })
  if ((await fine.getAttribute('aria-expanded')) !== 'true') await fine.click()
  const rim = cardOf(page, 'rim').first()
  await expandRow(rim)
  await expandMore(rim)
  await expect(rim.getByText('Always applied to the person')).toBeVisible()
  await expect(rim.getByLabel('Area', { exact: true }), 'không có bộ chọn vùng').toHaveCount(0)
  await expect(rim.getByRole('button', { name: /skin|background|clothes/i }), 'không có nút vùng').toHaveCount(0)
  await expect(rim.getByLabel('Lit areas only', { exact: true })).toBeVisible()
  const followNumber = rim.getByRole('textbox', { name: /^Lit areas only \(/ })
  await followNumber.fill('60')
  await followNumber.press('Enter')
  await settled(page)
  expect((await effectsOf(page))[0].shape.follow, 'Lit areas only đổi sang 60').toBe(60)
})

test('[d12] Quick command "ngược sáng": đề xuất Backlight, Apply thêm 5 hiệu ứng, Undo bỏ hết; không gọi mô hình AI', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)
  await settled(page)
  await openQuickCommand(page)
  await commandBox(page).fill('ngược sáng')
  await page.getByRole('button', { name: 'Interpret' }).click()
  await expect(page.getByRole('checkbox', { name: /Add Backlight/ })).toBeChecked({ timeout: 60_000 })
  const apply = page.getByRole('button', { name: 'Apply (1)' })
  await expect(apply).toBeEnabled({ timeout: 120_000 }) // chờ mặt nạ Người
  await apply.click()
  await settled(page)
  expect((await effectsOf(page)).map((e) => e.type), 'Apply thêm 5 hiệu ứng Backlight').toEqual(BACKLIGHT_TYPES)

  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await effectsOf(page), 'Undo bỏ cả nhóm').toHaveLength(0)
})

test('[d12] Rào chắn lệnh: "rim light ở nền" vẫn tạo rim áp lên người (mask subject, không background)', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)
  await settled(page)
  await openQuickCommand(page)
  await commandBox(page).fill('rim light ở nền')
  await page.getByRole('button', { name: 'Interpret' }).click()
  await expect(page.getByRole('checkbox', { name: /Add Rim light/ })).toBeChecked({ timeout: 60_000 })
  const apply = page.getByRole('button', { name: 'Apply (1)' })
  await expect(apply).toBeEnabled({ timeout: 120_000 })
  await apply.click()
  await settled(page)
  const fx = await effectsOf(page)
  expect(fx[0].type, 'hiệu ứng là rim').toBe('rim')
  expect(fx[0].mask.type, 'rim không chuyển sang nền').toBe('subject')
})
