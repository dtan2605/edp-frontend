/**
 * Chế độ AI (spec GĐ1d8a mục 2, A2 và A3): đổi mức −3…+3 của mô hình thành thay đổi theo bước của từng thanh, rồi thành đề xuất như lệnh từ khóa.
 * Mô hình không đặt số tuyệt đối; mọi giá trị vẫn kẹp trong khoảng của thanh.
 */
import type { AiEdit, AiFx } from '../../api/aiEdit'
import type { HslBand } from '../recipeEdit'
import { hslId } from '../recipeEdit'
import { lookSize, MAX_EFFECTS } from '../effectsEdit'
import { interpret, proposalsFrom, type AiProp, type Change, type Ctx, type EffectProposal, type Proposal } from './interpret'
import { EFFECT_COLORS, EFFECT_DIRECTIONS, EFFECT_PRESET_PHRASES, EFFECT_SMALL, EFFECT_VERBS, STEP, type CmdProp } from './lexicon'
import presetData from '../../../../themes/effect-presets.json'

/** Mức → hệ số nhân bước: ±1 nhẹ (×0,5), ±2 vừa (×1), ±3 mạnh (×2). Đọc từ `themes/effect-presets.json` (mục `ai_level_factor`). */
export const LEVEL_FACTOR_AI: Record<number, number> = presetData.ai_level_factor

/** Mười một thanh toàn ảnh mà mô hình thấy (`current` gửi lên máy chủ). */
const WHOLE_KEYS = ['exposure', 'kelvin', 'tint', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'vibrance', 'saturation', 'clarity'] as const

/** Đổi từng mức thành thay đổi: `temp` toàn ảnh dùng Kelvin (khóa `kelvin`), `temp` vùng dùng khóa `temp`; HSL dùng khóa `hsl-<dải>-<kênh>`. */
export function editsToChanges(edits: AiEdit[]): Change[] {
  return edits.map((e): Change => {
    const sign = Math.sign(e.level)
    const factor = LEVEL_FACTOR_AI[Math.abs(e.level)] ?? 0
    if (e.param === 'hsl') {
      const band = e.band as HslBand
      const channel = e.channel ?? 'sat'
      const step = channel === 'hue' ? STEP.hslHue : channel === 'lum' ? STEP.hslLum : STEP.hslSat
      return { scope: e.scope, prop: 'hsl', band, channel, key: hslId(band, channel), delta: sign * factor * step }
    }
    if (e.param === 'temp') {
      const whole = e.scope === 'whole'
      return { scope: e.scope, prop: 'temp', key: whole ? 'kelvin' : 'temp', delta: sign * factor * (whole ? STEP.kelvin : STEP.temp) }
    }
    const prop = e.param as CmdProp | AiProp
    return { scope: e.scope, prop, key: prop, delta: sign * factor * STEP[prop] }
  })
}

/** Đề xuất (cũ → mới, đã kẹp) từ danh sách mức của mô hình. */
export function proposalsFromEdits(edits: AiEdit[], ctx: Ctx): Proposal[] {
  const changes = editsToChanges(edits)
  // gắn lý do của mức đầu tiên cùng thanh (id dựng như proposalsFrom: scope:key)
  return proposalsFrom(changes, ctx).map((p) => {
    const reason = edits.find((e, i) => `${changes[i].scope}:${changes[i].key}` === p.id && e.reason)?.reason
    return reason === undefined ? p : { ...p, reason }
  })
}

/** Cỡ Backlight theo mức AI (GĐ1d12, spec mục 2 và 5): nhẹ 0,6, vừa 1, mạnh 1,3. */
export const AI_BACKLIGHT_SCALE: Record<AiFx['amount'], number> = presetData.ai_backlight_scale

/** Hướng do AI chọn (snake_case) → tên hướng trong bảng `EFFECT_DIRECTIONS` của lexicon. */
export const FROM_TO_NAME: Record<string, string> = {
  top: 'top',
  top_right: 'topRight',
  right: 'right',
  bottom_right: 'bottomRight',
  bottom: 'bottom',
  bottom_left: 'bottomLeft',
  left: 'left',
  top_left: 'topLeft',
}

/**
 * Tên mẫu của AI → mẫu trong lexicon (GĐ1d14): `dapple` là nhóm Leaf; `rays` (mẫu cũ) cũng là nhóm Shafts vì từ "rays" nay gọi Light shafts.
 */
export const AI_PRESET_TO_LEXICON: Record<string, string> = { dapple: 'leaf', rays: 'shafts' }

/** Cụm đầu tiên của lexicon cho một thao tác / mẫu / màu / hướng (chỉ dùng để dựng mệnh đề, không dịch). */
const verbPhrase = (action: AiFx['action']): string => EFFECT_VERBS.find((v) => v.op === action)!.phrases[0]
const presetPhrase = (preset: string): string | undefined => {
  const id = AI_PRESET_TO_LEXICON[preset] ?? preset
  return EFFECT_PRESET_PHRASES.find((p) => p.preset === id)?.phrases[0]
}
const colorPhrase = (color: string): string | undefined => EFFECT_COLORS.find((c) => c.name === color)?.phrases[0]
const fromPhrase = (from: string): string | undefined => {
  const name = FROM_TO_NAME[from]
  return name === undefined ? undefined : EFFECT_DIRECTIONS.find((d) => d.name === name)?.phrases[0]
}

/**
 * Đề xuất hiệu ứng từ kết quả AI: mỗi thao tác được dựng thành một mệnh đề tiếng Anh từ chính bảng lexicon rồi đưa qua `interpret`
 * (không viết lại logic). Thao tác không ra đề xuất (ví dụ bỏ một mẫu chưa có) vào `skipped`.
 */
export function effectsFromAi(ops: AiFx[], ctx: Ctx): { proposals: EffectProposal[]; skipped: AiFx[] } {
  const proposals: EffectProposal[] = []
  const skipped: AiFx[] = []
  ops.forEach((op, i) => {
    const parts = [verbPhrase(op.action), presetPhrase(op.preset)]
    if (op.color !== 'none') parts.push(colorPhrase(op.color))
    if (op.from !== 'none') parts.push(fromPhrase(op.from))
    if (op.action === 'add' && op.amount === 'slight') parts.push(EFFECT_SMALL[0])
    const clause = parts.filter((s): s is string => s !== undefined).join(' ')
    const [p] = interpret(clause, ctx).effects
    if (!p) skipped.push(op)
    else {
      // Backlight (GĐ1d12): cỡ theo mức AI chọn khi thêm (nhẹ 0,6; vừa 1; mạnh 1,3)
      const look = p.look && p.op === 'add' ? { ...p.look, scale: AI_BACKLIGHT_SCALE[op.amount] } : p.look
      proposals.push({ ...p, id: `fx:${i}`, reason: op.reason, ...(look ? { look } : {}) })
    }
  })
  // mỗi lần diễn giải chỉ thấy đề xuất của chính nó: đặt lại `full` theo tổng số hiệu ứng (có sẵn + các `add` đã gom)
  let n = ctx.effects?.length ?? 0
  for (const p of proposals) {
    if (p.op !== 'add') continue
    const size = p.look ? lookSize(p.look.id) : 1
    p.full = n + size > MAX_EFFECTS
    n += size
  }
  return { proposals, skipped }
}

/** Giá trị hiện tại của mười một thanh toàn ảnh (đúng thứ người dùng thấy, kể cả Kelvin hiển thị). */
export function currentValues(ctx: Ctx): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of WHOLE_KEYS) out[k] = ctx.value('whole', k)
  return out
}
