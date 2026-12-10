import type { Recipe } from '../editor/recipeEdit'
import { api } from './http'

export type ThemeKind = 'builtin' | 'personal'

/** Chủ đề (`GET /v1/themes`): mã, version, tên hai ngôn ngữ; `kind` vắng mặt thì coi như `builtin`. `exposure_offset` chỉ có ở chủ đề cá nhân. */
export interface Theme {
  id: string
  version: number
  name: { en: string; vi: string }
  kind?: ThemeKind
  exposure_offset?: number
}

/** Kết quả `POST /v1/themes/generate` (spec GĐ1d7b mục 3): chỉ phần toàn cục của Recipe, chưa lưu. */
export interface Generated {
  understood: string
  name: { en: string; vi: string }
  levels: Record<string, unknown>
  recipe: Recipe
  exposure_offset: number
  neutral: boolean
  unsupported: string[]
  cached: boolean
  elapsed_ms: number
}

/** Kết quả lưu chủ đề cá nhân (`POST`/`PUT /v1/themes/personal`); `dropped` liệt kê phần không được lưu (`base`, `layers`, `lut`). */
export interface PersonalSaved {
  id: string
  version: number
  name: { en: string; vi: string }
  kind: 'personal'
  dropped: string[]
}

export const isPersonal = (t: Theme) => t.kind === 'personal'

export const listThemes = () => api<Theme[]>('GET', '/v1/themes')

/** Chủ đề đã có (của hệ thống hoặc của chính người dùng) khớp câu mô tả, hoặc `null` (`POST /v1/themes/match`, không dùng mô hình). */
export interface ThemeMatch {
  id: string
  version: number
  name: { en: string; vi: string }
  kind: ThemeKind
}

export const matchTheme = async (description: string): Promise<ThemeMatch | null> => (await api<{ match: ThemeMatch | null }>('POST', '/v1/themes/match', { description })).match

export const generateTheme =(description: string) => api<Generated>('POST', '/v1/themes/generate', { description })

export const createPersonalTheme = (name: string, recipe: unknown, exposureOffset?: number) =>
  api<PersonalSaved>('POST', '/v1/themes/personal', exposureOffset === undefined ? { name, recipe } : { name, recipe, exposure_offset: exposureOffset })

export const updatePersonalTheme = (id: string, body: { name?: string; recipe?: unknown }) => api<PersonalSaved>('PUT', `/v1/themes/personal/${encodeURIComponent(id)}`, body)

export const deletePersonalTheme = (id: string) => api<void>('DELETE', `/v1/themes/personal/${encodeURIComponent(id)}`)

export const themeName = (t: Theme, lang: 'en' | 'vi') => t.name[lang] || t.name.en || t.id
