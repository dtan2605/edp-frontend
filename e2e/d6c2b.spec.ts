import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d6c2b: Color grading (đĩa màu và thanh) và đường cong trên RAW thật, máy chủ thật, chuột thật
// (spec docs/superpowers/specs/2026-11-20-edp-gd1d6c2b-grading-curve-design.md). RAW thứ nhất.

const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const rangeOf = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))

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
  await openTab(page, 'Adjust') // (GĐ1d11b) Color grading và Đường cong nằm ở thẻ Adjust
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

const snapshot = (page: Page, name: string) =>
  page.evaluate((n) => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const d = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const w = window as unknown as { __snaps?: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
    w.__snaps = w.__snaps ?? {}
    w.__snaps[n] = { w: cv.width, h: cv.height, d: new Uint8ClampedArray(d) }
  }, name)

/** Thống kê của ảnh chụp: độ sáng trung bình (0..255) và (xanh dương − đỏ) trung bình ở 25% điểm ảnh tối nhất của ảnh `ref`. */
const stats = (page: Page, name: string, ref: string) =>
  page.evaluate(
    ([n, r]) => {
      const w = window as unknown as { __snaps: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
      const S = w.__snaps[n as string]
      const R = w.__snaps[r as string]
      const px = S.w * S.h
      const lumaOf = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      let sum = 0
      const lumas: number[] = []
      for (let i = 0; i < px; i++) {
        sum += lumaOf(S.d, i * 4)
        lumas.push(lumaOf(R.d, i * 4))
      }
      const cut = [...lumas].sort((a, b) => a - b)[Math.floor(px * 0.25)]
      let cnt = 0
      let br = 0
      for (let i = 0; i < px; i++) {
        if (lumas[i] <= cut) {
          cnt++
          br += S.d[i * 4 + 2] - S.d[i * 4]
        }
      }
      return { luma: +(sum / px).toFixed(3), darkBlueMinusRed: +(br / cnt).toFixed(3) }
    },
    [name, ref] as const,
  )

/** Đo vẽ khi thao tác `run`: số lần vẽ canvas và độ lệch kích thước ảnh. */
async function measure(page: Page, run: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __m?: { stamps: number[]; orig: typeof CanvasRenderingContext2D.prototype.putImageData; sizes: number[][] } }
    const proto = CanvasRenderingContext2D.prototype
    const m = { stamps: [] as number[], orig: proto.putImageData, sizes: [] as number[][] }
    proto.putImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof m.orig>) {
      m.stamps.push(performance.now())
      const b = (document.querySelector('canvas.editor-canvas') as HTMLElement).getBoundingClientRect()
      m.sizes.push([b.width, b.height])
      return m.orig.apply(this, a)
    }
    w.__m = m
  })
  await run()
  return page.evaluate(() => {
    const w = window as unknown as { __m: { stamps: number[]; orig: typeof CanvasRenderingContext2D.prototype.putImageData; sizes: number[][] } }
    CanvasRenderingContext2D.prototype.putImageData = w.__m.orig
    const ws = w.__m.sizes.map((s) => s[0])
    const hs = w.__m.sizes.map((s) => s[1])
    return { draws: w.__m.stamps.length, sizeSpreadPx: +Math.max(Math.max(...ws) - Math.min(...ws), Math.max(...hs) - Math.min(...hs)).toFixed(2) }
  })
}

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

