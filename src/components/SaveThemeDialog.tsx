import { useEffect, useId, useRef, useState } from 'react'
import { apiErrorMessage } from '../api/errors'
import { createPersonalTheme, isPersonal, listThemes, themeName, updatePersonalTheme, type PersonalSaved, type Theme } from '../api/themes'
import type { Recipe } from '../editor/recipeEdit'
import { useI18n } from '../i18n'

interface Props {
  open: boolean
  recipe: Recipe
  onClose: () => void
}

/**
 * Hộp thoại "Lưu thành chủ đề của tôi" (spec GĐ1d7a mục 6): lưu phần toàn cục của Recipe đang mở trong Editor thành chủ đề cá nhân.
 * Nếu Recipe đang dùng một chủ đề cá nhân của chính người dùng thì thêm lựa chọn cập nhật chủ đề đó. Lỗi hiện ngay trong hộp, hộp vẫn mở.
 */
export function SaveThemeDialog({ open, recipe, onClose }: Props) {
  const { t, tk, lang } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const nameId = useId()

  const [current, setCurrent] = useState<Theme | null>(null)
  const [mode, setMode] = useState<'new' | 'update'>('new')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PersonalSaved | null>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  // mở lại: đặt lại trạng thái và tìm chủ đề cá nhân đang áp (nếu có)
  // chỉ đặt lại khi mở hộp (hoặc đổi chủ đề đang áp), không đặt lại khi Recipe đổi do tự lưu
  const themeId = (recipe.theme as { id?: string } | null | undefined)?.id
  useEffect(() => {
    if (!open) return
    setMode('new')
    setName('')
    setError(null)
    setResult(null)
    setSaving(false)
    setCurrent(null)
    let cancelled = false
    listThemes().then(
      (list) => {
        if (cancelled) return
        const found = list.find((th) => isPersonal(th) && th.id === themeId) ?? null
        setCurrent(found)
      },
      () => {
        /* không tải được danh sách: chỉ còn lựa chọn lưu mới */
      },
    )
    return () => {
      cancelled = true
    }
  }, [open, themeId])

  useEffect(() => {
    if (open && !result && mode === 'new') nameRef.current?.focus()
  }, [open, mode, result])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const r = mode === 'update' && current ? await updatePersonalTheme(current.id, { recipe }) : await createPersonalTheme(name.trim(), recipe)
      setResult(r)
    } catch (e) {
      setError(apiErrorMessage(tk, e))
    } finally {
      setSaving(false)
    }
  }

  const droppedText = result && result.dropped.length > 0 ? tk('saveTheme.dropped', { parts: result.dropped.map((p) => tk(`saveTheme.part.${p}`)).join(', ') }) : null
  const updating = mode === 'update' && current !== null
  const canSave = !saving && (updating || name.trim() !== '')

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) onClose()
      }}
    >
      <h2 id={titleId} className="dialog-title">
        {t('saveTheme.title')}
      </h2>
      <div className="dialog-body">
        {result ? (
          <>
            <p role="status">{tk('saveTheme.saved', { name: themeName(result, lang) })}</p>
            {droppedText ? <p className="field-hint">{droppedText}</p> : null}
          </>
        ) : (
          <>
            <p>{t('saveTheme.intro')}</p>
            {current ? (
              <fieldset className="field">
                <label>
                  <input type="radio" name="save-mode" value="new" checked={mode === 'new'} disabled={saving} onChange={() => setMode('new')} /> {t('saveTheme.modeNew')}
                </label>
                <label>
                  <input type="radio" name="save-mode" value="update" checked={mode === 'update'} disabled={saving} onChange={() => setMode('update')} />{' '}
                  {tk('saveTheme.modeUpdate', { name: themeName(current, lang) })}
                </label>
              </fieldset>
            ) : null}
            {!updating ? (
              <div className="field">
                <label htmlFor={nameId}>{t('theme.nameLabel')}</label>
                <input ref={nameRef} id={nameId} type="text" maxLength={60} value={name} disabled={saving} onChange={(e) => setName(e.target.value)} />
              </div>
            ) : null}
            {error ? (
              <div className="banner banner-error" role="alert">
                {error}
              </div>
            ) : null}
          </>
        )}
      </div>
      <div className="dialog-actions">
        {result ? (
          <button type="button" className="button button-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        ) : (
          <>
            <button type="button" className="button" disabled={saving} onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="button button-primary" disabled={!canSave} onClick={() => void save()}>
              {t('saveTheme.save')}
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}
