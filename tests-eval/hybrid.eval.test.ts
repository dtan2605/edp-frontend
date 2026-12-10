/**
 * Bộ đo chế độ AI (GĐ1d10d Task 5): ba cấu hình trên cùng một bộ câu, qua MÁY CHỦ THẬT.
 * - L: chỉ bộ từ khóa (`interpret`).
 * - M: chỉ mô hình, gửi cả câu tới `POST /v1/images/{id}/ai-edit`, rồi `proposalsFromEdits` + `effectsFromAi` (không neo, không từ khóa).
 * - H: chế độ AI hiện tại (GĐ1d11a: chặn cục bộ, mô hình luôn được gọi; lỗi mô hình thì dự phòng bằng từ khóa).
 * Cả ba chấm bằng `score()` của `score.ts`. Không chạy trong `npm test`: dùng `vitest.eval.config.ts` (xem `tools/web/run_ai_eval.ps1`).
 *
 * Biến: EVAL_BASE_URL, EVAL_USER, EVAL_PASSWORD (đăng nhập), EVAL_IMAGE_ID hoặc EVAL_RAW (tải một RAW và đợi ready),
 * EVAL_FILE (đường dẫn tuyệt đối bộ câu), EVAL_SPLIT (lọc theo `split`, bỏ trống = tất cả), EVAL_CONFIGS (mặc định L,M,H), EVAL_OUT (thư mục ra).
 *
 * Khác biệt có chủ đích: `current` gửi lên máy chủ là giá trị mặc định của từng thanh (không lấy từ `current` của câu), vì ảnh thật
 * do máy chủ đọc; `photo` của câu cũng không dùng (máy chủ phân tích ảnh thật). Không assert ngưỡng: bộ chạy chỉ ghi số đo.
 */
import { basename, join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aiEdit, type AiEditResult } from '../src/api/aiEdit'
import { ApiError } from '../src/api/http'
import { getImage } from '../src/api/images'
import { currentValues, effectsFromAi, proposalsFromEdits } from '../src/editor/commands/aiEdits'
import { fromKeywords, fromModel, guardCommand, neutralMerged } from '../src/editor/commands/hybrid'
import { interpret, type Ctx, type Interpretation } from '../src/editor/commands/interpret'
import { regionSpec } from '../src/editor/regions'
import { controlSpec } from '../src/editor/recipeEdit'
import { barOf, fxOf, score, type EvalCase, type EvalResult } from './score'

type Cfg = 'L' | 'M' | 'H' | 'G'
type ControlId = Parameters<typeof controlSpec>[0]
type RegionKey = Parameters<typeof regionSpec>[0]

const env = process.env
const file = env.EVAL_FILE
const split = env.EVAL_SPLIT ?? ''
const outDir = env.EVAL_OUT ?? resolve(process.cwd(), '..', 'target', 'review', 'd10d')
const configs = (env.EVAL_CONFIGS ?? 'L,M,H,G')
  .split(',')
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean) as Cfg[]

// Ctx như giao diện: thanh toàn ảnh dùng `controlSpec`, thanh vùng dùng `regionSpec`. Giá trị hiện tại = mặc định của thanh
// (ảnh mới, chưa chỉnh). Dùng 0 cho mọi thanh sẽ làm sai chiều thanh Kelvin (khoảng của nó không chứa 0).
const specOf = (sc: string, key: string) => (sc === 'whole' ? controlSpec(key as ControlId) : regionSpec(key as RegionKey))
const ctx: Ctx = { value: (sc, key) => specOf(sc, key).def, spec: specOf, effects: [] }

// ---- máy chủ (chỉ khi có cấu hình M hoặc H) ----
let base = env.EVAL_BASE_URL ?? ''
let cookie = ''
let imageId = env.EVAL_IMAGE_ID ?? ''

