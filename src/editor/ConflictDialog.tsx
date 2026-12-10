import { useEffect, useId, useRef } from 'react'
import { useI18n } from '../i18n'

interface Props {
  open: boolean
  latestRevision: number
  onKeepMine: () => void
  onUseLatest: () => void
}

/**
 * Hộp thoại xung đột phiên bản (spec GĐ1d6c1 mục 4.1; 409 `REVISION_CONFLICT`): "Keep mine" hoặc "Use latest". Dùng `<dialog>` gốc; **Esc không đóng** (không có lựa chọn ngầm),
 * focus ban đầu ở "Keep mine" (không làm mất thay đổi của người dùng; revision cũ vẫn nằm trong lịch sử).
 */
export function ConflictDialog({ open, latestRevision, onKeepMine, onUseLatest }: Props) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      keepRef.current?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={(e) => e.preventDefault()}>
      <h2 id={titleId} className="dialog-title">
        {t('editor.conflict.title')}
      </h2>
      <div className="dialog-body">
        <p>{t('editor.conflict.body', { n: latestRevision })}</p>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onUseLatest}>
          {t('editor.conflict.latest')}
        </button>
        <button ref={keepRef} type="button" className="button button-primary" onClick={onKeepMine}>
          {t('editor.conflict.keep')}
        </button>
      </div>
    </dialog>
  )
}
