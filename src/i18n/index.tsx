import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import en from './en.json'
import vi from './vi.json'

export type Lang = 'en' | 'vi'
export type Key = keyof typeof en
type Params = Record<string, string | number>

const dictionaries: Record<Lang, Record<string, string>> = { en, vi }
const STORAGE_KEY = 'edp.lang'

export function readStoredLang(): Lang {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY)
    return v === 'vi' ? 'vi' : 'en'
  } catch {
    return 'en'
  }
}

function storeLang(lang: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    /* trình duyệt chặn lưu trữ: vẫn dùng được trong phiên này */
  }
}

/** Thay `{tên}` bằng giá trị; thiếu tham số thì giữ nguyên dấu ngoặc để dễ thấy lỗi. */
export function interpolate(text: string, params?: Params): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}

export function translate(lang: Lang, key: string, params?: Params): string {
  const text = dictionaries[lang][key] ?? dictionaries.en[key] ?? key
  return interpolate(text, params)
}

/** Số nhiều: dùng khóa `<key>_one` hoặc `<key>_other` theo quy tắc của ngôn ngữ. */
export function translatePlural(lang: Lang, key: string, n: number, params?: Params): string {
  const form = new Intl.PluralRules(lang).select(n)
  const k = `${key}_${form === 'one' ? 'one' : 'other'}`
  return translate(lang, k, { n, ...params })
}

export function formatBytes(lang: Lang, bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const digits = i === 0 ? 0 : v >= 100 ? 0 : 1
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v)} ${units[i]}`
}

interface I18n {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: Key, params?: Params) => string
  /** Khóa bất kỳ (ví dụ `error.<mã>` do máy chủ trả về). */
  tk: (key: string, params?: Params) => string
  tn: (key: 'library.count' | 'selection.count' | 'delete.body' | 'library.newNotice' | 'library.batch.photos', n: number) => string
  bytes: (n: number) => string
  date: (iso: string) => string
}

const Ctx = createContext<I18n | null>(null)

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(initial ?? readStoredLang())
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const setLang = useCallback((l: Lang) => {
    storeLang(l)
    setLangState(l)
  }, [])
  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      tk: (key, params) => translate(lang, key, params),
      tn: (key, n) => translatePlural(lang, key, n),
      bytes: (n) => formatBytes(lang, n),
      date: (iso) => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
    }),
    [lang, setLang],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n ngoài I18nProvider')
  return v
}
