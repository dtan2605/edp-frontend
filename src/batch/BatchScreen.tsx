import { AlertCircle, AlertTriangle, Download, ImageOff, RotateCw } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toPlan, cancelBatch, getBatch, isBatchFinished, retryBatchItem, type BatchDetail, type BatchItem, type BatchReport } from '../api/batches'
import { apiErrorMessage, errorMessage } from '../api/errors'
import { thumbnailUrl } from '../api/images'
import { AiPlanView } from '../editor/AiPlanView'
import { AppShell } from '../components/AppShell'
import { useI18n, type Key } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { useThemes } from '../state/useThemes'
import { usePageTitle } from '../state/usePageTitle'
import { usePolled } from '../state/usePolled'
import { useToast } from '../state/Toast'
import { themeName } from '../api/themes'

/** Câu mô tả cảnh mà mô hình thị giác thấy, một dòng (các trường rỗng bỏ qua). */
export function visionLine(v: BatchReport['vision']): string {
  if (!v) return ''
  return [v.scene, v.time_of_day, v.main_light, v.subject, v.background, v.mood]
    .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
    .join(' · ')
}

/** Một ảnh của lô: dòng gọn (thumbnail sau khi xong, tên, trạng thái, Cần xem), mở ra để xem chi tiết. Đọc báo cáo phòng thủ. */
function BatchRow({
  item,
  themeId,
  themeLabel,
  open,
  onToggle,
  onRerun,
}: {
  item: BatchItem
  themeId: string | null
  themeLabel: string
  open: boolean
  onToggle: () => void
  onRerun: () => void
}) {
  const { t, tk } = useI18n()
  const panelId = useId()
  const rep = item.report ?? null
  const attention = Array.isArray(rep?.attention) ? rep.attention : []
  const vision = visionLine(rep?.vision)
  const ai = rep?.ai ?? null
  const rounds = Array.isArray(rep?.theme?.adapt?.rounds) ? rep.theme.adapt.rounds.length : 0
  const finished = item.status === 'done' || item.status === 'failed'
  const toggleLabel = open ? t('batch.collapse') : t('batch.expand')

  return (
    <li className="batch-row" data-status={item.status}>
      <div className="batch-row-head">
        {item.status === 'done' ? (
          <img className="batch-thumb" src={thumbnailUrl(item.image_id)} alt="" loading="lazy" decoding="async" width={64} height={43} />
        ) : (
          <span className="batch-thumb batch-thumb-empty" aria-hidden="true">
            <ImageOff size={18} />
          </span>
        )}
        <span className="batch-name" title={item.filename}>
          {item.filename}
        </span>
        <span className="batch-state">{t(`batch.item.${item.status}` as Key)}</span>
        {attention.length > 0 ? (
          <span className="batch-flag">
            <AlertTriangle aria-hidden="true" size={14} />
            {t('batch.needsLook')}
          </span>
        ) : null}
        <button type="button" className="button button-quiet" aria-expanded={open} aria-controls={panelId} aria-label={`${toggleLabel} ${item.filename}`} onClick={onToggle}>
          {toggleLabel}
        </button>
      </div>

      <div id={panelId} className="batch-row-body" hidden={!open}>
        {item.status === 'queued' || item.status === 'running' ? <p className="field-hint">{t('batch.waiting')}</p> : null}
        {item.status === 'failed' ? (
          <p className="banner banner-error" role="status">
            {errorMessage(tk, item.error_code ?? 'GENERIC')}
          </p>
        ) : null}

        {vision !== '' ? (
          <section>
            <h3 className="batch-sub">{t('batch.aiSees')}</h3>
            <p>{vision}</p>
          </section>
        ) : null}

        {item.status === 'done' ? (
          <section>
            <h3 className="batch-sub">{t('batch.whatDone')}</h3>
            <ul className="command-list">
              {themeId ? <li>{t('batch.doneTheme', { theme: themeLabel })}</li> : null}
              {rounds > 0 ? <li>{t('batch.doneRounds', { n: rounds })}</li> : null}
            </ul>
            {ai ? <AiPlanView plan={toPlan(ai)} /> : null}
            {!themeId && rounds === 0 && !ai ? <p className="field-hint">{t('batch.doneNothing')}</p> : null}
            {!rep ? <p className="field-hint">{t('batch.noReport')}</p> : null}
          </section>
        ) : null}

        {attention.length > 0 ? (
          <section>
            <h3 className="batch-sub">{t('batch.attention')}</h3>
            <ul className="command-list">
              {attention.map((a, i) => (
                <li key={`${i}-${a}`}>{a}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {finished ? (
          <div className="batch-actions">
            {item.status === 'done' ? (
              <Link className="button" to={`/images/${encodeURIComponent(item.image_id)}/result`}>
                {t('batch.open')}
              </Link>
            ) : null}
            <button type="button" className="button" onClick={onRerun}>
              <RotateCw aria-hidden="true" size={16} />
              {t('batch.rerun')}
            </button>
          </div>
        ) : null}
      </div>
    </li>
  )
}

/**
 * Trang lô `/batches/:id` (spec GĐ1d19 mục 5): tiến độ, hủy, xuất các ảnh đã xong, danh sách ảnh mở rộng được.
 * Trạng thái hỏi lại mỗi 2 giây khi lô còn chạy (usePolled dừng khi lô xong). Sau khi hủy, `nonce` đổi để hỏi lại ngay.
 */
export function BatchScreen() {
  const { id = '' } = useParams()
  const { t, tk, lang } = useI18n()
  const { state: auth } = useAuth()
  const navigate = useNavigate()
  const notify = useToast()
  const { themes } = useThemes()
  usePageTitle(t('batch.page'))

  const [nonce, setNonce] = useState(0)
  // fetcher bỏ qua khóa: `nonce` chỉ để usePolled hỏi lại ngay sau khi hủy hoặc chạy lại
  const poll = usePolled<BatchDetail>(`${id}#${nonce}`, () => getBatch(id), isBatchFinished)
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set())
  const [cancelling, setCancelling] = useState(false)

  const batch = poll.data
  const email = auth.status === 'authed' ? auth.user.email : ''
  const items = batch?.items ?? []
  const finishedCount = batch ? batch.done + batch.failed : 0
  const active = batch?.status === 'queued' || batch?.status === 'running'
  const exportIds = items.filter((i) => i.status === 'done').map((i) => i.image_id)
  const themeLabel = (tid: string) => {
    const th = (themes ?? []).find((x) => x.id === tid)
    return th ? themeName(th, lang) : tid
  }

  const toggle = (imageId: string) =>
    setOpenIds((s) => {
      const n = new Set(s)
      if (n.has(imageId)) n.delete(imageId)
      else n.add(imageId)
      return n
    })

  const cancel = async () => {
    setCancelling(true)
    try {
      await cancelBatch(id)
      setNonce((n) => n + 1)
      notify(t('batch.cancelledToast'), 'success')
    } catch (e) {
      notify(apiErrorMessage(tk, e), 'error')
    } finally {
      setCancelling(false)
    }
  }

  const rerun = async (imageId: string) => {
    try {
      const r = await retryBatchItem(id, imageId)
      navigate(`/batches/${encodeURIComponent(r.batch_id)}`)
    } catch (e) {
      notify(apiErrorMessage(tk, e), 'error')
    }
  }

  return (
    <AppShell email={email}>
      <div className="page-head">
        <h1 className="page-title">{t('batch.screenTitle')}</h1>
        {batch ? <span className="page-count">{t(`batch.status.${batch.status}` as Key)}</span> : null}
      </div>

      {poll.error ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {apiErrorMessage(tk, poll.error)}
        </div>
      ) : null}
      {!batch && !poll.error ? <p role="status">{t('common.loading')}</p> : null}

      {batch ? (
        <>
          <section className="batch-head" aria-labelledby="batch-progress-title">
            <h2 id="batch-progress-title" className="section-title">
              {t('batch.progress')}
            </h2>
            <progress className="batch-progress" max={Math.max(batch.total, 1)} value={finishedCount} aria-labelledby="batch-progress-title" />
            <p aria-live="polite">{t('batch.progressText', { done: finishedCount, total: batch.total })}</p>
            <p className="field-hint">
              {batch.theme_id ? t('batch.themeLine', { theme: themeLabel(batch.theme_id) }) : t('batch.keepLook')}
              {batch.command ? ` · ${t('batch.requestLine', { text: batch.command })}` : ''}
            </p>
            <div className="batch-actions">
              {active ? (
                <button type="button" className="button button-danger" disabled={cancelling} onClick={() => void cancel()}>
                  {t('batch.cancel')}
                </button>
              ) : null}
              <button type="button" className="button button-primary" disabled={exportIds.length === 0} onClick={() => navigate(`/export?${exportIds.map((i) => `image=${encodeURIComponent(i)}`).join('&')}`)}>
                <Download aria-hidden="true" size={16} />
                {t('batch.exportAll')}
              </button>
              {exportIds.length === 0 ? <p className="field-hint">{t('batch.exportNone')}</p> : null}
            </div>
          </section>

          <ul className="batch-list" aria-label={t('batch.items')}>
            {items.map((it) => (
              <BatchRow
                key={it.image_id}
                item={it}
                themeId={batch.theme_id}
                themeLabel={batch.theme_id ? themeLabel(batch.theme_id) : ''}
                open={openIds.has(it.image_id)}
                onToggle={() => toggle(it.image_id)}
                onRerun={() => void rerun(it.image_id)}
              />
            ))}
          </ul>
        </>
      ) : null}
    </AppShell>
  )
}
