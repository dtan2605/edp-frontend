/** Có đang gõ trong ô văn bản hay danh sách chọn (không bắt phím tắt). `range`, `radio`, `checkbox` và nút vẫn nhận phím tắt. */
export function typingIn(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable) return true
  return t instanceof HTMLInputElement && !['range', 'radio', 'checkbox', 'button'].includes(t.type)
}
