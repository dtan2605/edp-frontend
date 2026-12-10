/**
 * Hàm chấm bộ đo AI (GĐ1d10d Task 5). Cùng một hàm dùng cho ba cấu hình L, M, H, và bám luật của `ai_edit_fx_real.rs`:
 * - `expect` (thanh): mỗi mục phải có một đề xuất khớp; `forbid`: không đề xuất nào khớp.
 * - `expect_effects`: mỗi mục phải có một hiệu ứng khớp; `forbid_effects`: không hiệu ứng nào khớp.
 * - trung tính (`neutral: true`): không có đề xuất thanh nào và không có hiệu ứng nào.
 *
 * Khác với Rust, ở đây có thêm luật (theo yêu cầu chủ dự án): đề xuất thanh hoặc hiệu ứng không thuộc mục `expect` nào là SAI
 * (thành phần thừa gây hại). Rust chỉ kiểm hiệu ứng thừa khi `strict: true`.
 *
 * Phạm vi chấm có chủ đích hẹp hơn Rust:
 * - BỎ QUA `min_abs` và `max_abs` (biên độ) ở cả ba cấu hình: số đo này không chấm biên độ.
 * - BỎ QUA `amount` của hiệu ứng: đề xuất hiệu ứng không giữ `amount` của mô hình (`effectsFromAi` chỉ giữ "nhẹ").
 * - Đề xuất thanh không áp được (`unsupported`) không được tính.
 */
import { FROM_TO_NAME } from '../src/editor/commands/aiEdits'
import type { EffectProposal, Proposal } from '../src/editor/commands/interpret'

/** Một kỳ vọng về thanh (đọc từ bộ đo). Trường vắng = không kiểm. */
export interface EvalEdit {
  scope?: string | string[]
  param?: string | string[]
  band?: string | string[]
  channel?: string | string[]
  sign?: number
  min_abs?: number
  max_abs?: number
}

/** Một kỳ vọng về hiệu ứng (đọc từ bộ đo). Trường vắng = không kiểm. */
export interface EvalFx {
  preset?: string | string[]
  action?: string | string[]
  color?: string | string[]
  from?: string | string[]
  amount?: string | string[]
}

/** Một câu của bộ đo. `current` và `photo` không dùng ở đây (bộ chạy lấy từ ảnh thật qua máy chủ). */
export interface EvalCase {
  id: string
  split: string
  group: string
  command: string
  neutral?: boolean
  expect?: EvalEdit[]
  forbid?: EvalEdit[]
  expect_effects?: EvalFx[]
  forbid_effects?: EvalFx[]
  strict?: boolean
}

/** Kết quả của một cấu hình cho một câu (đề xuất trên giao diện). */
export interface EvalResult {
  proposals: Proposal[]
  effects: EffectProposal[]
  unsupported: string[]
}

/** Thanh đã quy đổi để chấm: phạm vi, tham số, kênh HSL và dấu của thay đổi (dấu của `to − from`). */
export interface Bar {
  scope: string
  param: string
  band?: string
  channel?: string
  sign: number
}

/** Hiệu ứng đã quy đổi để chấm. `action` là `none` khi không có ý định rõ (ví dụ chỉnh không đổi). */
export interface Fx {
  preset: string
  action: 'add' | 'remove' | 'stronger' | 'weaker' | 'none'
  color: string
  from: string
}

export interface Verdict {
  ok: boolean
  reasons: string[]
}

const FROM_REVERSE: Record<string, string> = Object.fromEntries(Object.entries(FROM_TO_NAME).map(([snake, name]) => [name, snake]))

/** Khớp một trường: vắng trong kỳ vọng = đúng; chuỗi = bằng; mảng = thuộc mảng. */
function fieldOk(want: string | string[] | undefined, have: string | undefined): boolean {
  if (want === undefined) return true
  if (typeof want === 'string') return have === want
  return have !== undefined && want.includes(have)
}

