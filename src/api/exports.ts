import { api, apiUrl } from './http'

export type ExportFormat = 'jpeg' | 'png8' | 'png16' | 'webp' | 'tiff16'
export type ColorSpace = 'srgb' | 'display_p3' | 'adobe_rgb' | 'prophoto' | 'rec2020'

/** Thân `POST /v1/exports` (spec d5d mục 4.6). */
export interface ExportBody {
  image_ids: string[]
  format: ExportFormat
  color_space?: ColorSpace
  max_long_edge?: number
  quality?: number
  cube?: boolean
  cube_size?: number
}

export type ExportStatus = 'running' | 'packing' | 'done' | 'partial' | 'failed' | 'expired'

export interface ExportItem {
  image_id: string
  filename: string
  recipe_revision: number
  status: string
  error: { code: string; message: string } | null
}

export interface ExportInfo {
  id: string
  status: ExportStatus
  created_at: string
  expires_at: string
  finished_at: string | null
  file_name: string | null
  size_bytes: number | null
  image_count: number
  progress: { done: number; failed: number; total: number }
  items: ExportItem[]
  download_url?: string
}

export interface ExportStarted {
  export_id: string
  status: string
  expires_at: string
}

export const createExport = (body: ExportBody) => api<ExportStarted>('POST', '/v1/exports', body)
export const getExport = (id: string) => api<ExportInfo>('GET', `/v1/exports/${encodeURIComponent(id)}`)
export const downloadUrl = (id: string) => apiUrl(`/v1/exports/${encodeURIComponent(id)}/download`)

export const isExportFinished = (e: ExportInfo) => e.status !== 'running' && e.status !== 'packing'
