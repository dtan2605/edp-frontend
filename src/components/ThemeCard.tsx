import { AlertTriangle, Loader2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { themePreviewUrl } from '../api/previews'
import { themeName, type Theme } from '../api/themes'
import { useI18n } from '../i18n'

/** Sau chừng này mili giây chưa xong thì đổi chữ chờ thành "Vẫn đang xử lý…" (xem trước chậm là bình thường: khoảng 9 giây mỗi lần render, spec d6b mục 6). */
export const SLOW_MS = 20000

interface Props {
  imageId: string
  imageName: string
  theme: Theme
  selected: boolean
  /** Chủ đề đang áp cho ảnh (revision mới nhất). */
  current: boolean
  disabled: boolean
  onSelect: () => void
  /** Không tải ảnh xem trước cho đến khi người dùng bấm Preview (chủ đề cá nhân, spec GĐ1d7a mục 2 R9). */
  lazy?: boolean
  /** Nút hành động thêm dưới thẻ (đổi tên, xóa). */
  actions?: ReactNode
}

/**
 * Một thẻ chủ đề ở bước ② (spec d6b mục 4.1): nút radio, ảnh xem trước chủ đề đó trên chính ảnh của người dùng (máy chủ render, có thể chậm), tên theo ngôn ngữ.
 * Đang chờ thì có khung chờ kèm chữ; lỗi thì thông điệp và nút Thử lại. Chọn được ngay cả khi xem trước chưa xong.
 */
export function ThemeCard({ imageId, imageName, theme, selected, current, disabled, onSelect, lazy = false, actions }: Props) {
  const { t, lang } = useI18n()
  const [attempt, setAttempt] = useState(0)
  const [wanted, setWanted] = useState(!lazy)
  // Trạng thái gắn với khóa của ảnh xem trước hiện tại (suy ra, không đặt lại bằng effect): sự kiện `load` của ảnh có sẵn trong bộ nhớ đệm
  // có thể đến trước effect và bị ghi đè, kẹt ở "đang tải".
  const key = `${imageId}|${theme.id}|${theme.version}|${attempt}`
  const [loaded, setLoaded] = useState<{ key: string; phase: 'ok' | 'error' } | null>(null)
  const [slowKey, setSlowKey] = useState('')
  const phase: 'loading' | 'ok' | 'error' = loaded?.key === key ? loaded.phase : 'loading'
  const slow = slowKey === key
  useEffect(() => {
    const timer = window.setTimeout(() => setSlowKey(key), SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [key])

  const name = themeName(theme, lang)
  return (
    <li className={`theme-card${selected ? ' is-selected' : ''}`} data-theme-id={theme.id}>
      <label className="theme-pick">
        <input type="radio" name="theme" value={theme.id} checked={selected} disabled={disabled} onChange={onSelect} />
        <span className="theme-media">
          <img
            src={wanted ? themePreviewUrl(imageId, theme.id, theme.version, attempt) : undefined}
            alt={t('theme.previewAlt', { theme: name, name: imageName })}
            className={phase === 'ok' ? undefined : 'is-hidden'}
            decoding="async"
            onLoad={() => setLoaded({ key, phase: 'ok' })}
            onError={() => setLoaded({ key, phase: 'error' })}
          />
          {phase === 'loading' && wanted ? (
            <span className="theme-status">
              <Loader2 aria-hidden="true" size={18} className="spin" />
              {slow ? t('theme.slow') : t('theme.rendering')}
            </span>
          ) : null}
          {phase === 'error' ? (
            <span className="theme-status theme-status-bad">
              <AlertTriangle aria-hidden="true" size={18} />
              {t('theme.previewFailed')}
            </span>
          ) : null}
        </span>
        <span className="theme-name">
          {name}
          {current ? <span className="badge badge-ready">{t('theme.current')}</span> : null}
        </span>
      </label>
      {phase === 'error' ? (
        <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
          {t('common.retry')}
        </button>
      ) : null}
      {lazy && !wanted ? (
        <button type="button" className="button" onClick={() => setWanted(true)}>
          {t('theme.showPreview')}
        </button>
      ) : null}
      {actions}
    </li>
  )
}