/** Quy đổi một đề xuất thanh. `null` nếu không áp được (bị bỏ qua khi chấm). */
export function barOf(p: Proposal): Bar | null {
  if (p.unsupported) return null
  const sign = Math.sign(p.to - p.from)
  if (p.prop === 'hsl') {
    // khóa dạng hsl-<dải>-<kênh> (từ khóa và mô hình đều dùng); kênh vắng thì là sat như lệnh từ khóa
    const m = /^hsl-([a-z]+)-(hue|sat|lum)$/.exec(p.key)
    return { scope: p.scope, param: 'hsl', band: m?.[1] ?? p.band, channel: m?.[2] ?? p.channel ?? 'sat', sign }
  }
  return { scope: p.scope, param: p.prop, sign }
}

/** Quy đổi một đề xuất hiệu ứng: loại thao tác, màu, hướng (tên snake như bộ đo). */
export function fxOf(f: EffectProposal): Fx {
  const color = f.details.find((d) => d.k === 'color')
  const dir = f.details.find((d) => d.k === 'dir')
  let action: Fx['action']
  if (f.op === 'add' || f.op === 'remove') action = f.op
  else {
    const inten = f.details.find((d): d is { k: 'intensity'; from: number; to: number } => d.k === 'intensity')
    action = inten === undefined || inten.to === inten.from ? 'none' : inten.to > inten.from ? 'stronger' : 'weaker'
  }
  return {
    preset: f.presetId,
    action,
    color: color?.k === 'color' ? color.name : 'none',
    from: dir?.k === 'dir' ? (FROM_REVERSE[dir.name] ?? dir.name) : 'none',
  }
}

const matchEdit = (m: EvalEdit, b: Bar): boolean =>
  fieldOk(m.scope, b.scope) && fieldOk(m.param, b.param) && fieldOk(m.band, b.band) && fieldOk(m.channel, b.channel) && (m.sign === undefined || m.sign === b.sign)

const matchFx = (m: EvalFx, f: Fx): boolean =>
  fieldOk(m.preset, f.preset) && fieldOk(m.action, f.action) && fieldOk(m.color, f.color) && fieldOk(m.from, f.from)

const showBar = (b: Bar) => `${b.scope}/${b.param}${b.band ? `/${b.band}` : ''}${b.channel ? `/${b.channel}` : ''} ${b.sign > 0 ? '+' : b.sign < 0 ? '-' : '0'}`
const showFx = (f: Fx) => `${f.preset}/${f.action}${f.color !== 'none' ? `/${f.color}` : ''}${f.from !== 'none' ? `/${f.from}` : ''}`

/** Chấm một câu theo luật ở đầu tệp. */
export function score(c: EvalCase, r: EvalResult): Verdict {
  const bars = r.proposals.map(barOf).filter((b): b is Bar => b !== null)
  const fxs = r.effects.map(fxOf)
  if (c.neutral) {
    const why: string[] = []
    if (bars.length > 0) why.push(`đáng lẽ trung tính: ${bars.length} thanh (${bars.map(showBar).join(', ')})`)
    if (fxs.length > 0) why.push(`đáng lẽ trung tính: ${fxs.length} hiệu ứng (${fxs.map(showFx).join(', ')})`)
    return { ok: why.length === 0, reasons: why }
  }
  const reasons: string[] = []
  const expect = c.expect ?? []
  const expectFx = c.expect_effects ?? []
  expect.forEach((m, i) => {
    if (!bars.some((b) => matchEdit(m, b))) reasons.push(`thiếu expect[${i}]`)
  })
  ;(c.forbid ?? []).forEach((m, i) => {
    if (bars.some((b) => matchEdit(m, b))) reasons.push(`dính forbid[${i}]`)
  })
  expectFx.forEach((m, i) => {
    if (!fxs.some((f) => matchFx(m, f))) reasons.push(`thiếu expect_effects[${i}]`)
  })
  ;(c.forbid_effects ?? []).forEach((m, i) => {
    if (fxs.some((f) => matchFx(m, f))) reasons.push(`dính forbid_effects[${i}]`)
  })
  // thành phần thừa gây hại: không thuộc mục kỳ vọng nào
  for (const b of bars) if (!expect.some((m) => matchEdit(m, b))) reasons.push(`thanh thừa ${showBar(b)}`)
  for (const f of fxs) if (!expectFx.some((m) => matchFx(m, f))) reasons.push(`hiệu ứng thừa ${showFx(f)}`)
  return { ok: reasons.length === 0, reasons }
}
