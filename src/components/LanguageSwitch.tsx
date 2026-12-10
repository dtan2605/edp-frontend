import { useI18n, type Lang } from '../i18n'

export function LanguageSwitch() {
  const { lang, setLang, t } = useI18n()
  const options: Lang[] = ['en', 'vi']
  return (
    <div className="lang-switch" role="group" aria-label={t('lang.label')}>
      {options.map((l) => (
        <button key={l} type="button" className="lang-button" aria-pressed={lang === l} lang={l} onClick={() => setLang(l)}>
          <span aria-hidden="true">{l.toUpperCase()}</span>
          <span className="visually-hidden">{t(l === 'en' ? 'lang.en' : 'lang.vi')}</span>
        </button>
      ))}
    </div>
  )
}
