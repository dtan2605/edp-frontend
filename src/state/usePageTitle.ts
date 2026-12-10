import { useEffect } from 'react'

/** Tên trang đổi theo màn hình (trình đọc màn hình và thẻ trình duyệt). */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · EDP`
  }, [title])
}
