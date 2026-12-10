// Build `edp-wasm` (Editor, GĐ1d6c1) và sinh cầu nối JavaScript vào `web/src/wasm/pkg` (sản phẩm sinh ra, không đưa vào bảng băm).
// Cần `cargo` (target wasm32-unknown-unknown) và `wasm-bindgen` (version khớp `wasm-bindgen = "=0.2.130"`) trong PATH: trên máy này chạy sau `. E:\tools\edp-env.ps1`.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(web, '..')
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })

run('cargo', ['build', '-p', 'edp-wasm', '--target', 'wasm32-unknown-unknown', '--release'], root)
const target = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(root, 'target')
const wasm = join(target, 'wasm32-unknown-unknown', 'release', 'edp_wasm.wasm')
if (!existsSync(wasm)) throw new Error('không thấy edp_wasm.wasm sau khi build')
const out = join(web, 'src', 'wasm', 'pkg')
mkdirSync(out, { recursive: true })
run('wasm-bindgen', ['--target', 'web', '--out-dir', out, wasm], root)
console.log('build:wasm xong ->', out)
