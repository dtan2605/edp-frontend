/** Đọc proxy `EDPPROXY` (spec d5b mục 4.7: tiêu đề 32 byte rồi RGB f16 xen kẽ, linear Rec.2020) và mặt nạ `EDPMASKS` (spec d6c1 mục 4.3). */

// bảng f16 → f32 (65536 giá trị), tạo lười một lần
let table: Float32Array | null = null
function f16Table(): Float32Array {
  if (table) return table
  const t = new Float32Array(65536)
  for (let h = 0; h < 65536; h++) {
    const sign = h & 0x8000 ? -1 : 1
    const e = (h >> 10) & 0x1f
    const m = h & 0x3ff
    t[h] = e === 0 ? sign * Math.pow(2, -14) * (m / 1024) : e === 31 ? (m ? NaN : sign * Infinity) : sign * Math.pow(2, e - 15) * (1 + m / 1024)
  }
  table = t
  return t
}

/** f16 (bit) → f32. */
export function halfToFloat(bits: number): number {
  return f16Table()[bits & 0xffff]
}

export function f16ToF32(src: Uint16Array): Float32Array {
  const t = f16Table()
  const out = new Float32Array(src.length)
  for (let i = 0; i < src.length; i++) out[i] = t[src[i]]
  return out
}

const PROXY_MAGIC = 'EDPPROXY'
const MASKS_MAGIC = 'EDPMASKS'
const OBJECT_MASK_MAGIC = 'EDPOBJMS'

const magicOf = (buf: ArrayBuffer): string => String.fromCharCode(...new Uint8Array(buf, 0, 8))

export interface Proxy {
  width: number
  height: number
  data: Float32Array
}

/** Giải `proxy.f16`; ném lỗi nếu tiêu đề hay độ dài không khớp. */
export function decodeProxy(buf: ArrayBuffer): Proxy {
  if (buf.byteLength < 32 || magicOf(buf) !== PROXY_MAGIC) throw new Error('PROXY_INVALID')
  const dv = new DataView(buf)
  const version = dv.getUint32(8, true)
  const width = dv.getUint32(12, true)
  const height = dv.getUint32(16, true)
  const channels = dv.getUint32(20, true)
  const dtype = dv.getUint32(24, true)
  const n = width * height * channels
  if (version !== 1 || channels !== 3 || dtype !== 1 || width === 0 || height === 0 || buf.byteLength !== 32 + n * 2) throw new Error('PROXY_INVALID')
  return { width, height, data: f16ToF32(new Uint16Array(buf, 32, n)) }
}

export interface Masks {
  width: number
  height: number
  skin: Float32Array
  person: Float32Array
  /** Quần áo (lớp 4 của model, GĐ1d9a). */
  clothes: Float32Array
}

export interface ObjectMask {
  semantic: string
  width: number
  height: number
  data: Float32Array
}

/** Giải nhị phân mặt nạ của `GET /v1/images/{id}/masks` (version 2: ba mặt phẳng skin, person, clothes); ném lỗi nếu không hợp lệ. */
export function decodeMasks(buf: ArrayBuffer): Masks {
  if (buf.byteLength < 32 || magicOf(buf) !== MASKS_MAGIC) throw new Error('MASKS_INVALID')
  const dv = new DataView(buf)
  const version = dv.getUint32(8, true)
  const width = dv.getUint32(12, true)
  const height = dv.getUint32(16, true)
  const count = dv.getUint32(20, true)
  const dtype = dv.getUint32(24, true)
  const n = width * height
  if (version !== 2 || count !== 3 || dtype !== 1 || n === 0 || buf.byteLength !== 32 + 3 * n * 2) throw new Error('MASKS_INVALID')
  const all = f16ToF32(new Uint16Array(buf, 32, 3 * n))
  return { width, height, skin: all.slice(0, n), person: all.slice(n, 2 * n), clothes: all.slice(2 * n, 3 * n) }
}

export function decodeObjectMask(buf: ArrayBuffer, semantic: string): ObjectMask {
  if (buf.byteLength < 32 || magicOf(buf) !== OBJECT_MASK_MAGIC) throw new Error('OBJECT_MASK_INVALID')
  const dv = new DataView(buf)
  const version = dv.getUint32(8, true)
  const width = dv.getUint32(12, true)
  const height = dv.getUint32(16, true)
  const count = dv.getUint32(20, true)
  const dtype = dv.getUint32(24, true)
  const n = width * height
  if (version !== 1 || count !== 1 || dtype !== 1 || n === 0 || buf.byteLength !== 32 + n * 2) throw new Error('OBJECT_MASK_INVALID')
  return { semantic, width, height, data: f16ToF32(new Uint16Array(buf, 32, n)) }
}
