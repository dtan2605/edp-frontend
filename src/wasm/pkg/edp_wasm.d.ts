/* tslint:disable */
/* eslint-disable */

export class Editor {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Giải phóng ảnh, mặt nạ và texture (giữ thiết bị để dùng lại).
     */
    dispose(): void;
    /**
     * Ước lượng cân bằng trắng trên ảnh đầy đủ tại EV đã cho (JSON một dòng; `reason` là tên biến thể của `WbReason`).
     */
    estimate_wb(ev: number): string;
    /**
     * Kích thước (rộng, cao) của ảnh đầy đủ và của bản dùng khi kéo, dạng `[w, h, hw, hh]`; rỗng nếu chưa có ảnh.
     */
    image_sizes(): Uint32Array;
    /**
     * Tạo thiết bị WebGPU (một lần cho cả phiên).
     */
    init(): Promise<void>;
    /**
     * Mặt nạ cuối (trước `invert` và `opacity`, giá trị [0, 1], hàng trước, theo `mask_grid`) của lớp `layer_id` trong Recipe, để vẽ lớp phủ vùng.
     * `fast`: lưới thô như khung tạm khi kéo (dùng chung đệm với `render`).
     */
    layer_mask(recipe_json: string, layer_id: string, fast?: boolean | null): Float32Array;
    /**
     * Kích thước lưới mặt nạ cuối `[w, h]` (từ kích thước ảnh gốc, hoặc ảnh đang nạp nếu chưa đặt). `fast`: lưới thô của khung tạm khi kéo.
     */
    mask_grid(fast?: boolean | null): Uint32Array;
    constructor();
    /**
     * Render theo Recipe; `half` chọn bản thu nửa (lúc kéo). `full_long_edge` là cạnh dài của ảnh gốc: `scale` = cạnh dài ảnh dùng / `full_long_edge` (chỉ sharpen dùng).
     * Trả RGBA8 sRGB (alpha 255), kích thước của ảnh dùng, để vẽ bằng `putImageData`.
     */
    render(recipe_json: string, half: boolean, full_long_edge: number): Promise<Uint8Array>;
    /**
     * Nạp ảnh linear Rec.2020 f32 xen kẽ RGB; upload lên GPU một lần cùng bản thu nửa (thay ảnh cũ nếu có).
     */
    set_image(width: number, height: number, rgb: Float32Array | number[]): void;
    /**
     * Nạp mặt nạ mềm da, người và quần áo (cùng kích thước, giá trị [0, 1]); `background` = 1 − `person` (như `edp-auto render`).
     */
    set_masks(width: number, height: number, skin: Float32Array | number[], person: Float32Array | number[], clothes: Float32Array | number[]): void;
    /**
     * Nạp một object mask theo semantic; các object mask độc lập cùng tồn tại với built-in masks.
     */
    set_object_mask(semantic: string, width: number, height: number, data: Float32Array | number[]): void;
    /**
     * Kích thước ảnh gốc (một lần cho mỗi ảnh): lưới mặt nạ cuối của cọ, Expand và Feather theo tỷ lệ này để Editor, xem trước máy chủ và xuất file cho cùng một mặt nạ.
     */
    set_source_size(width: number, height: number): void;
}

/**
 * Tên adapter WebGPU và giới hạn, dạng văn bản một dòng, để ghi vào báo cáo.
 */
export function adapter_info(): Promise<string>;

/**
 * Render ảnh RGB float32 xen kẽ (linear Rec.2020) theo Recipe JSON; `cube_text` rỗng nếu Recipe không có LUT.
 * `scale` là tỉ lệ cạnh dài ảnh đang render so với ảnh đầu ra đầy đủ (1 nếu không thu nhỏ; chỉ sharpen dùng).
 * Trả về RGB float32 xen kẽ (sRGB mã hóa, 0..1). Các lần gọi phải tuần tự (không gọi chồng nhau).
 */
export function render_rgb(width: number, height: number, rgb: Float32Array | number[], recipe_json: string, cube_text: string, scale: number): Promise<Float32Array>;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_editor_free: (a: number, b: number) => void;
    readonly adapter_info: () => any;
    readonly editor_dispose: (a: number) => void;
    readonly editor_estimate_wb: (a: number, b: number) => [number, number, number, number];
    readonly editor_image_sizes: (a: number) => [number, number];
    readonly editor_init: (a: number) => any;
    readonly editor_layer_mask: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly editor_mask_grid: (a: number, b: number) => [number, number];
    readonly editor_new: () => number;
    readonly editor_render: (a: number, b: number, c: number, d: number, e: number) => any;
    readonly editor_set_image: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly editor_set_masks: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number];
    readonly editor_set_object_mask: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly editor_set_source_size: (a: number, b: number, c: number) => void;
    readonly render_rgb: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => any;
    readonly wasm_bindgen_c8844f3841f2c088___convert__closures_____invoke___js_sys_778a629e9f91d04f___Function_fn_wasm_bindgen_c8844f3841f2c088___JsValue_____wasm_bindgen_c8844f3841f2c088___sys__Undefined___js_sys_778a629e9f91d04f___Function_fn_wasm_bindgen_c8844f3841f2c088___JsValue_____wasm_bindgen_c8844f3841f2c088___sys__Undefined_______true_: (a: number, b: number, c: any, d: any) => void;
    readonly wasm_bindgen_c8844f3841f2c088___convert__closures_____invoke___wasm_bindgen_c8844f3841f2c088___JsValue__core_37ee0ce0c4cd57d5___result__Result_____wasm_bindgen_c8844f3841f2c088___JsError___true_: (a: number, b: number, c: any) => [number, number];
    readonly wasm_bindgen_c8844f3841f2c088___convert__closures_____invoke___wasm_bindgen_c8844f3841f2c088___sys__JsNullable_wgpu_cf21f14c04821965___backend__webgpu__webgpu_sys__gen_GpuError__GpuError___core_37ee0ce0c4cd57d5___result__Result_____wasm_bindgen_c8844f3841f2c088___JsError___true_: (a: number, b: number, c: any) => [number, number];
    readonly wasm_bindgen_c8844f3841f2c088___convert__closures_____invoke___wasm_bindgen_c8844f3841f2c088___sys__JsNullable_wgpu_cf21f14c04821965___backend__webgpu__webgpu_sys__gen_GpuError__GpuError___core_37ee0ce0c4cd57d5___result__Result_____wasm_bindgen_c8844f3841f2c088___JsError___true__17: (a: number, b: number, c: any) => [number, number];
    readonly wasm_bindgen_c8844f3841f2c088___convert__closures_____invoke___wasm_bindgen_c8844f3841f2c088___sys__JsNullable_wgpu_cf21f14c04821965___backend__webgpu__webgpu_sys__gen_GpuError__GpuError___core_37ee0ce0c4cd57d5___result__Result_____wasm_bindgen_c8844f3841f2c088___JsError___true__18: (a: number, b: number, c: any) => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_destroy_closure: (a: number, b: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
