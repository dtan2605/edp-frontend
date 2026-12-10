import { Link } from 'react-router'
import type { ImageItem } from '../api/images'
import { useI18n } from '../i18n'

export function BatchBackLink({ image }: { image: ImageItem }) {
  const { t } = useI18n()
  return image.batch ? <Link className="button button-quiet batch-back-link" to={`/batches/${encodeURIComponent(image.batch.id)}`}>{t('library.backToBatch', { n: image.batch.total })}</Link> : null
}
