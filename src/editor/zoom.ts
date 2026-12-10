/**
 * Zoom và di chuyển ảnh trong khung Editor (điều chỉnh GĐ1d6c1 sau duyệt bằng mắt, spec mục 9). Thuần số học, không phụ thuộc React hay DOM.
 * `scale` là số điểm màn hình (CSS px) trên một điểm ảnh của bản proxy (1 = 100%: một điểm proxy trên một điểm màn hình). `tx`, `ty` là góc trên trái của ảnh trong khung.
 */
export interface Size {
  w: number
  h: number
}

/** Trạng thái người dùng đã chọn (null = vừa khung). */
export interface UserView {
  scale: number
  tx: number
  ty: number
}

export interface View extends UserView {
  /** Đang ở chế độ vừa khung (không phóng). */
  fit: boolean
}

/** Phóng tối đa 400% của bản proxy (Editor chạy trên proxy 1800 px: phóng hơn chỉ là phóng to, không thêm chi tiết). */
export const MAX_SCALE = 4
/** Mỗi lần bấm nút hoặc phím `+`, `-`. */
export const STEP = 1.25

const known = (s: Size) => s.w > 0 && s.h > 0

/** Tỷ lệ để ảnh vừa khung (không cắt). Chưa biết kích thước thì 1. */
export function fitScale(stage: Size, img: Size): number {
  return known(stage) && known(img) ? Math.min(stage.w / img.w, stage.h / img.h) : 1
}

const maxScale = (stage: Size, img: Size) => Math.max(MAX_SCALE, fitScale(stage, img))

/** Giữ ảnh trong khung: nhỏ hơn khung thì căn giữa, lớn hơn thì không để lộ khoảng trống ở mép. */
export function clampPan(v: UserView, stage: Size, img: Size): UserView {
  if (!known(stage) || !known(img)) return v
  const dw = img.w * v.scale
  const dh = img.h * v.scale
  const tx = dw <= stage.w ? (stage.w - dw) / 2 : Math.min(0, Math.max(stage.w - dw, v.tx))
  const ty = dh <= stage.h ? (stage.h - dh) / 2 : Math.min(0, Math.max(stage.h - dh, v.ty))
  return { scale: v.scale, tx, ty }
}

export function fitView(stage: Size, img: Size): View {
  const scale = fitScale(stage, img)
  return { ...clampPan({ scale, tx: 0, ty: 0 }, stage, img), fit: true }
}

/** Chế độ hiện tại: chưa chọn (hoặc đã về mức vừa khung) thì vừa khung; ngược lại giữ lựa chọn nhưng kẹp lại theo khung hiện tại (khi khung đổi cỡ). */
export function resolveView(user: UserView | null, stage: Size, img: Size): View {
  if (!user) return fitView(stage, img)
  const min = fitScale(stage, img)
  const scale = Math.min(maxScale(stage, img), Math.max(min, user.scale))
  if (scale <= min * 1.0001) return fitView(stage, img)
  return { ...clampPan({ scale, tx: user.tx, ty: user.ty }, stage, img), fit: false }
}

/** Nhân tỷ lệ với `factor` quanh điểm (cx, cy) của khung: điểm ảnh dưới con trỏ đứng yên. Về tới mức vừa khung thì trả null. */
export function zoomAt(v: View, factor: number, cx: number, cy: number, stage: Size, img: Size): UserView | null {
  const min = fitScale(stage, img)
  const scale = Math.min(maxScale(stage, img), Math.max(min, v.scale * factor))
  if (scale <= min * 1.0001) return null
  const k = scale / v.scale
  return clampPan({ scale, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k }, stage, img)
}

/** Đặt tỷ lệ tuyệt đối quanh một điểm (nút 100%). */
export function setScaleAt(v: View, scale: number, cx: number, cy: number, stage: Size, img: Size): UserView | null {
  return zoomAt(v, scale / v.scale, cx, cy, stage, img)
}

/** Hệ số nhân cho một sự kiện lăn: bánh chuột thường (`deltaY` ±100) và cử chỉ chụm ngón của touchpad (`ctrlKey`, giá trị nhỏ) đều được. */
export function wheelFactor(deltaY: number, deltaMode: number, ctrl: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY
  return Math.exp(-px * (ctrl ? 0.01 : 0.002))
}

export const percent = (v: View): number => Math.round(v.scale * 100)
