import { Aperture, Blinds, Camera, Cloud, CloudFog, Eclipse, Film, Flame, Focus, Layers, Leaf, Moon, Palette, Rainbow, Sparkle, Sparkles, Star, Sun, Sunrise, Sunset, Waves, Wind, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useI18n, type Key } from '../i18n'
import { EFFECT_PRESETS, type LookId, type PresetId } from './effectsEdit'

/** Một ô trong bộ chọn: mẫu đơn (`preset`) hoặc nhóm nhiều lớp (`look`); `id` là đuôi khóa dịch (`editor.fx.preset.<id>`). */
export interface PickItem {
  id: string
  group: 'light' | 'look'
  look?: LookId
  preset?: PresetId
}

/** Nhóm thêm vào nhóm Light sau các mẫu đơn (GĐ1d12 Backlight; GĐ1d14 ba nhóm hoa văn). */
const LIGHT_LOOKS: LookId[] = ['backlight', 'leaf', 'window', 'shafts']

/** Mọi mục của bộ chọn theo thứ tự hiện; `sunlight` là nhóm nhiều lớp (mẫu đơn `sunlight` chỉ để đọc Recipe cũ). */
export const PICK_ITEMS: PickItem[] = [
  ...EFFECT_PRESETS.map((p): PickItem => (p.id === 'sunlight' ? { id: 'sunlight', look: 'sunlight', group: p.group } : { id: p.id, preset: p.id, group: p.group })),
  ...LIGHT_LOOKS.map((l): PickItem => ({ id: l, look: l, group: 'light' })),
]

/** Biểu tượng của từng mục (mẫu chưa có thì Sparkles). */
export const ITEM_ICON: Partial<Record<string, LucideIcon>> = {
  sunlight: Sun,
  rim: Aperture,
  halo: Sparkle,
  spotlight: Focus,
  leak: Flame,
  flare: Star,
  vignette: Eclipse,
  fade: CloudFog,
  gradient: Rainbow,
  grain: Layers,
  glow: Sparkles,
  halation: Zap,
  rays: Wind,
  mist: Cloud,
  goldenhour: Sunset,
  bluehour: Moon,
  soft: Waves,
  bgblur: Camera,
  chroma: Palette,
  moody: Film,
  backlight: Sun,
  leaf: Leaf,
  window: Blinds,
  shafts: Sunrise,
}

interface Props {
  /** Đã đủ 12 hiệu ứng: mẫu đơn bị tắt. */
  full: boolean
  /** Nhóm này không đủ chỗ cho cả nhóm: tắt. */
  lookFull: (l: LookId) => boolean
  disabled?: boolean
  onPick: (item: PickItem) => void
  onClose: () => void
  /** Nút mở bộ chọn; tiêu điểm trả về đây khi đóng. */
  returnTo: RefObject<HTMLElement | null>
}

/**
 * Bộ chọn mẫu (GĐ1d16 mục 2f): ngăn phủ trong khung thẻ Effects, có tiêu đề, nút đóng, ô lọc theo tên, hai nhóm Light và Look;
 * mỗi mẫu là nút có biểu tượng, tên và một dòng mô tả. `Esc` đóng, Tab vòng trong ngăn, đóng thì trả tiêu điểm về nút mở.
 */
export function EffectPicker({ full, lookFull, disabled, onPick, onClose, returnTo }: Props) {
  const { t } = useI18n()
  const uid = useId()
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement | null>(null)
  const search = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    search.current?.focus()
    const back = returnTo.current
    return () => back?.focus()
  }, [returnTo])

  const needle = query.trim().toLowerCase()
  const shown = PICK_ITEMS.filter((item) => t(`editor.fx.preset.${item.id}` as Key).toLowerCase().includes(needle))
  const off = (item: PickItem) => disabled === true || (item.look !== undefined ? lookFull(item.look) : full)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !root.current) return
    // bẫy tiêu điểm: Tab cuối quay về đầu, Shift+Tab đầu quay về cuối
    const items = [...root.current.querySelectorAll<HTMLElement>('button:not(:disabled), input')]
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div ref={root} className="fx-picker" role="dialog" aria-label={t('editor.fx.pick.title')} onKeyDown={onKeyDown}>
      <div className="fx-picker-head">
        <p className="fx-title">{t('editor.fx.pick.title')}</p>
        <button type="button" className="button" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      <input ref={search} type="search" aria-label={t('editor.fx.pick.search')} placeholder={t('editor.fx.pick.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      {(['light', 'look'] as const).map((g) => {
        const items = shown.filter((i) => i.group === g)
        return (
          <div key={g} role="group" aria-label={t(`editor.fx.menu.${g}` as Key)} className="fx-pick-group">
            <span className="fx-grid-title">{t(`editor.fx.menu.${g}` as Key)}</span>
            <div className="fx-pick-list">
              {items.map((item) => {
                const Icon = ITEM_ICON[item.id] ?? Sparkles
                const nameId = `${uid}-n-${item.id}`
                const descId = `${uid}-d-${item.id}`
                return (
                  <div key={item.id} className="fx-pick-item">
                    <button type="button" className="fx-pick" disabled={off(item)} aria-describedby={descId} onClick={() => onPick(item)}>
                      <Icon aria-hidden="true" size={18} />
                      <span id={nameId} className="fx-pick-name">
                        {t(`editor.fx.preset.${item.id}` as Key)}
                      </span>
                    </button>
                    {/* GĐ1d16: mô tả nằm ngoài nút (tên truy cập = chữ trong nút, axe label-content-name-mismatch), phủ lên nút bằng CSS và là mô tả qua aria-describedby */}
                    <span id={descId} className="fx-pick-desc" aria-hidden="true">
                      {t(`editor.fx.desc.${item.id}` as Key)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
      {shown.length === 0 ? <p className="field-hint">{t('editor.fx.pick.none')}</p> : null}
    </div>
  )
}
