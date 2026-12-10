import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../i18n'

type Kind = 'info' | 'success' | 'error'
interface ToastItem {
  id: number
  kind: Kind
  text: string
}

const Ctx = createContext<{ notify: (text: string, kind?: Kind) => void } | null>(null)

/** Thông báo ngắn (xóa xong, kết nối lại…): vùng `aria-live` để trình đọc màn hình đọc được; tự ẩn sau 6 giây, đóng được bằng nút. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [items, setItems] = useState<ToastItem[]>([])
  const next = useRef(1)
  const dismiss = useCallback((id: number) => setItems((cur) => cur.filter((i) => i.id !== id)), [])
  const notify = useCallback(
    (text: string, kind: Kind = 'info') => {
      const id = next.current++
      setItems((cur) => [...cur, { id, kind, text }])
      window.setTimeout(() => dismiss(id), 6000)
    },
    [dismiss],
  )
  const value = useMemo(() => ({ notify }), [notify])
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
        {items.map((i) => (
          <div key={i.id} className={`toast toast-${i.kind}`}>
            <span>{i.text}</span>
            <button type="button" className="icon-button" aria-label={t('common.close')} onClick={() => dismiss(i.id)}>
              <X aria-hidden="true" size={16} />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useToast ngoài ToastProvider')
  return v.notify
}
