import { ArrowDown, ArrowUp, Aperture, Blinds, Camera, ChevronDown, Eye, EyeOff, Focus, Layers, Leaf, Palette, Rainbow, Sparkle, Sparkles, Star, Sun, Sunrise, Trash2, Waves, Wind, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useI18n, type Key } from '../i18n'
import { AngleKnob } from './EffectHandle'
import { DISC_SIZE } from './GradingGroup'
import { discBackground, hueSatToPoint, markerColor, pointToHueSat } from './gradeDisc'
import {
  EFFECT_AREAS,
  EFFECT_BLENDS,
  EFFECT_FIELD_SPECS,
  EFFECT_SHAPE_FIELDS,
  ESSENTIAL_FIELDS,
  effectArea,
  effectFlag,
  effectNeedsPerson,
  effectNumber,
  hasColorControls,
  hasInvertShape,
  isSpatialType,
  isSubjectOnly,
  moveEffect,
  removeEffect,
  renameEffect,
  resetEffect,
  setEffectArea,
  setEffectEnabled,
  setEffectField,
  type EffectArea,
  type EffectBlend,
  type EffectScope,
  type EffectType,
  type ShapeKey,
} from './effectsEdit'
import type { Recipe, SliderSpec } from './recipeEdit'
import { Slider } from './Slider'

/** Sửa hiệu ứng: `drag` là bước đang kéo (bản tạm), `set` là một lần đặt (một bước Undo). Hàm nhận Recipe gốc (đã gồm cử chỉ đang kéo). */
export type FxEdit = (f: (r: Recipe) => Recipe, mode: 'drag' | 'set') => void

type Obj = Record<string, unknown>

const AREA_LABEL: Record<EffectArea, Key> = {
  skin: 'editor.scope.skin',
  background: 'editor.scope.background',
  subject: 'editor.fx.area.subject',
  clothes: 'editor.scope.clothes',
}
const FEATHER: SliderSpec = EFFECT_FIELD_SPECS['mask.feather']

/** Biểu tượng của từng loại hiệu ứng trên dòng (GĐ1d16). */
export const TYPE_ICON: Record<EffectType, LucideIcon> = {
  rim: Aperture,
  halo: Sparkle,
  linear: Sun,
  radial: Focus,
  flare: Star,
  uniform: Palette,
  grain: Layers,
  glow: Sparkles,
  soft: Waves,
  halation: Zap,
  blur: Camera,
  rays: Wind,
  chroma: Rainbow,
  shafts: Sunrise,
  dapple: Leaf,
  window: Blinds,
}

interface RowProps {
  effect: Obj
  index: number
  count: number
  /** Không có người trong ảnh: Rim, Halo và vùng AI bị khóa kèm chú thích. */
  personLocked: boolean
  disabled?: boolean
  /** Thẻ đang được chọn (hiện núm kéo trên ảnh). */
  selected: boolean
  onSelect: (id: string) => void
  onEdit: FxEdit
  onCommit: () => void
  /** Mục đang mở (accordion: chỉ một mục mở một lúc, quản lý ở nơi gọi). */
  open: boolean
  onToggle: () => void
}

/**
 * Một dòng hiệu ứng (GĐ1d16 mục 2b): nút mắt bật/tắt, biểu tượng, tên (cắt bớt), kiểu hòa trộn bằng chữ thường, mũi tên mở.
 * Phần mở ra là cài đặt của hiệu ứng (`EffectSettings`). Dòng và mục con của nhóm dùng cùng thành phần này.
 */
