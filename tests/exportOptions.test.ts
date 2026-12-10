import { describe, expect, it } from 'vitest'
import type { ImageItem } from '../src/api/images'
import { buildBody, DEFAULT_FORM, defaultQuality, exclusionOf, FORMATS, hasQuality, setFormat, SPACES, spacesFor, validate, type ExportForm } from '../src/lib/exportOptions'

const img = (over: Partial<ImageItem> = {}): ImageItem => ({ id: 'a', status: 'ready', filename: 'a.nef', make: null, model: null, width: 1, height: 1, size_bytes: 1, created_at: '2026-01-01T00:00:00Z', revision: 1, theme: null, ...over })

describe('quy tắc tùy chọn xuất (spec d6b 4.4)', () => {
  it('JPEG, PNG-8 và WebP chỉ nhận sRGB, Display P3, AdobeRGB; TIFF 16-bit và PNG-16 nhận cả năm đích', () => {
    for (const f of ['jpeg', 'png8', 'webp'] as const) expect(spacesFor(f)).toEqual(['srgb', 'display_p3', 'adobe_rgb'])
    for (const f of ['png16', 'tiff16'] as const) expect(spacesFor(f)).toEqual(SPACES)
    expect(FORMATS).toEqual(['jpeg', 'png8', 'png16', 'webp', 'tiff16'])
  })

  it('chỉ JPEG và WebP có chất lượng; mặc định 92 và 90', () => {
    expect(FORMATS.filter(hasQuality)).toEqual(['jpeg', 'webp'])
    expect(defaultQuality('jpeg')).toBe(92)
    expect(defaultQuality('webp')).toBe(90)
  })

  it('đổi định dạng: không gian màu không hợp lệ về sRGB, hợp lệ được giữ; chất lượng về mặc định của định dạng mới', () => {
    const wide: ExportForm = { ...DEFAULT_FORM, format: 'tiff16', colorSpace: 'prophoto' }
    expect(setFormat(wide, 'jpeg')).toMatchObject({ format: 'jpeg', colorSpace: 'srgb', quality: '92' })
    expect(setFormat(wide, 'png16').colorSpace).toBe('prophoto')
    const p3: ExportForm = { ...DEFAULT_FORM, colorSpace: 'display_p3' }
    expect(setFormat(p3, 'webp')).toMatchObject({ colorSpace: 'display_p3', quality: '90' })
    expect(setFormat({ ...DEFAULT_FORM, quality: '55' }, 'png8').quality).toBe('55')
  })

  it('mặc định hợp lệ; chất lượng ngoài 1 đến 100 hoặc không phải số nguyên báo lỗi, nhưng chỉ khi định dạng có chất lượng', () => {
    expect(validate(DEFAULT_FORM)).toEqual([])
    for (const q of ['0', '101', 'abc', '', '9.5', '-3']) expect(validate({ ...DEFAULT_FORM, quality: q }), q).toEqual(['quality'])
    expect(validate({ ...DEFAULT_FORM, quality: '1' })).toEqual([])
    expect(validate({ ...DEFAULT_FORM, quality: '100' })).toEqual([])
    expect(validate({ ...DEFAULT_FORM, format: 'png16', quality: 'abc' })).toEqual([])
  })

  it('cạnh dài: bỏ trống được, từ 64 trở lên, số nguyên', () => {
    expect(validate({ ...DEFAULT_FORM, maxLongEdge: '' })).toEqual([])
    expect(validate({ ...DEFAULT_FORM, maxLongEdge: '64' })).toEqual([])
    for (const v of ['63', '0', '12.5', 'x']) expect(validate({ ...DEFAULT_FORM, maxLongEdge: v }), v).toEqual(['maxLongEdge'])
  })

  it('kích thước LUT 2 đến 65, chỉ kiểm khi bật .cube', () => {
    expect(validate({ ...DEFAULT_FORM, cube: false, cubeSize: '999' })).toEqual([])
    for (const v of ['1', '66', 'x', '']) expect(validate({ ...DEFAULT_FORM, cube: true, cubeSize: v }), v).toEqual(['cubeSize'])
    expect(validate({ ...DEFAULT_FORM, cube: true, cubeSize: '2' })).toEqual([])
    expect(validate({ ...DEFAULT_FORM, cube: true, cubeSize: '65' })).toEqual([])
  })

  it('thân yêu cầu chỉ có trường áp dụng được', () => {
    expect(buildBody(['a', 'b'], DEFAULT_FORM)).toEqual({ image_ids: ['a', 'b'], format: 'jpeg', color_space: 'srgb', quality: 92 })
    expect(buildBody(['a'], { ...DEFAULT_FORM, format: 'tiff16', colorSpace: 'prophoto', quality: '12' })).toEqual({ image_ids: ['a'], format: 'tiff16', color_space: 'prophoto' })
    expect(buildBody(['a'], { ...DEFAULT_FORM, format: 'webp', quality: '80', maxLongEdge: ' 1600 ', cube: true, cubeSize: '17' })).toEqual({
      image_ids: ['a'],
      format: 'webp',
      color_space: 'srgb',
      quality: 80,
      max_long_edge: 1600,
      cube: true,
      cube_size: 17,
    })
  })

  it('ảnh không xuất được: không tồn tại, chưa xong, chưa có Recipe; còn lại xuất được', () => {
    expect(exclusionOf(null)).toBe('notFound')
    expect(exclusionOf(img({ status: 'processing' }))).toBe('notReady')
    expect(exclusionOf(img({ status: 'failed' }))).toBe('notReady')
    expect(exclusionOf(img({ revision: 0 }))).toBe('noRecipe')
    expect(exclusionOf(img({ revision: 1 }))).toBeNull()
  })
})
