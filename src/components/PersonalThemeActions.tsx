import { useId, useState } from 'react'
import { apiErrorMessage } from '../api/errors'
import { deletePersonalTheme, themeName, updatePersonalTheme, type Theme } from '../api/themes'
import { useI18n } from '../i18n'
import { ConfirmDialog } from './ConfirmDialog'

interface Props {
  theme: Theme
  onChanged: () => void
  onDeleted: (id: string) => void
}

/**
 * Hành động của một chủ đề cá nhân ở bước ② (spec GĐ1d7a mục 6): đổi tên ngay tại thẻ (Enter lưu, Esc hủy) và xóa qua hộp xác nhận.
 * Lỗi hiện ngay dưới thẻ; hộp đổi tên vẫn mở để sửa.
 */
export function PersonalThemeActions({ theme, onChanged, onDeleted }: Props) {
  const { t, tk, lang } = useI18n()
  const inputId = useId()
  const name = themeName(theme, lang)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const startRename = () => {
    setDraft(name)
    setError(null)
    setEditing(true)
  }

  const rename = async () => {
    setBusy(true)
    setError(null)
    try {
      await updatePersonalTheme(theme.id, { name: draft.trim() })
      setEditing(false)
      onChanged()
    } catch (e) {
      setError(apiErrorMessage(tk, e))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusy(true)
    setError(null)
    try {
      await deletePersonalTheme(theme.id)
      onDeleted(theme.id)
    } catch (e) {
      setError(apiErrorMessage(tk, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="personal-actions">
      {editing ? (
        <>
          <label htmlFor={inputId} className="field-label">
            {t('theme.nameLabel')}
          </label>
          <input
            id={inputId}
            type="text"
            maxLength={60}
            value={draft}
            autoFocus
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void rename()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setEditing(false)
              }
            }}
          />
          <div className="personal-actions-row">
            <button type="button" className="button button-primary" disabled={busy} onClick={() => void rename()}>
              {t('saveTheme.save')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      ) : (
        <div className="personal-actions-row">
          <button type="button" className="button" disabled={busy} onClick={startRename}>
            {t('theme.rename')}
          </button>
          <button type="button" className="button button-danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
            {t('theme.delete')}
          </button>
        </div>
      )}
      {error ? (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmDelete}
        title={t('theme.deleteTitle')}
        confirmLabel={t('theme.delete')}
        cancelLabel={t('common.cancel')}
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      >
        <p>{tk('theme.deleteBody', { name })}</p>
      </ConfirmDialog>
    </div>
  )
}
