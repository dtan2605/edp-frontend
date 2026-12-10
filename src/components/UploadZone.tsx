import { Upload } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useI18n } from '../i18n'

/** Đuôi gợi ý cho hộp chọn tệp (máy chủ vẫn lọc theo nội dung tệp, không tin đuôi). */
const ACCEPT = '.png,.jpg,.jpeg,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.dng,.raf,.orf,.rw2,.pef'

/**
 * Dải tải lên (spec GĐ1d21 mục 2.1): thu gọn thành một dòng, phình lên khi kéo tệp vào. Nút "Upload photos" là cách chính
 * (luôn dùng được bằng bàn phím); kéo thả là cách thêm (WCAG 2.2: kéo thả không được là cách duy nhất).
 */
export function UploadZone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const helpId = useId()

  return (
    <section
      className={`upload-zone${dragging ? ' is-dragging' : ''}`}
      aria-label={t('library.upload')}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        const files = Array.from(e.dataTransfer.files)
        if (files.length) onFiles(files)
      }}
    >
      <Upload aria-hidden="true" size={20} className="upload-icon" />
      <p className="upload-text">{dragging ? t('library.dropActive') : t('library.drop')}</p>
      <p id={helpId} className="upload-help">
        {t('library.formats')}
      </p>
      <button type="button" className="button button-primary" aria-describedby={helpId} onClick={() => input.current?.click()}>
        {t('library.upload')}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length) onFiles(files)
          e.target.value = ''
        }}
      />
    </section>
  )
}
