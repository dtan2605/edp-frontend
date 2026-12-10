import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, openTab, readyUser, test } from './helpers'

// CR-012: kiểm tra trạng thái mask object trên ảnh người dùng cục bộ.
// Không có EDP_CR12_IMAGE thì bài được bỏ qua, không tự dùng ảnh hay dữ liệu ngoài phạm vi người dùng chỉ định.
const IMAGE = process.env.EDP_CR12_IMAGE
const PROMPT = process.env.EDP_CR12_PROMPT ?? 'add a mask for the main subject'
const SHOT_DIR = process.env.EDP_CR12_SHOT_DIR ?? 'E:/Project/EDP/target/review/g1cr12'

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })

async function openEditorWithLocalImage(page: Page) {
  if (!IMAGE) test.skip(true, 'Thiếu EDP_CR12_IMAGE: chưa được chủ dự án chỉ định ảnh người dùng cục bộ.')
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(IMAGE as string)
  await expect(page.locator('.upload-row.upload-done')).toHaveCount(1, { timeout: 120_000 })
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 600_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbar(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
}

test('[cr12] sinh và tái sử dụng object mask trên ảnh người dùng; axe không có serious/critical', async ({ page }) => {
  test.setTimeout(45 * 60_000)
  page.setDefaultTimeout(60_000)
  await openEditorWithLocalImage(page)
  await openTab(page, 'Ask AI')
  const panel = page.getByRole('region', { name: 'AI edit' })
  await panel.getByLabel('Describe the look you want').fill(PROMPT)
  await panel.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(panel.getByTestId('object-mask-status')).toContainText(/New object mask|Đã sinh mặt nạ/, { timeout: 300_000 })
  await expectNoSeriousA11y(page, 'CR-012 mask object mới')
  await page.screenshot({ path: `${SHOT_DIR}/object-mask-generated.png`, fullPage: true })
  await panel.getByRole('button', { name: /^Apply \(\d+\)$/ }).click()
  await expect(toolbar(page)).toContainText(/Saved|Đã lưu/, { timeout: 120_000 })

  await panel.getByLabel('Describe the look you want').fill(PROMPT)
  await panel.getByRole('button', { name: 'Ask AI', exact: true }).click()
  await expect(panel.getByTestId('object-mask-status')).toContainText(/Reused object mask|Đã tái sử dụng mặt nạ/, { timeout: 300_000 })
  await expectNoSeriousA11y(page, 'CR-012 mask object tái sử dụng')
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: `${SHOT_DIR}/object-mask-reused.png`, fullPage: true })
})
