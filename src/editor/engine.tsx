import { createContext, useContext, type ReactNode } from 'react'
import type { WbEstimate } from './wb'

/** Giao diện của động cơ render trong trình duyệt (bao `Editor` của `edp-wasm`); tách ra để test dùng bản giả (spec GĐ1d6c1 mục 4.2 và 4.5). */
export interface EditorEngine {
  setImage(width: number, height: number, data: Float32Array): void
  setMasks(width: number, height: number, skin: Float32Array, person: Float32Array, clothes: Float32Array): void
  setObjectMask?(semantic: string, width: number, height: number, data: Float32Array): void
  /** Kích thước ảnh GỐC: lưới mặt nạ cuối của cọ, Expand và Feather theo tỷ lệ này (spec GĐ1d6c3b mục 5). */
  setSourceSize(width: number, height: number): void
  /** Mặt nạ cuối (trước `invert` và `opacity`, theo `maskGrid`) của lớp `layerId` trong Recipe, để vẽ lớp phủ. `fast`: lưới thô của khung tạm khi kéo. */
  layerMask(recipeJson: string, layerId: string, fast?: boolean): Float32Array
  /** `[w, h]` của lưới mặt nạ cuối. `fast`: lưới thô của khung tạm khi kéo. */
  maskGrid(fast?: boolean): number[]
  /** RGBA8 sRGB của ảnh dùng (bản thu nhỏ khi `half`); kích thước lấy từ `imageSizes`. */
  render(recipeJson: string, half: boolean, fullLongEdge: number): Promise<Uint8Array>
  /** `[w, h, fastW, fastH]`, rỗng nếu chưa có ảnh. */
  imageSizes(): number[]
  estimateWb(ev: number): WbEstimate
  dispose(): void
}

export interface EngineFactory {
  /** Trình duyệt có WebGPU không (`navigator.gpu`). */
  available(): boolean
  create(): Promise<EditorEngine>
}

/** Phần của `Editor` (wasm-bindgen) mà vỏ bọc dùng; tách ra để test bằng bản giả. */
export interface EditorHandle {
  set_image(width: number, height: number, data: Float32Array): void
  set_masks(width: number, height: number, skin: Float32Array, person: Float32Array, clothes: Float32Array): void
  set_object_mask?(semantic: string, width: number, height: number, data: Float32Array): void
  set_source_size(width: number, height: number): void
  layer_mask(recipeJson: string, layerId: string, fast?: boolean): Float32Array
  mask_grid(fast?: boolean): Uint32Array
  render(recipeJson: string, half: boolean, fullLongEdge: number): Promise<Uint8Array>
  image_sizes(): Uint32Array
  estimate_wb(ev: number): string
  dispose(): void
  free(): void
}

/**
 * Vỏ bọc `Editor` thành `EditorEngine`. `render` của wasm-bindgen là hàm async `&self`: nó giữ mượn đối tượng Rust đến khi xong, nên `free()` lúc đó ném
 * "attempted to take ownership of Rust value while it was borrowed" (rời trang Editor đúng lúc đang vẽ). Vì vậy `dispose` **chờ mọi lần render đang chạy xong** rồi mới
 * giải phóng; từ lúc `dispose` được gọi, `render` mới bị từ chối (`ENGINE_DISPOSED`).
 */
export function wrapEditor(ed: EditorHandle): EditorEngine {
  let disposed = false
  let released = false
  const inflight = new Set<Promise<Uint8Array>>()
  const release = () => {
    if (released) return
    released = true
    try {
      ed.dispose()
    } finally {
      ed.free()
    }
  }
  return {
    setImage: (w, h, d) => ed.set_image(w, h, d),
    setMasks: (w, h, s, p, c) => ed.set_masks(w, h, s, p, c),
    setObjectMask: (semantic, w, h, data) => ed.set_object_mask?.(semantic, w, h, data),
    setSourceSize: (w, h) => ed.set_source_size(w, h),
    layerMask: (r, id, fast) => ed.layer_mask(r, id, fast),
    maskGrid: (fast) => Array.from(ed.mask_grid(fast)),
    render: (r, half, long) => {
      if (disposed) return Promise.reject(new Error('ENGINE_DISPOSED'))
      const p = ed.render(r, half, long)
      inflight.add(p)
      const done = () => {
        inflight.delete(p)
        if (disposed && inflight.size === 0) release()
      }
      p.then(done, done)
      return p
    },
    imageSizes: () => Array.from(ed.image_sizes()),
    estimateWb: (ev) => JSON.parse(ed.estimate_wb(ev)) as WbEstimate,
    dispose: () => {
      if (disposed) return
      disposed = true
      if (inflight.size === 0) release()
    },
  }
}

/** Động cơ thật: nạp `edp-wasm` (sinh bởi `npm run build:wasm`) và tạo thiết bị WebGPU. */
export const wasmFactory: EngineFactory = {
  available: () => typeof navigator !== 'undefined' && 'gpu' in navigator && !!(navigator as Navigator & { gpu?: unknown }).gpu,
  async create() {
    const mod = await import('../wasm/pkg/edp_wasm.js')
    await mod.default()
    const ed = new mod.Editor()
    await ed.init()
    return wrapEditor(ed)
  },
}

const Ctx = createContext<EngineFactory>(wasmFactory)

/** Cho phép thay động cơ (test dùng bản giả). */
export function EngineProvider({ factory, children }: { factory: EngineFactory; children: ReactNode }) {
  return <Ctx.Provider value={factory}>{children}</Ctx.Provider>
}

export const useEngineFactory = () => useContext(Ctx)
