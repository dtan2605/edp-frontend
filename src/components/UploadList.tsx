import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { errorMessage } from '../api/errors'
import { useI18n } from '../i18n'
import type { UploadEntry } from '../state/uploadQueue'

/** Danh sách tải lên: mỗi tệp một dòng có thanh tiến độ; lỗi hiện ngay cạnh tệp đó và không ảnh hưởng tệp khác. */
export function UploadList({ entries, onClear }: { entries: UploadEntry[]; onClear: () => void }) {
  const { t, tk, bytes } = useI18n()
  if (entries.length === 0) return null
  const finished = entries.some((e) => e.state === 'done' || e.state === 'error')
  return (
    <section className="uploads" aria-labelledby="uploads-title">
      <div className="uploads-head">
        <h2 id="uploads-title" className="section-title">
          {t('upload.title')}
        </h2>
        {finished ? (
          <button type="button" className="button button-quiet" onClick={onClear}>
            {t('upload.clear')}
          </button>
        ) : null}
      </div>
      <ul className="upload-list">
        {entries.map((e) => (
          <li key={e.id} className={`upload-row upload-${e.state}`}>
            <div className="upload-name" title={e.name}>
              {e.name}
              <span className="upload-size">{bytes(e.size)}</span>
            </div>
            <div className="upload-state">
              {e.state === 'uploading' || e.state === 'waiting' ? (
                <>
                  <progress className="progress" value={Math.round(e.progress * 100)} max={100} aria-label={t('upload.progress', { name: e.name })} />
                  <span>{e.state === 'waiting' ? t('upload.waiting') : `${Math.round(e.progress * 100)}%`}</span>
                </>
              ) : null}
              {e.state === 'done' ? (
                <span className="state-text state-ok">
                  <CheckCircle2 aria-hidden="true" size={16} />
                  {t('upload.done')}
                </span>
              ) : null}
              {e.state === 'error' ? (
                <span className="state-text state-bad" role="alert">
                  <AlertCircle aria-hidden="true" size={16} />
                  <span>
                    {t('upload.failed')}: {errorMessage(tk, e.errorCode ?? 'GENERIC')}
                  </span>
                </span>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
