import { api } from './http'

export type JobStatus = 'queued' | 'running' | 'done' | 'failed'

/** `GET /v1/jobs/{id}`: trạng thái một job (ingest, auto_edit, export). */
export interface Job {
  id: string
  image_id: string
  kind: string
  status: JobStatus
  attempt: number
  error_code: string | null
  result?: { revision?: number } | null
}

export const getJob = (id: string) => api<Job>('GET', `/v1/jobs/${encodeURIComponent(id)}`)

export const isJobFinished = (j: Job) => j.status === 'done' || j.status === 'failed'
