import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, expectNoSeriousA11y, rawFiles, readyUser, test } from './helpers'

// GĐ1d6c3a: chỉnh theo vùng (bộ chọn phạm vi, bảng vùng, lớp phủ, mặt nạ tải theo yêu cầu) trên RAW thật, máy chủ thật
// (spec docs/superpowers/specs/2026-11-19-edp-gd1d6c3a-region-scope-design.md). RAW thứ nhất (có người), RAW thứ ba (không có người).

const OVERLAY_ALPHA = 0.45

const rangeOf = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
const numberOf = (page: Page, label: string) => page.getByRole('textbox', { name: new RegExp(`^${label} `) })
const scopeRadio = (page: Page, name: RegExp | string) => page.getByRole('radiogroup', { name: 'Area to adjust' }).getByRole('radio', { name })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })

async function noHorizontalScroll(page: Page, where: string) {
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${where} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

/** Băm FNV-1a điểm ảnh của canvas Editor. */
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

/** Lưu ảnh chụp điểm ảnh của canvas Editor trong trang (không chuyển qua giao thức vì rất lớn). */
const snapshot = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = { w: cv.width, h: cv.height, d: new Uint8ClampedArray(d) }
  }, name)

/**
 * So hai ảnh chụp theo mặt nạ của lớp phủ đang hiện (alpha của canvas lớp phủ = mặt nạ × 0,45, lấy mẫu song tuyến tính như engine):
 * tỷ lệ điểm ảnh đổi nằm ngoài vùng (mặt nạ < 0,05), độ lệch trung bình ngoài vùng, và độ sáng đổi trung bình trong vùng (mặt nạ > 0,5).
 */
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
      let outside = 0
      let outsideDiff = 0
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
          if (m < 0.05) {
            outside++
            outsideDiff += (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3
            if (big) changedOutside++
          }
          if (m > 0.5) {
            insideN++
            insideDelta += (dr + dg + db) / 3
          }
        }
      }
      return {
        changed,
        changedOutside,
        outsideFractionOfChanged: changed ? +(changedOutside / changed).toFixed(4) : 0,
        outsideMeanAbsDiff: outside ? +(outsideDiff / outside).toFixed(3) : 0,
        insideMeanDelta: insideN ? +(insideDelta / insideN).toFixed(3) : 0,
        insideFraction: +(insideN / ((A.w / 2) * (A.h / 2))).toFixed(4),
      }
    },
    [a, b, OVERLAY_ALPHA] as const,
  )

/** Đặt giá trị thanh kéo bằng chuỗi sự kiện `input` (như kéo chuột), một thay đổi mỗi khung hình; trả số đo vẽ và độ lệch kích thước ảnh. */
async function dragSlider(page: Page, label: string, to: number, opts: { frames: number; release: boolean }) {
  return rangeOf(page, label).evaluate(
    async (el, o) => {
      const input = el as HTMLInputElement
      const proto = CanvasRenderingContext2D.prototype
      const orig = proto.putImageData
      const stamps: number[] = []
      proto.putImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof orig>) {
        stamps.push(performance.now())
        return orig.apply(this, a)
      }
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
      const cv = document.querySelector('canvas.editor-canvas') as HTMLElement
      const spread = { minW: Infinity, maxW: 0, minH: Infinity, maxH: 0 }
      const from = Number(input.value)
      const start = performance.now()
      for (let k = 1; k <= o.frames; k++) {
        set.call(input, String(from + ((o.to - from) * k) / o.frames))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await frame()
        const b = cv.getBoundingClientRect()
        spread.minW = Math.min(spread.minW, b.width)
        spread.maxW = Math.max(spread.maxW, b.width)
        spread.minH = Math.min(spread.minH, b.height)
        spread.maxH = Math.max(spread.maxH, b.height)
      }
      const end = performance.now()
      if (o.release) input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      proto.putImageData = orig
      const inside = stamps.filter((s) => s >= start && s <= end)
      const gaps = inside.slice(1).map((s, i) => s - inside[i]).sort((a, b) => a - b)
      return {
        sizeSpreadPx: +Math.max(spread.maxW - spread.minW, spread.maxH - spread.minH).toFixed(2),
        draws: inside.length,
        seconds: +((end - start) / 1000).toFixed(2),
        medianGapMs: gaps.length ? +gaps[Math.floor(gaps.length / 2)].toFixed(1) : null,
      }
    },
    { to, frames: opts.frames, release: opts.release },
  )
}

/** Tải một RAW, áp chủ đề neutral-muse và mở Editor. `index` chọn tệp trong `EDP_E2E_FILES`. */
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
  await openTab(page, 'Regions') // (GĐ1d11b) bộ chọn phạm vi, cọ và thanh vùng nằm ở thẻ Regions
}

