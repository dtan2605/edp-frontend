import { AlertCircle, WifiOff } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router'
import { apiErrorMessage } from '../api/errors'
import { uploadFile } from '../api/images'
import { AppShell } from '../components/AppShell'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { AllPhotosTab } from '../library/AllPhotosTab'
import { BatchDialog } from '../library/BatchDialog'
import { EditingTab } from '../library/EditingTab'
import { LibraryTabs } from '../library/LibraryTabs'
import { SelectionBar } from '../library/SelectionBar'
import { useI18n } from '../i18n'
import { useAuth } from '../state/AuthContext'
import { useToast } from '../state/Toast'
import { UploadQueue } from '../state/uploadQueue'
import { usePageTitle } from '../state/usePageTitle'
import { useLibrary } from '../state/useLibrary'

export function LibraryScreen({ tab = 'editing' }: { tab?: 'editing' | 'all' }) {
  const { t, tn, tk } = useI18n(); const { state } = useAuth(); const notify = useToast(); const lib = useLibrary(); usePageTitle(t('library.page'))
  const noteUpload = useRef(lib.noteUpload); noteUpload.current = lib.noteUpload
  const queue = useMemo(() => new UploadQueue(uploadFile, () => noteUpload.current()), []); const uploads = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  const [confirming, setConfirming] = useState(false); const [deleting, setDeleting] = useState(false); const [batching, setBatching] = useState(false); const navigate = useNavigate(); const wasOffline = useRef(false)
  useEffect(() => { if (wasOffline.current && !lib.offline) notify(t('net.back'), 'success'); wasOffline.current = lib.offline }, [lib.offline, notify, t])
  const ids = Array.from(lib.selected); const totalItems = lib.edited.totalItems + lib.fresh.totalItems; const email = state.status === 'authed' ? state.user.email : ''
  const doDelete = async () => { setDeleting(true); const r = await lib.remove(ids); setDeleting(false); setConfirming(false); notify(t('delete.done', { ok: r.ok, total: ids.length }) + (r.failed.length ? ` ${t('delete.failed', { n: r.failed.length })}` : ''), r.failed.length ? 'error' : 'success'); document.getElementById('main')?.focus() }
  const deleteOne = (id: string) => { lib.replaceSelection([id]); setConfirming(true) }; const retry = (id: string) => lib.retry(id).catch((e: unknown) => notify(apiErrorMessage(tk, e), 'error'))
  return <AppShell email={email}>
    <LibraryTabs />
    <div className="page-head"><h1 className="page-title">{t('library.title')}</h1>{lib.status === 'ready' ? <span className="page-count">{tn('library.count', lib.edited.totalImages + lib.fresh.totalImages)}{lib.edited.nextCursor || lib.fresh.nextCursor ? '+' : ''}</span> : null}</div>
    {lib.offline ? <div className="banner banner-warn" role="status"><WifiOff aria-hidden="true" size={16} />{t('net.offline')}</div> : null}
    {lib.status === 'loading' ? <p role="status">{t('common.loading')}</p> : null}
    {lib.status === 'error' ? <div className="banner banner-error" role="alert"><AlertCircle aria-hidden="true" size={16} /><span>{apiErrorMessage(tk, lib.loadError)}</span><button type="button" className="button" onClick={() => void lib.load()}>{t('common.retry')}</button></div> : null}
    {ids.length > 0 ? <SelectionBar ids={ids} onClear={lib.clearSelection} onEdit={() => setBatching(true)} onDelete={() => setConfirming(true)} /> : null}
    {tab === 'editing' ? <EditingTab edited={lib.edited} totalItems={totalItems} uploaded={lib.uploaded} selected={lib.selected} onToggle={lib.toggle} onToggleBatch={lib.toggleBatch} onSelectSection={lib.toggleAll} onRetry={retry} onDelete={deleteOne} onDismissNotice={lib.dismissNotice} onFiles={(files) => queue.add(files)} uploads={uploads} onClearUploads={() => queue.clearFinished()} /> : <AllPhotosTab edited={lib.edited} fresh={lib.fresh} selected={lib.selected} loadingMore={lib.loadingMore} onToggle={lib.toggle} onToggleBatch={lib.toggleBatch} onToggleAll={lib.toggleAll} onLoadMore={(group) => void lib.loadMore(group)} onRetry={retry} onDelete={deleteOne} />}
    <BatchDialog open={batching} imageIds={ids} images={[]} onClose={() => setBatching(false)} onStarted={(id) => { setBatching(false); navigate(`/batches/${encodeURIComponent(id)}`) }} />
    <ConfirmDialog open={confirming} title={t('delete.title')} confirmLabel={t('delete.confirm')} cancelLabel={t('common.cancel')} busy={deleting} onConfirm={() => void doDelete()} onCancel={() => setConfirming(false)}><p>{tn('delete.body', ids.length)}</p></ConfirmDialog>
  </AppShell>
}
