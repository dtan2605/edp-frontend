import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useI18n } from '../i18n'

/** Sáu thẻ của bảng bên phải (spec GĐ1d11b mục 3.2; thẻ Cắt ảnh GĐ1d22b mục 4): theo việc người dùng muốn làm. */
export type TabId = 'ask' | 'adjust' | 'crop' | 'regions' | 'effects' | 'history'
export const TAB_IDS: TabId[] = ['ask', 'adjust', 'crop', 'regions', 'effects', 'history']

/** Thẻ đã chọn được nhớ trong trình duyệt; không đọc được thì về Ask AI. */
const TAB_KEY = 'edp.editor.tab'
export function readTab(): TabId {
  try {
    const v = window.localStorage.getItem(TAB_KEY)
    return TAB_IDS.includes(v as TabId) ? (v as TabId) : 'ask'
  } catch {
    return 'ask'
  }
}
export function writeTab(tab: TabId) {
  try {
    window.localStorage.setItem(TAB_KEY, tab)
  } catch {
    // không lưu được: chỉ nhớ trong phiên
  }
}

interface Props {
  value: TabId
  onChange: (tab: TabId) => void
  /** Nội dung từng thẻ. Thẻ không chọn vẫn gắn trong DOM (`hidden`) để giữ trạng thái của thành phần con. */
  panels: Record<TabId, ReactNode>
}

/**
 * Bảng sáu thẻ (`role="tablist"`): mũi tên trái/phải, Home/End chuyển thẻ; `Alt+1`..`Alt+6` chuyển thẻ từ bất kỳ đâu trong Editor.
 */
export function InspectorTabs({ value, onChange, panels }: Props) {
  const { t } = useI18n()
  const uid = useId()
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({})

  // Alt+số chuyển thẻ; dùng ref để không gắn lại trình nghe khi hàm đổi
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !/^[1-6]$/.test(e.key)) return
      e.preventDefault()
      changeRef.current(TAB_IDS[Number(e.key) - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const select = (id: TabId) => {
    onChange(id)
    refs.current[id]?.focus()
  }
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (i + 1) % TAB_IDS.length
    else if (e.key === 'ArrowLeft') next = (i - 1 + TAB_IDS.length) % TAB_IDS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TAB_IDS.length - 1
    if (next === null) return
    e.preventDefault()
    select(TAB_IDS[next])
  }

  return (
    <div className="inspector">
      <div role="tablist" aria-label={t('editor.tabs')} className="inspector-tabs">
        {TAB_IDS.map((id, i) => {
          const on = id === value
          return (
            <button
              key={id}
              ref={(el) => {
                refs.current[id] = el
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${id}`}
              aria-selected={on}
              aria-controls={`${uid}-panel-${id}`}
              aria-keyshortcuts={`Alt+${i + 1}`}
              tabIndex={on ? 0 : -1}
              className={`inspector-tab${on ? ' is-selected' : ''}`}
              onClick={() => onChange(id)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {t(`editor.tab.${id}` as const)}
            </button>
          )
        })}
      </div>
      {TAB_IDS.map((id) => (
        <div key={id} role="tabpanel" id={`${uid}-panel-${id}`} aria-labelledby={`${uid}-tab-${id}`} hidden={id !== value} className="inspector-panel">
          {panels[id]}
        </div>
      ))}
    </div>
  )
}
