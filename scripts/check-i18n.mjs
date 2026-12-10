// Kiểm bản dịch (spec GĐ1d6a mục 4.6): en.json và vi.json phải có cùng tập khóa và cùng các chỗ thay thế {tên}; không có chuỗi rỗng.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n')
const en = JSON.parse(readFileSync(join(dir, 'en.json'), 'utf8'))
const vi = JSON.parse(readFileSync(join(dir, 'vi.json'), 'utf8'))
const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

const problems = []
for (const k of Object.keys(en)) {
  if (!(k in vi)) problems.push(`thiếu trong vi.json: ${k}`)
  else if (params(en[k]) !== params(vi[k])) problems.push(`tham số {} khác nhau ở ${k}: en [${params(en[k])}] vi [${params(vi[k])}]`)
}
for (const k of Object.keys(vi)) if (!(k in en)) problems.push(`thừa trong vi.json: ${k}`)
for (const [name, d] of [['en', en], ['vi', vi]]) for (const [k, v] of Object.entries(d)) if (typeof v !== 'string' || v.trim() === '') problems.push(`chuỗi rỗng ở ${name}: ${k}`)

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`i18n: ${Object.keys(en).length} khóa, en và vi khớp nhau`)
