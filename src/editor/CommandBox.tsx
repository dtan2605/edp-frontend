import { useId, useState } from 'react'
import { useI18n } from '../i18n'
import { EXAMPLES } from './commands/lexicon'
import { interpret, type CmdScope, type Ctx, type EffectProposal, type Interpretation, type Proposal } from './commands/interpret'
import { proposalRows, ProposalList, type AiGate } from './ProposalList'
import { effectWhy, EffectProposalList, type EffectRow } from './EffectProposalList'

export type { AiState } from './ProposalList'

interface Props extends AiGate {
  /** Giá trị hiện tại và khoảng của thanh (do Editor cung cấp). */
  ctx: Ctx
  /** Lệnh về Da, Nền, Người cần mặt nạ (tải lười). */
  onNeedMasks: () => void
  /** Áp các thay đổi đã chọn trong một thao tác (một bước Undo). `fx` là đề xuất hiệu ứng đã chọn (GĐ1d10 Task 6). */
  onApply: (items: Array<{ scope: CmdScope; key: string; to: number }>, fx: EffectProposal[]) => void
  disabled?: boolean
}

/**
 * Lệnh câu chữ (spec GĐ1d6c4 mục 3): ô nhập một câu (tiếng Anh hoặc tiếng Việt) → danh sách thay đổi đề xuất (giá trị cũ → mới, sửa được, bỏ chọn được) → Apply hoặc Cancel.
 * **Recipe không đổi cho đến khi bấm Apply** (BR-008, AC-FR-022-01); Apply là một thao tác (một bước Undo). Bộ diễn giải chạy cục bộ, không có yêu cầu mạng.
 */
export function CommandBox({ ctx, ai, noPerson, canAddLayer, hasLayer, onNeedMasks, onApply, disabled }: Props) {
  const { t, lang } = useI18n()
  const id = useId()
  const [text, setText] = useState('')
  const [result, setResult] = useState<Interpretation | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [edited, setEdited] = useState<Record<string, number>>({})

  const run = () => {
    const r = interpret(text, ctx)
    setResult(r)
    setOff(new Set())
    setEdited({})
    if (r.proposals.some((p: Proposal) => p.scope !== 'whole' && !p.unsupported) || r.effects.some((p) => p.needsPerson)) onNeedMasks()
  }
  const cancel = () => {
    setResult(null)
    setOff(new Set())
    setEdited({})
  }

  const gate: AiGate = { ai, noPerson, canAddLayer, hasLayer }
  const rows = proposalRows(result?.proposals ?? [], gate)
  const fxRows: EffectRow[] = (result?.effects ?? []).map((p) => ({ p, why: effectWhy(p, gate) }))
  const pending = rows.some((r) => r.why === 'pending') || fxRows.some((r) => r.why === 'pending')
  const chosen = rows.filter((r) => r.why === null && !off.has(r.p.id))
  const chosenFx = fxRows.filter((r) => r.why === null && !off.has(r.p.id))
  const total = chosen.length + chosenFx.length
  const apply = () => {
    if (total === 0) return
    onApply(
      chosen.map(({ p }) => ({ scope: p.scope, key: p.key, to: edited[p.id] ?? p.to })),
      chosenFx.map(({ p }) => p),
    )
    setText('')
    cancel()
  }

  const examples = EXAMPLES[lang === 'vi' ? 'vi' : 'en']

  return (
    <section className="command-box" aria-label={t('editor.cmd.title')}>
      <form
        className="command-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim() !== '') run()
        }}
      >
        <label htmlFor={id}>{t('editor.cmd.label')}</label>
        <div className="command-row">
          <input
            id={id}
            type="text"
            value={text}
            disabled={disabled}
            maxLength={200}
            placeholder={t('editor.cmd.placeholder')}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setText('')
                cancel()
              }
            }}
          />
          <button type="submit" className="button" disabled={disabled || text.trim() === ''}>
            {t('editor.cmd.submit')}
          </button>
        </div>
      </form>
      {result !== null ? (
        <div className="command-result" role="status">
          {rows.length === 0 && fxRows.length === 0 ? (
            <>
              <p>{t('editor.cmd.none')}</p>
              <ul className="command-examples">
                {examples.map((ex) => (
                  <li key={ex}>
                    <button type="button" className="link-button" onClick={() => setText(ex)}>
                      {ex}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="command-title">{t('editor.cmd.proposed')}</p>
              {rows.length > 0 ? <ProposalList rows={rows} off={off} setOff={setOff} edited={edited} setEdited={setEdited} idBase={id} /> : null}
              {fxRows.length > 0 ? <EffectProposalList rows={fxRows} off={off} setOff={setOff} idBase={id} /> : null}
              {result.unrecognized.length > 0 ? <p className="field-hint">{t('editor.cmd.partial', { text: result.unrecognized.join(' · ') })}</p> : null}
              {pending ? <p className="field-hint">{t('editor.region.finding')}</p> : null}
              <div className="region-actions">
                <button type="button" className="button button-primary" disabled={total === 0 || pending} onClick={apply}>
                  {t('editor.cmd.apply', { n: total })}
                </button>
                <button type="button" className="button" onClick={cancel}>
                  {t('editor.cmd.cancel')}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}
