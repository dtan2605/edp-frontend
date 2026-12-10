import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommandBox } from '../src/editor/CommandBox'
import type { Ctx } from '../src/editor/commands/interpret'
import { I18nProvider } from '../src/i18n'

// GĐ1d10 Task 6: đề xuất hiệu ứng trong ô Command. Chỉ gọi onApply khi bấm Apply, kèm danh sách hiệu ứng đã chọn.
const ctx: Ctx = { value: () => 0, spec: () => ({ min: -100, max: 100, step: 1, def: 0, digits: 0 }), effects: [] }

function box(over: { ai?: 'idle' | 'loading' | 'ready' | 'failed'; noPerson?: boolean; effects?: Ctx['effects'] } = {}) {
  const onApply = vi.fn()
  const onNeedMasks = vi.fn()
  render(
    <I18nProvider initial="en">
      <CommandBox
        ctx={{ ...ctx, effects: over.effects ?? [] }}
        ai={over.ai ?? 'ready'}
        noPerson={over.noPerson ?? false}
        canAddLayer
        hasLayer={() => true}
        onNeedMasks={onNeedMasks}
        onApply={onApply}
      />
    </I18nProvider>,
  )
  return { onApply, onNeedMasks }
}
const type = (text: string) => {
  fireEvent.change(screen.getByLabelText('Command'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Interpret' }))
}

describe('CommandBox: hiệu ứng', () => {
  it('"thêm hào quang ấm từ bên phải" hiện đề xuất Halo, chưa Apply thì không gọi onApply', () => {
    const { onApply, onNeedMasks } = box()
    type('thêm hào quang ấm từ bên phải')
    expect(screen.getByRole('checkbox', { name: /Add Halo/ })).toBeChecked()
    expect(onNeedMasks).toHaveBeenCalled() // halo cần mặt nạ Người
    expect(onApply).not.toHaveBeenCalled()
  })

  it('Apply gửi danh sách hiệu ứng đã chọn và bỏ dòng đã bỏ chọn', () => {
    const { onApply } = box()
    type('thêm rim light và hạt phim')
    fireEvent.click(screen.getByRole('checkbox', { name: /Add Grain/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    const [items, fx] = onApply.mock.calls[0]
    expect(items).toEqual([])
    expect(fx.map((p: { presetId: string }) => p.presetId)).toEqual(['rim'])
  })

  it('không có người: halo bị khóa kèm lý do, nút Apply tắt', () => {
    box({ noPerson: true })
    type('thêm hào quang')
    expect(screen.getByRole('checkbox', { name: /Add Halo/ })).toBeDisabled()
    expect(screen.getByText('No person found: draw a new area instead')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply (0)' })).toBeDisabled()
  })

  it('bỏ hiệu ứng không có sẵn: báo không hiểu kèm câu mẫu, không có dòng đề xuất', () => {
    box()
    type('bỏ ánh nắng')
    expect(screen.getByText(/I did not understand/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
