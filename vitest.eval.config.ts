import { defineConfig } from 'vitest/config'

// Bộ đo chế độ AI (GĐ1d10d Task 5): chạy qua máy chủ thật, không nằm trong `npm test`. Chạy bằng tools/web/run_ai_eval.ps1.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests-eval/**/*.eval.test.ts'],
    testTimeout: 4 * 60 * 60 * 1000,
    hookTimeout: 60 * 1000,
    maxConcurrency: 1,
  },
})
