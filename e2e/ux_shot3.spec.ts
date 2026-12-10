import { expect, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'
import { mkdirSync } from 'node:fs'

// [ux3] Chụp Thư viện mới (hai khu) và thẻ Crop để trợ lý xem bằng mắt (GĐ1d21, GĐ1d22). Không khẳng định gì ngoài việc mở được.
const OUT = process.env.EDP_SHOT_DIR ?? 'E:/Project/EDP/target/review/g1d21/shots'

test('[ux3] chụp Thư viện hai khu và thẻ Crop', async ({ page }) => {
  test.setTimeout(900_000)
  page.setDefaultTimeout(60_000)
  mkdirSync(OUT, { recursive: true })
  await readyUser(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByTestId('file-input').setInputFiles(rawFiles().slice(0, 3))
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(3, { timeout: 400_000 })
  await page.screenshot({ path: `${OUT}/library-all-photos.png` })
  // áp chủ đề cho ảnh đầu để có khu Continue editing
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await page.locator('li[data-theme-id="dreamy-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await openTab(page, 'Crop' as never)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}/crop-tab.png` })
  const r45 = page.getByRole('combobox', { name: 'Aspect ratio' })
  if (await r45.count()) await r45.first().selectOption('4:5')
  const slider = page.getByLabel('Straighten', { exact: true }).and(page.locator('input[type="range"]'))
  if (await slider.count()) {
    await slider.focus()
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight')
  }
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/crop-4x5-tilt.png` })
  await openTab(page, 'Adjust' as never)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/crop-guide-adjust-tab.png` })
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/library-two-sections.png` })
  await page.setViewportSize({ width: 768, height: 1000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}/library-768.png` })
  console.log('[ux3] xong', OUT)
})
