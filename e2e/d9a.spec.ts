import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, openQuickCommand, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d9a: vùng Quần áo (lớp 4 của model mặt nạ) trên RAW thật, máy chủ thật
// (spec docs/superpowers/specs/2026-11-20-edp-gd1d9a-clothes-region-design.md mục 3, tiêu chí 2, 3, 3b). RAW thứ nhất (có người).

const OVERLAY_ALPHA = 0.45
const THEMES = ['neutral-muse', 'studio-pro', 'dreamy-muse', 'elegant', 'warm-film']

const rangeOf = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
const scopeRadio = (page: Page, name: RegExp | string) => page.getByRole('radiogroup', { name: 'Area to adjust' }).getByRole('radio', { name })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })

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

const snapshot = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = { w: cv.width, h: cv.height, d: new Uint8ClampedArray(d) }
  }, name)

/** So hai ảnh chụp theo mặt nạ của lớp phủ đang hiện (như d6c3a): tỷ lệ điểm ảnh đổi nằm ngoài vùng và độ sáng đổi trung bình trong vùng. */
const compareByMask = (page: Page, a: string, b: string) =>
  page.evaluate(
    ([na, nb, k]) => {
      const w0 = window as unknown as { __snaps: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
      const A = w0.__snaps[na as string]
      const B = w0.__snaps[nb as string]
      const ov = document.querySelector('canvas.region-overlay') as HTMLCanvasElement
      if (!ov) return { error: 'không có lớp phủ' }
      if (A.w !== B.w || A.h !== B.h) return { error: `kích thước khác ${A.w}x${A.h} và ${B.w}x${B.h}` }
      const od = (ov.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, ov.width, ov.height).data
      const ow = ov.width
      const oh = ov.height
      const mask = (x: number, y: number) => {
        const fx = Math.min(Math.max(((x + 0.5) * ow) / A.w - 0.5, 0), ow - 1)
        const fy = Math.min(Math.max(((y + 0.5) * oh) / A.h - 0.5, 0), oh - 1)
        const x0 = Math.floor(fx)
        const y0 = Math.floor(fy)
        const x1 = Math.min(x0 + 1, ow - 1)
        const y1 = Math.min(y0 + 1, oh - 1)
        const tx = fx - x0
        const ty = fy - y0
        const v = (xx: number, yy: number) => od[(yy * ow + xx) * 4 + 3] / ((k as number) * 255)
        return v(x0, y0) * (1 - tx) * (1 - ty) + v(x1, y0) * tx * (1 - ty) + v(x0, y1) * (1 - tx) * ty + v(x1, y1) * tx * ty
      }
      let changed = 0
      let changedOutside = 0
      let insideN = 0
      let insideDelta = 0
      for (let y = 0; y < A.h; y += 2) {
        for (let x = 0; x < A.w; x += 2) {
          const i = (y * A.w + x) * 4
          const dr = B.d[i] - A.d[i]
          const dg = B.d[i + 1] - A.d[i + 1]
          const db = B.d[i + 2] - A.d[i + 2]
          const m = mask(x, y)
          const big = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) > 3
          if (big) changed++
          if (m < 0.05 && big) changedOutside++
          if (m > 0.5) {
            insideN++
            insideDelta += (dr + dg + db) / 3
          }
        }
      }
      return {
        changed,
        outsideFractionOfChanged: changed ? +(changedOutside / changed).toFixed(4) : 0,
        insideMeanDelta: insideN ? +(insideDelta / insideN).toFixed(3) : 0,
        insideFraction: +(insideN / ((A.w / 2) * (A.h / 2))).toFixed(4),
      }
    },
    [a, b, OVERLAY_ALPHA] as const,
  )

async function setSlider(page: Page, label: string, to: number) {
  await rangeOf(page, label).evaluate(
    async (el, v) => {
      const input = el as HTMLInputElement
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
      const from = Number(input.value)
      for (let k = 1; k <= 20; k++) {
        set.call(input, String(from + ((v - from) * k) / 20))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await frame()
      }
      input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    },
    to,
  )
}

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

/** Áp một chủ đề bằng API (có `force`) và đợi job xong; trả Recipe đã lưu. */
async function applyThemeByApi(page: Page, id: string, theme: string) {
  const r = await page.request.post(`/v1/images/${id}/auto-edit`, { headers: { 'X-EDP-Request': '1' }, data: { theme_id: theme, force: true } })
  expect(r.status(), `auto-edit ${theme}`).toBe(202)
  const jobId = (await r.json()).job_id as string
  await expect
    .poll(async () => (await (await page.request.get(`/v1/jobs/${jobId}`)).json()).status, { timeout: 240_000, intervals: [2000] })
    .toBe('done')
  return (await (await page.request.get(`/v1/images/${id}/recipe`)).json()).recipe as Record<string, any>
}

