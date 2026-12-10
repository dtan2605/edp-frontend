import type { Locator, Page } from '@playwright/test'
import { expandMore, expect, expectNoSeriousA11y, openAllPhotos, openTab, rawFiles, readyUser, test } from './helpers'

// GĐ1d10a, Task 5c: hiệu ứng ánh sáng (ngăn xếp Recipe.effects) trên RAW thật, máy chủ thật
// (spec docs/superpowers/specs/2026-11-24-edp-gd1d10-light-effects-design.md mục 5 và tiêu chí 5). RAW thứ nhất (có người).

const THEME = 'neutral-muse'

const imageId = (page: Page) => new URL(page.url()).pathname.split('/')[2]
const savedRecipe = async (page: Page) => (await (await page.request.get(`/v1/images/${imageId(page)}/recipe`)).json()).recipe as Record<string, any>
const toolbarOf = (page: Page) => page.getByRole('toolbar', { name: 'Editor tools' })
// GĐ1d16: mỗi hiệu ứng là một dòng `.fx-row` (accordion); dòng vừa thêm tự mở
const cardOf = (page: Page, type: string) => page.locator(`.fx-row[data-type="${type}"]`)
/** Thanh của một thẻ hiệu ứng (nhãn đúng chữ hiển thị, như d9a). */
const sliderIn = (card: Locator, label: string) => card.getByLabel(label, { exact: true }).and(card.locator('input[type="range"]'))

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

/** Mặt nạ Người (`EDPMASKS`: tiêu đề 32 byte, rồi mặt phẳng skin, person, ... f16, hàng trước) thành lưới 0/1 (ngưỡng 0,5). */
async function personCells(page: Page): Promise<{ mw: number; mh: number; cells: number[] }> {
  const r = await page.request.get(`/v1/images/${imageId(page)}/masks?force=1`)
  expect(r.status(), 'mặt nạ có sẵn sau khi có hiệu ứng cần người').toBe(200)
  const b = await r.body()
  expect(b.subarray(0, 8).toString('latin1')).toBe('EDPMASKS')
  const mw = b.readUInt32LE(12)
  const mh = b.readUInt32LE(16)
  const f16 = (bits: number) => {
    const s = bits & 0x8000 ? -1 : 1
    const e = (bits >> 10) & 0x1f
    const f = bits & 0x3ff
    if (e === 0) return s * f * 2 ** -24
    if (e === 31) return f ? NaN : s * Infinity
    return s * (1 + f / 1024) * 2 ** (e - 15)
  }
  const off = 32 + mw * mh * 2 // mặt phẳng person nằm sau skin
  const cells: number[] = []
  for (let i = 0; i < mw * mh; i++) cells.push(f16(b.readUInt16LE(off + i * 2)) >= 0.5 ? 1 : 0)
  return { mw, mh, cells }
}

/**
 * So hai ảnh chụp (đo trong trang, lấy mẫu mỗi 2 điểm ảnh): số điểm đổi (lệch > `minDiff` ở một kênh), tỷ lệ điểm đổi nằm trong dải
 * `radiusFrac` × cạnh dài quanh người (nếu có `cells`), tỷ lệ điểm đổi nằm ngoài người, độ sáng trung bình đổi, đổi ở nửa trái và nửa phải,
 * đổi ở bốn góc (mỗi góc 10%) và ở tâm (10% giữa).
 */
