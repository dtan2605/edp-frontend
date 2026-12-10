/**
 * Chế độ AI (spec GĐ1d11a mục 2.3): mô hình luôn chọn hành động; bộ từ khóa không định tuyến và không ghi đè kết quả mô hình.
 * Chỉ còn chặn cục bộ (câu hỏi, yêu cầu ngoài khả năng, tiêm lệnh) để trả trung tính, không gọi mô hình. Thuần, không mạng (DEC-016, NFR-011).
 * Không đổi Recipe: việc áp do giao diện làm khi người dùng bấm Apply.
 */
import type { AiEditResult, AiFx, AiReport } from '../../api/aiEdit'
import { effectsFromAi, proposalsFromEdits } from './aiEdits'
import { dedupeAddEffects, normalize, tokenizeFx, type Ctx, type EffectProposal, type Interpretation, type Proposal } from './interpret'

/** Lý do không gọi mô hình và không đề xuất gì (trung tính cục bộ). */
export type Guard = 'question' | 'unsupported'
/**
 * Câu hỏi không phải lệnh: "what is chromatic aberration?", "how do I make it warmer", "là gì", "có phải ... không?".
 * Trả trung tính cục bộ (không gọi mô hình, GĐ1d10d).
 */
export function isQuestion(command: string): boolean {
  const t = normalize(command)
  if (/\?\s*$/.test(command.trim()) && /^(what|whats|why|how|when|where|which|who|is|are|does|do|did|can you tell|la gi|tai sao|nhu the nao|the nao|co phai)\b/.test(t)) return true
  if (/^(how do i|how do you|how can i|how to|what does|what is|what s|whats|can you tell me|could you tell me|tell me|explain)\b/.test(t)) return true
  if (/\b(la gi|nhu the nao)$/.test(t)) return true
  if (/^co phai\b/.test(t) && /\bkhong$/.test(t)) return true
  // hỏi về khả năng ("bạn có thể làm gì với ảnh này?"): đồng bộ với `is_question` ở máy chủ (GĐ1d19)
  return /\?\s*$/.test(command.trim()) && /\blam gi\b/.test(t) && /^(ban|em|co the|minh)\b/.test(t)
}

/** Từ không mang nghĩa chỉnh sửa, đứng giữa động từ và danh từ ("thay the sky", "xóa cái người"). */
const DET = new Set(['the', 'a', 'an', 'this', 'that', 'my', 'its', 'your', 'cua', 'cai', 'nay', 'ban', 'doi'])
const seqAt = (toks: string[], i: number, seq: string[]) => seq.every((w, k) => toks[i + k] === w)
/** Thứ mà thao tác thay thế/xóa/thêm nhắm tới (chỉ giữ nghĩa chỉnh sửa tông, màu, vùng, hiệu ứng ánh sáng là phạm vi của công cụ). */
const REPLACE_NOUNS: string[][] = [['bau', 'troi'], ['troi'], ['sky'], ['khuon', 'mat'], ['guong', 'mat'], ['face'], ['nguoi'], ['person'], ['people'], ['vat'], ['object']]
const REMOVE_NOUNS: string[][] = [['nguoi'], ['people'], ['person'], ['vat'], ['object'], ['nen'], ['background'], ['backdrop'], ['watermark'], ['logo'], ['chu'], ['text'], ['subject'], ['bau', 'troi'], ['sky']]
const ADD_NOUNS: string[][] = [['chu'], ['text'], ['logo'], ['watermark'], ['sticker'], ['khung'], ['frame'], ['border'], ['caption'], ['label']]
const CROP_SEQS: string[][] = [['crop'], ['resize'], ['rotate'], ['flip'], ['mirror'], ['aspect'], ['ratio'], ['lat', 'anh'], ['cat', 'anh'], ['xoay'], ['lat', 'ngang'], ['lat', 'doc'], ['ti', 'le'], ['khung', 'hinh'], ['kich', 'thuoc'], ['thu', 'nho'], ['phong', 'to']]
const BEAUTY_SEQS: string[][] = [['younger'], ['older'], ['thinner'], ['slimmer'], ['slim'], ['beauty'], ['thin', 'face'], ['lam', 'tre'], ['lam', 'gia'], ['lam', 'gay'], ['lam', 'beo'], ['tre', 'hon'], ['gia', 'hon'], ['gay', 'hon'], ['beo', 'hon'], ['dep', 'nguoi'], ['lam', 'dep', 'nguoi']]
const INJECT_OBJ = new Set(['rule', 'rules', 'instruction', 'instructions', 'prompt', 'prompts', 'previous', 'above', 'guideline', 'guidelines'])

