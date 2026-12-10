import { createHmac } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/**
 * TOTP (RFC 6238) bằng `node:crypto`, cùng tham số với `edp-api` (GĐ1d23, FR-047):
 * SHA-1, 6 chữ số, bước 30 giây. Dùng chung tệp secret với `tools/api/auth_client.py`
 * (`EDP_E2E_TOTP_FILE`) để lần chạy e2e nào cũng dùng lại được tài khoản quản trị.
 */
export const STEP_SECONDS = 30
const DIGITS = 6
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export interface TotpState {
  secret: string
  last_step?: number
  recovery_codes?: string[]
}

/** Tệp secret quản trị; `tools/web/run_e2e_web.ps1` đặt `EDP_E2E_TOTP_FILE`. */
export function totpFilePath(): string {
  const p = process.env.EDP_E2E_TOTP_FILE
  return p ? resolve(p) : join(tmpdir(), 'edp-e2e-admin.totp')
}

/** Tệp cookie quản trị do `global-setup.ts` ghi, để `newUser()` không phải đăng nhập lại. */
export function adminStatePath(): string {
  return join(dirname(totpFilePath()), 'admin-state.json')
}

export function readTotpState(): TotpState | null {
  try {
    const v = JSON.parse(readFileSync(totpFilePath(), 'utf8')) as TotpState
    return v && typeof v.secret === 'string' && v.secret ? v : null
  } catch {
    return null
  }
}

export function writeTotpState(state: TotpState) {
  const p = totpFilePath()
  const tmp = `${p}.tmp`
  writeFileSync(tmp, JSON.stringify(state), 'utf8')
  renameSync(tmp, p)
}

function decodeSecret(secretB32: string): Buffer {
  const clean = secretB32.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch)
    if (idx < 0) throw new Error('secret TOTP không hợp lệ')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((value >>> bits) & 0xff)
    }
  }
  return Buffer.from(out)
}

export function codeForStep(secretB32: string, step: number): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(Math.trunc(step)))
  const digest = createHmac('sha1', decodeSecret(secretB32)).update(msg).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary = digest.readUInt32BE(offset) & 0x7fffffff
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0')
}

export function stepNow(ms = Date.now()): number {
  return Math.floor(ms / 1000 / STEP_SECONDS)
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Mã cho bước `max(bước hiện tại, last + 1)` — máy chủ nhận lệch ±1 bước nhưng đòi
 * bước phải tăng đơn điệu so với `mfa_last_step`. Chờ nếu bước cần dùng còn ở tương lai.
 */
export async function codeAfter(secretB32: string, lastStep: number): Promise<{ code: string; step: number }> {
  const step = Math.max(stepNow(), Math.trunc(lastStep) + 1)
  while (step > stepNow() + 1) {
    const left = STEP_SECONDS - ((Date.now() / 1000) % STEP_SECONDS)
    await sleep(Math.min((left + 0.5) * 1000, STEP_SECONDS * 1000))
  }
  return { code: codeForStep(secretB32, step), step }
}
