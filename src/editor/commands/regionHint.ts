/**
 * Nhận biết mô tả chủ đề có nhắc tới một vùng (da, nền, người) hay không (spec GĐ1d7b mục 5, L11).
 * Chỉ để hiện cảnh báo "chủ đề không chỉnh theo vùng"; không đổi gì. Dùng bộ từ khóa của `lexicon.ts` và cách chuẩn hóa của `interpret.ts`.
 * Bỏ các từ trời (troi, bau troi, sky) vì bầu trời là cảnh, không phải lệnh vùng; bỏ vùng toàn ảnh (`whole`) và từ "anh" yếu.
 */
import { REGIONS } from './lexicon'
import { normalize } from './interpret'

const EXCLUDED = new Set(['troi', 'bau troi', 'sky'])

const PHRASES: string[] = REGIONS.filter((r) => r.region !== 'whole').flatMap((r) => r.phrases.filter((p) => !EXCLUDED.has(p)))

export function mentionsRegion(text: string): boolean {
  // khớp theo từ nguyên vẹn: bọc hai đầu bằng khoảng trắng để "da" không khớp trong "dam" hay "nang"
  const padded = ` ${normalize(text)} `
  return PHRASES.some((p) => padded.includes(` ${p} `))
}
