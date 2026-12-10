import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, expectNoSeriousA11y, rawFiles, readyUser, test } from './helpers'

// GĐ1d6c3b2: cọ thông minh (cắt nét theo biên vật thể) và kéo chuột phải để dịch ảnh, trên RAW thật, máy chủ thật, chuột thật
// (spec docs/superpowers/specs/2026-11-19-edp-gd1d6c3b2-smart-brush-design.md). RAW thứ nhất (có người).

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
  await openTab(page, 'Regions') // (GĐ1d11b) bộ chọn phạm vi, cọ và thanh vùng nằm ở thẻ Regions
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

/** Gắn bộ đo: ghi thời điểm thả chuột (pointerup) và các lần vẽ canvas (putImageData). */
const installLatencyProbe = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __lat: { ups: number[]; draws: number[] } }
    w.__lat = { ups: [], draws: [] }
    window.addEventListener('pointerup', () => w.__lat.ups.push(performance.now()), true)
    const proto = CanvasRenderingContext2D.prototype
    const orig = proto.putImageData
    proto.putImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof orig>) {
      w.__lat.draws.push(performance.now())
      return orig.apply(this, a)
    }
  })

/** Độ trễ (ms) từ lần thả chuột cuối đến lần vẽ canvas đầu tiên sau đó; xóa các mốc cũ. */
const takeLatency = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __lat: { ups: number[]; draws: number[] } }
    const up = w.__lat.ups[w.__lat.ups.length - 1]
    const next = w.__lat.draws.find((d) => d >= up)
    w.__lat = { ups: [], draws: [] }
    return next === undefined ? null : +(next - up).toFixed(1)
  })

/** Tạo vùng mới số `n`, đặt Smart (bật hay tắt) và độ nhạy, vẽ `PATH`, tắt Paint để thấy lớp phủ; trả độ phủ của lớp phủ và nét đã lưu. */
async function drawArea(page: Page, n: number, smart: boolean, sensitivity?: number) {
  await page.getByRole('button', { name: 'New area' }).click()
  await expect(scopeRadio(page, `Area ${n}`)).toBeChecked()
  const btn = page.getByRole('button', { name: 'Smart' })
  if (((await btn.getAttribute('aria-pressed')) === 'true') !== smart) await btn.click()
  if (smart && sensitivity !== undefined) await dragSlider(page, 'Sensitivity', sensitivity, 3)
  await strokeOn(page, PATH, 12)
  const latencyMs = await page.waitForFunction(() => (window as unknown as { __lat: { draws: number[]; ups: number[] } }).__lat.draws.some((d) => d >= (window as unknown as { __lat: { ups: number[] } }).__lat.ups[(window as unknown as { __lat: { ups: number[] } }).__lat.ups.length - 1])).then(() => takeLatency(page))
  await settled(page)
  await page.getByRole('button', { name: 'Paint' }).click()
  await expect(page.locator('[data-brush-layer]')).toHaveCount(0)
  const stats = (await overlayStats(page))!
  const stroke = layerOf(await savedRecipe(page), `area-${n}`).mask.strokes[0]
  return { stats, stroke, latencyMs }
}

