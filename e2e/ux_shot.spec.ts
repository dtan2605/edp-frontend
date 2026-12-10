import { expect, openAllPhotos, rawFiles, readyUser, test } from './helpers'
import { mkdirSync } from 'node:fs'

// Chụp màn hình Editor ở vài cỡ và từng thẻ để đánh giá bố cục (GĐ1d11b). Kiểm thêm: trang không cuộn, ảnh chiếm phần lớn khung nhìn.
const OUT = process.env.EDP_SHOT_DIR ?? 'E:/Project/EDP/target/review/g1d11/shots'

test('chụp Editor ở các cỡ màn hình và từng thẻ', async ({ page }) => {
  test.setTimeout(900_000)
  page.setDefaultTimeout(60_000)
  mkdirSync(OUT, { recursive: true })
  const tag = process.env.EDP_SHOT_TAG ?? 'after'
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles([rawFiles()[0]])
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 768]] as const) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${OUT}/${tag}-editor-${w}.png` })
    const m = await page.evaluate(() => {
      const st = document.querySelector('.editor-stage')?.getBoundingClientRect()
      return {
        scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
        scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight,
        stage: st ? { w: Math.round(st.width), h: Math.round(st.height) } : null,
      }
    })
    const frac = m.stage ? (m.stage.w * m.stage.h) / (w * h) : 0
    console.log(`[ux] ${w}x${h} ${JSON.stringify(m)} stage/viewport=${frac.toFixed(2)}`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const name of ['Ask AI', 'Adjust', 'Regions', 'Effects', 'History']) {
    await page.getByRole('tab', { name, exact: true }).click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/${tag}-tab-${name.replace(' ', '')}.png` })
  }
})