const settled = async (page: Page) => {
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  await expect(toolbarOf(page)).toContainText(/Saved · revision \d+/, { timeout: 60_000 })
}

test('Vùng thật (ảnh có người): chọn Da, lớp phủ, chỉnh chỉ đổi trong vùng, Undo, lưu đúng lớp, khớp ảnh máy chủ, Nền, Người, xóa lớp rồi tải mặt nạ theo yêu cầu', async ({ page }) => {
  test.setTimeout(1_800_000)
  const maskRequests: Array<{ url: string; status: number }> = []
  page.on('response', (r) => {
    if (r.url().includes('/masks')) maskRequests.push({ url: new URL(r.url()).pathname + new URL(r.url()).search, status: r.status() })
  })
  await openEditor(page, 0)
  const toolbar = toolbarOf(page)

  // chủ đề đã sinh lớp Da và Nền: bốn nút phạm vi, mặc định Toàn ảnh, mặt nạ đã tải lúc mở (không force)
  const group = page.getByRole('radiogroup', { name: 'Area to adjust' })
  await expect(group.getByRole('radio')).toHaveCount(5)
  await expect(scopeRadio(page, 'Whole photo')).toBeChecked()
  await expect(scopeRadio(page, /^Skin/)).toBeEnabled()
  await expect(scopeRadio(page, /^Background/)).toBeEnabled()
  await expect(page.locator('.region-overlay')).toHaveCount(0)
  expect(maskRequests.map((m) => m.url)).toEqual(['/v1/images/' + imageId(page) + '/masks'])

  // chọn Da: bảng vùng thay bảng toàn cục; giá trị bằng giá trị lớp auto-skin đã lưu; lớp phủ da hiện
  const recipe0 = await savedRecipe(page)
  const autoSkin = recipe0.layers.find((l: any) => l.id === 'auto-skin')
  expect(autoSkin, 'chủ đề neutral-muse phải sinh lớp auto-skin cho ảnh này').toBeTruthy()
  await scopeRadio(page, /^Skin/).check()
  await expect(page.locator('details[data-group="basic"]')).toHaveCount(0)
  await expect(page.locator('.region-panel[data-region="skin"]')).toBeVisible()
  // thanh kéo làm tròn theo bước 0,05 nên so gần đúng với giá trị đã lưu (Recipe giữ nguyên giá trị đầy đủ)
  await expect.poll(async () => Number(await rangeOf(page, 'Exposure').inputValue())).toBeCloseTo(autoSkin.adjust.exposure ?? 0, 1)
  await expect(page.locator('.region-overlay[data-region="skin"]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show region' })).toHaveAttribute('aria-pressed', 'true')
  await expectNoSeriousA11y(page, 'Editor với vùng Da được chọn và lớp phủ')
  await noHorizontalScroll(page, 'Editor với vùng Da')

  // tắt rồi bật lớp phủ
  await page.getByRole('button', { name: 'Show region' }).click()
  await expect(page.locator('.region-overlay')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show region' }).click()
  await expect(page.locator('.region-overlay[data-region="skin"]')).toBeVisible()

  // chỉnh Exposure của Da: ảnh chỉ đổi trong vùng da; ổn định kích thước khi kéo
  await settled(page)
  const hashBefore = await canvasHash(page)
  await snapshot(page, 'A')
  const v0 = Number(await rangeOf(page, 'Exposure').inputValue())
  const v1 = Math.min(5, +(v0 + 1.5).toFixed(2))
  const drag = await dragSlider(page, 'Exposure', v1, { frames: 30, release: true })
  console.log(`d6c3a drag region ${JSON.stringify(drag)}`)
  expect(drag.sizeSpreadPx, 'ảnh không được đổi kích thước khi kéo thanh vùng (px)').toBeLessThan(1)
  expect(drag.draws, 'số lần vẽ bản tạm khi kéo thanh vùng').toBeGreaterThanOrEqual(5)
  await settled(page)
  await snapshot(page, 'B')
  const local = await compareByMask(page, 'A', 'B')
  console.log(`d6c3a local ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const l = local as { changed: number; outsideFractionOfChanged: number; outsideMeanAbsDiff: number; insideMeanDelta: number; insideFraction: number }
  expect(l.changed, 'có điểm ảnh đổi').toBeGreaterThan(1000)
  expect(l.insideMeanDelta, 'trong vùng da: sáng hơn khi tăng Exposure').toBeGreaterThan(1)
  expect(l.outsideFractionOfChanged, 'tỷ lệ điểm ảnh đổi nằm ngoài vùng da (đề xuất ngưỡng 5%)').toBeLessThan(0.1)
  const saved1 = await savedRecipe(page)
  expect(saved1.layers.find((x: any) => x.id === 'auto-skin').adjust.exposure).toBe(v1)
  expect(saved1.layers.find((x: any) => x.id === 'auto-background').adjust).toEqual(recipe0.layers.find((x: any) => x.id === 'auto-background').adjust)
  expect(saved1.base).toEqual(recipe0.base)

  // Undo hoàn tác cả thay đổi lớp; ảnh trở về đúng như trước (cùng băm)
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await canvasHash(page), 'Undo trả ảnh về như trước khi chỉnh').toBe(hashBefore)
  expect((await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-skin').adjust.exposure).toBe(autoSkin.adjust.exposure ?? 0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-skin').adjust.exposure).toBe(v1)

  // khớp ảnh `preview` của máy chủ (CPU, Recipe vừa lưu có lớp vùng): gộp khối 4×4
  await page.waitForTimeout(500)
  const parity = await page.evaluate(async () => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const id = location.pathname.split('/')[2]
    const serverBlob = await (await fetch(`/v1/images/${id}/preview?size=${cv.width}`)).blob()
    const raw = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const bmp = await createImageBitmap(serverBlob, { colorSpaceConversion: 'none' })
    const off = new OffscreenCanvas(bmp.width, bmp.height)
    const octx = off.getContext('2d') as OffscreenCanvasRenderingContext2D
    octx.drawImage(bmp, 0, 0)
    const server = octx.getImageData(0, 0, bmp.width, bmp.height).data
    if (bmp.width !== cv.width || bmp.height !== cv.height) return { error: `kích thước khác: ${bmp.width}x${bmp.height} so với ${cv.width}x${cv.height}` }
    const block = (d: Uint8ClampedArray, w: number, h: number) => {
      const bw = Math.floor(w / 4)
      const bh = Math.floor(h / 4)
      const out = new Uint8ClampedArray(bw * bh * 4)
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) for (let c = 0; c < 3; c++) {
        let s = 0
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += d[((y * 4 + j) * w + x * 4 + i) * 4 + c]
        out[(y * bw + x) * 4 + c] = Math.round(s / 16)
      }
      return out
    }
    const a = block(server, bmp.width, bmp.height)
    const b = block(raw, cv.width, cv.height)
    const hist = new Uint32Array(256)
    let sum = 0
    let n = 0
    let mx = 0
    for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c] - b[i + c])
      hist[d]++
      sum += d
      n++
      if (d > mx) mx = d
    }
    let acc = 0
    let p95 = 0
    for (let d = 0; d < 256; d++) {
      acc += hist[d]
      if (acc >= 0.95 * n) {
        p95 = d
        break
      }
    }
    return { mean: +(sum / n).toFixed(3), p95, max: mx }
  })
  console.log(`d6c3a parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { mean: number }).mean, 'độ lệch trung bình 8-bit (gộp khối 4×4) với lớp vùng đã sửa').toBeLessThan(4)
  expect((parity as { max: number }).max, 'độ lệch tối đa 8-bit (gộp khối 4×4) với lớp vùng đã sửa').toBeLessThan(40)

  // Nền: nút có chấm, lớp phủ nền, chỉnh Warmth lưu đúng trường của lớp auto-background
  await scopeRadio(page, /^Background/).check()
  await expect(page.locator('.region-overlay[data-region="background"]')).toBeVisible()
  const numT = numberOf(page, 'Warmth')
  await numT.fill('40')
  await numT.press('Enter')
  await settled(page)
  expect((await savedRecipe(page)).layers.find((x: any) => x.id === 'auto-background').adjust.temp).toBe(40)

  // Người: chưa có lớp thì tạo lớp region-subject ở lần chỉnh đầu, đúng schema
  await scopeRadio(page, /^Person/).check()
  await expect(page.locator('.region-overlay[data-region="subject"]')).toBeVisible()
  await expect(rangeOf(page, 'Exposure')).toHaveValue('0')
  const numE = numberOf(page, 'Exposure')
  await numE.fill('0.5')
  await numE.press('Enter')
  await settled(page)
  const subject = (await savedRecipe(page)).layers.find((x: any) => x.mask?.type === 'subject')
  expect(subject).toMatchObject({ id: 'region-subject', enabled: true, mask: { type: 'subject' }, adjust: { exposure: 0.5 } })
  await expect(scopeRadio(page, /^Person/).locator('xpath=..').locator('.group-dot')).toHaveCount(1)

  // Opacity 0 và tắt vùng: có lời nhắn; chỉnh lại thì tự bật
  await page.getByRole('button', { name: 'Area on' }).click()
  await expect(page.getByText("This area's adjustment is switched off, so it has no effect.")).toBeVisible()
  await numE.fill('0.6')
  await numE.press('Enter')
  await expect(page.getByText(/switched off/)).toHaveCount(0)
  await settled(page)
  expect((await savedRecipe(page)).layers.find((x: any) => x.mask?.type === 'subject').enabled).toBe(true)

  // Before: lớp phủ ẩn khi xem ảnh Trước
  await page.getByRole('button', { name: 'Before' }).click()
  await expect(page.locator('.region-overlay')).toHaveCount(0)
  await page.getByRole('button', { name: 'Before' }).click()
  await expect(page.locator('.region-overlay')).toHaveCount(1)

  // xóa hết lớp (Quần áo, Người, Nền, Da; GĐ1d9a: chủ đề nay luôn thêm auto-clothes) → tải lại trang: Recipe không lớp, mở không gọi mặt nạ; chọn vùng thì tải theo yêu cầu (?force=1) rồi tạo lớp
  for (const name of [/^Clothes/, /^Person/, /^Background/, /^Skin/]) {
    await scopeRadio(page, name).check()
    await page.getByRole('button', { name: "Remove this area's edits" }).click()
    await settled(page)
  }
  expect((await savedRecipe(page)).layers ?? []).toEqual([])
  await toolbar.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(((await savedRecipe(page)).layers ?? []).map((x: any) => x.id)).toEqual(['auto-skin'])
  await toolbar.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await savedRecipe(page)).layers ?? []).toEqual([])

  maskRequests.length = 0
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  expect(maskRequests, 'Recipe không lớp: mở Editor không được tải mặt nạ').toEqual([])
  await scopeRadio(page, /^Skin/).check()
  await expect(page.locator('.region-panel[data-region="skin"]')).toBeVisible({ timeout: 120_000 })
  expect(maskRequests.map((m) => m.url)).toEqual(['/v1/images/' + imageId(page) + '/masks?force=1'])
  expect(maskRequests[0].status).toBe(200)
  await expect(page.locator('.region-overlay[data-region="skin"]')).toBeVisible()
  const numS = numberOf(page, 'Exposure')
  await numS.fill('0.7')
  await numS.press('Enter')
  await settled(page)
  const created = (await savedRecipe(page)).layers
  expect(created).toHaveLength(1)
  expect(created[0]).toMatchObject({ id: 'region-skin', enabled: true, mask: { type: 'skin' }, adjust: { exposure: 0.7 } })
  await expect(page.getByText(/area layers could not be loaded/)).toHaveCount(0)
})

