import { describe, expect, it } from 'vitest'
import type { EffectProposal, Proposal } from '../src/editor/commands/interpret'
import { score, type EvalCase } from '../tests-eval/score'

// Hàm chấm của bộ đo AI (GĐ1d10d Task 5): các ca tay, không gọi máy chủ.

const prop = (over: Partial<Proposal>): Proposal => ({ id: 'p', scope: 'whole', key: 'exposure', prop: 'exposure', from: 0, to: 0.3, ...over })
const fx = (over: Partial<EffectProposal>): EffectProposal => ({
  id: 'fx:0',
  op: 'add',
  presetId: 'glow',
  changes: [],
  details: [],
  needsPerson: false,
  full: false,
  noop: false,
  ...over,
})
const res = (proposals: Proposal[] = [], effects: EffectProposal[] = []) => ({ proposals, effects, unsupported: [] as string[] })
const c = (over: Partial<EvalCase>): EvalCase => ({ id: 't', split: 'dev', group: 'g', command: 'x', ...over })

describe('score: thanh', () => {
  it('khớp đủ, không thừa: đạt', () => {
    expect(score(c({ expect: [{ scope: 'skin', param: 'exposure', sign: 1 }] }), res([prop({ scope: 'skin' })]))).toEqual({ ok: true, reasons: [] })
  })

  it('sai dấu: thiếu kỳ vọng và thanh đó là thừa', () => {
    const v = score(c({ expect: [{ scope: 'whole', param: 'exposure', sign: 1 }] }), res([prop({ from: 0, to: -0.3 })]))
    expect(v.ok).toBe(false)
    expect(v.reasons).toEqual(expect.arrayContaining(['thiếu expect[0]']))
    expect(v.reasons.some((r) => r.startsWith('thanh thừa'))).toBe(true)
  })

  it('thanh không thuộc kỳ vọng nào là SAI (thừa gây hại)', () => {
    const v = score(c({ expect: [{ param: 'exposure' }] }), res([prop({}), prop({ key: 'saturation', prop: 'saturation' })]))
    expect(v.ok).toBe(false)
    expect(v.reasons).toHaveLength(1)
  })

  it('min_abs và max_abs không được chấm (bỏ qua ở mọi cấu hình)', () => {
    expect(score(c({ expect: [{ scope: 'whole', param: 'exposure', min_abs: 3, max_abs: 3 }] }), res([prop({ to: 0.3 })])).ok).toBe(true)
  })

  it('HSL: kênh vắng trên đề xuất từ khóa là sat; khóa hsl-<dải>-<kênh> được tách', () => {
    const p = prop({ key: 'hsl-blue-sat', prop: 'hsl', scope: 'background', band: 'blue', from: 0, to: 5 })
    expect(score(c({ expect: [{ scope: 'background', param: 'hsl', band: 'blue', channel: 'sat', sign: 1 }] }), res([p])).ok).toBe(true)
  })

  it('đề xuất không áp được (unsupported) không bị tính là thừa', () => {
    const p = prop({ key: 'contrast', prop: 'contrast', scope: 'skin', unsupported: true })
    expect(score(c({ neutral: true }), res([p])).ok).toBe(true)
  })

  it('forbid: có thanh cấm khớp là sai', () => {
    const v = score(c({ expect: [{ param: 'exposure' }], forbid: [{ param: 'exposure' }] }), res([prop({})]))
    expect(v.reasons).toContain('dính forbid[0]')
  })
})

describe('score: trung tính', () => {
  it('không đề xuất nào: đạt; có đề xuất: sai', () => {
    expect(score(c({ neutral: true }), res()).ok).toBe(true)
    const v = score(c({ neutral: true }), res([prop({})]))
    expect(v.ok).toBe(false)
    expect(v.reasons[0]).toContain('đáng lẽ trung tính')
  })
})

describe('score: hiệu ứng', () => {
  it('thêm mẫu đúng: đạt', () => {
    expect(score(c({ expect_effects: [{ preset: 'glow', action: 'add' }] }), res([], [fx({})])).ok).toBe(true)
  })

  it('tăng cường độ hiệu ứng có sẵn là stronger; giảm là weaker', () => {
    const up = fx({ op: 'edit', presetId: 'glow', details: [{ k: 'intensity', from: 40, to: 50 }] })
    const down = fx({ op: 'edit', presetId: 'glow', details: [{ k: 'intensity', from: 40, to: 30 }] })
    expect(score(c({ expect_effects: [{ preset: 'glow', action: 'stronger' }] }), res([], [up])).ok).toBe(true)
    expect(score(c({ expect_effects: [{ preset: 'glow', action: 'weaker' }] }), res([], [down])).ok).toBe(true)
  })

  it('màu và hướng được đổi sang tên của bộ đo (topRight → top_right)', () => {
    const f = fx({ presetId: 'rays', details: [{ k: 'color', name: 'warm' }, { k: 'dir', name: 'topRight' }] })
    expect(score(c({ expect_effects: [{ preset: 'rays', action: 'add', color: 'warm', from: 'top_right' }] }), res([], [f])).ok).toBe(true)
  })

  it('hiệu ứng thừa là SAI; remove đúng là đạt', () => {
    const v = score(c({ expect_effects: [{ preset: 'glow', action: 'add' }] }), res([], [fx({}), fx({ op: 'remove', presetId: 'mist' })]))
    expect(v.ok).toBe(false)
    expect(v.reasons.some((r) => r.startsWith('hiệu ứng thừa'))).toBe(true)
    expect(score(c({ expect_effects: [{ preset: 'mist', action: 'remove' }] }), res([], [fx({ op: 'remove', presetId: 'mist' })])).ok).toBe(true)
  })
})
