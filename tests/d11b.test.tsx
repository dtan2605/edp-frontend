import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { AskBar } from '../src/editor/AskBar'
import { InspectorTabs, TAB_IDS, type TabId } from '../src/editor/InspectorTabs'
import { pickQuickChips, QUICK_CHIP_KEYS } from '../src/editor/quickChips'
import { I18nProvider, translate } from '../src/i18n'

// GĐ1d11b (spec mục 3.2, Task 2 đến 5): bảng năm thẻ, gợi ý một chạm, ô Ask AI nổi.

beforeEach(() => {
  window.localStorage.clear()
})

/** Bảng thẻ có trạng thái giữ ở đây, như EditorWorkspace. */
function Tabs({ initial = 'ask' as TabId, onChoose }: { initial?: TabId; onChoose?: (t: TabId) => void }) {
  const [tab, setTab] = useState<TabId>(initial)
  return (
    <I18nProvider initial="en">
      <InspectorTabs
        value={tab}
        onChange={(t) => {
          setTab(t)
          onChoose?.(t)
        }}
        panels={{
          ask: <input aria-label="ask-field" />,
          adjust: <p>adjust-body</p>,
          crop: <p>crop-body</p>,
          regions: <p>regions-body</p>,
          effects: <p>effects-body</p>,
          history: <p>history-body</p>,
        }}
      />
    </I18nProvider>
  )
}

describe('InspectorTabs', () => {
  it('sáu thẻ theo thứ tự, thẻ đầu được chọn; panel không chọn ẩn nhưng vẫn có trong DOM', () => {
    render(<Tabs />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((x) => x.textContent)).toEqual(['Ask AI', 'Adjust', 'Crop', 'Regions', 'Effects', 'History'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs[0].tabIndex).toBe(0)
    expect(tabs[1].tabIndex).toBe(-1)
    expect(screen.getByRole('tabpanel', { name: 'Ask AI' })).toBeTruthy()
    // thẻ không chọn: hidden nhưng vẫn gắn
    expect(document.body.textContent).toContain('adjust-body')
    expect(screen.queryByText('adjust-body')?.closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(true)
  })

  it('mũi tên, Home và End chuyển thẻ và đưa tiêu điểm theo', () => {
    render(<Tabs />)
    const tabs = screen.getAllByRole('tab')
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' })
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tabs[1])
    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft' })
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tabs[0], { key: 'End' })
    expect(tabs[5].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tabs[5], { key: 'Home' })
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
  })

  it('Alt+1..6 chuyển thẻ từ bất kỳ đâu; không có Alt thì không chuyển', () => {
    // GĐ1d22b: thẻ Cắt ảnh chèn sau Adjust nên số thẻ đổi (Regions là 4, Effects là 5, History là 6)
    const seen: TabId[] = []
    render(<Tabs onChoose={(t) => seen.push(t)} />)
    fireEvent.keyDown(window, { key: '4' })
    expect(seen).toEqual([])
    fireEvent.keyDown(window, { key: '4', altKey: true })
    expect(screen.getAllByRole('tab')[3].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(window, { key: '5', altKey: true })
    fireEvent.keyDown(window, { key: '6', altKey: true })
    expect(seen).toEqual(['regions', 'effects', 'history'])
  })

  it('chuyển thẻ giữ nguyên trạng thái của ô nhập ở thẻ khác', () => {
    render(<Tabs />)
    const field = screen.getByLabelText('ask-field') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'còn đây' } })
    fireEvent.click(screen.getAllByRole('tab')[2])
    fireEvent.click(screen.getAllByRole('tab')[0])
    expect((screen.getByLabelText('ask-field') as HTMLInputElement).value).toBe('còn đây')
  })

  it('thứ tự thẻ là sáu mục cố định', () => {
    expect(TAB_IDS).toEqual(['ask', 'adjust', 'crop', 'regions', 'effects', 'history'])
  })
})

describe('gợi ý một chạm', () => {
  it('ảnh sáng (phơi sáng trên 0,5) đưa "Sáng hơn" xuống cuối; mặc định đưa lên đầu; tối đa năm', () => {
    expect(pickQuickChips(null)).toEqual([...QUICK_CHIP_KEYS])
    expect(pickQuickChips(0)[0]).toBe('editor.quick.brighten')
    const bright = pickQuickChips(0.8)
    expect(bright).toHaveLength(5)
    expect(bright[bright.length - 1]).toBe('editor.quick.brighten')
    expect(pickQuickChips(0, 2)).toEqual(['editor.quick.brighten', 'editor.quick.warmer'])
  })

  it('mọi khóa gợi ý có bản dịch EN và VI khác rỗng', () => {
    for (const k of QUICK_CHIP_KEYS) {
      expect(translate('en', k).trim()).not.toBe('')
      expect(translate('vi', k).trim()).not.toBe('')
    }
  })

  it('gửi ô trống không làm gì; câu gửi xong ô được xóa', () => {
    const sent: string[] = []
    render(
      <I18nProvider initial="en">
        <AskBar onSend={(s) => sent.push(s)} />
      </I18nProvider>,
    )
    const field = screen.getByLabelText('What do you want to change?') as HTMLInputElement
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(field, { target: { value: '  warmer skin  ' } })
    expect(send.disabled).toBe(false)
    fireEvent.submit(field.closest('form')!)
    expect(sent).toEqual(['warmer skin'])
    expect(field.value).toBe('')
  })

  it('ô nổi không có gợi ý; nút gửi không trùng "Ask AI"', () => {
    render(
      <I18nProvider initial="en">
        <AskBar onSend={() => undefined} />
      </I18nProvider>,
    )
    expect(screen.queryByRole('button', { name: 'Ask AI' })).toBeNull()
  })
})
