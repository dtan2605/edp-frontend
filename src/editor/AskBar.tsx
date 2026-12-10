import { ArrowUp } from 'lucide-react'
import { useId, useState, type SyntheticEvent } from 'react'
import { useI18n } from '../i18n'

interface Props {
  /** Gửi một câu cho Ask AI (Editor chuyển sang thẻ Ask AI và gửi). */
  onSend: (text: string) => void
}

/** Chặn sự kiện chuột lan xuống khung phóng (kéo ảnh, nhấp đúp phóng) khi thao tác trên ô này. */
const stop = (e: SyntheticEvent) => e.stopPropagation()

/**
 * Ô Ask AI nổi dưới ảnh (spec GĐ1d11b mục 3.1; vòng 3 mục A1): một hàng ngang thấp, không có gợi ý. Chỉ hiện khi thẻ đang chọn không phải Ask AI;
 * ở thẻ Ask AI đã có ô nhập và chip gợi ý. Nằm trên thanh phóng (không che thanh phóng).
 */
export function AskBar({ onSend }: Props) {
  const { t } = useI18n()
  const id = useId()
  const [text, setText] = useState('')

  const send = (raw: string) => {
    const v = raw.trim()
    if (v === '') return
    onSend(v)
    setText('')
  }

  return (
    <div className="ask-bar" onPointerDown={stop} onDoubleClick={stop}>
      <form
        className="ask-bar-form"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <label htmlFor={id} className="visually-hidden">
          {t('editor.askBar.label')}
        </label>
        <input id={id} type="text" value={text} maxLength={300} placeholder={t('editor.askBar.label')} autoComplete="off" onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="button button-primary ask-bar-send" aria-label={t('editor.askBar.send')} title={t('editor.askBar.send')} disabled={text.trim() === ''}>
          <ArrowUp aria-hidden="true" size={16} />
        </button>
      </form>
    </div>
  )
}
