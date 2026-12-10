import type { Page } from '@playwright/test'
import { openAllGroups, openAllPhotos, expect, expectNoSeriousA11y, openTab, rawFiles, readyUser, test } from './helpers'

/** Không có thanh cuộn ngang ở 768, 1024, 1280 và 1440 px; trả viewport về 1440 × 900. */
async function noHorizontalScroll(page: Page, where: string) {
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${where} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
  }
}

/** Số yêu cầu mạng tới `/v1` ghi lại từ lúc gọi `watch` (để chứng minh kéo thanh trượt không gọi mạng). */
function watchApi(page: Page) {
  const calls: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.startsWith('/v1/')) calls.push(`${r.method()} ${u.pathname}${u.search}`)
  })
  return calls
}

/** Đọc vài điểm ảnh của canvas Editor (RGBA) để biết ảnh có đổi hay không. */
const sampleCanvas = (page: Page) =>
  page.evaluate(() => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const ctx = cv.getContext('2d') as CanvasRenderingContext2D
    const { width, height } = cv
    const pts = [
      [0.25, 0.25],
      [0.5, 0.5],
      [0.75, 0.75],
      [0.2, 0.8],
      [0.8, 0.2],
    ]
    let sum = 0
    for (const [x, y] of pts) {
      const d = ctx.getImageData(Math.floor(width * x), Math.floor(height * y), 1, 1).data
      sum += d[0] + d[1] + d[2]
    }
    return { width, height, sum }
  })

/** Đặt giá trị của thanh trượt bằng bàn phím (focus rồi nhấn mũi tên): mỗi lần nhấn là một bước. */
async function nudge(page: Page, label: string, key: 'ArrowRight' | 'ArrowLeft', times: number) {
  await openTab(page, 'Adjust') // (GĐ1d11b) thanh chỉnh toàn ảnh ở thẻ Adjust
  await openAllGroups(page) // GĐ1d16: chỉ nhóm Basic mở sẵn
  const slider = page.getByLabel(label, { exact: true }).and(page.locator('input[type="range"]'))
  await slider.focus()
  for (let i = 0; i < times; i++) await page.keyboard.press(key)
}

