import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// `npm run dev`: giao diện ở http://127.0.0.1:5173, các đường dẫn API đi tới `edp-api` đang chạy ở 127.0.0.1:8080 (cùng nguồn gốc nên cookie dùng nguyên).
const api = 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, target: 'es2022' },
  // `fs.allow`: bảng mẫu hiệu ứng nằm ở `themes/effect-presets.json`, ngoài `web/` (GĐ1d18)
  server: { host: '127.0.0.1', port: 5173, fs: { allow: ['..'] }, proxy: { '/v1': api, '/healthz': api, '/readyz': api } },
  test: { environment: 'jsdom', globals: true, setupFiles: ['tests/setup.ts'], include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'] },
})
