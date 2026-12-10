import { expect, expectNoSeriousA11y, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'
import { mkdirSync } from 'node:fs'

// [ux2] Chụp Editor ở trạng thái dùng thật (nhiều hiệu ứng, cuộn thẻ Adjust) để chẩn đoán giao diện (GĐ1d16). Không khẳng định gì ngoài việc mở được.
const OUT = process.env.EDP_SHOT_DIR ?? 'E:/Project/EDP/target/review/g1d16/shots'

test('[ux2] chụp Editor khi đã thêm nhiều hiệu ứng', async ({ page }) => {
  test.setTimeout(900_000)
  page.setDefaultTimeout(60_000)
  mkdirSync(OUT, { recursive: true })
  const tag = process.env.EDP_SHOT_TAG ?? 'before'
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles([rawFiles()[0]])
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await page.setViewportSize({ width: 1440, height: 900 })
  const shot = async (n: string) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${tag}-${n}.png` }) }
  const fullPanel = async (n: string) => {
    const panel = page.locator('[role="tabpanel"]:not([hidden])').first()
    await page.waitForTimeout(500)
    await panel.screenshot({ path: `${OUT}/${tag}-${n}-panel.png` }).catch(() => undefined)
  }
  for (const name of ['Ask AI', 'Adjust', 'Regions', 'Effects', 'History']) {
    await openTab(page, name as never)
    await shot(`tab-${name.replace(' ', '')}`)
    await fullPanel(`tab-${name.replace(' ', '')}`)
  }
  await openTab(page, 'Effects' as never)
  await expectNoSeriousA11y(page, 'thẻ Effects trống (GĐ1d16)')
  await page.getByRole('button', { name: '+ Add effect' }).click()
  await expect(page.locator('.fx-picker')).toBeVisible()
  await expectNoSeriousA11y(page, 'bộ chọn hiệu ứng đang mở (GĐ1d16)')
  await shot('picker-open')
  await page.keyboard.press('Escape')
  await expect(page.locator('.fx-picker')).toBeHidden()
  // GĐ1d16: mỗi mẫu thêm qua bộ chọn "+ Add effect" (ngăn phủ .fx-picker, đóng sau khi chọn)
  for (const label of ['Sunlight', 'Backlight', 'Leaf light', 'Window light']) {
    await page.getByRole('button', { name: '+ Add effect' }).click()
    const b = page.locator('.fx-picker').getByRole('button', { name: new RegExp(`^${label}`) }).first()
    if (await b.count()) { await b.click(); await page.waitForTimeout(800) }
  }
  await shot('effects-many')
  await fullPanel('effects-many')
  await expectNoSeriousA11y(page, 'thẻ Effects có 12 lớp (GĐ1d16)')
  await page.mouse.wheel(0, 3000)
  await shot('effects-many-scrolled')
  await openTab(page, 'Adjust' as never)
  await fullPanel('adjust-full')
  await expectNoSeriousA11y(page, 'thẻ Adjust (GĐ1d16)')
  await page.locator('[role="tabpanel"]:not([hidden])').first().evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await shot('adjust-bottom')
  console.log('[ux2] xong', OUT)
})
