import { useEffect, useMemo, useState } from 'react'
import { listThemes, themeName, type Theme } from '../api/themes'
import { useI18n } from '../i18n'

let cache: Theme[] | null = null

/** Đặt lại đệm (chỉ dùng trong test). */
export function resetThemeNameCache() {
  cache = null
}

/**
 * Tên chủ đề theo mã, đệm trong phiên (spec GĐ1d21 mục 2). Có mã nào chưa có trong đệm thì nạp lại một lần
 * (chủ đề cá nhân vừa tạo ở Editor). Lỗi tải thì trả bảng rỗng: thẻ chỉ không hiện nhãn.
 */
export function useThemeNames(ids: string[]): Record<string, string> {
  const { lang } = useI18n()
  const [themes, setThemes] = useState<Theme[] | null>(cache)
  const key = [...new Set(ids)].sort().join(',')

  useEffect(() => {
    const need = key ? key.split(',') : []
    if (need.every((id) => cache?.some((t) => t.id === id))) {
      setThemes(cache)
      return
    }
    let alive = true
    listThemes().then(
      (r) => {
        cache = r
        if (alive) setThemes(r)
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [key])

  return useMemo(() => Object.fromEntries((themes ?? []).map((t) => [t.id, themeName(t, lang)])), [themes, lang])
}
