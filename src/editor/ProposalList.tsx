import { useI18n, type Key } from '../i18n'
import type { CmdScope, Proposal } from './commands/interpret'
import type { HslBand } from './recipeEdit'

/** Trạng thái máy tạo mặt nạ AI (tải lười, spec GĐ1d6c3a). */
export type AiState = 'idle' | 'loading' | 'ready' | 'failed'

export type Why = 'unsupported' | 'atLimit' | 'noPerson' | 'unavailable' | 'limit' | 'pending' | 'effectLimit'

/** Những gì cần để biết một dòng đề xuất có áp được không (lệnh từ khóa và chế độ AI dùng chung). */
export interface AiGate {
  ai: AiState
  noPerson: boolean
  canAddLayer: boolean
  hasLayer: (scope: CmdScope) => boolean
}

/** Lý do một dòng không áp được (null = áp được). */
export function whyNot(p: Proposal, gate: AiGate): Why | null {
  if (p.unsupported) return 'unsupported'
  if (p.atLimit) return 'atLimit'
  if (p.scope !== 'whole') {
    if (gate.ai === 'idle' || gate.ai === 'loading') return 'pending'
    if (gate.ai === 'failed') return 'unavailable'
    if (gate.noPerson) return 'noPerson'
    if (!gate.hasLayer(p.scope) && !gate.canAddLayer) return 'limit'
  }
  return null
}

export interface ProposalRow {
  p: Proposal
  why: Why | null
}

export const proposalRows = (proposals: Proposal[], gate: AiGate): ProposalRow[] => proposals.map((p) => ({ p, why: whyNot(p, gate) }))

const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))))

interface Props {
  rows: ProposalRow[]
  /** Id các dòng bị bỏ chọn. */
  off: Set<string>
  setOff: (update: (cur: Set<string>) => Set<string>) => void
  /** Giá trị đã sửa tay theo id dòng. */
  edited: Record<string, number>
  setEdited: (update: (cur: Record<string, number>) => Record<string, number>) => void
  /** Tiền tố id cho nhãn và ô nhập (duy nhất trong trang). */
  idBase: string
}

/**
 * Danh sách đề xuất (spec GĐ1d6c4 mục 3, rút ra khi có chế độ AI GĐ1d8a): mỗi dòng có hộp chọn, tên thanh, giá trị cũ → mới (sửa được),
 * hoặc lý do không áp được. Không có nút; nút Apply và Cancel do khung cha đặt.
 */
export function ProposalList({ rows, off, setOff, edited, setEdited, idBase }: Props) {
  const { t } = useI18n()
  const scopeName = (s: CmdScope) => t(`editor.scope.${s}` as Key)
  const controlName = (p: Proposal): string => {
    if (p.prop === 'hsl') return t(`editor.hsl.${p.channel ?? 'sat'}` as Key, { band: t(`editor.hsl.band.${p.band as HslBand}` as Key) })
    if (p.prop === 'temp') return t(p.scope === 'whole' ? 'editor.control.kelvin' : 'editor.region.temp')
    return t(`editor.control.${p.prop}` as Key)
  }

  return (
    <ul className="command-list">
      {rows.map(({ p, why }) => {
        const usable = why === null
        const rid = `${idBase}-${p.id}`
        return (
          <li key={p.id} className={usable ? '' : 'is-off'}>
            <label htmlFor={rid}>
              <input
                id={rid}
                type="checkbox"
                checked={usable && !off.has(p.id)}
                disabled={!usable}
                onChange={(e) =>
                  setOff((cur) => {
                    const next = new Set(cur)
                    if (e.target.checked) next.delete(p.id)
                    else next.add(p.id)
                    return next
                  })
                }
              />
              {scopeName(p.scope)}: {controlName(p)}
            </label>
            {p.src ? <span className={`src-tag src-${p.src}`}>{t(p.src === 'ai' ? 'ai.src.ai' : 'ai.src.local')}</span> : null}
            {p.reason ? <span className="field-hint ai-reason">{p.reason}</span> : null}
            {usable ? (
              <span className="command-values">
                {num(p.from)} →{' '}
                <input
                  type="number"
                  aria-label={t('editor.cmd.valueLabel', { name: `${scopeName(p.scope)}: ${controlName(p)}` })}
                  value={edited[p.id] ?? p.to}
                  step="any"
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (Number.isFinite(v)) setEdited((cur) => ({ ...cur, [p.id]: v }))
                  }}
                />
              </span>
            ) : (
              <span className="field-hint">{t(`editor.cmd.why.${why}` as Key)}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
