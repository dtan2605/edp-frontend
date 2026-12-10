import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d15: xóa vật thể (FR-040) trên RAW thật, máy chủ thật (LaMa qua tract khi có mô hình; `smooth` không cần mô hình). Ảnh thứ nhất có người.
// CHỈ VIẾT, CHƯA CHẠY (plan GĐ1d15 Task 3). Tiêu đề bắt đầu "[d15] " để lọc bằng --grep.
const THEME = 'neutral-muse'

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const healOf = async (page: Page) => ((await savedRecipe(page)).heal ?? []) as Array<Record<string, any>>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })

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

/** Chụp điểm ảnh của canvas Editor vào `window.__snaps[name]` cùng kích thước (để so hai ảnh). */
const snap = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, { data: Uint8ClampedArray; width: number }> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = { data: new Uint8ClampedArray(d), width: cv.width }
  }, name)

/** Số điểm ảnh (mỗi 2 điểm) đổi quá `minDiff` bậc ở một kênh giữa hai ảnh chụp. */
const changedPixels = (page: Page, a: string, b: string, minDiff: number) =>
  page.evaluate(
    ({ a, b, minDiff }) => {
      const s = (window as unknown as { __snaps: Record<string, { data: Uint8ClampedArray }> }).__snaps
      const A = s[a].data
      const B = s[b].data
      let n = 0
      for (let p = 0; p < A.length; p += 8) {
        if (Math.max(Math.abs(A[p] - B[p]), Math.abs(A[p + 1] - B[p + 1]), Math.abs(A[p + 2] - B[p + 2])) > minDiff) n++
      }
      return n
    },
    { a, b, minDiff },
  )

/** Độ lệch lớn nhất (bậc 8-bit) trong khối `size × size` ở góc trên trái giữa hai ảnh chụp (vùng xa nét tô). */
const cornerMaxDiff = (page: Page, a: string, b: string, size: number) =>
  page.evaluate(
    ({ a, b, size }) => {
      const s = (window as unknown as { __snaps: Record<string, { data: Uint8ClampedArray; width: number }> }).__snaps
      const A = s[a]
      const B = s[b]
      let worst = 0
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const p = (y * A.width + x) * 4
          worst = Math.max(worst, Math.abs(A.data[p] - B.data[p]), Math.abs(A.data[p + 1] - B.data[p + 1]), Math.abs(A.data[p + 2] - B.data[p + 2]))
        }
      return worst
    },
    { a, b, size },
  )

/** Chờ ảnh đổi so với `a` (proxy đã xóa được nạp và vẽ lại). */
async function waitChanged(page: Page, a: string) {
  await expect
    .poll(
      async () => {
        await snap(page, 'B')
        return changedPixels(page, a, 'B', 12)
      },
      { timeout: 180_000, intervals: [3000] },
    )
    .toBeGreaterThan(200)
}

/** Chờ ảnh trở về đúng như `a` (sai khác tối đa 1 bậc ở mọi điểm lấy mẫu). */
async function waitRestored(page: Page, a: string) {
  await expect
    .poll(
      async () => {
        await snap(page, 'C')
        return changedPixels(page, a, 'C', 1)
      },
      { timeout: 180_000, intervals: [3000] },
    )
    .toBe(0)
}

/** Tô một nét ngắn ở phần dưới giữa khung ảnh (lớp cọ của công cụ Remove). */
async function paintStroke(page: Page) {
  const box = await page.locator('[data-brush-layer]').boundingBox()
  if (!box) throw new Error('không thấy lớp cọ của công cụ Remove')
  const x = box.x + box.width * 0.55
  const y = box.y + box.height * 0.62
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(x + i * 5, y + i * 2)
  await page.mouse.up()
}

test('[d15] Xóa vật thể: tô một nét, ảnh đổi trong vùng tô, ngoài vùng giữ nguyên, Undo về như cũ, Redo lại, xuất JPEG', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước
  await openEditor(page)
  await openTab(page, 'Adjust')
  await settled(page)
  expect(await healOf(page), 'Recipe chưa có thao tác xóa').toHaveLength(0)
  await snap(page, 'A')

  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await paintStroke(page)

  // máy chủ chọn phương pháp, thêm đúng một thao tác, tự lưu, rồi nạp proxy đã xóa
  await expect
    .poll(async () => (await healOf(page)).length, { timeout: 120_000, intervals: [2000] })
    .toBe(1)
  const [op] = await healOf(page)
  expect(['lama', 'smooth'], 'phương pháp do máy chủ chọn').toContain(op.method)
  expect(op.enabled).toBe(true)
  expect(op.strokes, 'một nét').toHaveLength(1)
  await settled(page)

  await waitChanged(page, 'A')
  expect(await changedPixels(page, 'A', 'B', 12), 'vùng tô đổi').toBeGreaterThan(200)
  expect(await cornerMaxDiff(page, 'A', 'B', 40), 'góc xa không đổi (≤ 1 bậc)').toBeLessThanOrEqual(1)

  // Undo: một bước bỏ thao tác, Recipe không còn heal, ảnh về như cũ
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await healOf(page)).length, { timeout: 120_000, intervals: [2000] }).toBe(0)
  await settled(page)
  await waitRestored(page, 'A')

  // Redo: thao tác trở lại, ảnh đổi lại
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(async () => (await healOf(page)).length, { timeout: 120_000, intervals: [2000] }).toBe(1)
  await settled(page)
  await waitChanged(page, 'A')

  // xuất JPEG có phần đã xóa (mẫu d6b: liên kết Export trên thanh công cụ, rồi nút Export)
  await toolbarOf(page).getByRole('link', { name: 'Export' }).click()
  await expect(page).toHaveURL(/\/export\?image=/)
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 280_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  expect(href).toMatch(/^\/v1\/exports\/[0-9a-f-]+\/download$/)
})
