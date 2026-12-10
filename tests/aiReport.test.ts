import { describe, expect, it } from 'vitest'
import type { AiReport } from '../src/api/aiEdit'
import { summarizeReport } from '../src/editor/commands/report'
import { translate, type Key } from '../src/i18n'

// GĐ1d11a mục 2.3: dòng "AI thấy" tóm tắt report v4. Mục normal bị bỏ; vắng report thì không có dòng.
const en = (key: Key, params?: Record<string, string | number>) => translate('en', key, params)
const vi = (key: Key, params?: Record<string, string | number>) => translate('vi', key, params)

const base: AiReport = {
  brightness: 'normal',
  exposure_stops: 0,
  contrast: 'normal',
  highlights_clipped_pct: 0,
  shadows_clipped_pct: 0,
  saturation: 'normal',
  cast: 'normal',
  cast_strength: 'normal',
  people: null,
}

describe('summarizeReport', () => {
  it('vắng report hoặc mọi mục bình thường thì chuỗi rỗng', () => {
    expect(summarizeReport(null, en)).toBe('')
    expect(summarizeReport(undefined, en)).toBe('')
    expect(summarizeReport(base, en)).toBe('')
  })

  it('ví dụ trong spec: tối, tương phản thấp, màu nhạt, da tối hơn khung', () => {
    const r: AiReport = {
      ...base,
      brightness: 'dark',
      exposure_stops: -1.8,
      contrast: 'low',
      saturation: 'muted',
      people: { frame_pct: 20, skin_vs_frame_stops: -1.2, background_vs_frame_stops: 0 },
    }
    expect(summarizeReport(r, en)).toBe('dark (−1.8 stops) · low contrast · muted colours · skin 1.2 stops darker than the frame')
  })

  it('bản tiếng Việt dùng nhãn và chữ của bản dịch', () => {
    const r: AiReport = {
      ...base,
      brightness: 'dark',
      exposure_stops: -1.8,
      contrast: 'low',
      saturation: 'muted',
      people: { frame_pct: 20, skin_vs_frame_stops: -1.2, background_vs_frame_stops: 0 },
    }
    expect(summarizeReport(r, vi)).toBe('tối (−1.8 stop) · tương phản thấp · màu nhạt · da tối hơn khung 1.2 stop')
  })

  it('vùng cháy và kẹt chỉ hiện khi từ 1% trở lên', () => {
    expect(summarizeReport({ ...base, highlights_clipped_pct: 2.5, shadows_clipped_pct: 0.4 }, en)).toBe('highlights clipped 2.5%')
    expect(summarizeReport({ ...base, shadows_clipped_pct: 3 }, en)).toBe('shadows clipped 3%')
  })

  it('da lệch khung dưới nửa stop thì bỏ; da sáng hơn thì nói "brighter"', () => {
    expect(summarizeReport({ ...base, people: { frame_pct: 10, skin_vs_frame_stops: 0.3, background_vs_frame_stops: 0 } }, en)).toBe('')
    expect(summarizeReport({ ...base, people: { frame_pct: 10, skin_vs_frame_stops: 0.8, background_vs_frame_stops: 0 } }, en)).toBe(
      'skin 0.8 stops brighter than the frame',
    )
  })

  it('nhãn lạ (server thêm sau) giữ nguyên chữ', () => {
    expect(summarizeReport({ ...base, brightness: 'weird', exposure_stops: -0.5 }, en)).toBe('weird (−0.5 stops)')
  })
})
