import type { Page } from '@playwright/test'
import { expect, expectNoSeriousA11y, openAllPhotos, rawFiles, readyUser, test } from './helpers'

/** Nhấn Tab cho đến khi phần tử đang focus có tên (aria-label hoặc chữ) đúng `name`; thất bại nếu quá `max` lần. */
async function tabTo(page: Page, name: string, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const hit = await page.evaluate((n) => {
      const el = document.activeElement
      return (el?.getAttribute('aria-label') ?? el?.textContent ?? '').trim() === n
    }, name)
    if (hit) return
  }
  throw new Error(`Không Tab tới được "${name}" trong ${max} lần: không dùng được bằng bàn phím`)
}

/** Không có thanh cuộn ngang ở 768, 1024, 1280 và 1440 px (spec d6b tiêu chí 12); trả viewport về 1440 × 900. */
async function noHorizontalScroll(page: Page, where: string) {
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${where} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
  }
}

const longEdge = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((imgs) => Math.max(...imgs.map((i) => Math.max((i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight))))

test('quy trình trọn vẹn với RAW thật: Thư viện → chọn chủ đề → kết quả → xuất JPEG; ảnh thứ hai chưa có chủ đề bị loại; xuất cả hai thành ZIP kèm .cube', async ({ page }) => {
  test.setTimeout(1_200_000)
  const files = rawFiles().slice(0, 2)
  await readyUser(page)
  await page.getByTestId('file-input').setInputFiles(files)
  await openAllPhotos(page)
  await expect(page.locator('.card[data-status="ready"]')).toHaveCount(files.length, { timeout: 300_000 })

  // thanh quy trình ở Thư viện: ②③④ chưa mở được
  const nav = page.getByRole('navigation', { name: 'Workflow' })
  await expect(nav.getByText('Open a photo first')).toHaveCount(3)

  // mở ảnh đầu → bước ② (chưa có Recipe)
  const first = page.locator('.card').first()
  const firstName = (await first.locator('.card-name').textContent()) ?? ''
  await first.getByRole('link', { name: 'Choose theme' }).click()
  await expect(page).toHaveURL(/\/images\/[^/]+\/theme$/)
  await expect(page.getByRole('heading', { name: 'Choose a theme' })).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(5)
  await expect(page.getByRole('button', { name: 'Apply theme' })).toBeDisabled()
  await expect(nav.getByText('Apply a theme first')).toHaveCount(2)

  // 5 bản xem trước thật (máy chủ render CPU: có thể mất vài chục giây), cạnh dài 640 px (proxy 1800 px nên không bị phóng to)
  await expect
    .poll(() => page.locator('.theme-media img').evaluateAll((imgs) => imgs.length === 5 && imgs.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 280_000, intervals: [2000] })
    .toBe(true)
  expect(await longEdge(page, '.theme-media img')).toBe(640)
  await expect(page.getByText('Rendering preview…')).toHaveCount(0)
  await expectNoSeriousA11y(page, 'Chọn chủ đề')
  await noHorizontalScroll(page, 'Chọn chủ đề')

  // chọn và áp chỉ bằng bàn phím: radio (phím cách), Tab tới nút Apply, Enter
  const elegant = page.locator('li[data-theme-id="elegant"] input')
  await elegant.focus()
  await page.keyboard.press('Space')
  await expect(elegant).toBeChecked()
  await tabTo(page, 'Apply theme')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Applying the theme/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Review result' })).toBeVisible({ timeout: 240_000 })
  await expect(nav.getByText('Apply a theme first')).toHaveCount(0)

  // bước ③: từ d6c1 là Editor (WebGPU): canvas vẽ xong ở độ phân giải đầy đủ của proxy (1800 px)
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-stage')).toHaveAttribute('data-drawn', 'full', { timeout: 60_000 })
  expect(await page.locator('canvas.editor-canvas').evaluate((c) => Math.max((c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height))).toBe(1800)
  // (GĐ1d11b) dòng chủ đề nằm ở thẻ Ask AI (thẻ mặc định), không còn `.facts`
  await expect(page.getByRole('tabpanel', { name: 'Ask AI' })).toContainText('Elegant')
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toContainText('revision 1')
  await expectNoSeriousA11y(page, 'Xem kết quả')
  await noHorizontalScroll(page, 'Xem kết quả')

  // Trước (ảnh của máy chủ, base=1) rồi trở lại
  await page.getByRole('button', { name: 'Before' }).click()
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('img.editor-before')).toHaveAttribute('src', /base=1/)
  await expect.poll(() => page.locator('img.editor-before').evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0), { timeout: 120_000 }).toBe(true)
  await page.getByRole('button', { name: 'Before' }).click()
  await expect(page.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'false')

  // bước ④: xuất JPEG (mặc định), tải về, kiểm tệp thật
  await page.getByRole('toolbar', { name: 'Editor tools' }).getByRole('link', { name: 'Export' }).click()
  await expect(page).toHaveURL(/\/export\?image=/)
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await expectNoSeriousA11y(page, 'Xuất')
  await noHorizontalScroll(page, 'Xuất')
  // chỉ bằng bàn phím: Tab từ đầu trang tới nút Export (qua các ô tùy chọn), Enter
  await page.locator('body').click({ position: { x: 1, y: 1 } })
  await tabTo(page, 'Export', 60)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 280_000 })
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  expect(href).toMatch(/^\/v1\/exports\/[0-9a-f-]+\/download$/)
  const dl = await page.request.get(href as string)
  expect(dl.status()).toBe(200)
  expect(dl.headers()['content-type']).toBe('image/jpeg')
  const jpg = await dl.body()
  expect(jpg.length).toBeGreaterThan(50_000)
  expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8])

  // quay lại Thư viện: ảnh thứ hai chưa có chủ đề; chọn cả hai → Export (2) loại ảnh chưa có chủ đề kèm lý do
  await page.getByRole('navigation', { name: 'Workflow' }).getByRole('link', { name: 'Upload photos' }).click()
  await openAllPhotos(page)
  await expect(page.locator('.card')).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'Continue editing' }).locator('.card')).toHaveCount(1)
  await page.locator('.card-select input').nth(0).check()
  await page.locator('.card-select input').nth(1).check()
  await page.getByRole('link', { name: 'Export (2)' }).click()
  await expect(page.getByText('Photos to export (1)')).toBeVisible()
  await expect(page.locator('.export-excluded')).toContainText('No theme applied yet')
  expect(await page.locator('.export-list li').textContent()).toBe(firstName)

  // áp chủ đề cho ảnh thứ hai từ liên kết "Choose theme"
  await page.locator('.export-excluded').getByRole('link', { name: 'Choose theme' }).click()
  await expect(page.getByRole('radio')).toHaveCount(5)
  await page.locator('li[data-theme-id="warm-film"] input').check()
  await page.getByRole('button', { name: 'Apply theme' }).click()
  await expect(page.getByRole('heading', { name: 'Review result' })).toBeVisible({ timeout: 240_000 })

  // xuất cả hai: TIFF 16-bit, ProPhoto, kèm .cube → ZIP
  await page.getByRole('navigation', { name: 'Workflow' }).getByRole('link', { name: 'Upload photos' }).click()
  await openAllPhotos(page)
  await expect(page.getByRole('region', { name: 'Continue editing' }).locator('.card')).toHaveCount(2)
  await page.locator('.card-select input').nth(0).check()
  await page.locator('.card-select input').nth(1).check()
  await page.getByRole('link', { name: 'Export (2)' }).click()
  await expect(page.getByText('Photos to export (2)')).toBeVisible()
  await expect(page.locator('.export-excluded')).toHaveCount(0)
  await page.getByRole('radio', { name: 'TIFF 16-bit' }).check()
  await page.getByLabel('Color space').selectOption('prophoto')
  await page.getByRole('checkbox', { name: 'Also export a .cube LUT with a base image' }).check()
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.getByText('Your export is ready')).toBeVisible({ timeout: 400_000 })
  const zipHref = await page.getByRole('link', { name: 'Download' }).getAttribute('href')
  const zr = await page.request.get(zipHref as string)
  expect(zr.status()).toBe(200)
  expect(zr.headers()['content-type']).toBe('application/zip')
  const zip = await zr.body()
  expect(zip.subarray(0, 2).toString('latin1')).toBe('PK')
  // ZIP không nén và rất lớn (TIFF 16-bit ProPhoto nguyên độ phân giải): quét bộ đệm, không đổi sang chuỗi. Tên tệp nằm nguyên văn ở tiêu đề.
  const count = (needle: string) => {
    const n = Buffer.from(needle, 'latin1')
    let c = 0
    for (let i = zip.indexOf(n); i !== -1; i = zip.indexOf(n, i + n.length)) c++
    return c
  }
  expect(count('.tif'), 'số tên .tif (ảnh và ảnh nền, tiêu đề cục bộ và thư mục trung tâm)').toBeGreaterThanOrEqual(4)
  expect(count('.cube')).toBeGreaterThanOrEqual(2)
  expect(count('export_report.json')).toBeGreaterThanOrEqual(1)
})

