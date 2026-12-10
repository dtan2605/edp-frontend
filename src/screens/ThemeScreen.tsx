import { AlertCircle, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { apiErrorMessage, errorMessage } from '../api/errors'
import { ApiError } from '../api/http'
import { getJob, isJobFinished } from '../api/jobs'
import { isPersonal, themeName, type PersonalSaved, type ThemeMatch } from '../api/themes'
import { startAutoEdit } from '../api/recipes'
import { AppShell } from '../components/AppShell'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DescribeTheme } from '../components/DescribeTheme'
import { PersonalThemeActions } from '../components/PersonalThemeActions'
import { ThemeCard } from '../components/ThemeCard'
import { stepsForImage } from '../components/WorkflowBar'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { useImage } from '../state/useImage'
import { usePageTitle } from '../state/usePageTitle'
import { usePolled } from '../state/usePolled'
import { useThemes } from '../state/useThemes'
import { useToast } from '../state/Toast'

/**
 * Bước ② Chọn chủ đề (spec GĐ1d6b mục 4.1): 5 thẻ xem trước trên ảnh của người dùng, chọn một thẻ rồi **Apply theme** (auto-edit, job chạy nền, 6 đến 24 giây),
 * xong thì sang bước ③. Ảnh đã có chỉnh tay thì hỏi xác nhận rồi gửi lại với `force`.
 */
export function ThemeScreen() {
  const { id = '' } = useParams()
  const { t, tk, lang } = useI18n()
  const { state: auth } = useAuth()
  const notify = useToast()
  const navigate = useNavigate()
  const { state: img } = useImage(id)
  const { themes, error: themesError, reload: reloadThemes } = useThemes()
  const mine = themes ? themes.filter(isPersonal) : []
  usePageTitle(t('theme.page'))

  const [selected, setSelected] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [confirmForce, setConfirmForce] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const job = usePolled(jobId, getJob, isJobFinished)

  const email = auth.status === 'authed' ? auth.user.email : ''
  const image = img.status === 'ready' ? img.image : null

  // ảnh không tồn tại hoặc chưa sẵn sàng: về Thư viện kèm thông báo
  useEffect(() => {
    if (img.status === 'missing') {
      notify(errorMessage(tk, 'NOT_FOUND'), 'error')
      navigate('/library', { replace: true })
    } else if (img.status === 'ready' && img.image.status !== 'ready') {
      notify(errorMessage(tk, 'IMAGE_NOT_READY'), 'error')
      navigate('/library', { replace: true })
    }
  }, [img, navigate, notify, tk])

  // chọn sẵn chủ đề đang áp (nếu có), một lần
  const currentThemeId = image?.theme?.id ?? null
  useEffect(() => {
    if (currentThemeId) setSelected((cur) => cur ?? currentThemeId)
  }, [currentThemeId])

  // kết quả job auto-edit
  useEffect(() => {
    const j = job.data
    if (j?.status === 'done') {
      navigate(`/images/${encodeURIComponent(id)}/result`)
    } else if (j?.status === 'failed') {
      setFailure(t('theme.failed', { code: j.error_code ?? 'AUTO_EDIT_FAILED' }))
      setJobId(null)
    }
  }, [job.data, id, navigate, t])
  useEffect(() => {
    if (job.error) {
      setFailure(apiErrorMessage(tk, job.error))
      setJobId(null)
    }
  }, [job.error, tk])

  const start = async (force: boolean) => {
    if (!selected) return
    setStarting(true)
    setFailure(null)
    try {
      const r = await startAutoEdit(id, selected, force)
      setJobId(r.job_id)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RECIPE_HAS_MANUAL_EDITS') setConfirmForce(true)
      else setFailure(apiErrorMessage(tk, e))
    } finally {
      setStarting(false)
    }
  }

  const busy = starting || jobId !== null

  // chủ đề vừa tạo từ mô tả: làm mới danh sách, chọn sẵn (chưa áp; người dùng bấm Apply)
  const onDescribedSaved = (saved: PersonalSaved) => {
    reloadThemes()
    setSelected(saved.id)
    notify(tk('describe.saved', { name: themeName(saved, lang) }), 'success')
  }

  // mô tả khớp chủ đề đã có: chọn sẵn thẻ đó (chưa áp; người dùng bấm Apply)
  const onMatchedExisting = (m: ThemeMatch) => {
    setSelected(m.id)
    notify(tk('describe.matchSelected', { name: themeName(m, lang) }), 'success')
  }

  return (
    <AppShell email={email} current={2} steps={stepsForImage(image)}>
      <div className="page-head">
        <h1 className="page-title">{t('theme.title')}</h1>
        {image ? <span className="page-count">{image.filename}</span> : null}
      </div>
      <p className="hint">{t('theme.hint')}</p>

      {failure ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {failure}
        </div>
      ) : null}
      {busy ? (
        <div className="banner" role="status">
          <Loader2 aria-hidden="true" size={16} className="spin" />
          {t('theme.applying')}
        </div>
      ) : null}

      {img.status === 'loading' || (!themes && !themesError) ? <p role="status">{t('common.loading')}</p> : null}
      {img.status === 'error' || themesError ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          <span>{apiErrorMessage(tk, img.status === 'error' ? img.error : themesError)}</span>
          <button type="button" className="button" onClick={reloadThemes}>
            {t('common.retry')}
          </button>
        </div>
      ) : null}

      {image && themes ? (
        <>
          <fieldset className="theme-group" disabled={busy}>
            <legend className="section-title">{t('theme.group')}</legend>
            <ul className="theme-grid">
              {themes.filter((th) => !isPersonal(th)).map((th) => (
                <ThemeCard key={th.id} imageId={image.id} imageName={image.filename} theme={th} selected={selected === th.id} current={currentThemeId === th.id} disabled={busy} onSelect={() => setSelected(th.id)} />
              ))}
            </ul>
          </fieldset>
          {mine.length > 0 ? (
            <fieldset className="theme-group" disabled={busy}>
              <legend className="section-title">{t('theme.mine')}</legend>
              <ul className="theme-grid">
                {mine.map((th) => (
                  <ThemeCard
                    key={th.id}
                    imageId={image.id}
                    imageName={image.filename}
                    theme={th}
                    selected={selected === th.id}
                    current={currentThemeId === th.id}
                    disabled={busy}
                    onSelect={() => setSelected(th.id)}
                    lazy
                    actions={
                      <PersonalThemeActions
                        theme={th}
                        onChanged={reloadThemes}
                        onDeleted={(id) => {
                          reloadThemes()
                          setSelected((cur) => (cur === id ? null : cur))
                        }}
                      />
                    }
                  />
                ))}
              </ul>
            </fieldset>
          ) : null}
          <div className="theme-actions">
            <button type="button" className="button button-primary" disabled={!selected || busy} onClick={() => void start(false)}>
              {t('theme.apply')}
            </button>
            {!selected ? <span className="field-hint">{t('theme.noneSelected')}</span> : null}
            <Link to="/library" className="button button-quiet">
              {t('theme.backLibrary')}
            </Link>
          </div>
          <DescribeTheme lang={lang} onSaved={onDescribedSaved} onUseExisting={onMatchedExisting} />
        </>
      ) : null}

      <ConfirmDialog
        open={confirmForce}
        title={t('theme.manualTitle')}
        confirmLabel={t('theme.manualConfirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          setConfirmForce(false)
          void start(true)
        }}
        onCancel={() => setConfirmForce(false)}
      >
        <p>{t('theme.manualBody')}</p>
      </ConfirmDialog>
    </AppShell>
  )
}
