/**
 * Áp một đề xuất hiệu ứng (GĐ1d10 Task 6) lên Recipe. Thuần: trả Recipe mới; giao diện gọi khi người dùng bấm Apply (một bước Undo).
 */
import { addEffect, addLook, nextEffectId, removeEffect, removeLook, setEffectArea, setEffectField, stepLook } from '../effectsEdit'
import type { Recipe } from '../recipeEdit'
import type { EffectProposal } from './interpret'

export function applyEffectProposal(r: Recipe, p: EffectProposal): Recipe {
  if (p.look) {
    if (p.op === 'add') return addLook(r, p.look.id, { angle: p.look.angle, from: p.look.from, scale: p.look.scale })
    if (p.op === 'remove') return removeLook(r, p.look.id)
    return stepLook(r, p.look.id, p.look.step)
  }
  if (p.op === 'remove') return p.targetId ? removeEffect(r, p.targetId) : r
  let out = r
  let id = p.targetId ?? ''
  if (p.op === 'add') {
    id = nextEffectId(r)
    out = addEffect(r, p.presetId)
    if (out === r) return r // đủ 12 hiệu ứng hoặc mẫu lạ: không đổi
  }
  for (const c of p.changes) out = setEffectField(out, id, c.path, c.value)
  if (p.area) out = setEffectArea(out, id, p.area)
  return out
}
