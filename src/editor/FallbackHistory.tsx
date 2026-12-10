import { History as HistoryIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../api/errors'
import type { ImageItem } from '../api/images'
import { getHistory, restoreRevision, type HistoryItem } from '../api/recipe'
import { useI18n } from '../i18n'
import { useToast } from '../state/Toast'
import { HistoryPanel } from './HistoryPanel'

/** Lịch sử và Restore khi không có Editor (không WebGPU hoặc động cơ lỗi; spec GĐ1d6c1 mục 4.1): khôi phục tạo revision mới rồi báo cho màn hình nạp lại ảnh. */
export function FallbackHistory({ image, onRestored }: { image: ImageItem; onRestored: () => void }) {
  const { t, tk } = useI18n()
  const notify = useToast()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    getHistory(image.id).then(
      (h) => {
        if (!cancelled) setItems(h)
      },
      () => {
        if (!cancelled) setItems([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [open, image.id, image.revision])

  const restore = async (revision: number) => {
    setBusy(true)
    try {
      await restoreRevision(image.id, revision, image.revision)
      onRestored()
    } catch (e) {
      notify(apiErrorMessage(tk, e), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fallback-history">
      <button type="button" className="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <HistoryIcon aria-hidden="true" size={16} />
        {t('editor.history')}
      </button>
      {open ? <HistoryPanel items={items} currentRevision={image.revision} busy={busy} onRestore={(r) => void restore(r)} /> : null}
    </div>
  )
}
