import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d10c: chế độ AI hiểu hiệu ứng trên RAW thật, mô hình cục bộ thật (prompt v2).
// Câu "add a warm sunlight from the right": đề xuất hiệu ứng chưa đổi Recipe; Apply thêm nhóm Sunlight ba hiệu ứng (GĐ1d13); một bước Undo trả lại.

const ASK_TIMEOUT = 240_000

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })

async function openEditor(page: Page) {
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles([rawFiles()[0]])
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await expect(toolbarOf(page)).toContainText(/Saved · revision \d+/, { timeout: 60_000 })
}

test('Chế độ AI thật hiểu hiệu ứng: đề xuất chưa đổi Recipe, Apply thêm hiệu ứng, một bước Undo', async ({ page }) => {
  test.setTimeout(1_800_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)

  // (GĐ1d11b) thẻ Ask AI mở bằng tab; không còn công tắc chế độ
  await openTab(page, 'Ask AI')
  const panel = page.getByRole('region', { name: 'AI edit' })
  await expect(panel).toBeVisible()

  const recipe0 = await savedRecipe(page)
  expect(recipe0.effects ?? [], 'chưa có hiệu ứng').toEqual([])

  await panel.getByLabel('Describe the look you want').fill('add a warm sunlight from the right')
  const t0 = Date.now()
  await panel.getByRole('button', { name: 'Ask AI', exact: true }).click()
  const apply = panel.getByRole('button', { name: /^Apply \(\d+\)$/ })
  await expect(apply).toBeVisible({ timeout: ASK_TIMEOUT })
  console.log(`[d10c] gõ lệnh tới đề xuất: ${Date.now() - t0} ms`)
  expect(JSON.stringify(await savedRecipe(page)), 'Recipe đã lưu chưa đổi trước Apply').toBe(JSON.stringify(recipe0))

  await apply.click()
  await expect.poll(async () => ((await savedRecipe(page)).effects ?? []).length, { timeout: 60_000 }).toBeGreaterThan(0)
  // GĐ1d13: nắng là nhóm Sunlight ba hiệu ứng (không còn một hiệu ứng linear)
  const fxs = (await savedRecipe(page)).effects as any[]
  console.log(`[d10c] hiệu ứng đã áp: ${fxs.map((e) => `${e.name}/${e.type}`).join(', ')}`)
  expect(fxs.map((e) => e.name), 'nắng là nhóm Sunlight ba hiệu ứng').toEqual(['Sunlight light', 'Sunlight shade', 'Sunlight glow'])

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => ((await savedRecipe(page)).effects ?? []).length, { timeout: 60_000 }).toBe(0)
})
