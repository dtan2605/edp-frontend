import type { Page } from '@playwright/test'
import { expectNoSeriousA11y, expect, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d22b (spec mục 4, 5.4) và GĐ1d22c (mục 7): thẻ Cắt ảnh trên RAW thật, máy chủ thật. Không chạy trong bộ thường (chỉ khi chủ dự án yêu cầu).
const THEME = 'neutral-muse'

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const aspectSelect = (page: Page) => page.getByRole('combobox', { name: 'Aspect ratio' })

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

test('[d22] Cắt ảnh: tỷ lệ 4:5 và nghiêng 3° giữ sau khi tải lại; Result (xem trước máy chủ) có đúng tỷ lệ 4:5; axe ở thẻ Crop', async ({ page }) => {
  test.setTimeout(1_200_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)

  await openTab(page, 'Crop')
  await aspectSelect(page).selectOption('4:5')
  // nghiêng 3°: ô số của thanh Straighten (Enter để đặt một lần)
  const angle = page.getByRole('spinbutton', { name: /Straighten/ }).or(page.getByRole('textbox', { name: /Straighten/ }))
  await angle.fill('3')
  await angle.press('Enter')
  await settled(page)

  // sau khi tải lại, khung và nghiêng còn nguyên (Recipe trên máy chủ)
  await page.reload()
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await settled(page)
  const g = (await savedRecipe(page)).geometry as { angle: number; crop: { w: number; h: number } }
  expect(g.angle).toBe(3)
  expect(g.crop).toBeDefined()

  // nhãn kích thước xuất có tỷ lệ 4:5 (sai số 0,2%)
  const label = await page.locator('.crop-output').textContent()
  const [, w, h] = /(\d+) × (\d+) px/.exec(label ?? '') ?? []
  expect(Number(w) / Number(h)).toBeCloseTo(0.8, 2)
  await expectNoSeriousA11y(page, 'thẻ Crop')

  // Result: ảnh xem trước của máy chủ đã cắt (tỷ lệ 4:5)
  const size = await page.evaluate(async (url) => {
    const img = new Image()
    img.src = url
    await img.decode()
    return { w: img.naturalWidth, h: img.naturalHeight }
  }, `/v1/images/${imageId(page)}/preview?size=1280`)
  expect(size.w / size.h).toBeCloseTo(0.8, 2)
})

test('[d22c] Cắt ảnh: Story 9:16 cho ảnh xem trước tỷ lệ 0,5625; nghiêng ở thẻ Crop xoay lớp ảnh thật', async ({ page }) => {
  test.setTimeout(1_200_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)

  await openTab(page, 'Crop')
  await aspectSelect(page).selectOption('9:16')
  const angle = page.getByRole('spinbutton', { name: /Straighten/ }).or(page.getByRole('textbox', { name: /Straighten/ }))
  await angle.fill('3')
  await angle.press('Enter')
  await settled(page)

  // lớp ảnh (canvas và ảnh Trước) được xoay bằng CSS theo góc nghiêng
  const transform = await page.locator('.editor-rotated').evaluate((el) => (el as HTMLElement).style.transform)
  expect(transform).toContain('rotate(3deg)')

  // Result: ảnh xem trước của máy chủ có tỷ lệ 9:16 (sai số 0,01)
  const size = await page.evaluate(async (url) => {
    const img = new Image()
    img.src = url
    await img.decode()
    return { w: img.naturalWidth, h: img.naturalHeight }
  }, `/v1/images/${imageId(page)}/preview?size=1280`)
  expect(Math.abs(size.w / size.h - 0.5625)).toBeLessThan(0.01)
})