test('trang xuất và kết quả với ảnh chưa có Recipe hoặc không tồn tại; điều hướng bằng thanh quy trình', async ({ page }) => {
  await readyUser(page)
  await page.goto('/images/khong-co/result')
  await expect(page.getByRole('heading', { name: 'Your photos' })).toBeVisible()
  await expect(page.getByText('This photo no longer exists.')).toBeVisible()
  await page.goto('/export')
  await expect(page.getByText('There is nothing to export. Open a photo and apply a theme first.')).toBeVisible()
  await page.goto('/export?image=khong-co')
  await expect(page.locator('.export-excluded')).toContainText('Photo not found')
  await expectNoSeriousA11y(page, 'Xuất rỗng')
  // tiếng Việt cho cả hai màn hình mới
  await page.getByRole('button', { name: 'Tiếng Việt' }).click()
  await expect(page.getByRole('heading', { name: 'Xuất ảnh' })).toBeVisible()
  await expect(page.locator('.export-excluded')).toContainText('Không tìm thấy ảnh')
})

test('bố cục các màn hình mới không có thanh cuộn ngang ở 768, 1024, 1280 và 1440 px', async ({ page }) => {
  await readyUser(page)
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of ['/export', '/export?image=khong-co']) {
      await page.goto(path)
      await expect(page.locator('h1')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${path} ở ${width}px tràn ngang ${overflow}px`).toBeLessThanOrEqual(0)
    }
  }
})