test('Cọ thông minh thật (ảnh có người): độ phủ không tăng khi bật Smart và giảm dần theo độ nhạy, nét lưu snap, Undo và Redo giữ snap, khớp xem trước máy chủ, kéo chuột phải dịch ảnh, xuất file', async ({ page }) => {
  test.setTimeout(2_400_000)
  await openEditor(page, 0)
  await settled(page)

  // ---- giao diện: Smart bật mặc định, thanh Sensitivity hiện
  await page.getByRole('button', { name: 'New area' }).click()
  await expect(scopeRadio(page, 'Area 1')).toBeChecked()
  await expect(page.getByRole('button', { name: 'Smart' })).toHaveAttribute('aria-pressed', 'true')
  await expect(rangeOf(page, 'Sensitivity')).toBeVisible()
  await expectNoSeriousA11y(page, 'Editor với cọ thông minh (Smart, Sensitivity)')
  // Area 1 đã tạo ở trên là vùng thử đầu: tắt Smart (cọ thường) và vẽ
  await page.getByRole('button', { name: 'Smart' }).click()
  await expect(rangeOf(page, 'Sensitivity')).toHaveCount(0)
  await installLatencyProbe(page)
  await strokeOn(page, PATH, 12)
  const plainLatency = await page.waitForFunction(() => (window as unknown as { __lat: { draws: number[]; ups: number[] } }).__lat.draws.some((d) => d >= (window as unknown as { __lat: { ups: number[] } }).__lat.ups[(window as unknown as { __lat: { ups: number[] } }).__lat.ups.length - 1])).then(() => takeLatency(page))
  await settled(page)
  await page.getByRole('button', { name: 'Paint' }).click()
  const plain = { stats: (await overlayStats(page))!, stroke: layerOf(await savedRecipe(page), 'area-1').mask.strokes[0] }
  expect(plain.stroke).not.toHaveProperty('snap')

  // ---- cùng đường đi, Smart bật ở ba độ nhạy 1, 50, 100
  const s1 = await drawArea(page, 2, true, 1)
  const s50 = await drawArea(page, 3, true, 50)
  const s100 = await drawArea(page, 4, true, 100)
  expect([s1.stroke.snap, s50.stroke.snap, s100.stroke.snap]).toEqual([1, 50, 100])
  console.log(`d6c3b2 latency after release (ms) plain ${plainLatency} snap1 ${s1.latencyMs} snap50 ${s50.latencyMs} snap100 ${s100.latencyMs}`)
  const sums = [plain, s1, s50, s100].map((x) => x.stats.sum)
  console.log(`d6c3b2 coverage plain/snap1/snap50/snap100 ${JSON.stringify(sums)} ratios ${JSON.stringify(sums.map((v) => +(v / sums[0]).toFixed(4)))}`)
  const tol = 0.002 * sums[0]
  expect(sums[1], 'snap 1 không phủ hơn cọ thường').toBeLessThanOrEqual(sums[0] + tol)
  expect(sums[2], 'snap 50 không phủ hơn snap 1').toBeLessThanOrEqual(sums[1] + tol)
  expect(sums[3], 'snap 100 không phủ hơn snap 50').toBeLessThanOrEqual(sums[2] + tol)
  expect(sums[3], 'cọ thông minh có tác dụng: snap 100 phủ ít hơn cọ thường').toBeLessThan(sums[0])

  // ---- Undo và Redo giữ snap
  const toolbar = toolbarOf(page)
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(layerOf(await savedRecipe(page), 'area-4')?.mask.strokes ?? []).toHaveLength(0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect(layerOf(await savedRecipe(page), 'area-4').mask.strokes[0].snap).toBe(100)

  // ---- Exposure +1,5 ở vùng thông minh (Area 3): chỉ đổi trong vùng, và Editor (WASM) khớp xem trước máy chủ (Rust native) cùng mặt nạ cắt theo biên
  await scopeRadio(page, 'Area 3').check()
  await expect(page.locator('.region-overlay[data-region="area"]')).toBeVisible()
  await settled(page)
  await snapshot(page, 'A')
  await dragSlider(page, 'Exposure', 1.5, 30)
  await settled(page)
  await snapshot(page, 'B')
  const local = await compareByMask(page, 'A', 'B')
  console.log(`d6c3b2 local ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const l = local as { changed: number; outsideFractionOfChanged: number }
  expect(l.changed, 'có điểm ảnh đổi').toBeGreaterThan(100)
  expect(l.outsideFractionOfChanged, 'tỷ lệ điểm ảnh đổi nằm ngoài vùng (ngưỡng 10% như d6c3a)').toBeLessThan(0.1)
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
  console.log(`d6c3b2 parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { mean: number }).mean, 'độ lệch trung bình 8-bit (gộp khối 4×4) với nét thông minh').toBeLessThanOrEqual(1)
  expect((parity as { p95: number }).p95, 'độ lệch p95 8-bit (gộp khối 4×4) với nét thông minh').toBeLessThanOrEqual(3)

  // ---- kéo chuột phải dịch ảnh: khi đã phóng (Paint tắt) và khi đang vẽ; không vẽ thêm nét; menu của trình duyệt bị chặn
  await page.getByRole('button', { name: '100%' }).click()
  await page.evaluate(() => {
    const w = window as unknown as { __ctx: boolean[] }
    w.__ctx = []
    window.addEventListener('contextmenu', (e) => w.__ctx.push(e.defaultPrevented))
  })
  const stage = (await page.locator('.editor-stage').boundingBox())!
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2]
  const rightDrag = async (dx: number, dy: number) => {
    await page.mouse.move(cx, cy)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(cx + dx, cy + dy, { steps: 8 })
    await page.mouse.up({ button: 'right' })
  }
  const b0 = await canvasBox(page)
  await rightDrag(-120, -80)
  const b1 = await canvasBox(page)
  console.log(`d6c3b2 pan (Paint tắt) ${JSON.stringify({ dx: +(b1.x - b0.x).toFixed(1), dy: +(b1.y - b0.y).toFixed(1) })}`)
  expect(Math.abs(b1.x - b0.x + 120), 'dịch ngang 120 px khi kéo chuột phải').toBeLessThan(3)
  expect(Math.abs(b1.y - b0.y + 80), 'dịch dọc 80 px khi kéo chuột phải').toBeLessThan(3)
  // đang vẽ: chọn Area 1, bật Paint; kéo chuột phải dịch ảnh và không thêm nét
  await scopeRadio(page, 'Area 1').check()
  await page.getByRole('button', { name: 'Paint' }).click()
  await expect(page.locator('[data-brush-layer]')).toBeVisible()
  const strokesBefore = layerOf(await savedRecipe(page), 'area-1').mask.strokes.length
  const b2 = await canvasBox(page)
  await rightDrag(90, 60)
  const b3 = await canvasBox(page)
  expect(Math.abs(b3.x - b2.x - 90), 'đang vẽ: dịch ngang 90 px').toBeLessThan(3)
  expect(Math.abs(b3.y - b2.y - 60), 'đang vẽ: dịch dọc 60 px').toBeLessThan(3)
  await page.waitForTimeout(1500)
  expect(layerOf(await savedRecipe(page), 'area-1').mask.strokes.length, 'kéo chuột phải không vẽ thêm nét').toBe(strokesBefore)
  const ctx = await page.evaluate(() => (window as unknown as { __ctx: boolean[] }).__ctx)
  console.log(`d6c3b2 contextmenu ${JSON.stringify(ctx)}`)
  expect(ctx.length, 'có sự kiện contextmenu').toBeGreaterThan(0)
  expect(ctx.every(Boolean), 'menu của trình duyệt bị chặn khi đã phóng').toBe(true)
  await page.getByRole('button', { name: 'Paint' }).click()
  await page.getByRole('button', { name: 'Fit' }).click()
  await scopeRadio(page, 'Whole photo').check()
  await settled(page)

  // ---- tải lại trang: ảnh dựng lại giống hệt (mặt nạ cắt theo biên dựng lại từ nét)
  const recipeBefore = await savedRecipe(page)
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  expect((await savedRecipe(page)).layers).toEqual(recipeBefore.layers)

  // ---- xuất JPEG nguyên độ phân giải có nét thông minh (edp-auto render dựng ảnh dẫn đường từ ảnh nguyên độ phân giải)
  await toolbar.getByRole('link', { name: 'Export' }).click()
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 400_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  const dl = await page.request.get(href as string)
  expect(dl.status()).toBe(200)
  expect(dl.headers()['content-type']).toBe('image/jpeg')
})
