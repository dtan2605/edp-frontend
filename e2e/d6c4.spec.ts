import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, openQuickCommand, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d6c4: lệnh câu chữ trên RAW thật, máy chủ thật
// (spec docs/superpowers/specs/2026-11-20-edp-gd1d6c4-text-commands-design.md). RAW thứ nhất (có người).

const OVERLAY_ALPHA = 0.45
/** Đường đi của nét thử (tỉ lệ 0..1 của ảnh): giống nhau ở mọi vùng để so độ phủ. */
const PATH: Array<[number, number]> = [[0.3, 0.4], [0.45, 0.45], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]

const rangeOf = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
const scopeRadio = (page: Page, name: RegExp | string) => page.getByRole('radiogroup', { name: 'Area to adjust' }).getByRole('radio', { name })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const layerOf = (r: Record<string, any>, id: string) => r.layers.find((l: any) => l.id === id)

const snapshot = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = { w: cv.width, h: cv.height, d: new Uint8ClampedArray(d) }
  }, name)

/** Thống kê lớp phủ hiện tại: tổng độ phủ (0..1 theo ô) và kích thước lưới. */
const overlayStats = (page: Page) =>
  page.evaluate((k) => {
    const ov = document.querySelector('canvas.region-overlay') as HTMLCanvasElement | null
    if (!ov) return null
    const d = (ov.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, ov.width, ov.height).data
    const full = k * 255
    let sum = 0
    const n = ov.width * ov.height
    for (let i = 0; i < n; i++) sum += d[4 * i + 3] / full
    return { sum: +sum.toFixed(1), width: ov.width, height: ov.height, n }
  }, OVERLAY_ALPHA)

/** So hai ảnh chụp theo mặt nạ của lớp phủ đang hiện: tỷ lệ điểm ảnh đổi nằm ngoài vùng, độ sáng đổi trung bình trong vùng. */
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
      for (let y = 0; y < A.h; y += 2) {
        for (let x = 0; x < A.w; x += 2) {
          const i = (y * A.w + x) * 4
          const big = Math.max(Math.abs(B.d[i] - A.d[i]), Math.abs(B.d[i + 1] - A.d[i + 1]), Math.abs(B.d[i + 2] - A.d[i + 2])) > 3
          if (big) {
            changed++
            if (mask(x, y) < 0.05) changedOutside++
          }
        }
      }
      return { changed, outsideFractionOfChanged: changed ? +(changedOutside / changed).toFixed(4) : 0 }
    },
    [a, b, OVERLAY_ALPHA] as const,
  )

