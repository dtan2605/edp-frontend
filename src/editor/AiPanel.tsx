import { AlertCircle, Loader2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { aiPlan, type AiPlanResult } from '../api/aiEdit'
import { apiErrorMessage } from '../api/errors'
import { ApiError } from '../api/http'
import { useI18n, type Key } from '../i18n'
import { fromKeywords, guardCommand, neutralMerged, type Guard, type Merged } from './commands/hybrid'
import { interpret, type CmdScope, type Ctx, type EffectProposal } from './commands/interpret'
import { proposalRows, ProposalList, type AiGate } from './ProposalList'
import { effectWhy, EffectProposalList, type EffectRow } from './EffectProposalList'
import { AiPlanView, objectMaskSemantics } from './AiPlanView'
import { sameRecipe, type Recipe } from './recipeEdit'
import { pickQuickChips } from './quickChips'

const TEXT_MAX = 300

interface Props extends AiGate {
  imageId: string
  /** Recipe hiện tại của Editor: máy chủ lập kế hoạch trên đó (GĐ1d18). */
  recipe: Recipe
  /** Giá trị hiện tại và khoảng của thanh (do Editor cung cấp). */
  ctx: Ctx
  onNeedMasks: () => void
  /** Áp các thay đổi đã chọn trong một thao tác (một bước Undo), như lệnh từ khóa; `fx` là đề xuất hiệu ứng đã chọn. Dùng khi dự phòng bằng từ khóa. */
  onApply: (items: Array<{ scope: CmdScope; key: string; to: number }>, fx: EffectProposal[]) => void
  /** Đặt Recipe đã lập kế hoạch (`recipe_after`) trong một thao tác (một bước Undo) khi người dùng bấm Apply. */
  onApplyRecipe: (recipe: Recipe) => void
  /** Câu gửi từ ô nổi dưới ảnh (spec GĐ1d11b Task 3): mỗi `seq` mới là một lần gửi. */
  quick?: { text: string; seq: number } | null
}

/** Câu trung tính cục bộ (guard): thông báo theo lý do, không gọi mô hình. */
const GUARD_KEY: Record<Guard, Key> = { question: 'ai.guardQuestion', unsupported: 'ai.guardUnsupported' }

/** Mô hình không dùng được: 503 (chưa cài hoặc không sẵn sàng), 504 (hết giờ), hoặc mất mạng (fetch ném TypeError). */
const isUnavailable = (e: unknown): boolean => e instanceof TypeError || (e instanceof ApiError && (e.status === 503 || e.status === 504))

/**
 * Chế độ AI (spec GĐ1d8a mục 5; lai GĐ1d10d mục 2.2): từ khóa cục bộ chạy trước; câu nào không hiểu mới gửi mô hình cục bộ;
 * kết quả gộp thành bảng đề xuất giống lệnh từ khóa → Apply hoặc Cancel. Recipe không đổi cho đến khi bấm Apply; Apply là một bước Undo.
 */
export function AiPanel({ imageId, recipe, ctx, ai, noPerson, canAddLayer, hasLayer, onNeedMasks, onApply, onApplyRecipe, quick }: Props) {
  const { t, tk } = useI18n()
  const taId = useId()
  const tipId = useId()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  /** Kết quả từ bộ từ khóa (dự phòng khi mô hình không dùng được) hoặc trung tính cục bộ (câu hỏi, ngoài phạm vi). */
  const [out, setOut] = useState<Merged | null>(null)
  /** Kế hoạch từ `ai-plan` (GĐ1d18); Recipe chỉ đổi khi bấm Apply. */
  const [plan, setPlan] = useState<AiPlanResult | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [edited, setEdited] = useState<Record<string, number>>({})
  const [guardMsg, setGuardMsg] = useState<string | null>(null)
  /** Kết quả lấy từ bộ từ khóa vì mô hình không dùng được (hiện thông báo). */
  const [fallback, setFallback] = useState(false)

  const cancel = () => {
    setOut(null)
    setPlan(null)
    setError(null)
    setOff(new Set())
    setEdited({})
    setGuardMsg(null)
    setFallback(false)
  }

  const show = (m: Merged) => {
    setOut(m)
    if (m.proposals.some((p) => p.scope !== 'whole' && !p.unsupported) || m.effects.some((p) => p.needsPerson)) onNeedMasks()
  }

  const send = async (raw: string = text) => {
    const command = raw.trim()
    if (command === '' || busy) return
    setBusy(true)
    setError(null)
    setOut(null)
    setPlan(null)
    setOff(new Set())
    setEdited({})
    setGuardMsg(null)
    setFallback(false)
    try {
      // câu hỏi hoặc thao tác ngoài phạm vi: trung tính, không gọi mô hình (chặn cục bộ, không chọn hành động)
      const guard = guardCommand(command)
      if (guard !== null) {
        setGuardMsg(t(GUARD_KEY[guard]))
        show(neutralMerged())
        return
      }
      let result: AiPlanResult
      try {
        result = await aiPlan(imageId, command, recipe)
      } catch (e) {
        // mô hình không dùng được (503, 504, mất mạng): dự phòng bằng bộ từ khóa, báo rõ; lỗi khác báo bằng banner
        if (isUnavailable(e)) {
          setFallback(true)
          show(fromKeywords(interpret(command, ctx)))
          return
        }
        setError(e)
        return
      }
      setPlan(result)
      if (!result.neutral) onNeedMasks()
    } finally {
      setBusy(false)
    }
  }

  /** Apply kế hoạch: một thao tác, một bước Undo (BR-008). */
  const applyPlan = () => {
    if (plan === null) return
    onApplyRecipe(plan.recipe_after as Recipe)
    setText('')
    cancel()
  }
  const newObjectMasks = plan === null ? [] : objectMaskSemantics(plan.recipe_after).filter((semantic) => !objectMaskSemantics(recipe).includes(semantic))
  const planCount = plan === null ? 0 : plan.sliders.filter((s) => s.applied).length + plan.effects.length + newObjectMasks.length
  const planChanged = plan !== null && !plan.neutral && !sameRecipe(plan.recipe_after as Recipe, recipe)

  // câu từ ô nổi: đặt vào ô và gửi luôn (một lần cho mỗi `seq`)
  useEffect(() => {
    if (!quick) return
    setText(quick.text)
    void send(quick.text)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy khi có câu mới
  }, [quick])

  const gate: AiGate = { ai, noPerson, canAddLayer, hasLayer }
  const rows = proposalRows(out?.proposals ?? [], gate)
  const fxRows: EffectRow[] = (out?.effects ?? []).map((p) => ({ p, why: effectWhy(p, gate) }))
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
  const notApplied = out?.unsupported ?? []

  const errorText = error instanceof ApiError && error.code === 'LLM_BAD_OUTPUT' ? t('ai.badOutput') : apiErrorMessage(tk, error)

  return (
    <section className="command-box ai-panel" aria-label={t('ai.title')}>
      <form
        className="ai-form"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <label htmlFor={taId}>{t('ai.label')}</label>
        <textarea
          id={taId}
          rows={2}
          maxLength={TEXT_MAX}
          value={text}
          disabled={busy}
          placeholder={t('ai.placeholder')}
          aria-describedby={tipId}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter gửi, Shift+Enter xuống dòng; khi đang gõ dấu (IME) thì không gửi
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            } else if (e.key === 'Escape') {
              cancel()
            }
          }}
        />
        <div className="ai-foot">
          <span id={tipId} className="field-hint">
            {t('ai.tip')}
          </span>
          <button type="submit" className="button button-primary" disabled={busy || text.trim() === ''}>
            {t('ai.submit')}
          </button>
        </div>
      </form>

      {busy ? (
        <p role="status" className="describe-status">
          <Loader2 aria-hidden="true" size={16} className="spin" />
          {t('ai.thinking')}
        </p>
      ) : null}
      {error !== null ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          <div>
            <p>{errorText}</p>
          </div>
        </div>
      ) : null}

      {out === null && plan === null && !busy ? (
        // gợi ý một chạm (vòng 3 mục A1): bấm là gửi, như câu người dùng gõ
        <ul className="quick-chips" aria-label={t('editor.quick.label')}>
          {pickQuickChips(ctx.value('whole', 'exposure')).map((k) => (
            <li key={k}>
              <button type="button" className="quick-chip" onClick={() => void send(t(k))}>
                {t(k)}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {plan !== null ? (
        <div className="command-result" role="status">
          <AiPlanView plan={plan} />
          {plan.neutral ? (
            <p>{t('ai.neutral')}</p>
          ) : (
            <div className="region-actions">
              <button type="button" className="button button-primary" disabled={planCount === 0 || !planChanged} onClick={applyPlan}>
                {t('editor.cmd.apply', { n: planCount })}
              </button>
              <button type="button" className="button" onClick={cancel}>
                {t('editor.cmd.cancel')}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {out !== null ? (
        <div className="command-result" role="status">
          {fallback ? <p className="field-hint">{t('ai.fallback')}</p> : null}
          {out.neutral ? (
            <p>{guardMsg ?? t('ai.neutral')}</p>
          ) : (
            <>
              <p className="command-title">{t('editor.cmd.proposed')}</p>
              {rows.length > 0 ? <ProposalList rows={rows} off={off} setOff={setOff} edited={edited} setEdited={setEdited} idBase={taId} /> : null}
              {fxRows.length > 0 ? <EffectProposalList rows={fxRows} off={off} setOff={setOff} idBase={taId} /> : null}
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
          {notApplied.length > 0 ? (
            <div>
              <p className="command-title">{t('ai.notApplied')}</p>
              <ul className="command-list">
                {notApplied.map((u, i) => (
                  <li key={`${i}-${u}`}>{u}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
