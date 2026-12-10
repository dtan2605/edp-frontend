import { Trash2 } from 'lucide-react'
import { useI18n } from '../i18n'
import { HEAL_METHODS, type HealMethod, type HealOp } from './heal'
import { BRUSH_HARDNESS_SPEC, BRUSH_SIZE_SPEC, type Stroke } from './regions'
import { Slider } from './Slider'
import type { BrushSettings } from './useBrushSettings'

interface Props {
  ops: HealOp[]
  /** Công cụ Remove đang bật (cọ tô lên ảnh). */
  active: boolean
  onActive: (on: boolean) => void
  brush: BrushSettings
  onBrush: (patch: Partial<BrushSettings>) => void
  /** `removing`: đang chờ máy chủ chọn phương pháp hoặc nạp ảnh mới; `updating`: đang nạp ảnh sau khi bật/tắt, đổi, xóa. */
  busy: 'removing' | 'updating' | null
  onToggle: (id: string) => void
  onMethod: (id: string, method: HealMethod) => void
  onRemove: (id: string) => void
}

/**
 * Nhóm Retouch ở thẻ Chỉnh (spec GĐ1d15 mục 5): nút Remove bật cọ, cỡ và độ cứng cọ, trạng thái đang xóa và danh sách "Vật thể đã xóa"
 * (bật/tắt, đổi phương pháp, xóa; mỗi thao tác là một bước Undo ở phía Editor).
 */
export function RetouchPanel({ ops, active, onActive, brush, onBrush, busy, onToggle, onMethod, onRemove }: Props) {
  const { t } = useI18n()
  return (
    <section className="retouch-card" aria-label={t('editor.group.retouch')}>
      <p className="retouch-title">{t('editor.group.retouch')}</p>
      <p className="field-hint">{t('editor.heal.hint')}</p>
      <button type="button" className={`button retouch-toggle${active ? ' is-active' : ''}`} aria-pressed={active} onClick={() => onActive(!active)}>
        {t('editor.heal.remove')}
      </button>
      {active ? (
        <>
          <p className="retouch-state" role="status">
            {t('editor.heal.stop')}
          </p>
          <Slider spec={BRUSH_SIZE_SPEC} label={t('editor.mask.size')} value={brush.size} onDrag={(v) => onBrush({ size: v })} onCommit={() => {}} onSet={(v) => onBrush({ size: v })} onReset={() => onBrush({ size: BRUSH_SIZE_SPEC.def })} />
          <Slider spec={BRUSH_HARDNESS_SPEC} label={t('editor.mask.hardness')} value={brush.hardness} onDrag={(v) => onBrush({ hardness: v })} onCommit={() => {}} onSet={(v) => onBrush({ hardness: v })} onReset={() => onBrush({ hardness: BRUSH_HARDNESS_SPEC.def })} />
        </>
      ) : null}
      {busy ? (
        <p className="field-hint" role="status">
          {t(busy === 'removing' ? 'editor.heal.removing' : 'editor.heal.updating')}
        </p>
      ) : null}
      {ops.length > 0 ? (
        <div className="heal-list">
          <p className="field-label">{t('editor.heal.list')}</p>
          <ul>
            {ops.map((o, i) => (
              <li key={o.id} className="heal-row" data-heal-id={o.id}>
                <span className="heal-index">{t('editor.heal.item', { n: i + 1 })}</span>
                <select aria-label={t('editor.heal.methodOne', { n: i + 1 })} value={o.method} onChange={(e) => onMethod(o.id, e.target.value as HealMethod)}>
                  {HEAL_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t(`editor.heal.method.${m}`)}
                    </option>
                  ))}
                </select>
                <label className="choice">
                  <input type="checkbox" checked={o.enabled} onChange={() => onToggle(o.id)} />
                  {t('editor.heal.on')}
                </label>
                <button type="button" className="button" onClick={() => onRemove(o.id)}>
                  <Trash2 aria-hidden="true" size={14} />
                  {t('editor.heal.delete')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

interface OverlayProps {
  /** Các nét đang chờ xử lý (đã thả chuột, chưa có ảnh mới). */
  strokes: Stroke[]
  imgW: number
  imgH: number
}

/**
 * Lớp phủ vùng đang xóa (spec GĐ1d15 mục 5): vẽ mỗi điểm của nét thành hình tròn bán trong suốt. Tọa độ điểm là phần mười nghìn của
 * chiều rộng và chiều cao riêng; bán kính tính theo cạnh dài, nên `rx`, `ry` quy đổi theo tỷ lệ ảnh (khung `preserveAspectRatio="none"`).
 */
export function HealOverlay({ strokes, imgW, imgH }: OverlayProps) {
  if (strokes.length === 0 || imgW <= 0 || imgH <= 0) return null
  const long = Math.max(imgW, imgH)
  return (
    <svg className="heal-overlay" viewBox="0 0 10000 10000" preserveAspectRatio="none" aria-hidden="true" data-heal-overlay="">
      {strokes.flatMap((s, si) => {
        const rx = (s.radius * long) / imgW
        const ry = (s.radius * long) / imgH
        const out = []
        for (let i = 0; i + 1 < s.pts.length; i += 2) out.push(<ellipse key={`${si}-${i}`} cx={s.pts[i]} cy={s.pts[i + 1]} rx={rx} ry={ry} />)
        return out
      })}
    </svg>
  )
}
