import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openQuickCommand, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d14: hoa văn ánh sáng trên RAW thật, máy chủ thật. Nhóm Leaf light (dapple), Window light (window), Light shafts (shafts). RAW thứ nhất (có người).
const THEME = 'neutral-muse'

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const effectsOf = async (page: Page) => ((await savedRecipe(page)).effects ?? []) as Array<Record<string, any>>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const commandBox = (page: Page) => page.getByLabel('Command', { exact: true })
// GĐ1d16: mục mẫu nằm trong bộ chọn "+ Add effect" (ngăn phủ `.fx-picker`); bấm mục là thêm và đóng ngăn
const tileOf = (page: Page, name: string) => page.locator('.fx-picker').getByRole('button', { name, exact: true })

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

/** Chờ ảnh đổi so với `a` (mặt nạ tải lười; hoa văn không cần người nhưng render vẫn chờ lần đầu). */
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

test('[d14] Window light: một bấm thêm 2 hiệu ứng window (relight rồi multiply đảo), ảnh đổi, Undo bỏ cả nhóm, Redo trả lại', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước
  await openEditor(page)
  await openTab(page, 'Effects')
  await settled(page)
  expect(await effectsOf(page), 'Recipe chưa có hiệu ứng').toHaveLength(0)
  await snap(page, 'A')

  await page.getByRole('button', { name: '+ Add effect' }).click()
  await tileOf(page, 'Window light').click()
  await settled(page)
  const fx = await effectsOf(page)
  expect(fx.map((e) => e.type), 'hai hiệu ứng window').toEqual(['window', 'window'])
  expect(fx.map((e) => e.blend), 'relight rồi multiply').toEqual(['relight', 'multiply'])
  expect(fx[1].shape.invert, 'Window shade đảo').toBe(true)

  await waitChanged(page, 'A')
  expect(await changedPixels(page, 'A', 'B', 12), 'Window light làm đổi ảnh').toBeGreaterThan(200)

  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await effectsOf(page), 'Undo bỏ cả nhóm').toHaveLength(0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await effectsOf(page)).map((e) => e.type), 'Redo trả lại hai hiệu ứng').toEqual(['window', 'window'])
})

test('[d14] Leaf light: một bấm thêm 2 hiệu ứng dapple; nút hướng "Left" đổi góc cả nhóm và ảnh đổi lại', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)
  await openTab(page, 'Effects')
  await settled(page)
  await snap(page, 'A')
  await page.getByRole('button', { name: '+ Add effect' }).click()
  await tileOf(page, 'Leaf light').click()
  await settled(page)
  const fx = await effectsOf(page)
  expect(fx.map((e) => e.type), 'hai hiệu ứng dapple').toEqual(['dapple', 'dapple'])
  expect(fx.map((e) => e.name)).toEqual(['Leaf light', 'Leaf shade'])
  await waitChanged(page, 'A')

  await page.locator('.fx-look').getByRole('button', { name: 'Left', exact: true }).click()
  await settled(page)
  const turned = await effectsOf(page)
  expect(turned.map((e) => e.shape.angle), 'góc cả nhóm đổi sang 270 (Left)').toEqual([270, 270])
  await snap(page, 'B')
  expect(await changedPixels(page, 'A', 'B', 12), 'đổi hướng làm đổi ảnh').toBeGreaterThan(200)
})

test('[d14] Light shafts: một bấm thêm 1 hiệu ứng shafts, ảnh đổi; nút "Top left" đổi x, y', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)
  await openTab(page, 'Effects')
  await settled(page)
  await snap(page, 'A')
  await page.getByRole('button', { name: '+ Add effect' }).click()
  await tileOf(page, 'Light shafts').click()
  await settled(page)
  const fx = await effectsOf(page)
  expect(fx.map((e) => e.type), 'một hiệu ứng shafts').toEqual(['shafts'])
  expect(fx[0].shape, 'mặc định từ top_right').toMatchObject({ x: 88, y: 0 })
  await waitChanged(page, 'A')

  await page.locator('.fx-look').getByRole('button', { name: 'Top left', exact: true }).click()
  await settled(page)
  expect((await effectsOf(page))[0].shape, 'Top left đổi x, y').toMatchObject({ x: 12, y: 0 })
  await snap(page, 'B')
  expect(await changedPixels(page, 'A', 'B', 12), 'đổi hướng tia nắng làm đổi ảnh').toBeGreaterThan(200)
})

test('[d14] Quick command: "tia nắng" ra Light shafts, "nắng xuyên cửa sổ" ra Window light; Apply một lần, không gọi mô hình AI', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page)
  await settled(page)

  await openQuickCommand(page)
  await commandBox(page).fill('tia nắng')
  await page.getByRole('button', { name: 'Interpret' }).click()
  await expect(page.getByRole('checkbox', { name: /Add Light shafts/ })).toBeChecked({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Apply (1)' }).click()
  await settled(page)
  expect((await effectsOf(page)).map((e) => e.type), 'Apply thêm Light shafts').toEqual(['shafts'])

  await commandBox(page).fill('nắng xuyên cửa sổ')
  await page.getByRole('button', { name: 'Interpret' }).click()
  await expect(page.getByRole('checkbox', { name: /Add Window light/ })).toBeChecked({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Apply (1)' }).click()
  await settled(page)
  expect((await effectsOf(page)).map((e) => e.type), 'Apply thêm Window light sau Light shafts').toEqual(['shafts', 'window', 'window'])
})
