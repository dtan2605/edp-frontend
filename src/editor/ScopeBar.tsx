import { Brush, Image as ImageIcon, Mountain, Plus, Scan, ScanFace, Shirt, User, type LucideIcon } from 'lucide-react'
import { useI18n } from '../i18n'
import type { Recipe } from './recipeEdit'
import { areaScope, areasOf, isArea, REGIONS, regionModified, type Region, type Scope } from './regions'

interface Props {
  scope: Scope
  recipe: Recipe
  /** Ba nút vùng AI bị khóa (không có người, hoặc mặt nạ không tải được); vùng tự vẽ không bao giờ bị khóa. */
  regionsLocked: boolean
  onChange: (s: Scope) => void
  /** Thêm vùng tự vẽ (nút "+ New area"); đủ 16 lớp thì nút tắt. */
  onAddArea: () => void
  canAddArea: boolean
}

const AI_SCOPES: Array<'whole' | Region> = ['whole', ...REGIONS]
/** Biểu tượng của từng phạm vi (vòng 2 mục 4); vùng tự vẽ dùng cọ. */
const ICON: Record<'whole' | Region, LucideIcon> = { whole: ImageIcon, skin: ScanFace, background: Mountain, subject: User, clothes: Shirt }

/**
 * Bộ chọn phạm vi (spec GĐ1d6c3a mục 3, GĐ1d6c3b mục 6; vòng 2 mục 4): thẻ chọn lớn có biểu tượng cho Toàn ảnh, Da, Nền, Người, Quần áo và các vùng tự vẽ,
 * nhóm radio (mũi tên chuyển vùng), chấm khi vùng đang có chỉnh. Phạm vi chỉ là trạng thái giao diện, không nằm trong Recipe.
 */
export function ScopeBar({ scope, recipe, regionsLocked, onChange, onAddArea, canAddArea }: Props) {
  const { t } = useI18n()
  const areas = areasOf(recipe)
  const choice = (key: Scope, label: string, Icon: LucideIcon, locked: boolean, modified: boolean) => (
    <label key={key} className={`scope-choice${key === scope ? ' is-selected' : ''}${locked ? ' is-locked' : ''}${isArea(key) ? ' is-area' : ''}`}>
      <input type="radio" name="edit-scope" value={key} checked={key === scope} disabled={locked} onChange={() => onChange(key)} />
      <Icon aria-hidden="true" size={20} className="scope-icon" />
      <span>{label}</span>
      {modified ? (
        <>
          <span className="group-dot" aria-hidden="true" data-scope={key} />
          <span className="visually-hidden">{t('editor.hasChanges')}</span>
        </>
      ) : null}
    </label>
  )
  return (
    <div className="scope-bar" role="radiogroup" aria-label={t('editor.scope')}>
      {AI_SCOPES.map((s) => choice(s, t(`editor.scope.${s}`), ICON[s], s !== 'whole' && regionsLocked, s !== 'whole' && regionModified(recipe, s)))}
      {areas.map((a, i) => choice(areaScope(a.id), a.name || t('editor.area.default', { n: i + 1 }), a.object ? Scan : Brush, false, regionModified(recipe, areaScope(a.id))))}
      <button type="button" className="button scope-add" disabled={!canAddArea} onClick={onAddArea} title={canAddArea ? undefined : t('editor.area.limit')}>
        <Plus aria-hidden="true" size={16} />
        {t('editor.area.new')}
      </button>
    </div>
  )
}
