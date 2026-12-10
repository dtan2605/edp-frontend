import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { apiErrorMessage } from '../api/errors'
import { ApiError } from '../api/http'
import { BATCH_COMMAND_MAX, BATCH_MAX_IMAGES, createBatch, type BatchProblem } from '../api/batches'
import type { ImageItem } from '../api/images'
import { isPersonal, themeName } from '../api/themes'
import { useI18n, type Key } from '../i18n'
import en from '../i18n/en.json'
import { useThemes } from '../state/useThemes'

/** Ước tính thời gian mỗi ảnh (spec GĐ1d19 mục 5; số đề xuất của trợ lý, chưa đo). */
export const SECONDS_PER_PHOTO = 40

interface Props {
  open: boolean
  images: ImageItem[]
  imageIds?: string[]
  onClose: () => void
  onStarted: (batchId: string) => void
}

/**
 * Hộp thoại "Edit selected" (spec GĐ1d19 mục 5): chọn chủ đề (hoặc giữ nguyên), câu yêu cầu tùy chọn, ước tính thời gian, cảnh báo ảnh đã chỉnh tay.
 * Lỗi 422 `BATCH_INVALID` hiện từng mục theo mã; lỗi khác hiện theo bảng lỗi chung. Form chỉ có khi hộp mở, nên mỗi lần mở là trạng thái mới.
 */
export function BatchDialog({ open, images, imageIds, onClose, onStarted }: Props) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={(e) => {
      e.preventDefault()
      onClose()
    }}>
      <h2 id={titleId} className="dialog-title">
        {t('batch.dialogTitle', { n: imageIds?.length ?? images.length })}
      </h2>
      {open ? <BatchForm images={images} imageIds={imageIds} onClose={onClose} onStarted={onStarted} /> : null}
    </dialog>
  )
}

function BatchForm({ images, imageIds, onClose, onStarted }: Omit<Props, 'open'>) {
  const { t, tk, lang } = useI18n()
  const { themes, error: themesError } = useThemes()
  const [choice, setChoice] = useState<string | null>(null)
  const [command, setCommand] = useState('')
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<BatchProblem[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const themeFieldId = useId()
  const commandId = useId()
  const hintId = useId()

  const list = themes ?? []
  const builtin = list.filter((th) => !isPersonal(th))
  const mine = list.filter(isPersonal)
  // mặc định là chủ đề có sẵn đầu tiên; "Giữ nguyên" là chọn rỗng
  const theme = choice ?? builtin[0]?.id ?? ''
  const cmd = command.trim()
  const ids = imageIds && imageIds.length > 0 ? imageIds : images.map((i) => i.id)
  const count = ids.length
  const tooMany = count > BATCH_MAX_IMAGES
  const edited = images.some((i) => i.revision >= 1)
  const canStart = !busy && count > 0 && !tooMany && (theme !== '' || cmd !== '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canStart) return
    setBusy(true)
    setProblems([])
    setFailure(null)
    try {
      const r = await createBatch({ image_ids: ids, ...(theme ? { theme_id: theme } : {}), ...(cmd ? { command: cmd } : {}) })
      onStarted(r.batch_id)
    } catch (err) {
      setBusy(false)
      const body = err instanceof ApiError && err.code === 'BATCH_INVALID' ? err.body?.problems : undefined
      if (Array.isArray(body) && body.length > 0) setProblems(body as BatchProblem[])
      else setFailure(apiErrorMessage(tk, err))
    }
  }

  const problemText = (p: BatchProblem) => {
    const name = images.find((i) => i.id === p.image_id)?.filename ?? p.image_id ?? ''
    const key = `batch.problem.${p.code}`
    return key in en ? t(key as Key, { name }) : tk('error.GENERIC_NOREQ', { code: p.code })
  }

  const minutes = Math.max(1, Math.ceil((count * SECONDS_PER_PHOTO) / 60))

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <div className="field">
        <label htmlFor={themeFieldId} className="field-label">
          {t('batch.theme')}
        </label>
        <select id={themeFieldId} value={theme} disabled={busy} onChange={(e) => setChoice(e.target.value)}>
          <option value="">{t('batch.keepLook')}</option>
          {builtin.length > 0 ? (
            <optgroup label={t('theme.group')}>
              {builtin.map((th) => (
                <option key={th.id} value={th.id}>
                  {themeName(th, lang)}
                </option>
              ))}
            </optgroup>
          ) : null}
          {mine.length > 0 ? (
            <optgroup label={t('theme.mine')}>
              {mine.map((th) => (
                <option key={th.id} value={th.id}>
                  {themeName(th, lang)}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        {themesError ? <span className="field-hint">{apiErrorMessage(tk, themesError)}</span> : null}
      </div>

      <div className="field">
        <label htmlFor={commandId} className="field-label">
          {t('batch.command')}
        </label>
        <textarea id={commandId} rows={3} maxLength={BATCH_COMMAND_MAX} value={command} disabled={busy} aria-describedby={hintId} onChange={(e) => setCommand(e.target.value)} />
        <span id={hintId} className="field-hint">
          {t('batch.commandHint')}
        </span>
      </div>

      <p className="field-hint">
        {t('batch.estimate', { seconds: SECONDS_PER_PHOTO })} {t('batch.estimateTotal', { min: minutes })}
      </p>
      {edited ? <p className="banner banner-warn">{t('batch.editedWarning')}</p> : null}
      {tooMany ? <p className="banner banner-error">{t('batch.limit')}</p> : null}

      {problems.length > 0 ? (
        <div className="banner banner-error" role="alert">
          <div>
            <p>{t('batch.problemTitle')}</p>
            <ul>
              {problems.map((p, i) => (
                <li key={`${p.code}-${p.image_id ?? i}`}>{problemText(p)}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {failure ? (
        <div className="banner banner-error" role="alert">
          {failure}
        </div>
      ) : null}

      <div className="dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button button-primary" disabled={!canStart}>
          {busy ? t('batch.starting') : t('batch.start')}
        </button>
      </div>
    </form>
  )
}
