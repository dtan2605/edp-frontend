import type { Key } from '../i18n'

/** Gợi ý một chạm của ô Ask AI (spec GĐ1d11b mục 3.2 và Task 3). Mỗi gợi ý là câu gửi cho AI như người dùng gõ, không phải hành động cố định. */
export const QUICK_CHIP_KEYS = ['editor.quick.brighten', 'editor.quick.warmer', 'editor.quick.skinGlow', 'editor.quick.blurBg', 'editor.quick.cinematic'] as const satisfies readonly Key[]
export type QuickChipKey = (typeof QUICK_CHIP_KEYS)[number]

/**
 * Chọn tối đa `n` gợi ý theo Recipe hiện tại. Ảnh đã sáng (phơi sáng > 0,5 EV) thì đưa "Sáng hơn" xuống cuối; không đọc được thì thứ tự mặc định.
 * ponytail: chưa dùng báo cáo ảnh (chưa có trước khi gọi AI); khi có thì thay tham số `exposure` bằng báo cáo.
 */
export function pickQuickChips(exposure: number | null, n = 5): QuickChipKey[] {
  const keys = [...QUICK_CHIP_KEYS]
  if (exposure !== null && exposure > 0.5) keys.push(keys.shift()!)
  return keys.slice(0, n)
}