async function dragSlider(page: Page, label: string, to: number, frames: number) {
  return rangeOf(page, label).evaluate(
    async (el, o) => {
      const input = el as HTMLInputElement
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
      const from = Number(input.value)
      for (let k = 1; k <= o.frames; k++) {
        set.call(input, String(from + ((o.to - from) * k) / o.frames))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await frame()
      }
      input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    },
    { to, frames },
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

/** Hộp của canvas ảnh trên màn hình (đã phóng thu và dịch chuyển). */
const canvasBox = async (page: Page) => (await page.locator('canvas.editor-canvas').boundingBox())!

/** Vẽ một nét bằng chuột thật theo các điểm tỉ lệ (0..1) của hộp canvas. */
async function strokeOn(page: Page, pts: Array<[number, number]>, steps = 6) {
  const b = await canvasBox(page)
  const at = ([u, v]: [number, number]) => ({ x: b.x + u * b.width, y: b.y + v * b.height })
  const first = at(pts[0])
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (const p of pts.slice(1)) {
    const q = at(p)
    await page.mouse.move(q.x, q.y, { steps })
  }
  await page.mouse.up()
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

async function noHorizontalScroll(page: Page, where: string) {
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${where} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}



const commandBox = (page: Page) => page.getByLabel('Command', { exact: true })
const ask = async (page: Page, text: string) => {
  await openQuickCommand(page) // (GĐ1d11b) ô Command nằm trong Quick command của thẻ Adjust
  await commandBox(page).fill(text)
  await page.getByRole('button', { name: 'Interpret' }).click()
}
const layerBy = (r: Record<string, any>, type: string) => r.layers.find((l: any) => l.mask?.type === type)

test('Lệnh câu chữ thật (ảnh có người): "da đỏ quá" đề xuất rồi mới áp, chỉ đổi vùng Da, một bước Undo; nhiều thay đổi; ấm hơn toàn ảnh; câu lạ không đổi gì; khớp xem trước máy chủ; tải lại; xuất file', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước thay vì chờ hết thời gian của cả bài
  const requests: string[] = []
  await openEditor(page, 0)
  await settled(page)
  const toolbar = toolbarOf(page)
  const recipe0 = await savedRecipe(page)
  await snapshot(page, 'A')
  const hash0 = await canvasHash(page)
  page.on('request', (r) => requests.push(new URL(r.url()).pathname))

  // ---- AC-FR-021-01 và AC-FR-022-01: "da đỏ quá" chỉ đề xuất; Recipe và ảnh không đổi cho đến khi bấm Apply
  await expectNoSeriousA11y(page, 'Editor với ô lệnh câu chữ')
  await ask(page, 'da đỏ quá')
  await expect(page.getByRole('checkbox', { name: 'Skin: Red saturation' })).toBeChecked({ timeout: 60_000 })
  await expect(page.getByRole('checkbox', { name: 'Skin: Orange saturation' })).toBeChecked()
  const apply = page.getByRole('button', { name: 'Apply (2)' })
  await expect(apply).toBeEnabled({ timeout: 120_000 }) // chờ mặt nạ AI (tải lười)
  await page.waitForTimeout(2500) // quá thời gian tự lưu (1 giây): nếu có đổi thì đã lưu
  expect((await savedRecipe(page)).layers, 'Recipe không đổi trước Apply').toEqual(recipe0.layers)
  expect(await canvasHash(page), 'ảnh không đổi trước Apply').toBe(hash0)
  await expectNoSeriousA11y(page, 'Editor với bảng đề xuất của lệnh câu chữ')

  // ---- Apply: lớp Da có hai dải đỏ và cam giảm bão hòa; chỉ vùng Da đổi
  await apply.click()
  await settled(page)
  await snapshot(page, 'B')
  const skin = layerBy(await savedRecipe(page), 'skin')
  console.log(`d6c4 skin adjust hsl ${JSON.stringify({ red: skin.adjust.hsl.red, orange: skin.adjust.hsl.orange })}`)
  expect(skin.adjust.hsl.red.sat).toBe(-25)
  expect(skin.adjust.hsl.orange.sat).toBe(-25)
  await openTab(page, 'Regions') // (GĐ1d11b) bộ chọn phạm vi ở thẻ Regions
  await scopeRadio(page, /^Skin/).check()
  await expect(page.locator('.region-overlay[data-region="skin"]')).toBeVisible({ timeout: 120_000 })
  const local = await compareByMask(page, 'A', 'B')
  console.log(`d6c4 skin local ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  expect((local as { changed: number }).changed, 'có điểm ảnh đổi').toBeGreaterThan(100)
  expect((local as { outsideFractionOfChanged: number }).outsideFractionOfChanged, 'điểm ảnh đổi nằm ngoài vùng Da (AC-FR-020-01; ngưỡng 10% như d6c3a)').toBeLessThan(0.1)
  await scopeRadio(page, 'Whole photo').check()

  // ---- AC-FR-022-02: một bước Undo đưa Recipe và ảnh về trước lệnh
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect((await savedRecipe(page)).layers, 'Undo đưa Recipe về trước lệnh').toEqual(recipe0.layers)
  expect(await canvasHash(page), 'Undo đưa ảnh về trước lệnh').toBe(hash0)

  // ---- nhiều thay đổi trong một câu: một bước Undo
  const bg0 = layerBy(recipe0, 'background')
  const expBefore = bg0?.adjust?.exposure ?? 0
  await ask(page, 'nền sáng hơn và ít bão hòa hơn')
  await expect(page.getByRole('button', { name: 'Apply (2)' })).toBeEnabled({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Apply (2)' }).click()
  await settled(page)
  const bg = layerBy(await savedRecipe(page), 'background')
  console.log(`d6c4 background adjust ${JSON.stringify({ exposure: bg.adjust.exposure, saturation: bg.adjust.saturation })}`)
  expect(bg.adjust.exposure).toBeCloseTo(expBefore + 0.3, 2)
  expect(bg.adjust.saturation).toBe(-20)

  // ---- toàn ảnh: "ấm hơn" (Kelvin, chuyển sang Manual); câu bằng tiếng Anh cũng hiểu
  await ask(page, 'warmer')
  await expect(page.getByRole('checkbox', { name: /Temperature \(K\)/ })).toBeChecked()
  await page.getByRole('button', { name: 'Apply (1)' }).click()
  await settled(page)
  const wb = (await savedRecipe(page)).base.wb
  console.log(`d6c4 wb ${JSON.stringify({ mode: wb.mode, kelvin: wb.kelvin })}`)
  expect(wb.mode).toBe('manual')

  // ---- câu lạ: không đổi gì, hiện câu mẫu
  const recipeBefore = await savedRecipe(page)
  await ask(page, 'make it pop')
  await expect(page.getByText(/I did not understand that, so nothing was changed/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'skin looks too red' })).toBeVisible()
  await page.waitForTimeout(2500)
  expect((await savedRecipe(page)).layers).toEqual(recipeBefore.layers)

  // ---- khớp ảnh xem trước của máy chủ (Rust native) với ảnh WASM: gộp khối 4×4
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
    const bb = block(raw, cv.width, cv.height)
    const hist = new Uint32Array(256)
    let sum = 0
    let n = 0
    let mx = 0
    for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c] - bb[i + c])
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
  console.log(`d6c4 parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { mean: number }).mean, 'độ lệch trung bình 8-bit (gộp khối 4×4) sau các lệnh').toBeLessThanOrEqual(1)
  expect((parity as { p95: number }).p95, 'độ lệch p95 8-bit (gộp khối 4×4)').toBeLessThanOrEqual(3)
  await noHorizontalScroll(page, 'Editor với ô lệnh câu chữ')

  // ---- diễn giải và áp dụng không tạo yêu cầu nào ra ngoài máy chủ của ứng dụng; tải lại trang giữ nguyên Recipe và ảnh
  const external = requests.filter((p) => !p.startsWith('/v1/') && !p.startsWith('/assets/') && p !== '/' && !/\/images\//.test(p))
  console.log(`d6c4 requests during commands ${requests.length}, non-api ${external.length}`)
  expect(external, 'chỉ yêu cầu tới máy chủ của ứng dụng').toEqual([])
  const hashBeforeReload = await canvasHash(page)
  const recipeBeforeReload = await savedRecipe(page)
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  expect((await savedRecipe(page)).layers).toEqual(recipeBeforeReload.layers)
  expect(await canvasHash(page), 'tải lại trang: ảnh dựng lại giống hệt').toBe(hashBeforeReload)

  // ---- xuất JPEG nguyên độ phân giải
  await toolbar.getByRole('link', { name: 'Export' }).click()
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 400_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  const dl = await page.request.get(href as string)
  expect(dl.status()).toBe(200)
  expect(dl.headers()['content-type']).toBe('image/jpeg')
})
