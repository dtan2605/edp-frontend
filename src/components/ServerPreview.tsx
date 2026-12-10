import { AlertCircle, Download, Loader2, Palette } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { thumbnailUrl, type ImageItem } from '../api/images'
import { previewUrl } from '../api/previews'
import { useI18n } from '../i18n'
import { SLOW_MS } from './ThemeCard'
import { BatchBackLink } from '../library/BatchBackLink'

/**
 * Khung ảnh lớn của máy chủ: thumbnail làm ảnh tạm, trạng thái chờ, lỗi. Trạng thái `phase` thuộc về khung này và được đặt lại bằng `key={src}` ở nơi dùng
 * (không dùng `useEffect` để đặt lại: sự kiện `load` của ảnh đã có trong bộ nhớ đệm có thể đến trước effect và bị ghi đè, kẹt ở "đang tải").
 */
function Stage({ image, src, alt, onRetry }: { image: ImageItem; src: string; alt: string; onRetry: () => void }) {
  const { t } = useI18n()
  const [phase, setPhase] = useState<'loading' | 'ok' | 'error'>('loading')
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div className="result-stage">
      {phase !== 'ok' ? <img className="result-placeholder" src={thumbnailUrl(image.id)} alt="" aria-hidden="true" /> : null}
      <img className={`result-img${phase === 'ok' ? '' : ' is-hidden'}`} src={src} alt={alt} decoding="async" onLoad={() => setPhase('ok')} onError={() => setPhase('error')} />
      {phase === 'loading' ? (
        <p className="result-status">
          <Loader2 aria-hidden="true" size={18} className="spin" />
          {slow ? t('result.slow') : t('result.rendering')}
        </p>
      ) : null}
      {phase === 'error' ? (
        <p className="result-status result-status-bad" role="alert">
          <AlertCircle aria-hidden="true" size={18} />
          {t('result.failed')}
          <button type="button" className="button" onClick={onRetry}>
            {t('common.retry')}
          </button>
        </p>
      ) : null}
    </div>
  )
}

/**
 * Xem kết quả bằng ảnh JPEG do máy chủ render (spec d6b mục 4.1): ảnh lớn ~1280 px theo Recipe đã lưu (lần đầu có thể chậm, có thumbnail làm ảnh tạm),
 * Trước/Sau, chủ đề, version, revision, liên kết Change theme và Export. Từ d6c1 dùng làm phương án dự phòng khi trình duyệt không có WebGPU hoặc động cơ lỗi.
 */
export function ServerPreview({ image, themeLabel, notice }: { image: ImageItem; themeLabel: string; notice?: ReactNode }) {
  const { t } = useI18n()
  const [before, setBefore] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const src = `${previewUrl(image.id, { base: before, revision: image.revision })}${attempt ? `&t=${attempt}` : ''}`

  return (
    <div className="result">
      <Stage key={src} image={image} src={src} alt={before ? t('result.beforeAlt', { name: image.filename }) : t('result.alt', { name: image.filename, theme: themeLabel })} onRetry={() => setAttempt((n) => n + 1)} />

      <aside className="result-side">
        {notice}
        <div className="compare" role="group" aria-label={t('result.compare')}>
          <button type="button" className="button" aria-pressed={!before} onClick={() => setBefore(false)}>
            {t('result.after')}
          </button>
          <button type="button" className="button" aria-pressed={before} onClick={() => setBefore(true)}>
            {t('result.before')}
          </button>
        </div>
        <dl className="facts">
          <dt>{t('result.theme')}</dt>
          <dd>{themeLabel}</dd>
          <dt>{t('result.version')}</dt>
          <dd>{image.theme?.version ?? '—'}</dd>
          <dt>{t('result.revision')}</dt>
          <dd>{image.revision}</dd>
        </dl>
        <p className="hint">{t('result.note')}</p>
        <div className="side-actions">
          <BatchBackLink image={image} />
          <Link to={`/images/${encodeURIComponent(image.id)}/theme`} className="button">
            <Palette aria-hidden="true" size={16} />
            {t('result.change')}
          </Link>
          <Link to={`/export?image=${encodeURIComponent(image.id)}`} className="button button-primary">
            <Download aria-hidden="true" size={16} />
            {t('result.export')}
          </Link>
        </div>
      </aside>
    </div>
  )
}
