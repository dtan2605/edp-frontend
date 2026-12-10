import { defineConfig } from '@playwright/test'

// Chạy trên Chrome và Edge đã cài sẵn trên máy (NFR-014, không tải trình duyệt). Máy chủ thật do `tools/web/run_e2e_web.ps1` dựng; BASE_URL là địa chỉ của nó.
// Một worker: dùng chung một máy chủ và một bộ nhớ hạn chế (hai giải mã RAW song song là tối đa).
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  timeout: 480_000,
  expect: { timeout: 10_000 },
  workers: 1,
  fullyParallel: false,
  // GĐ1d23: quản trị bị ép MFA; đăng nhập một lần cho cả lượt, ghi cookie cho `newUser()`.
  globalSetup: './e2e/global-setup.ts',
  reporter: [['list'], ['json', { outputFile: 'test-results/report.json' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:18090',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'edge', use: { channel: 'msedge' } },
  ],
})