test('Editor thật: xem trước realtime bằng WebGPU khớp ảnh của máy chủ, kéo không gọi mạng, tự lưu, Undo, Redo, Lịch sử, Reset, Trước/Sau, xuất khớp', async ({ page }) => {
  test.setTimeout(1_200_000)
  const files = rawFiles().slice(0, 1)
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(files)
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await page.locator('li[data-theme-id="neutral-muse"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })

  // Editor dựng xong: động cơ WASM, proxy, mặt nạ (chủ đề có lớp da và nền), ảnh vẽ lên canvas
  const toolbar = page.getByRole('toolbar', { name: 'Editor tools' })
  await expect(toolbar).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  const size0 = await sampleCanvas(page)
  expect(size0.width).toBeGreaterThan(1000) // proxy 1800 px: bản đầy đủ
  // chủ đề có lớp da và nền: bộ chọn phạm vi (GĐ1d6c3a) có Skin và Background dùng được, mặt nạ tải được
  await openTab(page, 'Regions') // (GĐ1d11b) bộ chọn phạm vi ở thẻ Regions
  await expect(page.getByRole('radiogroup', { name: 'Area to adjust' }).getByRole('radio', { name: /^Skin/ })).toBeEnabled()
  await expect(page.getByText(/area layers could not be loaded/)).toHaveCount(0)
  await expect(toolbar).toContainText('Saved')
  await expectNoSeriousA11y(page, 'Editor')
  await noHorizontalScroll(page, 'Editor')

  // độ khớp với ảnh `preview` của máy chủ (CPU, đầy đủ Recipe): cùng Recipe, so ở 1280 px
  const parity = await page.evaluate(async () => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const id = location.pathname.split('/')[2]
    const serverBlob = await (await fetch(`/v1/images/${id}/preview?size=${cv.width}`)).blob()
    const raw = (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height).data
    const decode = async (blob: Blob) => {
      const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
      const off = new OffscreenCanvas(bmp.width, bmp.height)
      const octx = off.getContext('2d') as OffscreenCanvasRenderingContext2D
      octx.drawImage(bmp, 0, 0)
      return { w: bmp.width, h: bmp.height, data: octx.getImageData(0, 0, bmp.width, bmp.height).data }
    }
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
    const server = await decode(serverBlob)
    if (server.w !== cv.width || server.h !== cv.height) return { error: `kích thước khác: ${server.w}x${server.h} so với ${cv.width}x${cv.height}` }
    // (1) canvas thô so với JPEG 85 của máy chủ từng điểm ảnh: gồm cả sai số nén JPEG (S-10: JPEG q85 một mình lệch trung bình tới 3,2 bậc trên ảnh này);
    // (2) so sau khi gộp mỗi khối 4×4 điểm ảnh: nhiễu nén gần như triệt tiêu, sai lệch về tông, màu và mặt nạ vẫn lộ ra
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
    return { pixel: stats(server.data, raw), blocks4: stats(block(server.data, server.w, server.h), block(raw, cv.width, cv.height)) }
  })
  // ngưỡng thô theo số đo (nén JPEG của máy chủ làm lệch từng điểm ảnh); độ khớp chính xác (tối đa 1 bậc) đo ở S-10 với bản tham chiếu không nén
  console.log(`d6c1 parity ${JSON.stringify(parity)}`)
  expect('error' in parity ? parity.error : '', 'kích thước ảnh server và canvas').toBe('')
  expect((parity as { blocks4: { mean: number } }).blocks4.mean, 'độ lệch trung bình 8-bit sau khi gộp khối 4×4').toBeLessThan(4)
  expect((parity as { blocks4: { max: number } }).blocks4.max, 'độ lệch tối đa 8-bit sau khi gộp khối 4×4').toBeLessThan(40)

  // ảnh vừa khung: không cao quá màn hình ở 1440×900 và 1280×720 (điều chỉnh sau duyệt bằng mắt)
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(vp)
    // tính chất cần kiểm là "ảnh vừa khung và khung không tràn đáy màn hình" khi bố cục đã cập nhật: chờ tối đa 10 giây thay vì đọc ngay một lần
    // (đọc ngay có lúc rơi vào lúc trang còn bận bước trước, ảnh chưa kịp co theo khung mới)
    await expect
      .poll(
        async () => {
          const s = (await page.locator('.editor-stage').boundingBox()) as { x: number; y: number; width: number; height: number }
          const c = (await page.locator('canvas.editor-canvas').boundingBox()) as { width: number; height: number }
          return { stageInside: s.y + s.height <= vp.height, imgFitsHeight: c.height <= s.height + 1, imgFitsWidth: c.width <= s.width + 1 }
        },
        { timeout: 10_000, message: `khung ảnh không tràn đáy màn hình và ảnh vừa khung ở ${vp.width}×${vp.height}` },
      )
      .toEqual({ stageInside: true, imgFitsHeight: true, imgFitsWidth: true })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  // chờ bố cục ổn định (ResizeObserver cập nhật khung sau khi đổi cỡ cửa sổ) rồi mới đọc mức Fit: đọc ngay thì có lúc còn là mức của cửa sổ nhỏ trước đó
  await expect
    .poll(
      async () => {
        const a = await page.locator('.zoom-level').textContent()
        await page.waitForTimeout(250)
        return a === (await page.locator('.zoom-level').textContent())
      },
      { timeout: 10_000, message: 'mức Fit phải ổn định sau khi đổi cỡ cửa sổ' },
    )
    .toBe(true)

  // zoom riêng ảnh: lăn chuột và Ctrl+lăn (chụm ngón của touchpad) trên ảnh bị chặn mặc định (không phóng trang) và phóng ảnh
  const level = page.locator('.zoom-level')
  const levelNow = async () => parseInt((await level.textContent()) ?? '0')
  const fitPct = await levelNow()
  const dpr0 = await page.evaluate(() => window.devicePixelRatio)
  const prevented = await page.evaluate(() => {
    const cv = document.querySelector('canvas.editor-canvas') as HTMLElement
    const r = (document.querySelector('.editor-stage') as HTMLElement).getBoundingClientRect()
    return [true, false].map((ctrlKey) => {
      const ev = new WheelEvent('wheel', { deltaY: -120, ctrlKey, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })
      cv.dispatchEvent(ev)
      return ev.defaultPrevented
    })
  })
  expect(prevented, 'Ctrl+lăn và lăn trên ảnh phải bị chặn mặc định').toEqual([true, true])
  expect(await levelNow(), 'lăn trên ảnh phải phóng ảnh').toBeGreaterThan(fitPct)
  expect(await page.evaluate(() => window.devicePixelRatio), 'trang không được bị phóng').toBe(dpr0)
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1)
  await page.getByRole('button', { name: '100%' }).click()
  await expect(level).toHaveText('100%')
  const zoomEl = page.locator('.editor-zoom')
  const t0 = await zoomEl.evaluate((e) => (e as HTMLElement).style.transform)
  const sb = (await page.locator('.editor-stage').boundingBox()) as { x: number; y: number }
  await page.mouse.move(sb.x + 300, sb.y + 300)
  await page.mouse.down()
  await page.mouse.move(sb.x + 200, sb.y + 240, { steps: 5 })
  await page.mouse.up()
  expect(await zoomEl.evaluate((e) => (e as HTMLElement).style.transform), 'kéo chuột phải di chuyển ảnh đang phóng').not.toBe(t0)
  await page.getByRole('button', { name: /Fit/ }).click()
  await expect(level).toHaveText(`${fitPct}%`)
  await page.keyboard.press('1')
  await expect(level).toHaveText('100%')
  await page.keyboard.press('0')
  await expect(level).toHaveText(`${fitPct}%`)
  await expectNoSeriousA11y(page, 'Editor có thanh zoom')

  // kéo (bằng bàn phím: mỗi lần nhấn là một thay đổi) KHÔNG gọi mạng; ảnh đổi; chế độ kéo vẽ bản thu nửa rồi bản đầy đủ; sau đó tự lưu một revision manual
  await page.evaluate(() => {
    const st = document.querySelector('.editor-stage') as HTMLElement
    const w = window as unknown as { __drawn: string[] }
    w.__drawn = [st.getAttribute('data-drawn') ?? '']
    new MutationObserver(() => w.__drawn.push(st.getAttribute('data-drawn') ?? '')).observe(st, { attributes: true, attributeFilter: ['data-drawn'] })
  })
  const calls = watchApi(page)
  const before = await sampleCanvas(page)
  await nudge(page, 'Exposure', 'ArrowRight', 10)
  const duringDrag = [...calls] // chụp ngay khi kéo xong: tự lưu chỉ gửi sau 1 giây nên không nằm trong lúc kéo
  await expect(toolbar).toContainText('Unsaved changes', { timeout: 800 }) // trạng thái tạm trước khi tự lưu (1 giây): kiểm ngay, không chờ các bước khác
  await expect.poll(() => page.evaluate(() => (window as unknown as { __drawn: string[] }).__drawn), { timeout: 15_000, message: 'chế độ kéo phải vẽ bản thu nửa' }).toContain('half')
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __drawn: string[] }).__drawn)).slice(-1)[0], { timeout: 15_000, message: 'thả xong phải vẽ lại bản đầy đủ' }).toBe('full')
  expect(duringDrag.filter((c) => !c.startsWith('GET /v1/images/') || !c.includes('/preview')), 'kéo không được gọi mạng').toEqual([])
  await expect.poll(async () => (await sampleCanvas(page)).sum, { timeout: 15_000, message: 'ảnh phải sáng hơn sau khi tăng Exposure' }).toBeGreaterThan(before.sum)
  const after = await sampleCanvas(page)
  await expect.poll(() => calls.filter((c) => c.startsWith('PUT ')).length, { timeout: 15_000 }).toBe(1)
  await expect(toolbar).toContainText(/Saved · revision 2/, { timeout: 30_000 })

  // Undo và Redo (nút và phím tắt)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await sampleCanvas(page)).sum, { timeout: 15_000 }).toBeLessThan(after.sum)
  await expect(toolbar).toContainText(/Saved · revision 3/, { timeout: 30_000 })
  await page.keyboard.press('Control+Shift+Z')
  await expect.poll(async () => (await sampleCanvas(page)).sum, { timeout: 15_000 }).toBeGreaterThan(before.sum)
  await expect(toolbar).toContainText(/Saved · revision 4/, { timeout: 30_000 })

  // Lịch sử: có các revision, Restore revision cũ, Reset to auto
  await openTab(page, 'History') // (GĐ1d11b) Lịch sử là thẻ History
  const hist = page.getByRole('list', { name: 'History' })
  await expect(hist.getByRole('listitem')).toHaveCount(4)
  await expect(hist).toContainText('Theme applied')
  await expect(hist).toContainText('Edited')
  await page.getByRole('button', { name: 'Reset to auto' }).click()
  await expect(toolbar).toContainText(/Saved · revision 5/, { timeout: 30_000 })
  await expect(hist.getByRole('listitem')).toHaveCount(5)
  await expect(hist).toContainText('Restored from revision 1')
  await expect.poll(async () => Math.abs((await sampleCanvas(page)).sum - size0.sum), { timeout: 15_000 }).toBeLessThan(6)

  // cân bằng trắng: Manual bắt đầu từ ước lượng (ảnh gần như không đổi), Auto báo được hoặc không
  await openTab(page, 'Adjust') // (GĐ1d11b) cân bằng trắng ở thẻ Adjust
  const wbBefore = await sampleCanvas(page)
  await page.getByRole('radio', { name: 'Manual', exact: true }).check()
  await expect.poll(async () => Math.abs((await sampleCanvas(page)).sum - wbBefore.sum), { timeout: 15_000 }).toBeLessThan(40)
  await expect(page.getByLabel('Temperature (K)', { exact: true }).and(page.locator('input[type="range"]'))).not.toHaveValue('6500')

  // Trước/Sau bằng phím giữ
  await page.keyboard.down('\\')
  await expect(page.locator('.editor-before')).not.toHaveClass(/is-hidden/)
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.up('\\')
  await expect(page.locator('.editor-before')).toHaveClass(/is-hidden/)
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'false')

  // độ mượt khi kéo: một thay đổi mỗi khung hình (60 Hz) trong 1 giây, đếm số lần vẽ bản tạm (điều chỉnh sau duyệt bằng mắt: khung tạm bỏ `detail`)
  await openTab(page, 'Adjust') // (GĐ1d11b) thanh chỉnh toàn ảnh ở thẻ Adjust
  const slider = page.getByLabel('Exposure', { exact: true }).and(page.locator('input[type="range"]'))
  const drag = await slider.evaluate(async (el) => {
    const input = el as HTMLInputElement
    const proto = CanvasRenderingContext2D.prototype
    const orig = proto.putImageData
    const stamps: number[] = []
    proto.putImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof orig>) {
      stamps.push(performance.now())
      return orig.apply(this, a)
    }
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const base = Number(input.value)
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    const cvEl = document.querySelector('canvas.editor-canvas') as HTMLCanvasElement
    const spread = { minW: Infinity, maxW: 0, minH: Infinity, maxH: 0 } // kích thước ảnh trên màn hình trong lúc kéo: không được đổi
    const watch = () => {
      const b = cvEl.getBoundingClientRect()
      spread.minW = Math.min(spread.minW, b.width)
      spread.maxW = Math.max(spread.maxW, b.width)
      spread.minH = Math.min(spread.minH, b.height)
      spread.maxH = Math.max(spread.maxH, b.height)
    }
    const start = performance.now()
    for (let k = 1; k <= 60; k++) {
      set.call(input, String(Math.min(5, base + k * 0.02)))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await frame()
      watch()
    }
    const end = performance.now()
    input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    proto.putImageData = orig
    const inside = stamps.filter((s) => s >= start && s <= end)
    const gaps = inside.slice(1).map((s, i) => s - inside[i]).sort((a, b) => a - b)
    return { sizeSpreadPx: +Math.max(spread.maxW - spread.minW, spread.maxH - spread.minH).toFixed(2), draws: inside.length, seconds: +((end - start) / 1000).toFixed(2), medianGapMs: gaps.length ? +gaps[Math.floor(gaps.length / 2)].toFixed(1) : null }
  })
  console.log(`d6c1 drag ${JSON.stringify(drag)}`)
  expect(drag.sizeSpreadPx, 'ảnh không được đổi kích thước trên màn hình khi kéo thanh (px)').toBeLessThan(1)
  expect(drag.draws, 'số lần vẽ bản tạm trong 1 giây kéo').toBeGreaterThanOrEqual(5)
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 15_000 })
  await expect(toolbar).toContainText('Saved', { timeout: 30_000 })

  // xuất sau khi chỉnh: tệp tải về là JPEG hợp lệ
  await page.getByRole('link', { name: 'Export' }).first().click()
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 280_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  const dl = await page.request.get(href as string)
  expect(dl.status()).toBe(200)
  const jpg = await dl.body()
  expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8])
})

