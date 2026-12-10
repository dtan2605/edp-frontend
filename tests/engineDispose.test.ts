import { describe, expect, it, vi } from 'vitest'
import { wrapEditor, type EditorHandle } from '../src/editor/engine'

// Vỏ bọc động cơ WASM: `dispose` phải chờ lần render đang chạy (wasm-bindgen giữ mượn đối tượng Rust suốt hàm async `&self`).
function fake() {
  const calls: string[] = []
  let borrowed = 0
  const pending: Array<{ resolve: (v: Uint8Array) => void; reject: (e: unknown) => void }> = []
  const ed: EditorHandle = {
    set_image: vi.fn(),
    set_masks: vi.fn(),
    set_source_size: vi.fn(),
    layer_mask: () => new Float32Array([0.5]),
    mask_grid: () => new Uint32Array([1024, 683]),
    image_sizes: () => new Uint32Array([8, 6, 4, 3]),
    estimate_wb: () => '{"applied":true,"kelvin":6000}',
    render: () => {
      borrowed++
      return new Promise<Uint8Array>((resolve, reject) => {
        pending.push({
          resolve: (v) => {
            borrowed--
            resolve(v)
          },
          reject: (e) => {
            borrowed--
            reject(e)
          },
        })
      })
    },
    dispose: () => {
      calls.push('dispose')
    },
    free: () => {
      // đúng hành vi wasm-bindgen: không giải phóng được khi còn mượn
      if (borrowed > 0) throw new Error('attempted to take ownership of Rust value while it was borrowed')
      calls.push('free')
    },
  }
  return { ed, calls, pending }
}

describe('wrapEditor', () => {
  it('chuyển các lời gọi đồng bộ và đổi kiểu kết quả', () => {
    const { ed } = fake()
    const e = wrapEditor(ed)
    e.setImage(8, 6, new Float32Array(3))
    e.setMasks(2, 2, new Float32Array(4), new Float32Array(4), new Float32Array(4))
    e.setSourceSize(5000, 3333)
    expect(ed.set_image).toHaveBeenCalledWith(8, 6, expect.any(Float32Array))
    expect(ed.set_source_size).toHaveBeenCalledWith(5000, 3333)
    expect(e.maskGrid()).toEqual([1024, 683])
    expect(e.imageSizes()).toEqual([8, 6, 4, 3])
    expect(Array.from(e.layerMask('{}', 'a'))).toEqual([0.5])
    expect(e.estimateWb(0)).toMatchObject({ applied: true, kelvin: 6000 })
  })

  it('không render: dispose giải phóng ngay một lần, gọi lại không làm gì', () => {
    const { ed, calls } = fake()
    const e = wrapEditor(ed)
    e.dispose()
    e.dispose()
    expect(calls).toEqual(['dispose', 'free'])
  })

  it('đang render: dispose KHÔNG ném lỗi mượn, chờ render xong rồi mới giải phóng; kết quả render vẫn trả về', async () => {
    const { ed, calls, pending } = fake()
    const e = wrapEditor(ed)
    const p = e.render('{}', false, 100)
    expect(() => e.dispose()).not.toThrow()
    expect(calls).toEqual([])
    pending[0].resolve(new Uint8Array([1, 2]))
    expect(Array.from(await p)).toEqual([1, 2])
    await Promise.resolve()
    expect(calls).toEqual(['dispose', 'free'])
  })

  it('render lỗi thì vẫn giải phóng; nhiều lần render thì giải phóng sau lần cuối', async () => {
    const a = fake()
    const e = wrapEditor(a.ed)
    const p = e.render('{}', true, 1)
    e.dispose()
    a.pending[0].reject(new Error('boom'))
    await expect(p).rejects.toThrow('boom')
    await Promise.resolve()
    expect(a.calls).toEqual(['dispose', 'free'])
    const b = fake()
    const e2 = wrapEditor(b.ed)
    const p1 = e2.render('{}', true, 1)
    const p2 = e2.render('{}', false, 1)
    e2.dispose()
    b.pending[0].resolve(new Uint8Array())
    await p1
    await Promise.resolve()
    expect(b.calls).toEqual([])
    b.pending[1].resolve(new Uint8Array())
    await p2
    await Promise.resolve()
    expect(b.calls).toEqual(['dispose', 'free'])
  })

  it('sau dispose, render mới bị từ chối và không gọi động cơ', async () => {
    const { ed } = fake()
    const spy = vi.spyOn(ed, 'render')
    const e = wrapEditor(ed)
    e.dispose()
    await expect(e.render('{}', false, 1)).rejects.toThrow('ENGINE_DISPOSED')
    expect(spy).not.toHaveBeenCalled()
  })
})