async function noHorizontalScroll(page: Page, where: string) {
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${where} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

test('Color grading và đường cong thật (ảnh có người): đĩa màu và thanh, đường cong thêm, kéo, Reset, Undo, khớp xem trước máy chủ, tải lại, xuất file', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000) // thao tác treo thì báo lỗi ở đúng bước thay vì chờ hết thời gian của cả bài
  await openEditor(page, 0)
  await settled(page)
  const toolbar = toolbarOf(page)
  const recipe0 = await savedRecipe(page)
  await snapshot(page, 'base')
  const base = await stats(page, 'base', 'base')
  const hash0 = await canvasHash(page)

  // ---- Color grading: mở nhóm; kéo đĩa Shadows bằng chuột thật tới hue 270 (xanh dương), saturation 60
  await page.locator('details[data-group="grade"] > summary').click()
  const disc = page.locator('[data-wheel="shadows"] .grade-disc')
  await disc.scrollIntoViewIfNeeded()
  await expect(disc).toBeVisible()
  await expectNoSeriousA11y(page, 'Editor với nhóm Color grading mở')
  const b = (await disc.boundingBox())!
  const [cx, cy, rad] = [b.x + b.width / 2, b.y + b.height / 2, b.width / 2]
  const dragDisc = async () => {
    await page.mouse.move(cx + 0.3 * rad, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 0.2 * rad, cy + 0.4 * rad, { steps: 6 })
    await page.mouse.move(cx, cy + 0.6 * rad, { steps: 6 })
    await page.mouse.up()
  }
  const drag = await measure(page, dragDisc)
  console.log(`d6c2b disc drag ${JSON.stringify(drag)}`)
  expect(drag.sizeSpreadPx, 'ảnh không đổi kích thước khi kéo đĩa (px)').toBeLessThan(1)
  expect(drag.draws, 'ảnh được vẽ lại trong khi kéo đĩa').toBeGreaterThan(1)
  await settled(page)
  const g1 = (await savedRecipe(page)).color.grade.shadows
  console.log(`d6c2b grade ${JSON.stringify(g1)}`)
  expect(Math.abs(g1.hue - 270), 'hue của đĩa ở hướng nam').toBeLessThanOrEqual(3)
  expect(Math.abs(g1.sat - 60), 'saturation tại 60% bán kính').toBeLessThanOrEqual(3)
  await expect(rangeOf(page, 'Shadows: hue')).toHaveValue(String(g1.hue))
  await snapshot(page, 'grade')
  const graded = await stats(page, 'grade', 'base')
  console.log(`d6c2b base ${JSON.stringify(base)} graded ${JSON.stringify(graded)}`)
  expect(graded.darkBlueMinusRed, 'vùng tối ngả xanh dương sau khi chọn hue 270 ở Shadows').toBeGreaterThan(base.darkBlueMinusRed + 2)
  // thanh Luminance và Blending cũng đổi Recipe
  await dragSlider(page, 'Shadows: luminance', 20, 10)
  await dragSlider(page, 'Blending', 70, 10)
  await settled(page)
  const g2 = (await savedRecipe(page)).color.grade
  expect(g2.shadows.lum).toBe(20)
  expect(g2.blending).toBe(70)

  // ---- đường cong: nhấn thêm điểm ở (0,5; 0,8) làm sáng ảnh; kéo xuống (0,5; 0,3) làm tối; Reset curve về ảnh cũ
  // GĐ1d16: nhóm Tone đóng sẵn; mở trước khi vẽ đường cong
  const toneGroup = page.locator('details[data-group="tone"]')
  if (!(await toneGroup.evaluate((e) => (e as HTMLDetailsElement).open))) await toneGroup.locator('> summary').click()
  const plot = page.locator('.curve-plot')
  await plot.scrollIntoViewIfNeeded()
  const pb = (await plot.boundingBox())!
  const at = (x: number, y: number) => ({ x: pb.x + x * pb.width, y: pb.y + (1 - y) * pb.height })
  await snapshot(page, 'noCurve')
  const p1 = at(0.5, 0.8)
  await page.mouse.click(p1.x, p1.y)
  await settled(page)
  const pts1 = (await savedRecipe(page)).tone.curve.points as number[][]
  expect(pts1).toHaveLength(3)
  expect(Math.abs(pts1[1][0] - 0.5)).toBeLessThan(0.03)
  expect(Math.abs(pts1[1][1] - 0.8)).toBeLessThan(0.03)
  await snapshot(page, 'curveUp')
  const up = await stats(page, 'curveUp', 'base')
  const noCurve = await stats(page, 'noCurve', 'base')
  console.log(`d6c2b curve noCurve ${JSON.stringify(noCurve)} up ${JSON.stringify(up)}`)
  expect(up.luma, 'điểm (0,5; 0,8) làm sáng ảnh').toBeGreaterThan(noCurve.luma + 3)
  const curveDrag = await measure(page, async () => {
    const from = at(pts1[1][0], pts1[1][1])
    const to = at(0.5, 0.3)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 12 })
    await page.mouse.up()
  })
  console.log(`d6c2b curve drag ${JSON.stringify(curveDrag)}`)
  expect(curveDrag.sizeSpreadPx).toBeLessThan(1)
  await settled(page)
  const pts2 = (await savedRecipe(page)).tone.curve.points as number[][]
  expect(pts2).toHaveLength(3)
  expect(Math.abs(pts2[1][1] - 0.3)).toBeLessThan(0.03)
  await snapshot(page, 'curveDown')
  const down = await stats(page, 'curveDown', 'base')
  expect(down.luma, 'kéo điểm xuống làm tối hơn lúc chưa có đường cong').toBeLessThan(noCurve.luma - 3)

  // ---- khớp ảnh xem trước của máy chủ (Rust native) khi có cả grading và đường cong: gộp khối 4×4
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
  console.log(`d6c2b parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { mean: number }).mean, 'độ lệch trung bình 8-bit (gộp khối 4×4) với grading và đường cong').toBeLessThanOrEqual(1)
  expect((parity as { p95: number }).p95, 'độ lệch p95 8-bit (gộp khối 4×4)').toBeLessThanOrEqual(3)
  await noHorizontalScroll(page, 'Editor với Color grading và đường cong')

  // ---- Reset curve đưa Recipe và ảnh về như trước khi có đường cong (chủ đề neutral-muse không có đường cong); Reset color grading đặt mọi giá trị về mặc định
  await page.getByRole('button', { name: 'Reset curve' }).click()
  await settled(page)
  const afterCurve = await savedRecipe(page)
  expect(afterCurve.tone.curve).toBeUndefined()
  expect(afterCurve.tone).toEqual(recipe0.tone ?? {})
  await snapshot(page, 'resetCurve')
  const resetCurve = await stats(page, 'resetCurve', 'base')
  expect(Math.abs(resetCurve.luma - noCurve.luma), 'sau Reset curve ảnh về như trước khi có đường cong').toBeLessThan(0.5)
  await page.getByRole('button', { name: 'Reset color grading' }).click()
  await settled(page)
  const afterGrade = (await savedRecipe(page)).color.grade
  expect(afterGrade.shadows).toMatchObject({ hue: 0, sat: 0, lum: 0 })
  expect(afterGrade.highlights).toMatchObject({ hue: 0, sat: 0, lum: 0 })
  expect(afterGrade.blending).toBe(50)
  expect(afterGrade.balance).toBe(0)
  // Undo hai lần: đường cong và grading trở lại (mỗi Reset một bước)
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  const undone = await savedRecipe(page)
  expect(undone.tone.curve.points).toHaveLength(3)
  expect(undone.color.grade.shadows.hue).toBe(g2.shadows.hue)

  // ---- tải lại trang: ảnh dựng lại giống hệt
  const hashBeforeReload = await canvasHash(page)
  const recipeBeforeReload = await savedRecipe(page)
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  expect(await savedRecipe(page)).toEqual(recipeBeforeReload)
  expect(await canvasHash(page), 'tải lại trang: ảnh dựng lại giống hệt').toBe(hashBeforeReload)
  expect(hash0, 'ảnh có grading và đường cong khác ảnh đầu').not.toBe(hashBeforeReload)

  // ---- xuất JPEG nguyên độ phân giải có grading và đường cong
  await toolbar.getByRole('link', { name: 'Export' }).click()
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 400_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  const dl = await page.request.get(href as string)
  expect(dl.status()).toBe(200)
  expect(dl.headers()['content-type']).toBe('image/jpeg')
})
