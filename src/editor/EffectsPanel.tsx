import { ChevronDown, Eye, EyeOff, Sun } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useI18n, type Key } from '../i18n'
import { addEffect, addLook, lookEnabled, lookMembers, lookOf, lookSize, MAX_EFFECTS, nextEffectId, readEffects, removeLook, setLookEnabled, type LookId, type PresetId } from './effectsEdit'
import { EffectRow, type FxEdit } from './EffectCard'
import { EffectPicker, PICK_ITEMS, type PickItem } from './EffectPicker'
import { LookControls } from './LookControls'
import type { Recipe } from './recipeEdit'

interface Props {
  recipe: Recipe
  /** Không có người trong ảnh (hoặc mặt nạ lỗi): Rim, Halo và vùng AI bị khóa. */
  personLocked: boolean
  disabled?: boolean
  /** Id của thẻ đang chọn (hiện núm kéo trên ảnh); chọn lại khi thêm hiệu ứng mới. */
  selected: string | null
  onSelect: (id: string | null) => void
  onEdit: FxEdit
  onCommit: () => void
}

/** Bốn lối tắt của trạng thái trống (GĐ1d16 mục 2e). */
const QUICK_IDS = ['sunlight', 'backlight', 'vignette', 'bgblur']
const QUICK_ITEMS = QUICK_IDS.map((id) => PICK_ITEMS.find((i) => i.id === id)!)

/**
 * Thẻ Effects (spec GĐ1d10a mục 5; GĐ1d16 mục 2): đầu thẻ có số đếm và nút "+ Add effect"; danh sách dòng gọn theo accordion (một mục mở);
 * nhóm mẫu là một dòng và mở ra cài đặt nhóm; trạng thái trống có lối tắt. Mỗi thao tác là một bước Undo.
 */
