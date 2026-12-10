import type { ReactNode } from 'react'
import { CONTROLS, getControl, getWb, GRADE_PROPS, gradeId, groupModified, type ControlId, type GradeWheel, type Recipe, type Wb } from './recipeEdit'
import type { Point } from './curve'
import { CurveEditor } from './CurveEditor'
import { GradingGroup, type EditMode } from './GradingGroup'
import { displayWb, type WbEstimate } from './wb'
import { HslPicker } from './HslPicker'
import { Slider } from './Slider'
import { useGroupState, type GroupId } from './useGroupState'
import { useI18n, type Key } from '../i18n'

interface Props {
  recipe: Recipe
  estimate: WbEstimate | null
  disabled?: boolean
  /** Thông báo khi Auto không có nghiệm áp dụng được. */
  wbNotice: boolean
  onDrag: (id: ControlId, v: number) => void
  onCommit: () => void
  onSet: (id: ControlId, v: number) => void
  onReset: (id: ControlId) => void
  onWbMode: (mode: Wb['mode']) => void
  /** Sửa nhiều điều khiển một lúc (đĩa màu và Reset của Color grading; spec GĐ1d6c2b). */
  onEditMany: (updates: Array<[ControlId, number]>, mode: EditMode) => void
  /** Đặt đường cong (`null` = đường chéo). */
  onCurve: (points: Point[] | null, mode: EditMode) => void
}

const label = (id: ControlId): Key => `editor.control.${id}` as Key
const MODES: Wb['mode'][] = ['as_shot', 'auto', 'manual']

/**
 * Bảng điều khiển sáu nhóm thu gọn được (spec GĐ1d6c1 mục 4.1, GĐ1d6c2a mục 4, GĐ1d6c2b mục 3): Cơ bản, Tông (có đường cong), Màu (mở sẵn), HSL, Color grading, Chi tiết (đóng sẵn). Trạng thái mở hay đóng được nhớ;
 * tiêu đề nhóm có chấm khi có giá trị khác mặc định. Cân bằng trắng có chế độ As shot, Auto, Manual.
 */
export function ControlsPanel({ recipe, estimate, disabled, wbNotice, onDrag, onCommit, onSet, onReset, onWbMode, onEditMany, onCurve }: Props) {
  const { t } = useI18n()
  const [groups, setGroup] = useGroupState()
  const wb = getWb(recipe)
  const shownWb = displayWb(recipe, estimate)
  const slider = (id: ControlId, text?: string) => {
    const spec = CONTROLS.find((c) => c.id === id)!
    const value = id === 'kelvin' ? shownWb.kelvin : id === 'tint' ? shownWb.tint : getControl(recipe, id)
    return <Slider key={id} spec={spec} label={text ?? t(label(id))} value={value} disabled={disabled} onDrag={(v) => onDrag(id, v)} onCommit={onCommit} onSet={(v) => onSet(id, v)} onReset={() => onReset(id)} />
  }
  /** Một nhóm thu gọn: bấm tiêu đề (hoặc Enter, Space) để mở hay đóng; chấm khi nhóm có giá trị khác mặc định. */
  const group = (id: Exclude<GroupId, 'regionHsl'>, title: string, desc: string, children: ReactNode) => (
    <details open={groups[id]} className="control-group" data-group={id}>
      <summary
        onClick={(e) => {
          e.preventDefault()
          setGroup(id, !groups[id])
        }}
      >
        {title}
        {groupModified(recipe, id) ? (
          <>
            <span className="group-dot" aria-hidden="true" />
            <span className="visually-hidden">{t('editor.hasChanges')}</span>
          </>
        ) : null}
      </summary>
      {/* một dòng mô tả khi nhóm đang mở (GĐ1d16 mục 3.2) */}
      {groups[id] ? <p className="field-hint group-desc">{desc}</p> : null}
      {children}
    </details>
  )
  // Essentials (mở sẵn: Cơ bản, Tông, Màu) và More (đóng sẵn: HSL, Color grading, Chi tiết). Hiệu ứng nằm ở thẻ Effects (spec GĐ1d11b mục 3.2).
  return (
    <div className="controls">
      <p className="field-hint">{t('editor.essentials.hint')}</p>
      {group(
        'basic',
        t('editor.group.basic'),
        t('editor.group.basic.desc'),
        <>
          {slider('exposure')}
          <fieldset className="wb" disabled={disabled}>
            <legend>{t('editor.wb')}</legend>
            <div className="choices" role="radiogroup" aria-label={t('editor.wb')}>
              {MODES.map((m) => (
                <label key={m} className="choice">
                  <input type="radio" name="wb-mode" value={m} checked={wb.mode === m} onChange={() => onWbMode(m)} />
                  {t(`editor.wb.${m}`)}
                </label>
              ))}
            </div>
            {wbNotice ? (
              <p className="field-hint" role="status">
                {t('editor.wb.noAuto')}
              </p>
            ) : null}
            {slider('kelvin')}
            {slider('tint')}
          </fieldset>
        </>,
      )}
      {group(
        'tone',
        t('editor.group.tone'),
        t('editor.group.tone.desc'),
        <>
          {(['contrast', 'highlights', 'shadows', 'whites', 'blacks'] as ControlId[]).map((id) => slider(id))}
          <CurveEditor recipe={recipe} disabled={disabled} onCurve={onCurve} onCommit={onCommit} />
        </>,
      )}
      {group('color', t('editor.group.color'), t('editor.group.color.desc'), <>{(['vibrance', 'saturation'] as ControlId[]).map((id) => slider(id))}</>)}
      <p className="more-title">{t('editor.more')}</p>
      {group('hsl', t('editor.group.hsl'), t('editor.group.hsl.desc'), <HslPicker recipe={recipe} disabled={disabled} renderSlider={(id, text) => slider(id, text)} />)}
      {group(
        'grade',
        t('editor.group.grade'),
        t('editor.group.grade.desc'),
        <GradingGroup
          recipe={recipe}
          disabled={disabled}
          renderSlider={(id, text) => slider(id, text)}
          onEditMany={onEditMany}
          onCommit={onCommit}
          onResetWheel={(w: GradeWheel) => onEditMany(GRADE_PROPS.map((p): [ControlId, number] => [gradeId(w, p), 0]), 'set')}
          onResetAll={() => onEditMany(CONTROLS.filter((c) => c.group === 'grade').map((c): [ControlId, number] => [c.id, c.def]), 'set')}
        />,
      )}
      {group(
        'detail',
        t('editor.group.detail'),
        t('editor.group.detail.desc'),
        <>
          {slider('clarity')}
          <fieldset className="sub-group" disabled={disabled}>
            <legend>{t('editor.detail.sharpen')}</legend>
            {(['sharpenAmount', 'sharpenRadius', 'sharpenMasking'] as ControlId[]).map((id) => slider(id))}
          </fieldset>
          <fieldset className="sub-group" disabled={disabled}>
            <legend>{t('editor.detail.noise')}</legend>
            {(['denoiseLuma', 'denoiseChroma'] as ControlId[]).map((id) => slider(id))}
          </fieldset>
          <p className="field-hint">{t('editor.detail.note')}</p>
        </>,
      )}
    </div>
  )
}
