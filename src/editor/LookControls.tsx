import { useRef, useState } from 'react'
import { useI18n, type Key } from '../i18n'
import { EFFECT_LOOKS, lookDirection, scaleLook, setLookDirection, SUN_DIRECTIONS, type LookId } from './effectsEdit'
import type { FxEdit } from './EffectCard'
import type { Recipe, SliderSpec } from './recipeEdit'
import { Slider } from './Slider'

/** Cường độ cả nhóm (GĐ1d13, mục 6): 100 là mẫu gốc; bước là đề xuất của trợ lý. */
const STRENGTH: SliderSpec = { min: 40, max: 160, step: 1, def: 100, digits: 0 }

interface Props {
  recipe: Recipe
  look: LookId
  disabled?: boolean
  onEdit: FxEdit
  onCommit: () => void
}

/**
 * Khối "Hướng mặt trời" của nhóm Sunlight hoặc Backlight (GĐ1d13, mục 6): tám nút hướng (nút đang chọn suy từ điểm của hiệu ứng radial trong nhóm)
 * và thanh cường độ cả nhóm. Mỗi nút là một bước Undo; thanh gửi hệ số thay đổi so với lần trước (nên hiển thị bắt đầu từ 100 mỗi lần mở).
 */
export function LookControls({ recipe, look, disabled, onEdit, onCommit }: Props) {
  const { t } = useI18n()
  const prefix = EFFECT_LOOKS[look].prefix
  const [strength, setStrength] = useState(100)
  const last = useRef(100)
  const current = lookDirection(recipe, look)

  const applyStrength = (v: number, mode: 'drag' | 'set') => {
    const factor = v / last.current
    last.current = v
    setStrength(v)
    if (factor !== 1) onEdit((r) => scaleLook(r, prefix, factor), mode)
  }

  return (
    <div className="fx-look" role="group" aria-label={t('editor.fx.sun.title')}>
      <p className="field-hint">{t('editor.fx.sun.title')}</p>
      <div className="fx-compass">
        {SUN_DIRECTIONS.map((d) => (
          <button key={d} type="button" className="button" aria-pressed={d === current} disabled={disabled} onClick={() => onEdit((r) => setLookDirection(r, prefix, d), 'set')}>
            {t(`editor.fx.sun.dir.${d}` as Key)}
          </button>
        ))}
      </div>
      <Slider
        spec={STRENGTH}
        label={t('editor.fx.sun.strength')}
        value={strength}
        disabled={disabled}
        onDrag={(v) => applyStrength(v, 'drag')}
        onCommit={onCommit}
        onSet={(v) => applyStrength(v, 'set')}
        onReset={() => applyStrength(100, 'set')}
      />
    </div>
  )
}