export function EffectRow({ effect: e, index, count, personLocked, disabled, selected, onSelect, onEdit, onCommit, open, onToggle }: RowProps) {
  const { t } = useI18n()
  const uid = useId()
  const id = String(e.id)
  const type = e.type as EffectType
  const on = e.enabled !== false
  const name = typeof e.name === 'string' && e.name !== '' ? e.name : t(`editor.fx.type.${type}` as Key)
  const blend = (EFFECT_BLENDS as readonly unknown[]).includes(e.blend) ? (e.blend as EffectBlend) : 'add'
  const sub = isSpatialType(type) || type === 'grain' ? '' : t(`editor.fx.blend.${blend}` as Key).toLowerCase()
  const Icon = TYPE_ICON[type] ?? Sparkles
  const bodyId = `${uid}-body`
  return (
    <div className={`fx-row${selected ? ' is-selected' : ''}${on ? '' : ' is-off'}`} data-effect={id} data-type={type}>
      <div className="fx-row-head">
        <button type="button" className="fx-eye" aria-pressed={on} aria-label={t('editor.fx.enabled')} title={t('editor.fx.enabled')} disabled={disabled} onClick={() => onEdit((r) => setEffectEnabled(r, id, !on), 'set')}>
          {on ? <Eye aria-hidden="true" size={16} /> : <EyeOff aria-hidden="true" size={16} />}
        </button>
        <button type="button" className="fx-row-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <Icon aria-hidden="true" size={16} />
          <span className="fx-row-name">{name}</span>
          {sub !== '' ? <span className="fx-row-sub">{sub}</span> : null}
          <ChevronDown aria-hidden="true" size={16} className={`fx-chev${open ? ' is-open' : ''}`} />
        </button>
      </div>
      <div id={bodyId} className="fx-row-body" hidden={!open} onPointerDown={() => onSelect(id)} onFocus={() => onSelect(id)}>
        <EffectSettings effect={e} index={index} count={count} personLocked={personLocked} disabled={disabled} onEdit={onEdit} onCommit={onCommit} />
      </div>
    </div>
  )
}

interface SettingsProps {
  effect: Obj
  index: number
  count: number
  personLocked: boolean
  disabled?: boolean
  onEdit: FxEdit
  onCommit: () => void
}

/**
 * Cài đặt của một hiệu ứng (GĐ1d16 mục 2d): Strength và tối đa hai điều khiển thiết yếu; ô màu mở ngăn Hue, Saturation, Value;
 * "Cài đặt thêm" thu gọn (Opacity, Blend, hình dạng còn lại, vùng, đổi tên); chân mục: lên, xuống, Reset, Xóa màu nguy hiểm.
 */