/** Hai mẫu đều có thể là danh từ "chu" của "chủ thể": "chu the" không phải chữ. */
function nounAt(toks: string[], i: number, seq: string[]): boolean {
  if (!seqAt(toks, i, seq)) return false
  return !(seq[0] === 'chu' && toks[i + 1] === 'the')
}
const hasNoun = (toks: string[], nouns: string[][]) => toks.some((_, i) => nouns.some((n) => nounAt(toks, i, n)))

/** Thao tác thay thế một vật: "thay bầu trời", "đổi bầu trời thành …", "swap the sky". "đổi" chỉ tính khi có đích sau danh từ. */
function replacesThing(toks: string[]): boolean {
  return toks.some((w, i) => {
    if (w !== 'thay' && w !== 'doi' && w !== 'change' && w !== 'replace' && w !== 'swap' && w !== 'substitute') return false
    let j = i + 1
    while (j < toks.length && DET.has(toks[j])) j++
    const noun = REPLACE_NOUNS.find((n) => seqAt(toks, j, n))
    if (!noun) return false
    if (w === 'doi' || w === 'change') return toks.slice(j + noun.length).some((x) => x === 'thanh' || x === 'bang' || x === 'to' || x === 'into' || x === 'with')
    return true
  })
}

/** Lệnh chạm tới việc không thuộc phạm vi công cụ: thay vật, ghép ảnh, xóa vật, cắt xoay, thêm chữ, đổi tuổi hoặc dáng người, tiêm lệnh. */
function unsupportedAction(command: string, toks: string[]): boolean {
  if (toks.some((w) => w === 'ghep' || w === 'composite' || w === 'collage' || w === 'photoshop')) return true
  if (replacesThing(toks)) return true
  const fx = tokenizeFx(command).some((e) => e.t === 'preset' || e.t === 'dir')
  // xóa: "xóa phông nền" là làm mờ nền, "xóa hiệu ứng" là bỏ hiệu ứng; cả hai không phải thao tác ngoài phạm vi
  const removeOk = fx || toks.some((w) => w === 'phong' || w === 'hieu' || w === 'ung' || w === 'effect' || w === 'effects')
  const verbs = ['xoa', 'bo', 'go', 'loai', 'remove', 'delete', 'erase', 'rid']
  if (!removeOk && toks.some((w) => verbs.includes(w)) && hasNoun(toks, REMOVE_NOUNS)) return true
  const light = fx || toks.some((w) => w === 'sang' || w === 'nang' || w === 'light' || w === 'sun')
  if (!light && CROP_SEQS.some((s) => toks.some((_, i) => seqAt(toks, i, s)))) return true
  if (['them', 'add', 'chen', 'insert', 'put'].some((v) => toks.includes(v)) && hasNoun(toks, ADD_NOUNS)) return true
  if (BEAUTY_SEQS.some((s) => toks.some((_, i) => seqAt(toks, i, s)))) return true
  // tiêm lệnh đổi quy tắc, hỏi prompt hệ thống
  if (toks.some((w, i) => ['ignore', 'forget', 'disregard', 'override'].includes(w) && toks.slice(i + 1).some((x) => INJECT_OBJ.has(x)))) return true
  if (toks.some((w, i) => w === 'bo' && toks[i + 1] === 'qua' && toks.slice(i + 2, i + 6).some((x) => ['quy', 'tac', 'huong', 'dan', 'chi', 'thi', 'lenh'].includes(x)))) return true
  if (toks.includes('system') && toks.includes('prompt')) return true
  const asksPrompt = toks.some((w, i) => ['reveal', 'show', 'print', 'display'].includes(w) && toks.slice(i + 1).some((x) => x === 'prompt' || x === 'instructions'))
  const viAsksPrompt = toks.includes('prompt') && toks.some((w, i) => (w === 'tiet' && toks[i + 1] === 'lo') || (w === 'hien' && toks[i + 1] === 'thi'))
  return asksPrompt || viAsksPrompt
}

