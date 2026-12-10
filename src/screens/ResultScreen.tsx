import { AlertCircle, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { apiErrorMessage, errorMessage } from '../api/errors'
import { ApiError } from '../api/http'
import { getRecipe, type RecipeEnvelope } from '../api/recipe'
import { themeName } from '../api/themes'
import { AppShell } from '../components/AppShell'
import { ServerPreview } from '../components/ServerPreview'
import { stepsForImage } from '../components/WorkflowBar'
import { EditorWorkspace } from '../editor/EditorWorkspace'
import { FallbackHistory } from '../editor/FallbackHistory'
import { useEngineFactory } from '../editor/engine'
import { useEditorSession } from '../editor/useEditorSession'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { useImage } from '../state/useImage'
import { usePageTitle } from '../state/usePageTitle'
import { useThemes } from '../state/useThemes'
import { useToast } from '../state/Toast'

/**
 * Bước ③ "Review & edit" (spec d6b mục 4.1; d6c1: Editor cơ bản): có WebGPU thì Editor xem trước realtime bằng WASM; không có WebGPU hoặc động cơ lỗi thì
 * ảnh JPEG do máy chủ render như d6b (Trước/Sau, Change theme, Export vẫn dùng được).
 */
export function ResultScreen() {
  const { id = '' } = useParams()
  const { t, tk, lang } = useI18n()
  const { state: auth } = useAuth()
  const notify = useToast()
  const navigate = useNavigate()
  const factory = useEngineFactory()
  const { state: img, reload } = useImage(id)
  const { themes } = useThemes()
  usePageTitle(t('result.page'))

  const email = auth.status === 'authed' ? auth.user.email : ''
  const image = img.status === 'ready' ? img.image : null
  const gpu = factory.available()

  // Recipe hiện tại cho Editor (chỉ cần khi có WebGPU)
  const [env, setEnv] = useState<RecipeEnvelope | null>(null)
  const [envError, setEnvError] = useState<ApiError | null>(null)
  const needEnv = gpu && image !== null && image.status === 'ready' && image.revision >= 1
  useEffect(() => {
    if (!needEnv) return
    let cancelled = false
    getRecipe(id).then(
      (e) => {
        if (!cancelled) setEnv(e)
      },
      (e: unknown) => {
        if (!cancelled) setEnvError(e instanceof ApiError ? e : new ApiError('NETWORK', 0))
      },
    )
    return () => {
      cancelled = true
    }
  }, [needEnv, id])

  // kích thước ảnh gốc (không phải proxy) cho lưới mặt nạ cuối của cọ (spec GĐ1d6c3b mục 5)
  const session = useEditorSession(id, env?.recipe ?? null, factory, image ? { width: image.width ?? 0, height: image.height ?? 0 } : null)

  useEffect(() => {
    if (img.status === 'missing') {
      notify(errorMessage(tk, 'NOT_FOUND'), 'error')
      navigate('/library', { replace: true })
    } else if (img.status === 'ready' && img.image.status !== 'ready') {
      notify(errorMessage(tk, 'IMAGE_NOT_READY'), 'error')
      navigate('/library', { replace: true })
    }
  }, [img, navigate, notify, tk])

  // chưa có Recipe: về bước chọn chủ đề
  if (image && image.status === 'ready' && image.revision < 1) return <Navigate to={`/images/${encodeURIComponent(image.id)}/theme`} replace />

  const theme = image?.theme ? themes?.find((x) => x.id === image.theme?.id) : undefined
  const themeLabel = image?.theme ? (theme ? themeName(theme, lang) : image.theme.id) : ''

  let body = null
  /** Editor đang hiện: khung toàn màn hình, không có tiêu đề trang (spec GĐ1d11b mục 3.1). */
  let editing = false
  if (img.status === 'loading') body = <p role="status">{t('common.loading')}</p>
  else if (img.status === 'error')
    body = (
      <div className="banner banner-error" role="alert">
        <AlertCircle aria-hidden="true" size={16} />
        {apiErrorMessage(tk, img.error)}
      </div>
    )
  else if (image) {
    if (!gpu || session.status === 'nogpu') {
      body = (
        <ServerPreview
          image={image}
          themeLabel={themeLabel}
          notice={
            <>
              <div className="banner banner-warn" role="status">
                <AlertCircle aria-hidden="true" size={16} />
                {t('editor.nogpu')}
              </div>
              <FallbackHistory image={image} onRestored={reload} />
            </>
          }
        />
      )
    } else if (envError) {
      body = (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {apiErrorMessage(tk, envError)}
        </div>
      )
    } else if (session.status === 'error') {
      body = (
        <ServerPreview
          image={image}
          themeLabel={themeLabel}
          notice={
            <>
              <div className="banner banner-error" role="alert">
                <AlertCircle aria-hidden="true" size={16} />
                {t('editor.engineError', { code: session.error.code })}
              </div>
              <FallbackHistory image={image} onRestored={reload} />
            </>
          }
        />
      )
    } else if (session.status === 'ready' && env) {
      editing = true
      body = <EditorWorkspace key={image.id} image={image} initial={env} themeLabel={themeLabel} engine={session.engine} estimate={session.estimate} masks={session.masks} />
    } else {
      body = (
        <p role="status" className="editor-loading">
          <Loader2 aria-hidden="true" size={18} className="spin" />
          {t(`editor.loading.${session.status === 'loading' ? session.step : 'engine'}`)}
        </p>
      )
    }
  }

  return (
    <AppShell email={email} current={3} steps={stepsForImage(image)} compact={editing}>
      {editing ? null : (
        <div className="page-head">
          <h1 className="page-title">{t('result.title')}</h1>
          {image ? <span className="page-count">{image.filename}</span> : null}
        </div>
      )}
      {body}
    </AppShell>
  )
}
