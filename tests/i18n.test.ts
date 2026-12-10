import { describe, expect, it } from 'vitest'
import en from '../src/i18n/en.json'
import vi_ from '../src/i18n/vi.json'
import { formatBytes, interpolate, translate, translatePlural } from '../src/i18n'

describe('bản dịch', () => {
  it('en và vi có cùng tập khóa và cùng tham số', () => {
    expect(Object.keys(vi_).sort()).toEqual(Object.keys(en).sort())
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
    for (const k of Object.keys(en) as Array<keyof typeof en>) {
      expect(params(vi_[k]), k).toBe(params(en[k]))
      expect(en[k].trim(), k).not.toBe('')
      expect(vi_[k].trim(), k).not.toBe('')
    }
  })

  it('thay tham số, giữ nguyên dấu ngoặc khi thiếu', () => {
    expect(interpolate('Hello {name}', { name: 'An' })).toBe('Hello An')
    expect(interpolate('Hello {name}', {})).toBe('Hello {name}')
    expect(interpolate('Hi', { x: 1 })).toBe('Hi')
  })

  it('mặc định là tiếng Anh, vi dịch được, khóa lạ trả lại chính khóa', () => {
    expect(translate('en', 'login.submit')).toBe('Sign in')
    expect(translate('vi', 'login.submit')).toBe('Đăng nhập')
    expect(translate('en', 'khong.co')).toBe('khong.co')
  })

  it('số nhiều theo quy tắc ngôn ngữ', () => {
    expect(translatePlural('en', 'library.count', 1)).toBe('1 photo')
    expect(translatePlural('en', 'library.count', 3)).toBe('3 photos')
    expect(translatePlural('vi', 'library.count', 1)).toBe('1 ảnh')
    expect(translatePlural('vi', 'library.count', 3)).toBe('3 ảnh')
    expect(translatePlural('en', 'delete.body', 2)).toContain('2 photos')
  })

  it('kích thước tệp theo ngôn ngữ', () => {
    expect(formatBytes('en', 512)).toBe('512 B')
    expect(formatBytes('en', 1536)).toBe('1.5 KiB')
    expect(formatBytes('en', 200 * 1024 * 1024)).toBe('200 MiB')
    expect(formatBytes('vi', 1536)).toBe('1,5 KiB')
  })
})