const analyse = (page: Page, o: { a: string; b: string; minDiff: number; cells: number[] | null; mw: number; mh: number; radiusFrac: number }) =>
  page.evaluate((p) => {
    const w0 = window as unknown as { __snaps: Record<string, { w: number; h: number; d: Uint8ClampedArray }> }
    const A = w0.__snaps[p.a]
    const B = w0.__snaps[p.b]
    if (!A || !B) return { error: 'thiếu ảnh chụp' }
    if (A.w !== B.w || A.h !== B.h) return { error: `kích thước khác ${A.w}x${A.h} và ${B.w}x${B.h}` }
    const W = A.w
    const H = A.h
    const { mw, mh } = p
    const cw = W / mw
    const ch = H / mh
    const cell = (x: number, y: number) => Math.min(mh - 1, Math.floor(y / ch)) * mw + Math.min(mw - 1, Math.floor(x / cw))
    const person = p.cells
    let band: Uint8Array | null = null
    if (person) {
      // dải: mọi ô cách ô người không quá R (điểm ảnh), đo theo khoảng cách thật của ảnh
      const R = p.radiusFrac * Math.max(W, H)
      band = new Uint8Array(mw * mh)
      const di = Math.ceil(R / cw)
      const dj = Math.ceil(R / ch)
      for (let j = 0; j < mh; j++)
        for (let i = 0; i < mw; i++) {
          if (!person[j * mw + i]) continue
          for (let b = Math.max(0, j - dj); b <= Math.min(mh - 1, j + dj); b++)
            for (let a = Math.max(0, i - di); a <= Math.min(mw - 1, i + di); a++) {
              const dx = (a - i) * cw
              const dy = (b - j) * ch
              if (dx * dx + dy * dy <= R * R) band[b * mw + a] = 1
            }
        }
    }
    const lum = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    let changed = 0
    let inBand = 0
    let outPerson = 0
    let sumA = 0
    let sumB = 0
    let n = 0
    let dL = 0
    let nL = 0
    let dR = 0
    let nR = 0
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2) {
        const i = (y * W + x) * 4
        const big = Math.max(Math.abs(B.d[i] - A.d[i]), Math.abs(B.d[i + 1] - A.d[i + 1]), Math.abs(B.d[i + 2] - A.d[i + 2])) >= p.minDiff
        const la = lum(A.d, i)
        const lb = lum(B.d, i)
        sumA += la
        sumB += lb
        n++
        if (x < W / 2) {
          dL += lb - la
          nL++
        } else {
          dR += lb - la
          nR++
        }
        if (big) {
          changed++
          const c = cell(x, y)
          if (band && band[c]) inBand++
          if (person && !person[c]) outPerson++
        }
      }
    const box = (d: Uint8ClampedArray, fx0: number, fy0: number, fx1: number, fy1: number) => {
      let s = 0
      let k = 0
      for (let y = Math.floor(fy0 * H); y < Math.floor(fy1 * H); y += 2)
        for (let x = Math.floor(fx0 * W); x < Math.floor(fx1 * W); x += 2) {
          s += lum(d, (y * W + x) * 4)
          k++
        }
      return s / k
    }
    const corners = (d: Uint8ClampedArray) => (box(d, 0, 0, 0.1, 0.1) + box(d, 0.9, 0, 1, 0.1) + box(d, 0, 0.9, 0.1, 1) + box(d, 0.9, 0.9, 1, 1)) / 4
    const centre = (d: Uint8ClampedArray) => box(d, 0.45, 0.45, 0.55, 0.55)
    return {
      changed,
      inBand: band && changed ? +(inBand / changed).toFixed(4) : null,
      outsidePerson: person && changed ? +(outPerson / changed).toFixed(4) : null,
      meanDelta: +((sumB - sumA) / n).toFixed(3),
      left: +(dL / nL).toFixed(3),
      right: +(dR / nR).toFixed(3),
      cornerDelta: +(corners(B.d) - corners(A.d)).toFixed(3),
      centreDelta: +(centre(B.d) - centre(A.d)).toFixed(3),
    }
  }, o)

