import type { Page } from '@playwright/test'
import { expect, openAllPhotos, openTab, expectNoSeriousA11y, rawFiles, readyUser, test } from './helpers'

// GĐ1d6c2a: nhóm HSL và Chi tiết của Editor (spec docs/superpowers/specs/2026-11-17-edp-gd1d6c2a-detail-hsl-design.md), trên RAW thật, máy chủ thật.

/** Băm FNV-1a toàn bộ điểm ảnh của canvas Editor (so hai khung vẽ có khác nhau không). */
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

const rangeOf = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
const numberOf = (page: Page, label: string) => page.getByRole('textbox', { name: new RegExp(`^${label} `) })

/** Đặt giá trị thanh kéo bằng chuỗi sự kiện `input` (như kéo chuột), một thay đổi mỗi khung hình; trả số đo vẽ và độ lệch kích thước ảnh. Không thả (không `pointerup`) trừ khi `release`. */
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

async function openEditor(page: Page) {
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(rawFiles().slice(0, 1))
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await openTab(page, 'Adjust') // (GĐ1d11b) các thanh HSL, Chi tiết, Color grading và Đường cong nằm ở thẻ Adjust
}

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>

test('HSL và Chi tiết thật: nhóm thu gọn nhớ lại, chọn dải, kéo, lưu đúng trường, khớp ảnh máy chủ, kéo mượt và ảnh không đổi cỡ', async ({ page }) => {
  test.setTimeout(1_500_000)
  await openEditor(page)
  const toolbar = page.getByRole('toolbar', { name: 'Editor tools' })
  const groupOpen = (g: string) => page.locator(`details[data-group="${g}"]`).evaluate((e) => (e as HTMLDetailsElement).open)

  // nhóm (GĐ1d16): chỉ Basic mở sẵn; Tone, Color, HSL, Detail đóng sẵn; có chấm ở nhóm đã có giá trị (chủ đề đã đặt Tone, Color)
  expect([await groupOpen('basic'), await groupOpen('tone'), await groupOpen('color'), await groupOpen('hsl'), await groupOpen('detail')]).toEqual([true, false, false, false, false])

  // mở bằng bàn phím (Enter trên tiêu đề) và bằng chuột; nhớ lại sau khi tải lại trang
  const hslSummary = page.locator('details[data-group="hsl"] > summary')
  await hslSummary.focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => groupOpen('hsl')).toBe(true)
  await page.locator('details[data-group="detail"] > summary').click()
  await expect.poll(() => groupOpen('detail')).toBe(true)

  // HSL: 8 ô, mũi tên chuyển dải, tên dải bằng chữ
  const bands = page.getByRole('radiogroup', { name: 'Color range' })
  await expect(bands.getByRole('radio')).toHaveCount(8)
  await bands.getByRole('radio', { name: 'Red' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(bands.getByRole('radio', { name: 'Orange' })).toBeChecked()
  await expect(page.locator('.hsl-band-name')).toHaveText('Orange')

  await expectNoSeriousA11y(page, 'Editor với HSL và Chi tiết mở')
  await noHorizontalScroll(page, 'Editor với HSL và Chi tiết mở')

  // kéo Orange saturation: ảnh đổi, ổn định kích thước; thả rồi tự lưu đúng trường
  const before = await canvasHash(page)
  const dragHsl = await dragSlider(page, 'Orange saturation', 60, { frames: 40, release: true })
  console.log(`d6c2a drag hsl ${JSON.stringify(dragHsl)}`)
  expect(dragHsl.sizeSpreadPx, 'ảnh không được đổi kích thước khi kéo HSL (px)').toBeLessThan(1)
  expect(dragHsl.draws, 'số lần vẽ bản tạm khi kéo HSL').toBeGreaterThanOrEqual(5)
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 30_000 })
  await expect.poll(() => canvasHash(page), { timeout: 15_000, message: 'ảnh phải đổi khi tăng Orange saturation' }).not.toBe(before)
  await expect(toolbar).toContainText(/Saved · revision \d+/, { timeout: 30_000 })
  expect((await savedRecipe(page)).color.hsl.orange.sat).toBe(60)
  await expect(page.locator('.hsl-chip', { hasText: 'Orange' }).locator('.hsl-dot')).toHaveCount(1)
  await expect(page.locator('details[data-group="hsl"] > summary')).toContainText('has changes')

  // Before đang bật rồi chỉnh thanh: phải trở về ảnh đã chỉnh (lỗi chủ dự án báo 2026-11-19: ảnh Trước phủ lên nên kéo thanh trông như không có tác dụng)
  await page.getByRole('button', { name: 'Before' }).click()
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.before-badge')).toBeVisible()
  const withBefore = await canvasHash(page)
  await dragSlider(page, 'Whites', 55, { frames: 15, release: true })
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.before-badge')).toHaveCount(0)
  await expect(page.locator('.editor-before')).toHaveClass(/is-hidden/)
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 30_000 })
  await expect.poll(() => canvasHash(page), { timeout: 15_000, message: 'chỉnh Whites khi Before bật phải đổi ảnh đã chỉnh' }).not.toBe(withBefore)

  // Chi tiết: quy tắc kéo: khung tạm giữ đúng phần đang kéo (hai giá trị khác nhau cho hai khung khác nhau); không thả
  await dragSlider(page, 'Clarity', -100, { frames: 20, release: false })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'half')
  await page.waitForTimeout(400)
  const clarityLow = await canvasHash(page)
  const dragClarity = await dragSlider(page, 'Clarity', 100, { frames: 40, release: false })
  await page.waitForTimeout(400)
  const clarityHigh = await canvasHash(page)
  console.log(`d6c2a drag clarity ${JSON.stringify(dragClarity)}`)
  expect(clarityHigh, 'kéo Clarity: khung tạm phải có clarity (nếu bỏ hết detail hai khung giống nhau)').not.toBe(clarityLow)
  expect(dragClarity.sizeSpreadPx, 'ảnh không được đổi kích thước khi kéo Clarity (px)').toBeLessThan(1)
  await rangeOf(page, 'Clarity').dispatchEvent('pointerup')
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 30_000 })

  await dragSlider(page, 'Luminance', 100, { frames: 20, release: false })
  await page.waitForTimeout(600)
  const noiseHigh = await canvasHash(page)
  const dragNoise = await dragSlider(page, 'Luminance', 20, { frames: 120, release: false })
  await page.waitForTimeout(600)
  const noiseLow = await canvasHash(page)
  console.log(`d6c2a drag denoise ${JSON.stringify(dragNoise)}`)
  expect(noiseHigh, 'kéo khử nhiễu: khung tạm phải có khử nhiễu (nếu bỏ hết detail hai khung giống nhau)').not.toBe(noiseLow)
  expect(dragNoise.sizeSpreadPx, 'ảnh không được đổi kích thước khi kéo khử nhiễu (px)').toBeLessThan(1)
  expect(dragNoise.draws, 'số lần vẽ bản tạm khi kéo khử nhiễu').toBeGreaterThanOrEqual(3)
  await rangeOf(page, 'Luminance').dispatchEvent('pointerup')
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 30_000 })

  // đặt giá trị cuối bằng ô số rồi lưu: clarity 40, khử nhiễu 30, bán kính 1,5
  for (const [label, value] of [['Clarity', '40'], ['Luminance', '30'], ['Radius', '1.5']] as const) {
    const box = numberOf(page, label)
    await box.fill(value)
    await box.press('Enter')
  }
  await expect(toolbar).toContainText(/Saved · revision \d+/, { timeout: 30_000 })
  const saved = await savedRecipe(page)
  expect(saved.detail.clarity).toBe(40)
  expect(saved.detail.denoise.luma).toBe(30)
  expect(saved.detail.sharpen.radius).toBe(1.5)
  expect(saved.color.hsl.orange.sat).toBe(60)
  await expect(page.locator('details[data-group="detail"] > summary')).toContainText('has changes')

  // độ khớp với ảnh `preview` của máy chủ (CPU, đầy đủ Recipe vừa lưu, có HSL và Chi tiết): cùng Recipe, gộp khối 4×4
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 30_000 })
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
    const stats = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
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
    }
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
    return { pixel: stats(server, raw), blocks4: stats(block(server, bmp.width, bmp.height), block(raw, cv.width, cv.height)) }
  })
  console.log(`d6c2a parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { blocks4: { mean: number } }).blocks4.mean, 'độ lệch trung bình 8-bit sau khi gộp khối 4×4 (có HSL và Chi tiết)').toBeLessThan(4)
  expect((parity as { blocks4: { max: number } }).blocks4.max, 'độ lệch tối đa 8-bit sau khi gộp khối 4×4 (có HSL và Chi tiết)').toBeLessThan(40)

  // nhớ trạng thái nhóm sau khi tải lại trang
  await page.reload()
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible({ timeout: 120_000 })
  expect(await groupOpen('hsl')).toBe(true)
  expect(await groupOpen('detail')).toBe(true)
})
