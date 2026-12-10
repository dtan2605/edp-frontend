import { describe, expect, it } from 'vitest'
import { apiErrorMessage, errorMessage } from '../src/api/errors'
import { ApiError, errorFrom, onApiEvent } from '../src/api/http'
import { translate } from '../src/i18n'

const tkEn = (k: string, p?: Record<string, string | number>) => translate('en', k, p)

describe('thông điệp lỗi theo mã', () => {
  it('mã đã biết dùng bản dịch, không dùng thông điệp của máy chủ', () => {
    expect(errorMessage(tkEn, 'UPLOAD_TOO_LARGE')).toBe('This file is larger than the 200 MiB limit.')
    expect(errorMessage((k, p) => translate('vi', k, p), 'UPLOAD_NOT_RAW')).toBe('Đây không phải tệp RAW được hỗ trợ.')
  })

  it('RAW_UNSUPPORTED nêu máy ảnh nếu biết (FR-007)', () => {
    expect(errorMessage(tkEn, 'RAW_UNSUPPORTED', undefined, 'Canon EOS R6')).toContain('Canon EOS R6')
    expect(errorMessage(tkEn, 'RAW_UNSUPPORTED')).toBe('This file could not be read.')
  })

  it('mã lạ: thông điệp chung kèm mã và request_id để báo lỗi', () => {
    expect(errorMessage(tkEn, 'SOMETHING_NEW', 'req-1')).toBe('Something went wrong (code SOMETHING_NEW, request req-1).')
    expect(errorMessage(tkEn, 'SOMETHING_NEW')).toBe('Something went wrong (code SOMETHING_NEW).')
  })

  it('lỗi không phải ApiError coi như lỗi mạng', () => {
    expect(apiErrorMessage(tkEn, new Error('x'))).toBe(translate('en', 'error.NETWORK'))
    expect(apiErrorMessage(tkEn, new ApiError('AUTH_INVALID', 401))).toBe(translate('en', 'error.AUTH_INVALID'))
  })
})

describe('errorFrom', () => {
  it('đọc mã và request_id; thân lạ thành HTTP_<mã>', () => {
    const e = errorFrom(422, { code: 'PASSWORD_TOO_WEAK', request_id: 'r1' })
    expect([e.code, e.status, e.requestId]).toEqual(['PASSWORD_TOO_WEAK', 422, 'r1'])
    expect(errorFrom(502, '<html>').code).toBe('HTTP_502')
    expect(errorFrom(500, null).code).toBe('HTTP_500')
  })

  it('AUTH_REQUIRED và PASSWORD_CHANGE_REQUIRED phát sự kiện toàn cục', () => {
    let unauthorized = 0
    let passwordChange = 0
    const off1 = onApiEvent('unauthorized', () => unauthorized++)
    const off2 = onApiEvent('passwordChange', () => passwordChange++)
    errorFrom(401, { code: 'AUTH_REQUIRED' })
    errorFrom(401, { code: 'AUTH_INVALID' }) // đăng nhập sai không được coi là hết phiên
    errorFrom(403, { code: 'PASSWORD_CHANGE_REQUIRED' })
    off1()
    off2()
    errorFrom(401, { code: 'AUTH_REQUIRED' })
    expect([unauthorized, passwordChange]).toEqual([1, 1])
  })
})
