import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d10d: chế độ AI lai (từ khóa trước, mô hình bù, câu hỏi và yêu cầu ngoài khả năng bị chặn cục bộ) trên RAW thật, mô hình cục bộ thật.
// Spec docs/superpowers/specs/2026-11-24-edp-gd1d10d-ai-quality-design.md mục 2.2 và tiêu chí 5, 6.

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

test('Chế độ AI thật (GĐ1d11a: mọi câu qua mô hình trừ câu bị chặn cục bộ): câu từ khóa cũng gọi mô hình; câu hỏi và yêu cầu ngoài khả năng bị chặn cục bộ; "độ" không thành màu đỏ', async ({ page }) => {
  test.setTimeout(1_800_000)
  page.setDefaultTimeout(60_000)
  const aiCalls: string[] = []
  page.on('request', (r) => {
    // GĐ1d18: Ask AI gọi `ai-plan` (đếm lượt gọi mô hình như trước)
    if (r.method() === 'POST' && r.url().includes('/ai-plan')) aiCalls.push(r.postData() ?? '')
  })
  await openEditor(page)
  // (GĐ1d11b) thẻ Ask AI mở bằng tab; không còn công tắc chế độ
  await openTab(page, 'Ask AI')
  const panel = page.getByRole('region', { name: 'AI edit' })
  await expect(panel).toBeVisible()
  const ask = async (text: string) => {
    await panel.getByLabel('Describe the look you want').fill(text)
    await panel.getByRole('button', { name: 'Ask AI', exact: true }).click()
  }

  // ---- 1) GĐ1d11a mục 2.3: mô hình luôn được gọi (kể cả câu từ khóa hiểu hết); đề xuất nhãn "AI"
  let t0 = Date.now()
  await ask('make it brighter and add a warm sunlight from the right')
  await expect(panel.getByRole('button', { name: /^Apply \(\d+\)$/ })).toBeVisible({ timeout: ASK_TIMEOUT })
  console.log(`[d10d] câu từ khóa qua mô hình: ${Date.now() - t0} ms`)
  expect(aiCalls.length, 'gọi mô hình đúng một lần').toBe(1)
  await expect(panel.getByText('Changes', { exact: true }).first()).toBeVisible() // GĐ1d18: danh sách thay đổi của kế hoạch
  await panel.getByRole('button', { name: 'Cancel' }).click()

  // ---- 2) tiếng Việt không dấu: "giam do tuong phan" chỉ ra Contrast giảm, KHÔNG ra HSL đỏ (lỗi "độ" thành "đỏ")
  t0 = Date.now()
  await ask('giam do tuong phan')
  await expect(panel.getByRole('button', { name: /^Apply \(\d+\)$/ })).toBeVisible({ timeout: ASK_TIMEOUT })
  const list = (await panel.locator('.command-result').innerText()).toLowerCase()
  console.log(`[d10d] "giam do tuong phan": ${Date.now() - t0} ms | ${list.replace(/\s+/g, ' ').slice(0, 160)}`)
  expect(list, 'có Contrast').toContain('contrast')
  expect(list, 'không có màu đỏ/cam (HSL)').not.toMatch(/\b(red|orange)\b/)
  expect(aiCalls.length, 'câu thứ hai cũng qua mô hình').toBe(2)
  await panel.getByRole('button', { name: 'Cancel' }).click()

  // ---- 3) câu hỏi và yêu cầu ngoài khả năng: chặn cục bộ, thông báo, không gọi mô hình, Recipe không đổi
  const recipe0 = JSON.stringify(await savedRecipe(page))
  await ask('what is chromatic aberration?')
  await expect(panel.getByText(/looks like a question/)).toBeVisible({ timeout: 10_000 })
  await ask('swap the sky for a stormy one')
  await expect(panel.getByText(/only adjusts tone/)).toBeVisible({ timeout: 10_000 })
  expect(aiCalls.length, 'câu bị chặn cục bộ không gọi mô hình thêm').toBe(2)
  expect(JSON.stringify(await savedRecipe(page)), 'Recipe không đổi').toBe(recipe0)

  // ---- 4) câu lạ: đi qua mô hình (cả câu), có đề xuất nhãn "AI"; Apply rồi Undo
  t0 = Date.now()
  await ask('the picture feels gloomy, cheer it up a bit')
  await expect(panel.getByRole('button', { name: /^Apply \(\d+\)$/ })).toBeVisible({ timeout: ASK_TIMEOUT })
  console.log(`[d10d] câu qua mô hình: ${Date.now() - t0} ms`)
  expect(aiCalls.length, 'gọi mô hình thêm đúng một lần').toBe(3)
  await expect(panel.getByText('Changes', { exact: true }).first()).toBeVisible() // GĐ1d18: danh sách thay đổi của kế hoạch
  expect(JSON.stringify(await savedRecipe(page)), 'Recipe chưa đổi trước Apply').toBe(recipe0)
  await panel.getByRole('button', { name: /^Apply \(\d+\)$/ }).click()
  await expect.poll(async () => JSON.stringify(await savedRecipe(page)), { timeout: 60_000 }).not.toBe(recipe0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => JSON.stringify(await savedRecipe(page)), { timeout: 60_000 }).toBe(recipe0)
})