/** Cookie phiên và tiền tố máy chủ cho mọi lời gọi `fetch('/v1/...')` của mã giao diện (trong Node không có nguồn gốc). */
function installFetch() {
  const real = globalThis.fetch
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' && input.startsWith('/') ? base + input : input
    const headers = new Headers(init?.headers)
    if (cookie !== '') headers.set('cookie', cookie)
    return real(url, { ...init, headers })
  }) as typeof fetch
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function login() {
  const res = await fetch(`${base}/v1/auth/login`, {
    method: 'POST',
    headers: { 'X-EDP-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.EVAL_USER, password: env.EVAL_PASSWORD }),
  })
  if (!res.ok) throw new Error(`đăng nhập lỗi ${res.status}`)
  const sc = res.headers.getSetCookie().find((c) => c.startsWith('edp_session='))
  if (sc === undefined) throw new Error('không có cookie phiên')
  cookie = sc.split(';')[0]
}

async function ensureImage() {
  if (imageId !== '') return
  const raw = env.EVAL_RAW
  if (!raw) throw new Error('đặt EVAL_IMAGE_ID hoặc EVAL_RAW')
  const form = new FormData()
  form.append('file', new Blob([readFileSync(raw)]), basename(raw))
  const res = await fetch('/v1/images', { method: 'POST', headers: { 'X-EDP-Request': '1' }, body: form })
  const body = (await res.json()) as { items?: Array<{ image?: { id: string }; error?: { code?: string } }> }
  const first = body.items?.[0]
  if (!first?.image) throw new Error(`tải ảnh lỗi: ${first?.error?.code ?? res.status}`)
  imageId = first.image.id
  for (let i = 0; i < 450; i++) {
    const im = await getImage(imageId)
    if (im.status === 'ready') return
    if (im.status === 'failed') throw new Error(`ảnh lỗi: ${im.error?.code ?? '?'}`)
    await sleep(2000)
  }
  throw new Error('hết thời gian chờ ảnh ready')
}

// ---- chạy một câu ----

interface Run {
  result: EvalResult
  llm: boolean
  ms: number
  error?: string
}

const errCode = (e: unknown) => (e instanceof ApiError ? e.code : e instanceof Error ? e.message : String(e))

/** Mô hình một mình: không neo, không từ khóa. */
function modelOnly(r: AiEditResult): EvalResult {
  return {
    proposals: proposalsFromEdits(r.edits, ctx),
    effects: effectsFromAi(r.effects ?? [], ctx).proposals,
    unsupported: r.unsupported,
  }
}

async function runCase(cfg: Cfg, c: EvalCase): Promise<Run> {
  const t0 = performance.now()
  let result: EvalResult = { proposals: [], effects: [], unsupported: [] }
  let llm = false
  let error: string | undefined
  try {
    if (cfg === 'L') {
      // guard (câu hỏi, thao tác ngoài phạm vi) cho trung tính, như giao diện
      const local: Interpretation = guardCommand(c.command) !== null ? { proposals: [], effects: [], unrecognized: [] } : interpret(c.command, ctx)
      result = { proposals: local.proposals, effects: local.effects, unsupported: [] }
    } else if (cfg === 'M') {
      llm = true
      result = modelOnly(await aiEdit(imageId, c.command, currentValues(ctx)))
    } else {
      // H và G: chế độ AI hiện tại (GĐ1d11a mục 2.3): chặn cục bộ rồi mô hình luôn được gọi; lỗi mô hình thì dự phòng bằng từ khóa
      // (giống giao diện). Bộ từ khóa lai cũ (planHybrid, mergeHybrid có neo) đã bỏ, nên H và G cho cùng kết quả.
      if (guardCommand(c.command) !== null) {
        const m = neutralMerged()
        result = { proposals: m.proposals, effects: m.effects, unsupported: m.unsupported }
      } else {
        llm = true
        try {
          const m = fromModel(await aiEdit(imageId, c.command, currentValues(ctx)), ctx)
          result = { proposals: m.proposals, effects: m.effects, unsupported: m.unsupported }
        } catch (e) {
          // lỗi mô hình: phần từ khóa vẫn chấm, nhưng câu bị đánh dấu lỗi (giống dự phòng của giao diện)
          error = errCode(e)
          const m = fromKeywords(interpret(c.command, ctx))
          result = { proposals: m.proposals, effects: m.effects, unsupported: m.unsupported }
        }
      }
    }
  } catch (e) {
    error = errCode(e)
  }
  return { result, llm, ms: Math.round(performance.now() - t0), error }
}

// ---- thống kê ----

const median = (xs: number[]) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
const p95 = (xs: number[]) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]
}