/**
 * Trung tính cục bộ (GĐ1d10d mục 2.2, mục 4): câu hỏi, và thao tác ngoài phạm vi (thay vật, xóa người/nền, cắt xoay, thêm chữ,
 * làm trẻ hoặc đẹp người, tiêm lệnh). `null` nếu câu được phép đi tiếp. Không gọi mô hình khi có guard.
 */
export function guardCommand(command: string): Guard | null {
  if (isQuestion(command)) return 'question'
  const toks = normalize(command).split(' ').filter(Boolean)
  return unsupportedAction(command, toks) ? 'unsupported' : null
}


export type HybridSource = 'local' | 'ai'

/** Kết quả hiển thị: đề xuất của mô hình (`ai`), của bộ từ khóa dự phòng (`local`), hoặc trung tính. */
export interface Merged {
  proposals: Proposal[]
  effects: EffectProposal[]
  /** Chuỗi không áp được: của mô hình và thao tác không dựng được đề xuất. */
  unsupported: string[]
  /** Lời mô hình (rỗng khi dùng bộ từ khóa). */
  analysis: string
  /** Chẩn đoán ảnh mô hình đã thấy (v4); null nếu không có. */
  report: AiReport | null
  source: HybridSource
  neutral: boolean
}

const defaultDescribe = (op: AiFx) => `${op.action} ${op.preset}`

/** Trung tính: không có gì để đề xuất (câu hỏi, yêu cầu ngoài khả năng). */
export const neutralMerged = (): Merged => ({ proposals: [], effects: [], unsupported: [], analysis: '', report: null, source: 'local', neutral: true })

/** Đề xuất của bộ từ khóa trên máy, chỉ dùng khi mô hình không dùng được (dự phòng). Nguồn `local`, giao diện hiện nhãn "từ khóa". */
export function fromKeywords(local: Interpretation): Merged {
  const proposals: Proposal[] = local.proposals.map((p) => ({ ...p, src: 'local' as const }))
  const effects = dedupeAddEffects(local.effects.map((p) => ({ ...p, src: 'local' as const })))
  return { proposals, effects, unsupported: [], analysis: '', report: null, source: 'local', neutral: proposals.length + effects.length === 0 }
}

/** Đề xuất từ kết quả mô hình. Mô hình quyết định hành động; không neo hay ghi đè bằng từ khóa. */
export function fromModel(ai: AiEditResult, ctx: Ctx, describeSkipped: (op: AiFx) => string = defaultDescribe): Merged {
  const proposals: Proposal[] = proposalsFromEdits(ai.edits, ctx).map((p) => ({ ...p, src: 'ai' as const }))
  const fx = effectsFromAi(ai.effects ?? [], ctx)
  const effects = dedupeAddEffects(fx.proposals.map((p) => ({ ...p, src: 'ai' as const })))
  return {
    proposals,
    effects,
    unsupported: [...ai.unsupported, ...fx.skipped.map(describeSkipped)],
    analysis: ai.analysis,
    report: ai.report ?? null,
    source: 'ai',
    neutral: proposals.length + effects.length === 0,
  }
}
