import { api } from './http'
import type { HealMethod } from '../editor/heal'
import type { Stroke } from '../editor/regions'

const enc = encodeURIComponent

/** `POST /v1/images/{id}/heal/method`: máy chủ chọn `smooth` hay `lama` cho các nét trên proxy (không lưu; spec GĐ1d15 mục 3 và 4). */
export const healMethod = (id: string, strokes: Stroke[]) => api<{ method: HealMethod }>('POST', `/v1/images/${enc(id)}/heal/method`, { strokes }).then((r) => r.method)
