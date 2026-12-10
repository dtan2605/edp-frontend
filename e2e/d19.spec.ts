import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, rawFiles, readyUser, test } from './helpers'

// GĐ1d19: chỉnh nhiều ảnh theo lô (spec docs/superpowers/specs/2026-11-26-edp-gd1d19-per-image-batch-design.md mục 5 và 8), máy chủ thật, RAW thật.
// CHỈ VIẾT, CHƯA CHẠY (plan GĐ1d19 Task 3: controller chạy). Tiêu đề bắt đầu "[d19] " để lọc bằng --grep.
// Cần EDP_E2E_FILES có ít nhất 3 RAW; tệp sau cùng dùng cho ca Editor.

const TOOLBAR = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const LOT_WAIT = 15 * 60_000
const ROWS = (page: Page) => page.locator('li.batch-row')

/** Chụp và chờ Editor vẽ xong (như d15). */
async function editorReady(page: Page) {
  await expect(TOOLBAR(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
}

test.describe('[d19] lô nhiều ảnh', () => {
  test('[d19] chọn 3 ảnh, chỉnh bằng câu, theo dõi, mở, chạy lại, xuất tất cả', async ({ page }) => {
    test.setTimeout(45 * 60_000)
    page.setDefaultTimeout(60_000)

    await readyUser(page)
    const files = rawFiles().slice(0, 3)
    expect(files.length, 'cần ít nhất 3 RAW').toBe(3)
    await page.getByTestId('file-input').setInputFiles(files)
    await openAllPhotos(page)
    await expect(page.locator('.card[data-status="ready"]')).toHaveCount(3, { timeout: 600_000 })

    // (1) chọn cả ba ảnh rồi mở hộp thoại Edit selected
    await page.getByRole('region', { name: 'Not edited yet' }).getByRole('button', { name: 'Select all in this section' }).click()
    const editBtn = page.getByRole('button', { name: 'Edit selected (3)' })
    await expect(editBtn).toBeEnabled()
    await editBtn.click()
    const dialog = page.getByRole('dialog', { name: 'Edit 3 photos' })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel(/What should change/).fill('làm da sáng hơn một chút')
    await expect(dialog.getByText(/About 40 seconds per photo/)).toBeVisible()
    await expectNoSeriousA11y(page, 'hộp thoại Edit selected')

    // (2) bắt đầu lô: chuyển sang trang lô, chờ xong (tiến độ 3 trên 3)
    await dialog.getByRole('button', { name: 'Start' }).click()
    await expect(page).toHaveURL(/\/batches\/[^/]+$/)
    const batchUrl = page.url()
    await expect(page.getByText('3 of 3 photos finished')).toBeVisible({ timeout: LOT_WAIT })
    await expect(ROWS(page)).toHaveCount(3)
    await expect(page.locator('li.batch-row[data-status="done"]')).toHaveCount(3)
    await expectNoSeriousA11y(page, 'trang lô đã xong')

    // (3) mở một dòng rồi vào Editor; Recipe là revision của lô
    const first = ROWS(page).first()
    await first.getByRole('button', { name: /^Show details/ }).click()
    await expect(first.getByText('What was done')).toBeVisible()
    await first.getByRole('link', { name: 'Open in editor' }).click()
    await expect(page).toHaveURL(/\/images\/[^/]+\/result$/)
    await editorReady(page)
    const imageId = new URL(page.url()).pathname.split('/')[2]
    const image = await (await page.request.get(`/v1/images/${imageId}`)).json()
    expect(image.revision, 'ảnh của lô có revision Recipe').toBeGreaterThanOrEqual(1)

    // (4) quay lại lô, chạy lại một ảnh: sang lô mới một ảnh, chờ xong
    await page.goto(batchUrl)
    await expect(ROWS(page)).toHaveCount(3)
    const again = ROWS(page).nth(1)
    await again.getByRole('button', { name: /^Show details/ }).click()
    await again.getByRole('button', { name: 'Re-run' }).click()
    await expect(page).not.toHaveURL(batchUrl)
    await expect(page.getByText('1 of 1 photos finished')).toBeVisible({ timeout: LOT_WAIT })

    // (5) quay lại lô gốc và xuất tất cả ra ZIP
    await page.goto(batchUrl)
    await expect(page.getByText('3 of 3 photos finished')).toBeVisible({ timeout: LOT_WAIT })
    await page.getByRole('button', { name: 'Export all' }).click()
    await expect(page).toHaveURL(/\/export\?/)
    await expect(page.getByText('3 to export')).toBeVisible()
    await expectNoSeriousA11y(page, 'trang xuất từ lô')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const download = page.getByRole('link', { name: 'Download' })
    await expect(download).toBeVisible({ timeout: LOT_WAIT })
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
    expect(file.suggestedFilename()).toMatch(/\.zip$/i)
  })
})