test('Vùng Quần áo thật (ảnh có người): lớp tự động có sẵn sau mỗi chủ đề, chọn Clothes, lớp phủ, chỉnh chỉ đổi trong vùng, Undo, lệnh từ khóa, tải lại', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)

  // ---- 3b: neutral-muse đã tạo lớp auto-clothes trung tính; bộ chọn phạm vi có 5 nút
  const recipe0 = await savedRecipe(page)
  const clothes0 = recipe0.layers.find((l: any) => l.id === 'auto-clothes')
  expect(clothes0, 'mỗi lần áp chủ đề (ảnh có người) phải có lớp auto-clothes').toBeTruthy()
  expect(clothes0.mask.type).toBe('clothes')
  expect(Object.values(clothes0.adjust ?? {}).every((v) => v === 0 || v === undefined || (typeof v === 'object' && v !== null)), 'lớp auto-clothes trung tính').toBe(true)
  await openTab(page, 'Regions') // (GĐ1d11b) bộ chọn phạm vi nằm ở thẻ Regions
  const group = page.getByRole('radiogroup', { name: 'Area to adjust' })
  await expect(group.getByRole('radio')).toHaveCount(5)
  await expect(scopeRadio(page, /^Clothes/)).toBeEnabled()

  // ---- chọn Clothes: bảng vùng, lớp phủ, không tràn ngang, axe
  await scopeRadio(page, /^Clothes/).check()
  await expect(page.locator('.region-panel[data-region="clothes"]')).toBeVisible()
  await expect(page.locator('.region-overlay[data-region="clothes"]')).toBeVisible()
  await expectNoSeriousA11y(page, 'Editor với vùng Quần áo được chọn và lớp phủ')

  // ---- chỉnh Exposure của Quần áo: chỉ đổi trong vùng
  await settled(page)
  const hashBefore = await canvasHash(page)
  await snapshot(page, 'A')
  const v0 = Number(await rangeOf(page, 'Exposure').inputValue())
  const v1 = Math.min(5, +(v0 + 1.5).toFixed(2))
  await setSlider(page, 'Exposure', v1)
  await settled(page)
  await snapshot(page, 'B')
  const local = await compareByMask(page, 'A', 'B')
  console.log(`[d9a] local ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const l = local as { changed: number; outsideFractionOfChanged: number; insideMeanDelta: number; insideFraction: number }
  expect(l.insideFraction, 'vùng Quần áo có diện tích đáng kể trong ảnh thử').toBeGreaterThan(0.01)
  expect(l.changed, 'có điểm ảnh đổi').toBeGreaterThan(200)
  expect(l.insideMeanDelta, 'trong vùng: sáng hơn khi tăng Exposure').toBeGreaterThan(1)
  expect(l.outsideFractionOfChanged, 'tỷ lệ điểm ảnh đổi nằm ngoài vùng (ngưỡng như d6c3a)').toBeLessThan(0.1)
  const saved1 = await savedRecipe(page)
  expect(saved1.layers.find((x: any) => x.id === 'auto-clothes').adjust.exposure).toBe(v1)
  expect(saved1.layers.find((x: any) => x.id === 'auto-skin').adjust).toEqual(recipe0.layers.find((x: any) => x.id === 'auto-skin').adjust)
  expect(saved1.base).toEqual(recipe0.base)

  // ---- một bước Undo trả ảnh về như trước
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await canvasHash(page), 'Undo trả ảnh về như trước khi chỉnh').toBe(hashBefore)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-clothes').adjust.exposure).toBe(v1)

  // ---- lệnh từ khóa: "make the shirt brighter" → đề xuất vùng Clothes, Apply tăng Exposure của lớp
  await scopeRadio(page, 'Whole photo').check()
  await openQuickCommand(page) // (GĐ1d11b) ô Command nằm trong Quick command của thẻ Adjust
  const cmd = page.getByRole('region', { name: 'Text command' })
  await cmd.getByLabel('Command').fill('make the shirt brighter')
  await cmd.getByRole('button', { name: 'Interpret' }).click()
  await expect(cmd.getByText(/Clothes/).first()).toBeVisible()
  await cmd.getByRole('button', { name: /^Apply \(\d+\)$/ }).click()
  await settled(page)
  await expect.poll(async () => (await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-clothes').adjust.exposure, { timeout: 30_000 }).toBeGreaterThan(v1)

  // ---- tải lại: lớp và chỉnh sửa còn nguyên, nút Clothes dùng được
  const expected = (await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-clothes').adjust.exposure
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await openTab(page, 'Regions')
  await expect(scopeRadio(page, /^Clothes/)).toBeEnabled()
  expect((await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-clothes').adjust.exposure).toBe(expected)

  // ---- 3b: mọi chủ đề còn lại cũng tạo lớp auto-clothes trung tính (chủ đề cá nhân đã kiểm ở test đơn vị)
  const id = imageId(page)
  for (const theme of THEMES.filter((t) => t !== 'neutral-muse')) {
    const r = await applyThemeByApi(page, id, theme)
    const layer = r.layers.find((x: any) => x.id === 'auto-clothes')
    expect(layer, `chủ đề ${theme} phải tạo lớp auto-clothes`).toBeTruthy()
    expect(layer.mask.type).toBe('clothes')
    console.log(`[d9a] ${theme}: layers ${r.layers.map((x: any) => x.id).join(',')}`)
  }
})
