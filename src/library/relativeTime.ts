import type { Lang } from '../i18n'

const WEEK_SECONDS = 7 * 86400
const STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
]

/** "2 hours ago" theo ngôn ngữ giao diện; quá 7 ngày hoặc không đọc được thời điểm thì `null` (hiện ngày đầy đủ). */
export function relativeTime(iso: string, lang: Lang, now: number = Date.now()): string | null {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const sec = Math.round((now - at) / 1000)
  if (Math.abs(sec) > WEEK_SECONDS) return null
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  for (const [unit, size] of STEPS) if (Math.abs(sec) >= size) return rtf.format(-Math.round(sec / size), unit)
  return rtf.format(0, 'second')
}