test('Vùng thật (ảnh không có người): chọn vùng thì tải mặt nạ, thấy không có người, khóa ba nút và về Toàn ảnh; Editor vẫn dùng được', async ({ page }) => {
  test.setTimeout(1_200_000)
  const maskRequests: Array<{ url: string; status: number }> = []
  page.on('response', (r) => {
    if (r.url().includes('/masks')) maskRequests.push({ url: new URL(r.url()).pathname + new URL(r.url()).search, status: r.status() })
  })
  await openEditor(page, 2)
  const recipe0 = await savedRecipe(page)
  expect(recipe0.layers ?? [], 'ảnh không có người thì chủ đề không sinh lớp vùng').toEqual([])
  expect(maskRequests).toEqual([])
  await expect(scopeRadio(page, /^Skin/)).toBeEnabled()

  const t0 = Date.now()
  await scopeRadio(page, /^Skin/).check()
  await expect(page.getByText(/No person found in this photo, so Skin, Background, Person and Clothes are off/)).toBeVisible({ timeout: 120_000 })
  console.log(`d6c3a no-person detect ms ${Date.now() - t0}`)
  expect(maskRequests.map((m) => m.url)).toEqual(['/v1/images/' + imageId(page) + '/masks?force=1'])
  expect(maskRequests[0].status).toBe(200)
  for (const n of [/^Skin/, /^Background/, /^Person/]) await expect(scopeRadio(page, n)).toBeDisabled()
  await expect(scopeRadio(page, 'Whole photo')).toBeChecked()
  await expect(page.locator('details[data-group="basic"]')).toHaveCount(1)
  await expectNoSeriousA11y(page, 'Editor ảnh không có người, ba nút vùng khóa')

  // vẫn chỉnh toàn ảnh được, ảnh đổi và lưu
  const before = await canvasHash(page)
  await dragSlider(page, 'Whites', 40, { frames: 15, release: true })
  await settled(page)
  expect(await canvasHash(page)).not.toBe(before)
  expect((await savedRecipe(page)).tone.whites).toBe(40)
  expect((await savedRecipe(page)).layers ?? []).toEqual([])
})
