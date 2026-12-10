import { useCallback, useState } from 'react'

export type GroupId = 'basic' | 'tone' | 'color' | 'hsl' | 'grade' | 'effects' | 'detail' | 'regionHsl'

const KEY = 'edp.editor.groups'
/** Mở sẵn: chỉ Cơ bản; các nhóm khác đóng sẵn (GĐ1d16 mục 3.2; trước đó Tông và Màu mở sẵn). Người dùng đổi thì được nhớ. */
export const DEFAULT_GROUPS: Record<GroupId, boolean> = { basic: true, tone: false, color: false, hsl: false, grade: false, effects: false, detail: false, regionHsl: false }

function read(): Record<GroupId, boolean> {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_GROUPS }
    const o = JSON.parse(raw) as Record<string, unknown>
    const out = { ...DEFAULT_GROUPS }
    for (const k of Object.keys(DEFAULT_GROUPS) as GroupId[]) if (typeof o[k] === 'boolean') out[k] = o[k] as boolean
    return out
  } catch {
    return { ...DEFAULT_GROUPS }
  }
}

/** Trạng thái mở hay đóng của các nhóm thu gọn, nhớ theo trình duyệt (`localStorage`; không có hoặc lỗi thì dùng mặc định). */
export function useGroupState(): [Record<GroupId, boolean>, (g: GroupId, open: boolean) => void] {
  const [groups, setGroups] = useState<Record<GroupId, boolean>>(read)
  const set = useCallback((g: GroupId, open: boolean) => {
    setGroups((cur) => {
      const next = { ...cur, [g]: open }
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // không lưu được (chế độ riêng tư, bị chặn): vẫn dùng được trong phiên này
      }
      return next
    })
  }, [])
  return [groups, set]
}