function EffectSettings({ effect: e, index, count, personLocked, disabled, onEdit, onCommit }: SettingsProps) {
  const { t } = useI18n()
  const [colorOpen, setColorOpen] = useState(false)
  const [more, setMore] = useState(false)
  const id = String(e.id)
  const type = e.type as EffectType
  const area = effectArea(e)
  const cardLocked = personLocked && (type === 'rim' || type === 'halo')
  const lockedAll = disabled || cardLocked
  // Rim và Halo luôn áp lên người (GĐ1d12): không chọn vùng khác, không đảo vùng
  const subjectOnly = isSubjectOnly(type)
  const needsNote = personLocked && effectNeedsPerson(e)
  const blend: EffectBlend = (EFFECT_BLENDS as readonly unknown[]).includes(e.blend) ? (e.blend as EffectBlend) : 'add'
  const name = typeof e.name === 'string' ? e.name : ''
  const typeLabel = t(`editor.fx.type.${type}` as Key)
  const displayName = name !== '' ? name : typeLabel
  const isGrain = type === 'grain'
  const shapeFields = EFFECT_SHAPE_FIELDS[type] ?? []
  const essentials: ShapeKey[] = ESSENTIAL_FIELDS[type] ?? []
  const restShape = shapeFields.filter((f) => !essentials.includes(f.key))

  const fxSlider = (path: string, spec: SliderSpec, label: string) => (
    <Slider
      key={path}
      spec={spec}
      label={label}
      value={effectNumber(e, path)}
      disabled={lockedAll}
      onDrag={(v) => onEdit((r) => setEffectField(r, id, path, v), 'drag')}
      onCommit={onCommit}
      onSet={(v) => onEdit((r) => setEffectField(r, id, path, v), 'set')}
      onReset={() => onEdit((r) => setEffectField(r, id, path, spec.def), 'set')}
    />
  )
  const essentialControl = (k: ShapeKey): ReactNode => {
    if (k === 'angle') {
      return (
        <div className="fx-knob-wrap" key={k}>
          <span className="field-label">{t('editor.fx.shape.angle')}</span>
          <AngleKnob value={effectNumber(e, 'shape.angle')} disabled={lockedAll} onDrag={(v) => onEdit((r) => setEffectField(r, id, 'shape.angle', v), 'drag')} onCommit={onCommit} />
        </div>
      )
    }
    const spec = shapeFields.find((f) => f.key === k)
    return spec ? fxSlider(`shape.${k}`, spec, t(`editor.fx.shape.${k}` as Key)) : null
  }
  const hue = effectNumber(e, 'color.hue')
  const sat = effectNumber(e, 'color.sat')

  return (
    <>
      {needsNote ? (
        <p className="field-hint" role="status">
          {t('editor.fx.needsPerson')}
        </p>
      ) : null}
      <div className="fx-essentials">
        {isGrain ? null : fxSlider('intensity', EFFECT_FIELD_SPECS['intensity'], t('editor.fx.intensity'))}
        {essentials.map((k) => essentialControl(k))}
      </div>
      {hasColorControls(type) ? (
        <div className="fx-color-row">
          <button type="button" className="fx-swatch" aria-label={t('editor.fx.color')} aria-expanded={colorOpen} title={t('editor.fx.color')} disabled={lockedAll} style={{ background: markerColor(hue, sat) }} onClick={() => setColorOpen((o) => !o)} />
          {colorOpen ? (
            <div className="fx-colorpop">
              <ColorDisc e={e} id={id} disabled={lockedAll} onEdit={onEdit} onCommit={onCommit} />
              {fxSlider('color.hue', EFFECT_FIELD_SPECS['color.hue'], t('editor.fx.hue'))}
              {fxSlider('color.sat', EFFECT_FIELD_SPECS['color.sat'], t('editor.fx.sat'))}
              {fxSlider('color.value', EFFECT_FIELD_SPECS['color.value'], t('editor.fx.value'))}
              <button type="button" className="button" onClick={() => setColorOpen(false)}>
                {t('editor.fx.colorDone')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <button type="button" className="fx-more-toggle" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        {t('editor.fx.more')}
      </button>
      {more ? (
        <div className="fx-more">
          <FxName name={name} placeholder={typeLabel} disabled={disabled} onRename={(text) => onEdit((r) => renameEffect(r, id, text), 'set')} />
          {fxSlider('opacity', EFFECT_FIELD_SPECS['opacity'], t('editor.fx.opacity'))}
          {isGrain || isSpatialType(type) ? null : (
            <FxSelect label={t('editor.fx.blend')} value={blend} onChange={(v) => onEdit((r) => setEffectField(r, id, 'blend', v), 'set')}>
              {EFFECT_BLENDS.map((b) => (
                <option key={b} value={b}>
                  {t(`editor.fx.blend.${b}` as Key)}
                </option>
              ))}
            </FxSelect>
          )}
          {restShape.map((f) => fxSlider(`shape.${f.key}`, f, t(`editor.fx.shape.${f.key}` as Key)))}
          {hasInvertShape(type) ? (
            <label className="fx-check">
              <input type="checkbox" checked={effectFlag(e, 'shape.invert')} disabled={lockedAll} onChange={(ev) => onEdit((r) => setEffectField(r, id, 'shape.invert', ev.target.checked), 'set')} />
              {t('editor.fx.invertShape')}
            </label>
          ) : null}
          {subjectOnly ? (
            <p className="field-hint">{t('editor.fx.subjectOnly')}</p>
          ) : (
            <FxSelect label={t('editor.fx.area')} value={area} onChange={(v) => onEdit((r) => setEffectArea(r, id, v as EffectScope), 'set')}>
              <option value="whole">{t('editor.scope.whole')}</option>
              {EFFECT_AREAS.map((a) => (
                <option key={a} value={a} disabled={personLocked}>
                  {t(AREA_LABEL[a])}
                </option>
              ))}
            </FxSelect>
          )}
          {area === 'whole' ? null : (
            <>
              {subjectOnly ? null : (
                <label className="fx-check">
                  <input type="checkbox" checked={effectFlag(e, 'mask.invert')} onChange={(ev) => onEdit((r) => setEffectField(r, id, 'mask.invert', ev.target.checked), 'set')} />
                  {t('editor.fx.invert')}
                </label>
              )}
              <Slider
                spec={FEATHER}
                label={t('editor.fx.feather')}
                value={effectNumber(e, 'mask.feather')}
                disabled={disabled}
                onDrag={(v) => onEdit((r) => setEffectField(r, id, 'mask.feather', v), 'drag')}
                onCommit={onCommit}
                onSet={(v) => onEdit((r) => setEffectField(r, id, 'mask.feather', v), 'set')}
                onReset={() => onEdit((r) => setEffectField(r, id, 'mask.feather', FEATHER.def), 'set')}
              />
            </>
          )}
        </div>
      ) : null}

      <div className="fx-foot">
        <button type="button" className="button fx-icon" aria-label={t('editor.fx.up')} title={t('editor.fx.up')} disabled={disabled || index === 0} onClick={() => onEdit((r) => moveEffect(r, id, -1), 'set')}>
          <ArrowUp aria-hidden="true" size={16} />
        </button>
        <button type="button" className="button fx-icon" aria-label={t('editor.fx.down')} title={t('editor.fx.down')} disabled={disabled || index === count - 1} onClick={() => onEdit((r) => moveEffect(r, id, 1), 'set')}>
          <ArrowDown aria-hidden="true" size={16} />
        </button>
        <button type="button" className="button" disabled={disabled} onClick={() => onEdit((r) => resetEffect(r, id), 'set')}>
          {t('editor.fx.reset')}
        </button>
        <button type="button" className="button button-danger fx-delete" aria-label={t('editor.fx.deleteNamed', { name: displayName })} disabled={disabled} onClick={() => onEdit((r) => removeEffect(r, id), 'set')}>
          <Trash2 aria-hidden="true" size={14} />
          {t('editor.fx.delete')}
        </button>
      </div>
    </>
  )
}

/** Ô chọn có nhãn gắn bằng `htmlFor` (nhãn không bao cả các mục để tên truy cập đúng là chữ hiển thị). */
function FxSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const sid = useId()
  return (
    <div className="fx-field">
      <label htmlFor={sid}>{label}</label>
      <select id={sid} value={value} onChange={(ev) => onChange(ev.target.value)}>
        {children}
      </select>
    </div>
  )
}

/** Ô tên hiệu ứng: lưu khi rời ô hoặc Enter (một bước Undo), Esc hủy. */
function FxName({ name, placeholder, disabled, onRename }: { name: string; placeholder: string; disabled?: boolean; onRename: (text: string) => void }) {
  const { t } = useI18n()
  const [text, setText] = useState(name)
  useEffect(() => setText(name), [name])
  const commit = () => {
    if (text.trim() !== name) onRename(text)
  }
  return (
    <input
      type="text"
      aria-label={t('editor.fx.name')}
      value={text}
      placeholder={placeholder}
      maxLength={60}
      disabled={disabled}
      onChange={(ev) => setText(ev.target.value)}
      onBlur={commit}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault()
          commit()
        } else if (ev.key === 'Escape') {
          setText(name)
        }
      }}
    />
  )
}

/** Đĩa chọn màu của hiệu ứng (cùng hình học với đĩa Color grading); minh họa bằng chuột, mọi giá trị còn chỉnh được bằng thanh. */
function ColorDisc({ e, id, disabled, onEdit, onCommit }: { e: Obj; id: string; disabled?: boolean; onEdit: FxEdit; onCommit: () => void }) {
  const { t } = useI18n()
  const hue = effectNumber(e, 'color.hue')
  const sat = effectNumber(e, 'color.sat')
  const ref = useRef<HTMLDivElement | null>(null)
  const dragging = useRef<number | null>(null)
  const latestHue = useRef(hue)
  latestHue.current = hue

  const apply = (ev: { clientX: number; clientY: number }, mode: 'drag' | 'set') => {
    const rect = ref.current?.getBoundingClientRect()
    const left = rect?.left ?? 0
    const top = rect?.top ?? 0
    const k = rect && rect.width > 0 ? DISC_SIZE / rect.width : 1
    const hs = pointToHueSat((ev.clientX - left) * k, (ev.clientY - top) * k, DISC_SIZE, latestHue.current)
    latestHue.current = hs.hue
    onEdit((r) => setEffectField(setEffectField(r, id, 'color.hue', hs.hue), id, 'color.sat', hs.sat), mode)
  }
  const dot = hueSatToPoint(hue, sat, DISC_SIZE)
  return (
    <div
      ref={ref}
      className="grade-disc fx-disc"
      aria-hidden="true"
      title={t('editor.grade.discHint')}
      style={{ width: DISC_SIZE, height: DISC_SIZE, background: discBackground(), pointerEvents: disabled ? 'none' : undefined }}
      onPointerDown={(ev) => {
        if (disabled || ev.button !== 0) return
        dragging.current = ev.pointerId
        ev.currentTarget.setPointerCapture?.(ev.pointerId)
        apply(ev, 'drag')
      }}
      onPointerMove={(ev) => {
        if (dragging.current === ev.pointerId) apply(ev, 'drag')
      }}
      onPointerUp={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
      onPointerCancel={(ev) => {
        if (dragging.current !== ev.pointerId) return
        dragging.current = null
        onCommit()
      }}
      onDoubleClick={() => onEdit((r) => setEffectField(setEffectField(r, id, 'color.hue', EFFECT_FIELD_SPECS['color.hue'].def), id, 'color.sat', EFFECT_FIELD_SPECS['color.sat'].def), 'set')}
    >
      <span className="grade-marker" style={{ left: dot.x, top: dot.y, background: markerColor(hue, sat) }} />
    </div>
  )
}