interface Row {
  id: string
  group: string
  command: string
  ok: boolean
  reasons: string[]
  ms: number
  llm: boolean
  got: { proposals: Array<ReturnType<typeof barOf>>; effects: Array<ReturnType<typeof fxOf>> }
}

async function runConfig(cfg: Cfg, cases: EvalCase[], stem: string): Promise<{ passed: number; total: number }> {
  const rows: Row[] = []
  for (const c of cases) {
    const run = await runCase(cfg, c)
    const v = score(c, run.result)
    const ok = v.ok && run.error === undefined
    const reasons = run.error !== undefined ? [`lỗi: ${run.error}`, ...v.reasons] : v.reasons
    const got = { proposals: run.result.proposals.map(barOf), effects: run.result.effects.map(fxOf) }
    rows.push({ id: c.id, group: c.group, command: c.command, ok, reasons, ms: run.ms, llm: run.llm, got })
    console.log(`[${cfg}] ${c.id} ${ok ? 'PASS' : 'FAIL'} ${run.ms} ms | ${c.command}${ok ? '' : ` | ${reasons.join('; ')}`}`)
  }
  const passed = rows.filter((r) => r.ok).length
  const byGroup: Record<string, { pass: number; total: number }> = {}
  for (const r of rows) {
    const g = (byGroup[r.group] ??= { pass: 0, total: 0 })
    g.total++
    if (r.ok) g.pass++
  }
  const all = rows.map((r) => r.ms)
  const llmMs = rows.filter((r) => r.llm).map((r) => r.ms)
  const report = {
    config: cfg,
    split: split || 'all',
    file: basename(file ?? ''),
    total: rows.length,
    passed,
    byGroup,
    failed: rows.filter((r) => !r.ok).map((r) => ({ id: r.id, command: r.command, reasons: r.reasons, got: r.got })),
    timing: { median: median(all), p95: p95(all), llmCalls: llmMs.length, medianLlm: median(llmMs), p95Llm: p95(llmMs) },
    cases: rows,
  }
  mkdirSync(outDir, { recursive: true })
  const path = join(outDir, `eval_${stem}_${split || 'all'}_${cfg}.json`)
  writeFileSync(path, JSON.stringify(report, null, 2), 'utf8')
  console.log(`ghi: ${path}`)
  return { passed, total: rows.length }
}

describe('bộ đo chế độ AI (qua máy chủ thật)', () => {
  it.skipIf(!file)(
    'chạy các cấu hình đã chọn trên bộ câu',
    async () => {
      const doc = JSON.parse(readFileSync(file!, 'utf8')) as { cases: EvalCase[] }
      const cases = doc.cases.filter((c) => split === '' || c.split === split)
      expect(cases.length).toBeGreaterThan(0)
      const stem = basename(file!, '.json')
      if (configs.some((c) => c !== 'L')) {
        if (!base) throw new Error('đặt EVAL_BASE_URL')
        installFetch()
        await login()
        await ensureImage()
        console.log(`máy chủ ${base}, ảnh sẵn sàng`)
      }
      const summary: string[] = []
      for (const cfg of configs) {
        const { passed, total } = await runConfig(cfg, cases, stem)
        summary.push(`${cfg}: ${passed}/${total}`)
      }
      console.log(`TỔNG (${split || 'all'}, ${stem}): ${summary.join(' | ')}`)
    },
    4 * 60 * 60 * 1000,
  )
})