test('xung đột phiên bản: bản mới hơn do nơi khác lưu thì hiện hộp thoại; Keep mine lưu lại, Use latest nạp bản mới', async ({ page, browser }) => {
  test.setTimeout(900_000)
  const files = rawFiles().slice(0, 1)
  const u = await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(files)
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await page.locator('li[data-theme-id="studio-pro"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  const toolbar = page.getByRole('toolbar', { name: 'Editor tools' })
  await expect(toolbar).toBeVisible({ timeout: 120_000 })
  const imageId = page.url().split('/')[4]

  // "nơi khác" (một trình duyệt khác của cùng người dùng) lưu revision mới trước
  const other = await browser.newContext()
  const op = await other.newPage()
  await op.goto('/login')
  await op.getByLabel('Email').fill(u.email)
  await op.getByLabel('Password').fill(u.password)
  await op.getByRole('button', { name: 'Sign in' }).click()
  await expect(op.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  const cur = await op.evaluate(async (id) => (await (await fetch(`/v1/images/${id}/recipe`)).json()) as { revision: number; recipe: Record<string, unknown> }, imageId)
  const theirs = JSON.parse(JSON.stringify(cur.recipe)) as { color: { saturation: number } }
  theirs.color.saturation = -40
  const put = await op.evaluate(async ([id, recipe, base]) => (await fetch(`/v1/images/${id}/recipe`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-EDP-Request': '1' }, body: JSON.stringify({ recipe, base_revision: base }) })).status, [imageId, theirs, cur.revision] as const)
  expect(put).toBe(200)
  await other.close()

  // chỉnh ở tab này (base_revision cũ) → 409 → hộp thoại, Esc không đóng
  await nudge(page, 'Contrast', 'ArrowRight', 5)
  const dialog = page.getByRole('dialog', { name: 'A newer version exists' })
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Use latest' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel('Saturation', { exact: true }).and(page.locator('input[type="range"]'))).toHaveValue('-40')
  await expect(toolbar).toContainText(/Saved · revision 2/)

  // chỉnh lần nữa rồi tạo xung đột lần hai: Keep mine
  const other2 = await browser.newContext()
  const op2 = await other2.newPage()
  await op2.goto('/login')
  await op2.getByLabel('Email').fill(u.email)
  await op2.getByLabel('Password').fill(u.password)
  await op2.getByRole('button', { name: 'Sign in' }).click()
  await expect(op2.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  const cur2 = await op2.evaluate(async (id) => (await (await fetch(`/v1/images/${id}/recipe`)).json()) as { revision: number; recipe: Record<string, unknown> }, imageId)
  const put2 = await op2.evaluate(async ([id, recipe, base]) => (await fetch(`/v1/images/${id}/recipe`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-EDP-Request': '1' }, body: JSON.stringify({ recipe, base_revision: base }) })).status, [imageId, cur2.recipe, cur2.revision] as const)
  expect(put2).toBe(200)
  await other2.close()
  await nudge(page, 'Vibrance', 'ArrowRight', 5)
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await dialog.getByRole('button', { name: 'Keep mine' }).click()
  await expect(toolbar).toContainText(/Saved · revision 4/, { timeout: 30_000 })
})

test('không có WebGPU: thanh kéo khóa, vẫn xem ảnh của máy chủ, lịch sử dùng được', async ({ browser, page }) => {
  test.setTimeout(900_000)
  const files = rawFiles().slice(0, 1)
  const u = await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(files)
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(1, { timeout: 300_000 })
  await page.locator('.card').first().getByRole('link', { name: 'Choose theme' }).click()
  await page.locator('li[data-theme-id="elegant"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page).toHaveURL(/\/result$/, { timeout: 240_000 })
  const url = page.url()

  const ctx = await browser.newContext()
  await ctx.addInitScript(() => {
    // giả trình duyệt không có WebGPU
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true })
  })
  const p2 = await ctx.newPage()
  await p2.goto(url)
  await p2.getByLabel('Email').fill(u.email)
  await p2.getByLabel('Password').fill(u.password)
  await p2.getByRole('button', { name: 'Sign in' }).click()
  await expect(p2.getByText(/Live preview needs Chrome or Edge with WebGPU/)).toBeVisible({ timeout: 60_000 })
  await expect(p2.getByRole('slider')).toHaveCount(0)
  await expect(p2.getByRole('button', { name: 'Before' })).toBeVisible()
  await expect(p2.getByRole('link', { name: 'Change theme' })).toBeVisible()
  await p2.getByRole('button', { name: 'History' }).click()
  await expect(p2.getByRole('list', { name: 'History' }).getByRole('listitem')).toHaveCount(1)
  await ctx.close()
})
