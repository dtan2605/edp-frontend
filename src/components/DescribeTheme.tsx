import { AlertCircle, Loader2 } from 'lucide-react'
import { useId, useState } from 'react'
import { apiErrorMessage } from '../api/errors'
import { createPersonalTheme, generateTheme, matchTheme, themeName, type Generated, type PersonalSaved, type ThemeMatch } from '../api/themes'
import { mentionsRegion } from '../editor/commands/regionHint'
import { getNumber, HSL_BANDS, type Recipe } from '../editor/recipeEdit'
import { useI18n } from '../i18n'

const DESCRIPTION_MAX = 300
const NAME_MAX = 60

interface Props {
  lang: 'en' | 'vi'
  onSaved: (theme: PersonalSaved) => void
  /** Mô tả khớp một chủ đề đã có và người dùng chọn dùng nó (không tạo mới). */
  onUseExisting: (theme: ThemeMatch) => void
}

interface Row {
  label: string
  value: string
}

type Tk = (key: string, params?: Record<string, string | number>) => string

/** Các dòng tham số khác 0 của kết quả (spec GĐ1d7b mục 5), theo tên người đọc được; số theo ngôn ngữ giao diện. */
function paramRows(g: Generated, lang: 'en' | 'vi', tk: Tk): Row[] {
  const r: Recipe = g.recipe
  const nf = (opts: Intl.NumberFormatOptions) => new Intl.NumberFormat(lang, opts)
  const signed = nf({ signDisplay: 'always', maximumFractionDigits: 2 })
  const plain = nf({ maximumFractionDigits: 0 })
  const rows: Row[] = []

  if (g.exposure_offset !== 0) rows.push({ label: tk('describe.param.exposure'), value: signed.format(g.exposure_offset) })

  const simple: Array<[string, string[]]> = [
    ['describe.param.contrast', ['tone', 'contrast']],
    ['describe.param.highlights', ['tone', 'highlights']],
    ['describe.param.shadows', ['tone', 'shadows']],
    ['describe.param.blacks', ['tone', 'blacks']],
    ['describe.param.saturation', ['color', 'saturation']],
    ['describe.param.vibrance', ['color', 'vibrance']],
    ['describe.param.clarity', ['detail', 'clarity']],
  ]
  const mono = g.levels?.monochrome === true
  for (const [key, path] of simple) {
    // đen trắng đặt bão hòa −100 trong Recipe: không hiện như một thanh riêng
    if (mono && path[1] === 'saturation') continue
    const v = getNumber(r, path, 0)
    if (v !== 0) rows.push({ label: tk(key), value: signed.format(v) })
  }
  if (mono) rows.push({ label: tk('describe.param.monochrome'), value: '' })

  const tone = (key: string, path: string[]) => {
    const sat = getNumber(r, [...path, 'sat'], 0)
    if (sat > 0) rows.push({ label: tk(key), value: tk('describe.toneValue', { hue: plain.format(getNumber(r, [...path, 'hue'], 0)), sat: plain.format(sat) }) })
  }
  tone('describe.param.warmth', ['color', 'grade', 'midtones'])
  tone('describe.param.shadowTint', ['color', 'grade', 'shadows'])
  tone('describe.param.highlightTint', ['color', 'grade', 'highlights'])

  for (const band of HSL_BANDS) {
    const hue = getNumber(r, ['color', 'hsl', band, 'hue'], 0)
    const sat = getNumber(r, ['color', 'hsl', band, 'sat'], 0)
    const lum = getNumber(r, ['color', 'hsl', band, 'lum'], 0)
    if (hue !== 0 || sat !== 0 || lum !== 0) {
      rows.push({
        label: tk('describe.param.hsl', { band: tk(`editor.hsl.band.${band}`) }),
        value: tk('describe.hslValue', { hue: plain.format(hue), sat: plain.format(sat), lum: plain.format(lum) }),
      })
    }
  }
  return rows
}

/**
 * Khối "Describe a theme" ở bước ② (spec GĐ1d7b mục 5): gõ mô tả, máy chủ tạo chủ đề, xem "Hiểu là" và tham số, rồi mới lưu.
 * Chưa lưu gì cho đến khi bấm Save; không áp lên ảnh.
 */