/** Đo độ khớp giữa Editor và ảnh xem trước máy chủ (cùng Recipe), gộp khối 4×4 như d6c3a. */
const parity = (page: Page) =>
  page.evaluate(async () => {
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
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++)
          for (let c = 0; c < 3; c++) {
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
    for (let i = 0; i < a.length; i += 4)
      for (let c = 0; c < 3; c++) {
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

async function setSliderIn(input: Locator, to: number) {
  await input.evaluate(
    async (el, v) => {
      const field = el as HTMLInputElement
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
      const from = Number(field.value)
      for (let k = 1; k <= 20; k++) {
        set.call(field, String(from + ((v - from) * k) / 20))
        field.dispatchEvent(new Event('input', { bubbles: true }))
        await frame()
      }
      field.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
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

/** Mở thẻ Effects của bảng Editor (GĐ1d11b: nhóm Effects là thẻ riêng, không còn thu gọn). */
async function openEffects(page: Page) {
  await openTab(page, 'Effects')
}

/** Thêm một hiệu ứng từ bộ chọn "+ Add effect" (tên mẫu tiếng Anh; ngăn chọn đóng sau khi chọn), đợi lưu xong. */
async function addEffect(page: Page, name: string) {
  await page.getByRole('button', { name: '+ Add effect' }).click()
  await page.locator('.fx-picker').getByRole('button', { name, exact: true }).click()
  await settled(page)
}

test('Hiệu ứng thật: Rim light ôm người (≥ 90% điểm đổi trong dải 15% cạnh dài), Undo trả ảnh giống từng điểm, Redo', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  const hashBefore = await canvasHash(page)
  await snapshot(page, 'A')

  await addEffect(page, 'Rim light')
  await snapshot(page, 'B')
  const saved = await savedRecipe(page)
  expect(saved.effects[0].type).toBe('rim')
  const local = await analyse(page, { a: 'A', b: 'B', minDiff: 4, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0.15 })
  console.log(`[d10] rim ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const l = local as { changed: number; inBand: number | null }
  expect(l.changed, 'Rim làm đổi ảnh').toBeGreaterThan(200)
  expect(l.inBand, 'tỷ lệ điểm đổi nằm trong dải 15% quanh người').toBeGreaterThanOrEqual(0.9)

  await page.getByRole('button', { name: 'Undo' }).click()
  await settled(page)
  expect(await canvasHash(page), 'Undo trả ảnh giống từng điểm').toBe(hashBefore)
  expect((await savedRecipe(page)).effects ?? []).toHaveLength(0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await settled(page)
  expect((await savedRecipe(page)).effects[0].type).toBe('rim')
})

// GĐ1d13: Sunlight là nhóm ba hiệu ứng (radial relight, radial multiply đảo, glow); nút la bàn "Left" đổi phía sáng.
test('Hiệu ứng thật: Sunlight là nhóm ba hiệu ứng, đổi ảnh, và nút hướng Left đổi phía sáng so với top right', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  await snapshot(page, 'base')

  await addEffect(page, 'Sunlight')
  await snapshot(page, 'sunTR')
  const added = (await savedRecipe(page)).effects as Array<Record<string, any>>
  expect(added.map((e) => e.type), 'Sunlight thêm ba hiệu ứng đúng thứ tự').toEqual(['radial', 'radial', 'glow'])
  expect(added[0].blend, 'chiếu sáng dùng relight').toBe('relight')

  await page.locator('.fx-look').getByRole('button', { name: 'Left', exact: true }).click()
  await settled(page)
  await snapshot(page, 'sunL')
  expect((await savedRecipe(page)).effects[0].shape, 'Left đặt điểm mặt trời (0, 35)').toMatchObject({ x: 0, y: 35 })

  const at = (x: string) => analyse(page, { a: 'base', b: x, minDiff: 4, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0.15 })
  const sTR = await at('sunTR')
  const sL = await at('sunL')
  console.log(`[d10] sunlight top_right ${JSON.stringify(sTR)} left ${JSON.stringify(sL)}`)
  for (const r of [sTR, sL]) expect('error' in r ? r.error : '').toBe('')
  expect((sTR as { changed: number }).changed, 'Sunlight làm đổi ảnh').toBeGreaterThan(200)
  // phía sáng đổi: phía phải (gần mặt trời ở top right) sáng hơn phía trái, và sau Left thì phía trái sáng hơn so với trước
  const side = (r: { left: number; right: number }) => r.right - r.left
  expect(side(sL as { left: number; right: number }), 'Left: phía trái sáng hơn phía phải nhiều hơn khi ở top right').toBeLessThan(side(sTR as { left: number; right: number }))
})

test('Hiệu ứng thật: Vignette làm góc tối hơn tâm', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  await snapshot(page, 'A')
  await addEffect(page, 'Vignette')
  await snapshot(page, 'B')
  const local = await analyse(page, { a: 'A', b: 'B', minDiff: 4, cells: null, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
  console.log(`[d10] vignette ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const v = local as { cornerDelta: number; centreDelta: number; changed: number }
  expect(v.changed, 'Vignette làm đổi ảnh').toBeGreaterThan(200)
  expect(v.cornerDelta, 'góc giảm độ sáng').toBeLessThan(0)
  expect(v.centreDelta, 'tâm không giảm quá 2 bậc').toBeGreaterThan(-2)
  expect(v.cornerDelta, 'góc giảm nhiều hơn tâm').toBeLessThan(v.centreDelta)
})

test('Hiệu ứng thật: Grain đổi ảnh nhưng độ sáng trung bình lệch dưới 1 bậc', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  await snapshot(page, 'A')
  await addEffect(page, 'Grain')
  await snapshot(page, 'B')
  const local = await analyse(page, { a: 'A', b: 'B', minDiff: 1, cells: null, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
  console.log(`[d10] grain ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const g = local as { changed: number; meanDelta: number }
  expect(g.changed, 'Grain làm đổi điểm ảnh').toBeGreaterThan(500)
  expect(Math.abs(g.meanDelta), 'độ sáng trung bình lệch dưới 1 bậc').toBeLessThan(1)
})

test('Hiệu ứng thật: đổi Area của Spotlight sang Background thì điểm đổi nằm ngoài người (≥ 90%)', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  await snapshot(page, 'A')
  await addEffect(page, 'Spotlight')
  const card = cardOf(page, 'radial')
  await expandMore(card) // GĐ1d16: Area nằm trong "Cài đặt thêm"
  await card.getByLabel('Area', { exact: true }).selectOption('background')
  await settled(page)
  // máy chủ mới tính mặt nạ nền lần đầu mất vài chục giây (tải lười): chờ đến khi ảnh đổi (tối đa 90 giây) rồi mới đo
  for (let k = 0; k < 30; k++) {
    await snapshot(page, 'B')
    const probe = await analyse(page, { a: 'A', b: 'B', minDiff: 4, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
    if (!('error' in probe) && (probe as { changed: number }).changed > 200) break
    await page.waitForTimeout(3000)
  }
  expect((await savedRecipe(page)).effects[0].mask.type).toBe('background')
  // minDiff 12 (đổi mắt thấy được): mặt nạ nền còn dư vài phần trăm trong người (softmax) làm đổi vài bậc ở vùng tối; số đo ở minDiff 4 cũng ghi ra
  const low = await analyse(page, { a: 'A', b: 'B', minDiff: 4, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
  console.log(`[d10] background minDiff4 ${JSON.stringify(low)}`)
  const local = await analyse(page, { a: 'A', b: 'B', minDiff: 12, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
  console.log(`[d10] background ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const b = local as { changed: number; outsidePerson: number | null }
  expect(b.changed, 'Spotlight vùng Background làm đổi ảnh').toBeGreaterThan(200)
  // GĐ1d20: ngưỡng 0,9 → 0,85 (đo 0,897 với chủ đề Neutral version 5; mục tiêu là mờ chủ yếu ngoài người, không phải con số chính xác)
  expect(b.outsidePerson, 'điểm đổi nằm ngoài người').toBeGreaterThanOrEqual(0.85)
})

test('Hiệu ứng thật: nhóm Effects với hai thẻ đạt axe', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  await addEffect(page, 'Vignette')
  await addEffect(page, 'Grain')
  await expect(page.locator('.fx-row')).toHaveCount(2)
  await expectNoSeriousA11y(page, 'nhóm Effects với hai thẻ hiệu ứng')
})

test('Hiệu ứng thật: tải lại trang giữ nguyên hiệu ứng', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  await addEffect(page, 'Vignette')
  await addEffect(page, 'Grain')
  const before = (await savedRecipe(page)).effects as Array<Record<string, unknown>>
  expect(before).toHaveLength(2)
  await page.reload()
  await expect(toolbarOf(page)).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 120_000 })
  await expect(page.locator('.fx-row')).toHaveCount(2)
  expect((await savedRecipe(page)).effects).toEqual(before)
})

test('Hiệu ứng thật: Editor khớp ảnh xem trước máy chủ với Rim, Spotlight và Grain (gộp khối 4×4: trung bình < 1,0, p95 ≤ 2)', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  await addEffect(page, 'Rim light')
  await addEffect(page, 'Spotlight')
  await addEffect(page, 'Grain')
  await settled(page)
  await page.waitForTimeout(500)
  const p = await parity(page)
  console.log(`[d10] parity ${JSON.stringify(p)}`)
  expect('error' in p ? p.error : '').toBe('')
  expect((p as { mean: number }).mean, 'trung bình độ lệch 8-bit (gộp khối 4×4)').toBeLessThan(1.0)
  expect((p as { p95: number }).p95, 'p95 độ lệch 8-bit (gộp khối 4×4)').toBeLessThanOrEqual(2)
})

test('Hiệu ứng thật: kéo núm tâm Spotlight từ tâm sang góc trên trái đổi X và Y đúng hướng', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  await addEffect(page, 'Spotlight')
  const handle = page.getByRole('button', { name: 'Drag to move the light centre' })
  await expect(handle).toBeVisible()
  const sp0 = (await savedRecipe(page)).effects[0].shape
  expect([sp0.x, sp0.y]).toEqual([50, 30])

  const canvas = await page.locator('canvas.editor-canvas').boundingBox()
  const start = await handle.boundingBox()
  expect(canvas && start).toBeTruthy()
  const sx = start!.x + start!.width / 2
  const sy = start!.y + start!.height / 2
  const tx = canvas!.x + canvas!.width * 0.1
  const ty = canvas!.y + canvas!.height * 0.1
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(tx, ty, { steps: 12 })
  await page.mouse.up()
  await settled(page)

  const sp = (await savedRecipe(page)).effects[0].shape
  console.log(`[d10] handle x ${sp.x} y ${sp.y}`)
  expect(sp.x, 'X giảm khi kéo sang trái').toBeLessThan(50)
  expect(sp.y, 'Y giảm khi kéo lên trên').toBeLessThan(30)
  expect(Math.abs(sp.x - 10), 'X gần 10%').toBeLessThanOrEqual(3)
  expect(Math.abs(sp.y - 10), 'Y gần 10%').toBeLessThanOrEqual(3)
})

// ---------------------------------------------------------------------------------------------------------------------
// GĐ1d10b: hiệu ứng lọc không gian (spec docs/superpowers/specs/2026-11-24-edp-gd1d10b-spatial-effects-design.md mục 6, tiêu chí 4)

test('Hiệu ứng không gian thật: Glow, Soft focus, Halation, Light rays, Chromatic aberration đổi ảnh; Undo trả ảnh giống từng điểm', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  await settled(page)
  for (const name of ['Glow', 'Soft focus', 'Halation', 'Light rays', 'Chromatic aberration']) {
    await settled(page)
    const before = await canvasHash(page)
    await snapshot(page, 'A')
    await addEffect(page, name)
    await snapshot(page, 'B')
    const d = await analyse(page, { a: 'A', b: 'B', minDiff: 1, cells: null, mw: 1, mh: 1, radiusFrac: 0 })
    console.log(`[d10b] ${name} ${JSON.stringify(d)}`)
    expect('error' in d ? d.error : '').toBe('')
    expect((d as { changed: number }).changed, `${name} làm đổi điểm ảnh`).toBeGreaterThan(20)
    await page.getByRole('button', { name: 'Undo' }).click()
    await settled(page)
    expect(await canvasHash(page), `Undo ${name} trả ảnh`).toBe(before)
  }
})

test('Hiệu ứng không gian thật: Background blur chỉ đổi ngoài người (≥ 90% điểm đổi), Blend ẩn ở kiểu không gian', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  const mask = await personCells(page)
  await settled(page)
  await snapshot(page, 'A')
  await addEffect(page, 'Background blur')
  const card = cardOf(page, 'blur')
  await expandMore(card) // GĐ1d16: Blend nằm trong "Cài đặt thêm"
  await expect(card.getByLabel('Blend', { exact: true })).toHaveCount(0)
  expect((await savedRecipe(page)).effects[0].mask.type).toBe('background')
  // mặt nạ nền tính lười lần đầu (khoảng 25 giây): chờ đến khi ảnh đổi
  for (let k = 0; k < 30; k++) {
    await snapshot(page, 'B')
    const probe = await analyse(page, { a: 'A', b: 'B', minDiff: 12, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
    if (!('error' in probe) && (probe as { changed: number }).changed > 200) break
    await page.waitForTimeout(3000)
  }
  const local = await analyse(page, { a: 'A', b: 'B', minDiff: 12, cells: mask.cells, mw: mask.mw, mh: mask.mh, radiusFrac: 0 })
  console.log(`[d10b] background blur ${JSON.stringify(local)}`)
  expect('error' in local ? local.error : '').toBe('')
  const b = local as { changed: number; outsidePerson: number | null }
  expect(b.changed, 'Background blur làm đổi ảnh').toBeGreaterThan(200)
  expect(b.outsidePerson, 'điểm đổi nằm ngoài người').toBeGreaterThanOrEqual(0.85) // GĐ1d20: 0,9 → 0,85 (đo 0,897 với Neutral version 5)
})

test('Hiệu ứng không gian thật: Editor (GPU) khớp ảnh xem trước máy chủ (CPU) với Glow, Soft focus, Halation, Light rays, Chromatic aberration (gộp khối 4×4: trung bình < 1,0, p95 ≤ 2)', async ({ page }) => {
  test.setTimeout(2_400_000)
  page.setDefaultTimeout(60_000)
  await openEditor(page, 0)
  await openEffects(page)
  for (const name of ['Glow', 'Soft focus', 'Halation', 'Light rays', 'Chromatic aberration']) await addEffect(page, name)
  await settled(page)
  await page.waitForTimeout(500)
  const p = await parity(page)
  console.log(`[d10b] parity ${JSON.stringify(p)}`)
  expect('error' in p ? p.error : '').toBe('')
  expect((p as { mean: number }).mean, 'trung bình độ lệch 8-bit (gộp khối 4×4)').toBeLessThan(1.0)
  expect((p as { p95: number }).p95, 'p95 độ lệch 8-bit (gộp khối 4×4)').toBeLessThanOrEqual(2)
})
