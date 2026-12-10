/**
 * Vé MFA dùng một lần của bước đăng nhập thứ hai (spec GĐ1d23 mục 9): chỉ nằm trong
 * `sessionStorage` của tab, không lên URL và không vào `localStorage`.
 */
const KEY = 'edp.mfa'

export interface PendingMfa {
  ticket: string
  setup: boolean
}

export function savePendingMfa(p: PendingMfa): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* trình duyệt chặn lưu trữ: màn MFA vẫn dùng được nếu vừa chuyển trang trong cùng phiên */
  }
}

export function readPendingMfa(): PendingMfa | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<PendingMfa>
    if (typeof v.ticket !== 'string' || !v.ticket) return null
    return { ticket: v.ticket, setup: v.setup === true }
  } catch {
    return null
  }
}

export function clearPendingMfa(): void {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    /* bỏ qua */
  }
}
