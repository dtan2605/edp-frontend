/**
 * Dòng "AI thấy" (spec GĐ1d11a mục 2.3): tóm tắt `report` của phản hồi v4 thành một chuỗi ngắn, ví dụ
 * "dark (−1.8 stops) · low contrast · muted colours · skin 1.2 stops darker than the frame".
 * Mục bình thường (normal) bị bỏ. Nhãn lạ (server thêm sau) giữ nguyên chữ. Thuần, không mạng.
 */
import type { AiReport } from '../../api/aiEdit'
import type { Key } from '../../i18n'

type Translate = (key: Key, params?: Record<string, string | number>) => string

const NORMAL = 'normal'
/** Vùng cháy/kẹt dưới 1% điểm ảnh thì không đáng nói. */
const CLIP_MIN_PCT = 1
/** Da lệch khung dưới nửa stop thì không đáng nói. */
const SKIN_MIN_STOPS = 0.5

const LABEL_KEY: Record<string, Key> = {
  very_dark: 'ai.label.very_dark',
  dark: 'ai.label.dark',
  bright: 'ai.label.bright',
  very_bright: 'ai.label.very_bright',
  low: 'ai.label.low',
  high: 'ai.label.high',
  muted: 'ai.label.muted',
  vivid: 'ai.label.vivid',
  warm: 'ai.label.warm',
  cool: 'ai.label.cool',
}

/** Số một chữ số thập phân, dấu trừ dùng dấu âm Unicode cho dễ đọc. */
const fmt = (v: number): string => String(Number(v.toFixed(1))).replace('-', '−')

const label = (v: string, t: Translate): string => {
  const k = LABEL_KEY[v]
  return k === undefined ? v : t(k)
}

/** Chuỗi tóm tắt `report`; rỗng nếu không có report hoặc mọi mục đều bình thường. */
export function summarizeReport(report: AiReport | null | undefined, t: Translate): string {
  if (!report) return ''
  const parts: string[] = []
  if (report.brightness !== NORMAL) {
    parts.push(t('ai.report.brightness', { label: label(report.brightness, t), n: fmt(report.exposure_stops) }))
  }
  if (report.contrast !== NORMAL) parts.push(t('ai.report.contrast', { label: label(report.contrast, t) }))
  if (report.saturation !== NORMAL) parts.push(t('ai.report.colour', { label: label(report.saturation, t) }))
  if (report.cast !== NORMAL) parts.push(t('ai.report.cast', { label: label(report.cast, t) }))
  if (report.highlights_clipped_pct >= CLIP_MIN_PCT) parts.push(t('ai.report.clipHi', { pct: fmt(report.highlights_clipped_pct) }))
  if (report.shadows_clipped_pct >= CLIP_MIN_PCT) parts.push(t('ai.report.clipLo', { pct: fmt(report.shadows_clipped_pct) }))
  const people = report.people
  if (people && Math.abs(people.skin_vs_frame_stops) >= SKIN_MIN_STOPS) {
    const key: Key = people.skin_vs_frame_stops < 0 ? 'ai.report.skinDarker' : 'ai.report.skinBrighter'
    parts.push(t(key, { n: fmt(Math.abs(people.skin_vs_frame_stops)) }))
  }
  return parts.join(' · ')
}
