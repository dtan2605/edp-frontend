import { AlertCircle, CheckCircle2, Download, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { apiErrorMessage, errorMessage } from '../api/errors'
import { createExport, downloadUrl, getExport, isExportFinished, type ExportFormat } from '../api/exports'
import { ApiError } from '../api/http'
import { getImage, type ImageItem } from '../api/images'
import { AppShell } from '../components/AppShell'
import { useI18n } from '../i18n'
import { buildBody, CUBE_SIZE_MAX, CUBE_SIZE_MIN, DEFAULT_FORM, exclusionOf, FORMATS, hasQuality, MAX_EXPORT_IMAGES, MIN_LONG_EDGE, setFormat, SPACES, spacesFor, validate, type Exclusion, type ExportForm, type FormError } from '../lib/exportOptions'
import { useAuth } from '../state/AuthContext'
import { usePageTitle } from '../state/usePageTitle'
import { usePolled } from '../state/usePolled'

const LOAD_CONCURRENCY = 6

/** Nạp các ảnh theo mã (nhóm nhỏ song song); ảnh không tồn tại là `null`. */
function useImages(ids: string[]) {
  const key = ids.join(',')
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; items: Array<{ id: string; image: ImageItem | null }> } | { status: 'error'; error: ApiError }>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })
    ;(async () => {
      const items: Array<{ id: string; image: ImageItem | null }> = []
      for (let i = 0; i < ids.length; i += LOAD_CONCURRENCY) {
        const part = await Promise.all(
          ids.slice(i, i + LOAD_CONCURRENCY).map(async (id) => {
            try {
              return { id, image: await getImage(id) }
            } catch (e) {
              if (e instanceof ApiError && e.code === 'NOT_FOUND') return { id, image: null }
              throw e
            }
          }),
        )
        items.push(...part)
      }
      if (!cancelled) setState({ status: 'ready', items })
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', error: e instanceof ApiError ? e : new ApiError('NETWORK', 0) })
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state
}

/**
 * Bước ④ Xuất (spec GĐ1d6b mục 4.1 và 4.4): một trang cho 1 đến 100 ảnh (`?image=<id>&image=<id>`), tùy chọn theo quy tắc của API, theo dõi job, tải về.
 * Ảnh chưa có Recipe (hoặc chưa xong, hoặc không còn) bị loại khỏi danh sách với lý do, vì API từ chối cả yêu cầu nếu lẫn ảnh như vậy.
 */
export function ExportScreen() {
  const [params] = useSearchParams()
  const { t, tk, bytes, date } = useI18n()
  const { state: auth } = useAuth()
  usePageTitle(t('export.page'))
  const ids = useMemo(() => Array.from(new Set(params.getAll('image').filter(Boolean))), [params])
  const imgs = useImages(ids)

  const [form, setForm] = useState<ExportForm>(DEFAULT_FORM)
  const [exportId, setExportId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const poll = usePolled(exportId, getExport, isExportFinished)

  const email = auth.status === 'authed' ? auth.user.email : ''
  const eligible: ImageItem[] = []
  const excluded: Array<{ id: string; name: string; why: Exclusion }> = []
  if (imgs.status === 'ready') {
    for (const it of imgs.items) {
      const why = exclusionOf(it.image)
      if (why === null && it.image) eligible.push(it.image)
      else if (why) excluded.push({ id: it.id, name: it.image?.filename ?? it.id, why })
    }
  }
  const errors = validate(form)
  const tooMany = eligible.length > MAX_EXPORT_IMAGES
  const info = poll.data
  const running = submitting || (exportId !== null && !poll.error && (!info || !isExportFinished(info)))

  const start = async () => {
    setSubmitting(true)
    setFailure(null)
    try {
      const r = await createExport(buildBody(eligible.map((i) => i.id), form))
      setExportId(r.export_id)
    } catch (e) {
      setFailure(apiErrorMessage(tk, e))
    } finally {
      setSubmitting(false)
    }
  }

  const errText = (e: FormError) => t(`export.error.${e}`)
  const fieldError = (e: FormError) => (errors.includes(e) ? errText(e) : null)

  return (
    <AppShell email={email}>
      <div className="page-head">
        <h1 className="page-title">{t('export.title')}</h1>
        {imgs.status === 'ready' ? <span className="page-count">{t('export.count', { n: eligible.length })}</span> : null}
      </div>

      {imgs.status === 'loading' ? <p role="status">{t('common.loading')}</p> : null}
      {imgs.status === 'error' ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {apiErrorMessage(tk, imgs.error)}
        </div>
      ) : null}

      {imgs.status === 'ready' ? (
        <>
          {ids.length === 0 ? <p className="hint">{t('export.none')}</p> : null}

          {excluded.length > 0 ? (
            <section className="export-excluded" aria-labelledby="ex-title">
              <h2 id="ex-title" className="section-title">
                {t('export.excluded')}
              </h2>
              <ul>
                {excluded.map((x) => (
                  <li key={x.id}>
                    <span className="export-name">{x.name}</span> — {t(`export.reason.${x.why}`)}
                    {x.why === 'noRecipe' ? (
                      <>
                        {' '}
                        <Link to={`/images/${encodeURIComponent(x.id)}/theme`}>{t('export.chooseTheme')}</Link>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {eligible.length > 0 ? (
            <section aria-labelledby="ph-title">
              <h2 id="ph-title" className="section-title">
                {t('export.photos', { n: eligible.length })}
              </h2>
              <ul className="export-list">
                {eligible.map((i) => (
                  <li key={i.id}>{i.filename}</li>
                ))}
              </ul>
            </section>
          ) : ids.length > 0 ? (
            <p className="hint">{t('export.none')}</p>
          ) : null}
          {tooMany ? (
            <div className="banner banner-error" role="alert">
              <AlertCircle aria-hidden="true" size={16} />
              {t('export.tooMany', { max: MAX_EXPORT_IMAGES })}
            </div>
          ) : null}

          {eligible.length > 0 ? (
            <form
              className="export-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault()
                if (errors.length === 0 && !tooMany && !running) void start()
              }}
            >
              <fieldset disabled={running}>
                <legend className="section-title">{t('export.options')}</legend>

                <div className="field">
                  <span className="field-label" id="fmt-label">
                    {t('export.format')}
                  </span>
                  <div className="choices" role="radiogroup" aria-labelledby="fmt-label">
                    {FORMATS.map((f: ExportFormat) => (
                      <label key={f} className="choice">
                        <input type="radio" name="format" value={f} checked={form.format === f} onChange={() => setForm((cur) => setFormat(cur, f))} />
                        {t(`export.format.${f}`)}
                      </label>
                    ))}
                  </div>
                  <p className="field-hint">{t('export.formatHint')}</p>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="space">
                    {t('export.space')}
                  </label>
                  <select id="space" value={form.colorSpace} onChange={(e) => setForm({ ...form, colorSpace: e.target.value as ExportForm['colorSpace'] })}>
                    {SPACES.map((s) => (
                      <option key={s} value={s} disabled={!spacesFor(form.format).includes(s)}>
                        {t(`export.space.${s}`)}
                      </option>
                    ))}
                  </select>
                  {spacesFor(form.format).length < SPACES.length ? <p className="field-hint">{t('export.spaceHint')}</p> : null}
                </div>

                {hasQuality(form.format) ? (
                  <div className="field">
                    <label className="field-label" htmlFor="quality">
                      {t('export.quality')}
                    </label>
                    <input id="quality" type="number" inputMode="numeric" min={1} max={100} value={form.quality} aria-invalid={fieldError('quality') ? 'true' : undefined} aria-describedby={fieldError('quality') ? 'quality-err' : undefined} onChange={(e) => setForm({ ...form, quality: e.target.value })} />
                    {fieldError('quality') ? (
                      <p id="quality-err" className="form-error" role="alert">
                        {fieldError('quality')}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="field">
                  <label className="field-label" htmlFor="edge">
                    {t('export.maxEdge')}
                  </label>
                  <input id="edge" type="number" inputMode="numeric" min={MIN_LONG_EDGE} value={form.maxLongEdge} aria-invalid={fieldError('maxLongEdge') ? 'true' : undefined} aria-describedby="edge-hint" onChange={(e) => setForm({ ...form, maxLongEdge: e.target.value })} />
                  <p id="edge-hint" className="field-hint">
                    {fieldError('maxLongEdge') ?? t('export.maxEdgeHint', { min: MIN_LONG_EDGE })}
                  </p>
                </div>

                <div className="field">
                  <label className="choice">
                    <input type="checkbox" checked={form.cube} onChange={(e) => setForm({ ...form, cube: e.target.checked })} />
                    {t('export.cube')}
                  </label>
                  <p className="field-hint">{t('export.cubeHint')}</p>
                  {form.cube ? (
                    <div className="field">
                      <label className="field-label" htmlFor="cube-size">
                        {t('export.cubeSize', { min: CUBE_SIZE_MIN, max: CUBE_SIZE_MAX })}
                      </label>
                      <input id="cube-size" type="number" inputMode="numeric" min={CUBE_SIZE_MIN} max={CUBE_SIZE_MAX} value={form.cubeSize} aria-invalid={fieldError('cubeSize') ? 'true' : undefined} onChange={(e) => setForm({ ...form, cubeSize: e.target.value })} />
                      {fieldError('cubeSize') ? (
                        <p className="form-error" role="alert">
                          {fieldError('cubeSize')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <p className="field-hint">{t('export.later')}</p>
              </fieldset>

              <div className="theme-actions">
                <button type="submit" className="button button-primary" disabled={errors.length > 0 || tooMany || running}>
                  <Download aria-hidden="true" size={16} />
                  {t('export.start')}
                </button>
                <Link to="/library" className="button button-quiet">
                  {t('export.back')}
                </Link>
              </div>
            </form>
          ) : (
            <div className="theme-actions">
              <Link to="/library" className="button">
                {t('export.back')}
              </Link>
            </div>
          )}

          {failure ? (
            <div className="banner banner-error" role="alert">
              <AlertCircle aria-hidden="true" size={16} />
              {failure}
            </div>
          ) : null}
          {poll.error ? (
            <div className="banner banner-error" role="alert">
              <AlertCircle aria-hidden="true" size={16} />
              {apiErrorMessage(tk, poll.error)}
            </div>
          ) : null}

          {exportId && (!info || !isExportFinished(info)) && !poll.error ? (
            <div className="banner" role="status">
              <Loader2 aria-hidden="true" size={16} className="spin" />
              {t('export.running', { done: (info?.progress.done ?? 0) + (info?.progress.failed ?? 0), total: info?.progress.total ?? eligible.length })}
            </div>
          ) : null}

          {info && isExportFinished(info) ? (
            <section className="export-result" aria-live="polite">
              {info.status === 'done' || info.status === 'partial' ? (
                <>
                  <div className="banner banner-ok" role="status">
                    <CheckCircle2 aria-hidden="true" size={16} />
                    {t('export.done')}
                  </div>
                  <p>
                    {t('export.file', { name: info.file_name ?? '', size: bytes(info.size_bytes ?? 0) })} · {t('export.expires', { date: date(info.expires_at) })}
                  </p>
                  <div className="theme-actions">
                    <a className="button button-primary" href={downloadUrl(info.id)}>
                      <Download aria-hidden="true" size={16} />
                      {t('export.download')}
                    </a>
                    <button type="button" className="button" onClick={() => setExportId(null)}>
                      {t('export.again')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="banner banner-error" role="alert">
                    <AlertCircle aria-hidden="true" size={16} />
                    {info.status === 'expired' ? t('export.expired') : t('export.failedAll')}
                  </div>
                  <button type="button" className="button" onClick={() => setExportId(null)}>
                    {t('export.again')}
                  </button>
                </>
              )}
              {info.items.some((i) => i.status === 'failed') ? (
                <>
                  <p>{t('export.partial')}</p>
                  <ul>
                    {info.items
                      .filter((i) => i.status === 'failed')
                      .map((i) => (
                        <li key={i.image_id}>
                          <span className="export-name">{i.filename}</span> — {errorMessage(tk, i.error?.code ?? 'GENERIC')}
                        </li>
                      ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </AppShell>
  )
}
