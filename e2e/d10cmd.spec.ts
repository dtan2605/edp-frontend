import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, openQuickCommand, rawFiles, readyUser, test } from './helpers'

// GĐ1d10 Task 6: lệnh câu chữ cho hiệu ứng trên RAW thật, máy chủ thật
// (spec docs/superpowers/specs/2026-11-24-edp-gd1d10-light-effects-design.md mục 6). RAW thứ nhất (có người).

const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>

async function openEditor(page: Page, index: number) {
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles([rawFiles()[index]])
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
}

const settled = async (page: Page) => {
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  await expect(toolbarOf(page)).toContainText(/Saved · revision \d+/, { timeout: 60_000 })
}

const canvasHash = (page: Page) =>
  page.evaluate(() => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i += 7) {
      h ^= d[i]
      h = Math.imul(h, 0x01000193)
    }
    return `${cv.width}x${cv.height}:${h >>> 0}`
  })

const commandBox = (page: Page) => page.getByLabel('Command', { exact: true })
const ask = async (page: Page, text: string) => {
  await openQuickCommand(page) // (GĐ1d11b) ô Command nằm trong Quick command của thẻ Adjust
  await commandBox(page).fill(text)
  await page.getByRole('button', { name: 'Interpret' }).click()
}
const halo = (r: Record<string, any>) => (r.effects ?? []).find((e: any) => e.type === 'halo')

test('Lệnh hiệu ứng thật: "thêm hào quang ấm từ bên phải" đề xuất rồi mới áp (góc 90, màu ấm, ảnh đổi); Undo trả Recipe và ảnh; tải lại giữ nguyên; không yêu cầu mạng ra ngoài', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước thay vì chờ hết thời gian của cả bài
  const requests: string[] = []
  await openEditor(page, 0)
  await settled(page)
  const recipe0 = await savedRecipe(page)
  const hash0 = await canvasHash(page)
  page.on('request', (r) => requests.push(new URL(r.url()).pathname))

  // ---- AC-FR-022-01: đề xuất chưa áp; Recipe và ảnh không đổi cho đến khi bấm Apply
  await expectNoSeriousA11y(page, 'Editor với ô lệnh hiệu ứng')
  await ask(page, 'thêm hào quang ấm từ bên phải')
  const addHalo = page.getByRole('checkbox', { name: /Add Halo/ })
  await expect(addHalo).toBeChecked({ timeout: 60_000 })
  const apply = page.getByRole('button', { name: 'Apply (1)' })
  await expect(apply).toBeEnabled({ timeout: 120_000 }) // chờ mặt nạ Người (tải lười, lần đầu có thể mất vài chục giây)
  await page.waitForTimeout(2500) // quá thời gian tự lưu (1 giây): nếu có đổi thì đã lưu
  expect(recipe0.effects ?? [], 'Recipe không có hiệu ứng trước Apply').toEqual([])
  expect(await canvasHash(page), 'ảnh không đổi trước Apply').toBe(hash0)
  await expectNoSeriousA11y(page, 'Editor với bảng đề xuất hiệu ứng')

  // ---- Apply: Halo với góc 90 (từ bên phải) và màu ấm (hue 35); ảnh đổi
  await apply.click()
  await settled(page)
  const after = await savedRecipe(page)
  const h = halo(after)
  expect(h, 'Recipe có hiệu ứng halo sau Apply').toBeTruthy()
  expect(h.shape.angle, 'góc 90 (từ bên phải)').toBe(90)
  expect(h.color.hue, 'màu ấm (hue 35)').toBe(35)
  await expect.poll(() => canvasHash(page), { timeout: 60_000 }).not.toBe(hash0) // ảnh đổi sau Apply
  const hash1 = await canvasHash(page)

  // ---- một bước Undo đưa Recipe và ảnh về trước lệnh
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(halo(await savedRecipe(page)), 'Undo bỏ halo').toBeUndefined()
  await expect.poll(() => canvasHash(page), { timeout: 60_000 }).toBe(hash0) // Undo đưa ảnh về trước lệnh

  // ---- áp lại rồi tải lại: hiệu ứng còn nguyên
  await ask(page, 'thêm hào quang ấm từ bên phải')
  await expect(addHalo).toBeChecked({ timeout: 60_000 })
  await expect(apply).toBeEnabled({ timeout: 120_000 })
  await apply.click()
  await settled(page)
  await page.reload()
  await settled(page)
  expect(halo(await savedRecipe(page)), 'tải lại giữ halo').toBeTruthy()
  await expect.poll(() => canvasHash(page), { timeout: 60_000 }).toBe(hash1) // tải lại giữ ảnh đã áp

  // ---- không yêu cầu mạng ra ngoài máy chủ ứng dụng
  const external = requests.filter((p) => !p.startsWith('/v1/') && !p.startsWith('/assets/') && p !== '/' && !/\/images\//.test(p))
  console.log(`d10cmd requests during commands ${requests.length}, non-api ${external.length}`)
  expect(external, 'không yêu cầu ra ngoài khi dùng lệnh').toEqual([])
})