export function DescribeTheme({ lang, onSaved, onUseExisting }: Props) {
  const { tk } = useI18n()
  const titleId = useId()
  const textId = useId()
  const tipId = useId()
  const nameId = useId()

  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Generated | null>(null)
  const [matched, setMatched] = useState<ThemeMatch | null>(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const trimmed = text.trim()

  /** Dò chủ đề đã có trước (tức thì, không dùng mô hình); chỉ khi không khớp, hoặc người dùng chọn "tạo mới", mới sinh chủ đề mới. */
  const generate = async (skipMatch: boolean) => {
    setBusy(true)
    setError(null)
    setSaveError(null)
    setResult(null)
    setMatched(null)
    try {
      if (!skipMatch) {
        // dò là bước phụ: lỗi (ví dụ máy chủ cũ chưa có route) thì bỏ qua và sinh mới như trước
        const m = await matchTheme(trimmed).catch(() => null)
        if (m) {
          setMatched(m)
          return
        }
      }
      const g = await generateTheme(trimmed)
      setResult(g)
      setName((g.name[lang] || g.name.en || '').slice(0, NAME_MAX))
    } catch (e) {
      setError(apiErrorMessage(tk, e))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!result) return
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await createPersonalTheme(name.trim(), result.recipe, result.exposure_offset)
      setResult(null)
      setText('')
      onSaved(saved)
    } catch (e) {
      setSaveError(apiErrorMessage(tk, e))
    } finally {
      setSaving(false)
    }
  }

  const rows = result && !result.neutral ? paramRows(result, lang, tk) : []

  return (
    <section className="describe" aria-labelledby={titleId}>
      <h2 id={titleId} className="section-title">
        {tk('describe.title')}
      </h2>
      <div className="field">
        <label htmlFor={textId}>{tk('describe.label')}</label>
        <textarea id={textId} rows={3} maxLength={DESCRIPTION_MAX} value={text} disabled={busy} aria-describedby={tipId} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="describe-foot">
        <span id={tipId} className="field-hint">
          {tk('describe.tip')} <span aria-hidden="true">{tk('describe.count', { n: text.length })}</span>
        </span>
        <button type="button" className="button button-primary" disabled={trimmed === '' || busy} onClick={() => void generate(false)}>
          {tk('describe.generate')}
        </button>
      </div>

      {busy ? (
        <p role="status" className="describe-status">
          <Loader2 aria-hidden="true" size={16} className="spin" />
          {tk('describe.generating')}
        </p>
      ) : null}
      {error ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {error}
        </div>
      ) : null}

      {matched ? (
        <div className="describe-result" role="status">
          <p>{tk('describe.matched', { name: themeName(matched, lang) })}</p>
          <div className="describe-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                onUseExisting(matched)
                setMatched(null)
                setText('')
              }}
            >
              {tk('describe.matchUse')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => void generate(true)}>
              {tk('describe.matchCreate')}
            </button>
          </div>
        </div>
      ) : null}

      {result && result.neutral ? (
        <>
          <p role="status">{tk('describe.neutral')}</p>
          {mentionsRegion(trimmed) ? (
            <div className="banner banner-warn" role="note">
              <AlertCircle aria-hidden="true" size={16} />
              {tk('describe.regionWarning')}
            </div>
          ) : null}
        </>
      ) : null}

      {result && !result.neutral ? (
        <div className="describe-result">
          <p>
            <strong>{tk('describe.understood')}:</strong> {result.understood}
          </p>
          {mentionsRegion(trimmed) ? (
            <div className="banner banner-warn" role="note">
              <AlertCircle aria-hidden="true" size={16} />
              {tk('describe.regionWarning')}
            </div>
          ) : null}
          <div className="field">
            <label htmlFor={nameId}>{tk('describe.name')}</label>
            <input id={nameId} type="text" maxLength={NAME_MAX} value={name} disabled={saving} onChange={(e) => setName(e.target.value)} />
          </div>
          {rows.length > 0 ? (
            <>
              <h3 className="section-title">{tk('describe.params')}</h3>
              <dl className="describe-params">
                {rows.map((row) => (
                  <div key={row.label} className="describe-param">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
          {result.unsupported.length > 0 ? (
            <div>
              <h3 className="section-title">{tk('describe.notIncluded')}</h3>
              <ul>
                {result.unsupported.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {saveError ? (
            <div className="banner banner-error" role="alert">
              <AlertCircle aria-hidden="true" size={16} />
              {saveError}
            </div>
          ) : null}
          <div className="describe-actions">
            <button type="button" className="button button-primary" disabled={saving || name.trim() === ''} onClick={() => void save()}>
              {tk('describe.save')}
            </button>
            <button type="button" className="button" disabled={saving} onClick={() => setResult(null)}>
              {tk('describe.discard')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
