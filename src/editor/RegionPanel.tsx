import { Loader2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useI18n } from '../i18n'
import type { Recipe } from './recipeEdit'
import { RegionHsl } from './RegionHsl'
import { canCreateLayer, extraRegionLayers, findRegionLayer, getRegionValue, isArea, regionOff, regionSpec, type RegionKey, type Target } from './regions'
import { Slider } from './Slider'

interface Props {
  recipe: Recipe
  target: Target
  /** Mặt nạ AI đang được tải (chưa chỉnh được); vùng tự vẽ không cần. */
  finding: boolean
  onDrag: (key: RegionKey, v: number) => void
  onCommit: () => void
  onSet: (key: RegionKey, v: number) => void
  onReset: (key: RegionKey) => void
  onToggle: (enabled: boolean) => void
  onRemove: () => void
  /** Vùng tự vẽ: tên hiện tại (có thể rỗng) và đổi tên. */
  areaName?: string
  onRename?: (name: string) => void
}

const KEYS: RegionKey[] = ['exposure', 'temp', 'saturation', 'vibrance', 'opacity']

/**
 * Bảng chỉnh theo vùng (spec GĐ1d6c3a mục 3, GĐ1d6c3c mục 3.4): Exposure, Warmth, Saturation, Vibrance, nhóm HSL (8 dải), Opacity, Bật/Tắt vùng, Xóa. Giá trị đọc từ lớp của đích (kể cả lớp `auto-*`); vùng AI chưa có lớp thì hiện mặc định
 * và lớp được tạo ở lần chỉnh đầu. Vùng tự vẽ (GĐ1d6c3b) có thêm ô đổi tên.
 */
export function RegionPanel({ recipe, target, finding, onDrag, onCommit, onSet, onReset, onToggle, onRemove, areaName, onRename }: Props) {
  const { t } = useI18n()
  if (finding) {
    return (
      <p className="result-status" role="status">
        <Loader2 aria-hidden="true" size={18} className="spin" />
        {t('editor.region.finding')}
      </p>
    )
  }
  const layer = findRegionLayer(recipe, target)
  const enabled = layer !== null && layer.enabled !== false
  const off = regionOff(recipe, target)
  const extra = extraRegionLayers(recipe, target)
  const blocked = layer === null && !canCreateLayer(recipe)
  const label = (k: 'exposure' | 'temp' | 'saturation' | 'vibrance' | 'opacity') => (k === 'temp' || k === 'opacity' ? t(`editor.region.${k}`) : t(`editor.control.${k}`))
  return (
    <div className="region-panel" data-region={isArea(target) ? 'area' : target}>
      {onRename !== undefined && areaName !== undefined ? <AreaName name={areaName} onRename={onRename} /> : null}
      {KEYS.filter((k): k is 'exposure' | 'temp' | 'saturation' | 'vibrance' => k !== 'opacity').map((k) => (
        <Slider key={k} spec={regionSpec(k)} label={label(k)} value={getRegionValue(recipe, target, k)} disabled={blocked} onDrag={(v) => onDrag(k, v)} onCommit={onCommit} onSet={(v) => onSet(k, v)} onReset={() => onReset(k)} />
      ))}
      <RegionHsl recipe={recipe} target={target} disabled={blocked} onDrag={onDrag} onCommit={onCommit} onSet={onSet} onReset={onReset} />
      <Slider spec={regionSpec('opacity')} label={label('opacity')} value={getRegionValue(recipe, target, 'opacity')} disabled={blocked} onDrag={(v) => onDrag('opacity', v)} onCommit={onCommit} onSet={(v) => onSet('opacity', v)} onReset={() => onReset('opacity')} />
      {off ? (
        <p className="field-hint" role="status">
          {t(off === 'disabled' ? 'editor.region.off' : 'editor.region.opacityZero')}
        </p>
      ) : null}
      {blocked ? (
        <p className="field-hint" role="status">
          {t('editor.region.limit')}
        </p>
      ) : null}
      {extra > 0 ? <p className="field-hint">{t('editor.region.extra', { n: extra })}</p> : null}
      <div className="region-actions">
        <button type="button" className="button" aria-pressed={enabled} disabled={layer === null} onClick={() => onToggle(!enabled)}>
          {t('editor.region.enabled')}
        </button>
        <button type="button" className="button" disabled={layer === null} onClick={onRemove}>
          {isArea(target) ? t('editor.area.remove') : t('editor.region.remove')}
        </button>
      </div>
      <p className="field-hint">{t('editor.region.note')}</p>
    </div>
  )
}

/** Ô đổi tên vùng tự vẽ: lưu khi rời ô hoặc nhấn Enter (một bước Undo), Esc hủy. */
function AreaName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const { t } = useI18n()
  const id = useId()
  const [text, setText] = useState(name)
  useEffect(() => setText(name), [name])
  const commit = () => {
    if (text.trim() !== name) onRename(text)
  }
  return (
    <div className="area-name">
      <label htmlFor={id}>{t('editor.area.name')}</label>
      <input
        id={id}
        type="text"
        value={text}
        maxLength={60}
        placeholder={t('editor.area.namePlaceholder')}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            setText(name)
          }
        }}
      />
    </div>
  )
}