export function EffectsPanel({ recipe, personLocked, disabled, selected, onSelect, onEdit, onCommit }: Props) {
  const { t } = useI18n()
  const list = useRef<HTMLDivElement | null>(null)
  const addBtn = useRef<HTMLButtonElement | null>(null)
  const [picking, setPicking] = useState(false)
  /** Mục đang mở: `look:<nhóm>` hoặc `fx:<id hiệu ứng>`. */
  const [open, setOpen] = useState<string | null>(null)
  const fx = readEffects(recipe)
  const full = fx.length >= MAX_EFFECTS
  // Mỗi nhóm thêm cả nhóm một lúc: tắt khi không đủ chỗ cho cả nhóm
  const lookFull = (l: LookId) => fx.length + lookSize(l) > MAX_EFFECTS

  // Chọn núm trên ảnh thì mở đúng mục (một mục mở một lúc)
  useEffect(() => {
    if (selected === null) return
    const e = readEffects(recipe).find((x) => String(x.id) === selected)
    const look = e ? lookOf(e) : null
    setOpen(look ? `look:${look}` : `fx:${selected}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ theo khi chọn đổi
  }, [selected])

  /** Thêm một mục từ bộ chọn (hoặc lối tắt): một bước Undo; mục mới tự mở. */
  const pick = (item: PickItem) => {
    setPicking(false)
    if (item.look !== undefined) {
      const look = item.look
      onEdit((r) => addLook(r, look), 'set')
      setOpen(`look:${look}`)
      return
    }
    const newId = nextEffectId(recipe)
    const preset = item.preset as PresetId
    onSelect(newId)
    setOpen(`fx:${newId}`)
    onEdit((r) => addEffect(r, preset), 'set')
  }

  const toggle = (key: string) => setOpen((cur) => (cur === key ? null : key))

  // Dòng: một dòng cho mỗi nhóm (ở vị trí lớp đầu tiên), mỗi hiệu ứng đơn một dòng
  const rows: ReactNode[] = []
  const shownGroups = new Set<LookId>()
  for (const e of fx) {
    const id = String(e.id)
    const look = lookOf(e)
    if (look) {
      if (shownGroups.has(look)) continue
      shownGroups.add(look)
      const key = `look:${look}`
      rows.push(
        <EffectGroupRow
          key={key}
          recipe={recipe}
          look={look}
          all={fx}
          personLocked={personLocked}
          disabled={disabled}
          selected={selected}
          onSelect={onSelect}
          onEdit={onEdit}
          onCommit={onCommit}
          open={open === key}
          onToggle={() => toggle(key)}
        />,
      )
    } else {
      const key = `fx:${id}`
      rows.push(
        <EffectRow
          key={id}
          effect={e}
          index={fx.indexOf(e)}
          count={fx.length}
          personLocked={personLocked}
          disabled={disabled}
          selected={selected === id}
          onSelect={(x) => onSelect(x)}
          onEdit={onEdit}
          onCommit={onCommit}
          open={open === key}
          onToggle={() => toggle(key)}
        />,
      )
    }
  }

  /** Mũi tên lên và xuống di chuyển tiêu điểm giữa các dòng đang hiện. */
  const onListKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('.fx-row-toggle') ?? [])].filter((b) => !b.closest('[hidden]'))
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    const next = items[ev.key === 'ArrowDown' ? i + 1 : i - 1]
    if (next) {
      ev.preventDefault()
      next.focus()
    }
  }

  return (
    <div className="fx-panel">
      <div className="fx-bar">
        <p className="fx-title">
          {t('editor.fx.heading')} <span className="fx-count">({fx.length}/{MAX_EFFECTS})</span>
        </p>
        <button ref={addBtn} type="button" className="button button-primary" disabled={disabled || full} aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)}>
          {t('editor.fx.add')}
        </button>
      </div>
      {full ? <p className="field-hint">{t('editor.fx.limit')}</p> : null}

      {fx.length === 0 ? (
        <div className="fx-empty">
          <p className="field-hint">{t('editor.fx.empty')}</p>
          <p className="field-label">{t('editor.fx.quickAdd')}</p>
          <div className="fx-quick">
            {QUICK_ITEMS.map((item) => (
              <button key={item.id} type="button" className="button" disabled={disabled || full} onClick={() => pick(item)}>
                {t(`editor.fx.preset.${item.id}` as Key)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div ref={list} className="fx-list" onKeyDown={onListKey}>
          {rows}
        </div>
      )}

      {picking ? <EffectPicker full={full} lookFull={lookFull} disabled={disabled} onPick={pick} onClose={() => setPicking(false)} returnTo={addBtn} /> : null}
    </div>
  )
}

interface GroupProps {
  recipe: Recipe
  look: LookId
  /** Mọi hiệu ứng theo thứ tự áp (để tính vị trí lớp). */
  all: Array<Record<string, unknown>>
  personLocked: boolean
  disabled?: boolean
  selected: string | null
  onSelect: (id: string | null) => void
  onEdit: FxEdit
  onCommit: () => void
  open: boolean
  onToggle: () => void
}

/**
 * Nhóm mẫu (Sunlight, Backlight, Leaf, Window, Light shafts) là MỘT dòng (GĐ1d16 mục 2b): nút mắt bật/tắt mọi lớp; mở ra có Strength, 8 nút hướng
 * (`LookControls`), Xóa cả nhóm và "Chỉnh từng lớp" thu gọn (mỗi lớp là một dòng như hiệu ứng đơn).
 */
function EffectGroupRow({ recipe, look, all, personLocked, disabled, selected, onSelect, onEdit, onCommit, open, onToggle }: GroupProps) {
  const { t } = useI18n()
  const uid = useId()
  const members = lookMembers(recipe, look)
  const on = lookEnabled(recipe, look)
  const [fine, setFine] = useState(false)
  const [layer, setLayer] = useState<string | null>(null)
  const bodyId = `${uid}-body`
  // chọn núm của một lớp trong nhóm thì mở "Chỉnh từng lớp" và lớp đó
  useEffect(() => {
    if (selected !== null && members.some((m) => String(m.id) === selected)) {
      setFine(true)
      setLayer(selected)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ theo khi chọn đổi
  }, [selected])

  return (
    <div className={`fx-row fx-group${on ? '' : ' is-off'}`} data-look={look}>
      <div className="fx-row-head">
        <button type="button" className="fx-eye" aria-pressed={on} aria-label={t('editor.fx.groupEnabled')} title={t('editor.fx.groupEnabled')} disabled={disabled} onClick={() => onEdit((r) => setLookEnabled(r, look, !on), 'set')}>
          {on ? <Eye aria-hidden="true" size={16} /> : <EyeOff aria-hidden="true" size={16} />}
        </button>
        <button type="button" className="fx-row-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <Sun aria-hidden="true" size={16} />
          <span className="fx-row-name">{t(`editor.fx.preset.${look}` as Key)}</span>
          <span className="fx-row-sub">{t('editor.fx.layers', { n: members.length })}</span>
          <ChevronDown aria-hidden="true" size={16} className={`fx-chev${open ? ' is-open' : ''}`} />
        </button>
      </div>
      <div id={bodyId} className="fx-row-body" hidden={!open}>
        <LookControls recipe={recipe} look={look} disabled={disabled} onEdit={onEdit} onCommit={onCommit} />
        <div className="fx-foot">
          <button type="button" className="button button-danger fx-delete" disabled={disabled} onClick={() => onEdit((r) => removeLook(r, look), 'set')}>
            {t('editor.fx.removeGroup')}
          </button>
        </div>
        <button type="button" className="fx-more-toggle" aria-expanded={fine} onClick={() => setFine((f) => !f)}>
          {t('editor.fx.fineTune')}
        </button>
        {fine ? (
          <div className="fx-layers">
            {members.map((m) => {
              const id = String(m.id)
              return (
                <EffectRow
                  key={id}
                  effect={m}
                  index={all.indexOf(m)}
                  count={all.length}
                  personLocked={personLocked}
                  disabled={disabled}
                  selected={selected === id}
                  onSelect={(x) => onSelect(x)}
                  onEdit={onEdit}
                  onCommit={onCommit}
                  open={layer === id}
                  onToggle={() => setLayer((cur) => (cur === id ? null : id))}
                />
              )
            })}
          </div>
        ) : null}
      </div>
    </div>
  )
}
