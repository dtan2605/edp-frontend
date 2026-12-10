/**
 * Bộ từ khóa của lệnh câu chữ (spec GĐ1d6c4 mục 2; tài liệu `docs/specs/text-commands.md`). Là **dữ liệu**: thêm từ đồng nghĩa không cần đổi `interpret.ts`.
 * Mọi cụm từ ở đây đã ở dạng chuẩn hóa: chữ thường, không dấu tiếng Việt (`đ` thành `d`), không dấu câu, các từ cách nhau một khoảng trắng.
 * Tất cả là đề xuất của trợ lý (SRC-004), chưa kiểm với người dùng thật.
 */
import type { HslBand } from '../recipeEdit'
import type { PresetId } from '../effectsEdit'
import presetData from '../../../../themes/effect-presets.json'

export type CmdRegion = 'skin' | 'background' | 'subject' | 'clothes' | 'whole'
export type CmdProp = 'exposure' | 'temp' | 'saturation' | 'vibrance' | 'contrast' | 'highlights' | 'shadows'

export interface RegionEntry {
  phrases: string[]
  region: CmdRegion
  /** Vùng chỉ là gợi ý yếu (như "anh"): chỉ dùng khi mệnh đề không nêu vùng nào khác. */
  weak?: boolean
}

export const REGIONS: RegionEntry[] = [
  { phrases: ['da', 'skin', 'face', 'khuon mat'], region: 'skin' },
  { phrases: ['nen', 'hau canh', 'background', 'backdrop', 'bau troi', 'troi', 'sky', 'phong', 'phong nen', 'backgrounds'], region: 'background' },
  { phrases: ['nguoi', 'chu the', 'subject', 'person', 'people', 'nhan vat', 'subjects', 'character'], region: 'subject' },
  { phrases: ['ao', 'quan ao', 'trang phuc', 'clothes', 'clothing', 'shirt', 'outfit', 'garment', 'dress', 'jacket', 'pants', 'trousers', 'sweater'], region: 'clothes' },
  { phrases: ['ca anh', 'toan anh', 'toan bo anh', 'whole photo', 'whole image', 'whole picture', 'overall', 'the photo', 'the image', 'the picture', 'entire photo', 'entire image', 'whole scene', 'toan bo buc anh'], region: 'whole' },
  { phrases: ['anh', 'photo', 'image', 'picture'], region: 'whole', weak: true },
]

export interface PropEntry {
  prop: CmdProp
  /** +1 tăng, −1 giảm (theo thanh tương ứng). */
  sign: 1 | -1
  phrases: string[]
}

/** Cụm "thuộc tính + chiều" đầy đủ, ví dụ "sang hon" (sáng hơn: Exposure +), "sang qua" (sáng quá: Exposure −). */
export const PROPS: PropEntry[] = [
  // phơi sáng
  { prop: 'exposure', sign: 1, phrases: ['sang hon', 'sang len', 'tang sang', 'tang do sang', 'lam sang', 'toi qua', 'brighter', 'brighten', 'lighter', 'lighten', 'increase brightness', 'increase exposure', 'more exposure', 'too dark', 'raise exposure', 'sang them', 'brighten up', 'boost brightness', 'boost exposure', 'sang cao hon'] },
  { prop: 'exposure', sign: -1, phrases: ['toi hon', 'toi di', 'giam sang', 'giam do sang', 'lam toi', 'bot sang', 'sang qua', 'darker', 'darken', 'decrease brightness', 'reduce brightness', 'decrease exposure', 'reduce exposure', 'less exposure', 'too bright', 'too light', 'lower exposure', 'toi them', 'toi xuong', 'sang xuong', 'dim', 'dimmer', 'dim down', 'sang thap hon', 'sang thap xuong'] },
  // độ ấm
  { prop: 'temp', sign: 1, phrases: ['am hon', 'am len', 'tang do am', 'lanh qua', 'warmer', 'warm up', 'warm it up', 'more warmth', 'increase warmth', 'too cold', 'too cool', 'am them', 'am ap hon', 'warm them', 'add warmth', 'boost warmth', 'mat qua', 'tang am'] },
  { prop: 'temp', sign: -1, phrases: ['lanh hon', 'mat hon', 'lanh di', 'giam do am', 'am qua', 'cooler', 'cool down', 'cool it down', 'less warmth', 'decrease warmth', 'reduce warmth', 'too warm', 'lanh them', 'mat them', 'mat me hon', 'cool off', 'giam am'] },
  // bão hòa
  { prop: 'saturation', sign: 1, phrases: ['bao hoa hon', 'tang bao hoa', 'dam hon', 'nhat qua', 'more saturated', 'more saturation', 'saturate', 'increase saturation', 'boost saturation', 'too pale', 'too dull', 'too washed out', 'mau sac hon', 'more color', 'more colour', 'colorful', 'colourful', 'richer colors', 'richer', 'bao hoa cao hon'] },
  { prop: 'saturation', sign: -1, phrases: ['it bao hoa', 'bot bao hoa', 'giam bao hoa', 'nhat hon', 'bao hoa qua', 'dam qua', 'less saturated', 'less saturation', 'desaturate', 'decrease saturation', 'reduce saturation', 'too saturated', 'mau sac nhat hon', 'it mau sac', 'less color', 'less colour', 'less colorful', 'muted', 'bao hoa thap hon'] },
  // vibrance
  { prop: 'vibrance', sign: 1, phrases: ['ruc hon', 'tang do ruc', 'song dong hon', 'more vibrant', 'more vibrance', 'increase vibrance', 'boost vibrance', 'ruc ro hon', 'tang ruc ro', 'more vibrancy'] },
  { prop: 'vibrance', sign: -1, phrases: ['it ruc', 'bot ruc', 'giam do ruc', 'ruc qua', 'less vibrant', 'less vibrance', 'decrease vibrance', 'reduce vibrance', 'too vibrant', 'it ruc ro', 'bot ruc ro'] },
  // tương phản (chỉ toàn ảnh)
  { prop: 'contrast', sign: 1, phrases: ['tuong phan hon', 'tang tuong phan', 'tuong phan manh hon', 'more contrast', 'increase contrast', 'boost contrast', 'punchier', 'too flat', 'tuong phan them', 'tuong phan manh', 'tuong phan ro hon', 'contrastier', 'tuong phan cao hon'] },
  { prop: 'contrast', sign: -1, phrases: ['it tuong phan', 'bot tuong phan', 'giam tuong phan', 'tuong phan qua', 'less contrast', 'decrease contrast', 'reduce contrast', 'too contrasty', 'too much contrast', 'softer', 'tuong phan nhe hon', 'tuong phan diu hon', 'soften contrast', 'tuong phan thap hon'] },
  // vùng sáng và vùng tối (chỉ toàn ảnh)
  { prop: 'highlights', sign: 1, phrases: ['tang vung sang', 'highlights len', 'raise highlights', 'increase highlights', 'more highlights', 'them vung sang', 'boost highlights', 'brighten highlights'] },
  { prop: 'highlights', sign: -1, phrases: ['giam vung sang', 'diu vung sang', 'ha vung sang', 'lower highlights', 'reduce highlights', 'decrease highlights', 'less highlights', 'tame highlights', 'highlights too bright', 'bot vung sang', 'pull highlights', 'recover highlights', 'tone down highlights'] },
  { prop: 'shadows', sign: 1, phrases: ['tang vung toi', 'nang vung toi', 'lift shadows', 'raise shadows', 'increase shadows', 'more shadows', 'open shadows', 'brighten shadows', 'lift the shadows', 'boost shadows'] },
  { prop: 'shadows', sign: -1, phrases: ['giam vung toi', 'ha vung toi', 'lower shadows', 'reduce shadows', 'decrease shadows', 'less shadows', 'deepen shadows', 'darken shadows', 'deepen the shadows', 'tone down shadows', 'darken the shadows'] },
]

export interface ColorEntry {
  phrases: string[]
  /** Các dải HSL bị tác động (dải đầu là dải chính). */
  bands: HslBand[]
}

/** Màu → dải HSL tác động ("đỏ quá" giảm bão hòa dải Red và Orange; AC-FR-021-01). */
export const COLORS: ColorEntry[] = [
  { phrases: ['do', 'red', 'reddish'], bands: ['red', 'orange'] },
  { phrases: ['cam', 'orange'], bands: ['orange', 'red'] },
  { phrases: ['vang', 'yellow', 'yellowish'], bands: ['yellow', 'orange'] },
  { phrases: ['xanh la', 'xanh la cay', 'green', 'greenish'], bands: ['green'] },
  { phrases: ['xanh ngoc', 'aqua', 'teal', 'cyan'], bands: ['aqua'] },
  { phrases: ['xanh duong', 'xanh lam', 'xanh da troi', 'xanh', 'blue', 'bluish'], bands: ['blue'] },
  { phrases: ['tim', 'purple', 'violet'], bands: ['purple', 'magenta'] },
  { phrases: ['hong', 'magenta', 'pink'], bands: ['magenta', 'red'] },
]

/** Từ đứng SAU màu: "đỏ quá" (giảm), "đỏ hơn" (tăng). */
export const COLOR_AFTER: Record<string, 1 | -1> = { qua: -1, hon: 1, 'too much': -1, 'hon nua': 1 }
/** Từ hoặc cụm đứng TRƯỚC màu: "bớt đỏ", "less red", "too red", "more red". */
export const COLOR_BEFORE: Record<string, 1 | -1> = {
  bot: -1,
  it: -1,
  giam: -1,
  'giam bot': -1,
  less: -1,
  reduce: -1,
  decrease: -1,
  'too much': -1,
  too: -1,
  tang: 1,
  them: 1,
  more: 1,
  increase: 1,
  boost: 1,
}

export const SMALL = ['hoi', 'mot chut', 'chut', 'chut it', 'slightly', 'a bit', 'a little', 'a touch', 'somewhat', 'little']
export const LARGE = ['rat', 'nhieu', 'kha nhieu', 'manh', 'much', 'very', 'a lot', 'way', 'significantly']

/** Từ nối mệnh đề (đã chuẩn hóa). */
export const CONJ = ['va', 'and', 'roi', 'then', 'nhung', 'but', 'dong thoi', 'also', 'plus']

/** Bước cơ bản theo thanh (đề xuất của trợ lý, hiệu chuẩn bằng duyệt bằng mắt); nhân với mức độ ×0,5, ×1, ×2. Đọc từ `themes/effect-presets.json` (mục `steps`). */
export const STEP = presetData.steps
export const LEVEL_FACTOR = { small: 0.5, normal: 1, large: 2 } as const

// ---- Hiệu ứng ánh sáng (spec GĐ1d10 mục 6; Task 6). Cùng quy ước: cụm đã chuẩn hóa, không dấu. ----

/** Mẫu hiệu ứng → cụm từ nhận diện (EN và VI). Một câu có cụm mẫu là câu hiệu ứng. */
export const EFFECT_PRESET_PHRASES: Array<{ preset: PresetId; phrases: string[] }> = [
  { preset: 'rim', phrases: ['rim light', 'vien sang', 'anh sang vien', 'vien anh sang', 'rim lighting', 'edge light', 'edge lighting'] },
  // GĐ1d12: ngược sáng là mẫu nhiều hiệu ứng (Backlight), không còn là Rim light
  { preset: 'backlight', phrases: ['backlight', 'backlit', 'back light', 'backlighting', 'contre jour', 'nguoc sang', 'nang nguoc', 'anh sang nguoc'] },
  { preset: 'halo', phrases: ['halo', 'hao quang', 'quang sang', 'halo effect'] },
  // GĐ1d13: Sunlight là nhóm nhiều hiệu ứng (chiếu sáng, bóng, glow); "nắng ấm" và "nắng chiếu" cũng là Sunlight
  { preset: 'sunlight', phrases: ['sunlight', 'sun light', 'anh nang', 'nang', 'sun', 'sunshine', 'sunny', 'nang am', 'nang chieu'] },
  // GĐ1d14: "nắng xuyên lá", "nắng cửa sổ" và "tia nắng" là nhóm hoa văn (Leaf, Window, Shafts); cụm dài hơn thắng "nắng" (Sunlight)
  { preset: 'leaf', phrases: ['nang xuyen la', 'nang qua tan la', 'bong la', 'anh nang la', 'dappled', 'dapple', 'leaf light', 'foliage light', 'sun through leaves', 'sun through the leaves'] },
  { preset: 'window', phrases: ['nang cua so', 'nang xuyen cua so', 'anh sang cua so', 'anh nang cua so', 'window light', 'sun through the window', 'sun through window'] },
  { preset: 'shafts', phrases: ['light shafts', 'tia nang', 'tia nang xuyen', 'tia sang', 'god rays', 'godrays', 'god ray', 'sunbeam', 'sunbeams', 'sun beams', 'light beams', 'light rays', 'light ray', 'rays', 'ray', 'tia'] },
  { preset: 'glow', phrases: ['glow', 'bloom', 'phat sang', 'hieu ung phat sang', 'quang sang mem', 'glowing', 'glow effect'] },
  { preset: 'halation', phrases: ['halation', 'quang do', 'halo do'] },
  { preset: 'mist', phrases: ['mist', 'fog', 'suong mu', 'haze', 'hazy', 'suong', 'misty'] },
  { preset: 'goldenhour', phrases: ['golden hour', 'gio vang', 'hoang hon', 'sunset'] },
  { preset: 'bluehour', phrases: ['blue hour', 'gio xanh', 'twilight', 'dusk'] },
  { preset: 'soft', phrases: ['soft focus', 'dreamy', 'mo ao', 'lam mem', 'orton', 'mo mo'] },
  // "xoa phong" là cụm của Background blur (nghĩa "xóa phông" ở ảnh: làm nền mờ), nên "xóa" đứng riêng mới là bỏ
  { preset: 'bgblur', phrases: ['blur the background', 'background blur', 'xoa phong', 'lam mo nen', 'blur background', 'blurred background', 'nen mo', 'lam mo phong', 'bokeh background'] },
  { preset: 'chroma', phrases: ['chromatic aberration', 'chromatic', 'sac sai', 'color fringing', 'fringing'] },
  { preset: 'moody', phrases: ['moody', 'tong tram', 'tone tram', 'dark mood'] },
  { preset: 'spotlight', phrases: ['spotlight', 'den roi', 'den pha', 'spot light'] },
  { preset: 'leak', phrases: ['light leak', 'ro sang', 'lot sang', 'ro anh sang', 'lot anh sang', 'light leaks'] },
  { preset: 'flare', phrases: ['lens flare', 'flare', 'loa', 'choi', 'lens glare', 'glare', 'lens flares'] },
  { preset: 'vignette', phrases: ['vignette', 'toi goc', 'vien toi', 'vignetting', 'dark corners', 'toi mep', 'dark edges', 'darken the corners', 'darken corners', 'darken the edges', 'darken edges', 'lam toi bon goc', 'toi bon goc', 'lam toi 4 goc', 'toi 4 goc', 'lam toi goc', 'lam toi vien', 'lam toi mep', 'toi vien'] },
  { preset: 'fade', phrases: ['fade', 'mo phim', 'phai mau', 'matte', 'faded look'] },
  { preset: 'gradient', phrases: ['gradient', 'chuyen mau', 'color gradient'] },
  { preset: 'grain', phrases: ['grain', 'hat phim', 'nhieu hat', 'hat', 'hat nhieu'] },
]

/** Cụm từ nhận diện của từng màu (giữ ở đây). "mat" không đưa vào vì trùng "mặt". */
const COLOR_PHRASES: Array<{ name: string; phrases: string[] }> = [
  { name: 'warm', phrases: ['am', 'am ap', 'warm', 'warmer', 'warm up'] },
  { name: 'cool', phrases: ['lanh', 'cool', 'cold', 'cooler'] },
  { name: 'yellow', phrases: ['vang', 'yellow'] },
  { name: 'orange', phrases: ['cam', 'orange'] },
  { name: 'pink', phrases: ['hong', 'pink'] },
  { name: 'blue', phrases: ['xanh duong', 'xanh lam', 'xanh da troi', 'xanh', 'blue'] },
  { name: 'green', phrases: ['xanh la', 'xanh la cay', 'green'] },
  { name: 'red', phrases: ['do', 'red'] },
  { name: 'purple', phrases: ['tim', 'purple'] },
]
/** Màu của hiệu ứng: `hue`, `sat` đọc từ `themes/effect-presets.json` (mục `colors`, theo spec mục 6: ấm 35/55, lạnh 210/40, ...). */
export const EFFECT_COLORS: Array<{ name: string; hue: number; sat: number; phrases: string[] }> = COLOR_PHRASES.map((c) => {
  const v = presetData.colors.find((x) => x.name === c.name)!
  return { name: c.name, hue: v.hue, sat: v.sat, phrases: c.phrases }
})

/** Hướng của ánh sáng: `angle` (loại có góc: rim, halo, linear) và `x`, `y` (loại có tâm: radial, flare), theo spec mục 6. Cụm dài thắng cụm ngắn. */
export const EFFECT_DIRECTIONS: Array<{ name: string; angle: number; x?: number; y?: number; phrases: string[] }> = [
  { name: 'topRight', angle: 45, x: 85, y: 15, phrases: ['goc tren ben phai', 'goc tren phai', 'o tren ben phai', 'top right', 'from top right', 'from the top right', 'upper right', 'phai tren', 'tren phai', 'goc phai tren', 'canh phai tren', 'ria phai tren', 'mep phai tren', 'canh tren phai', 'ria tren phai', 'mep tren phai', 'top right edge', 'right top', 'top right corner', 'right top corner', 'corner top right', 'at the corner top right', 'upper right corner'] },
  { name: 'topLeft', angle: 315, x: 15, y: 15, phrases: ['goc tren ben trai', 'goc tren trai', 'o tren ben trai', 'top left', 'from top left', 'from the top left', 'upper left', 'trai tren', 'tren trai', 'goc tren trai', 'canh tren trai', 'ria tren trai', 'mep tren trai', 'canh trai tren', 'ria trai tren', 'mep trai tren', 'top left edge', 'left top', 'top left corner', 'left top corner', 'corner top left', 'at the corner top left', 'upper left corner'] },
  { name: 'bottomRight', angle: 135, x: 85, y: 85, phrases: ['goc duoi ben phai', 'goc duoi phai', 'o duoi ben phai', 'bottom right', 'from bottom right', 'from the bottom right', 'lower right', 'phai duoi', 'duoi phai', 'goc phai duoi', 'canh phai duoi', 'ria phai duoi', 'mep phai duoi', 'canh duoi phai', 'ria duoi phai', 'mep duoi phai', 'bottom right edge', 'right bottom', 'bottom right corner', 'right bottom corner', 'corner bottom right', 'at the corner bottom right', 'lower right corner'] },
  { name: 'bottomLeft', angle: 225, x: 15, y: 85, phrases: ['goc duoi ben trai', 'goc duoi trai', 'o duoi ben trai', 'bottom left', 'from bottom left', 'from the bottom left', 'lower left', 'trai duoi', 'duoi trai', 'goc trai duoi', 'canh trai duoi', 'ria trai duoi', 'mep trai duoi', 'canh duoi trai', 'ria duoi trai', 'mep duoi trai', 'bottom left edge', 'left bottom', 'bottom left corner', 'left bottom corner', 'corner bottom left', 'at the corner bottom left', 'lower left corner'] },
  { name: 'left', angle: 270, x: 10, phrases: ['tu ben trai', 'tu trai', 'from left', 'from the left', 'ben trai', 'tu phia trai', 'o ben trai', 'canh trai', 'ria trai', 'mep trai', 'canh ben trai', 'ria ben trai', 'mep ben trai', 'left edge', 'left side', 'at the left edge'] },
  { name: 'right', angle: 90, x: 90, phrases: ['tu ben phai', 'tu phai', 'from right', 'from the right', 'ben phai', 'tu phia phai', 'o ben phai', 'canh phai', 'ria phai', 'mep phai', 'canh ben phai', 'ria ben phai', 'mep ben phai', 'right edge', 'right side', 'at the right edge'] },
  { name: 'top', angle: 0, y: 10, phrases: ['tu tren', 'from above', 'from top', 'from the top', 'phia tren', 'top', 'tu phia tren', 'overhead', 'o tren', 'ben tren', 'at the top', 'tren cao', 'canh tren', 'ria tren', 'mep tren', 'top edge', 'at the top edge'] },
  { name: 'bottom', angle: 180, y: 90, phrases: ['tu duoi', 'from below', 'from bottom', 'from the bottom', 'phia duoi', 'bottom', 'tu phia duoi', 'o duoi', 'ben duoi', 'at the bottom', 'duoi day', 'o duoi day', 'phia duoi day', 'o phia duoi', 'canh duoi', 'ria duoi', 'mep duoi', 'bottom edge', 'at the bottom edge'] },
]

/** Động từ của hiệu ứng. "them nua" là mạnh hơn (đứng trước "them" là thêm). */
export const EFFECT_VERBS: Array<{ op: 'add' | 'remove' | 'stronger' | 'weaker'; phrases: string[] }> = [
  { op: 'stronger', phrases: ['manh hon', 'them nua', 'hon nua', 'tang', 'stronger', 'more', 'increase', 'boost', 'dam hon', 'nhieu hon', 'manh len', 'day manh', 'strengthen', 'intensify', 'more intense'] },
  { op: 'weaker', phrases: ['yeu hon', 'nhe hon', 'it hon', 'giam', 'bot', 'weaker', 'less', 'softer', 'reduce', 'decrease', 'lower', 'giam di', 'bot di', 'yeu di', 'nhe di', 'tone down', 'turn down', 'weaken', 'dial down', 'less intense'] },
  { op: 'remove', phrases: ['bo', 'xoa', 'tat', 'bo di', 'go bo', 'remove', 'delete', 'disable', 'turn off', 'off', 'get rid of', 'take out', 'take off', 'xoa di', 'tat di', 'loai bo'] },
  { op: 'add', phrases: ['them', 'add', 'bat', 'turn on', 'apply', 'ap dung', 'cho them', 'them vao', 'put on', 'include'] },
]

/**
 * Từ chất lượng đứng sau "do" (không dấu): "do" là từ chỉnh tính chất, không phải màu đỏ ("tang do bao hoa", "do sang thap xuong").
 * Không đưa "tươi", "đậm", "nhạt" vào: "đỏ tươi", "đỏ đậm", "đỏ nhạt" là sắc độ của màu đỏ.
 */
export const DO_QUALITY = new Set(['tuong', 'bao', 'sang', 'toi', 'am', 'lanh', 'nong', 'mo', 'net', 'ruc', 'nhay', 'manh', 'cao', 'thap', 'sac', 'trong'])

/** Từ "nhẹ" khi THÊM hiệu ứng: cường độ bằng một nửa mẫu (spec mục 6). */
export const EFFECT_SMALL = ['nhe', 'nhe nhang', 'slight', 'slightly', 'subtle', 'subtly', 'gentle', 'gently']

/** Bước cường độ khi mạnh hơn, yếu hơn (spec mục 6). */
export const EFFECT_STEP: number = presetData.effect_step

/** Câu mẫu hiện khi không hiểu (mỗi ngôn ngữ giao diện một bộ; cả hai ngôn ngữ vẫn được nhận). */
export const EXAMPLES: Record<'en' | 'vi', string[]> = {
  en: ['skin looks too red', 'make the background brighter', 'less saturated', 'warmer', 'more contrast and a bit cooler'],
  vi: ['da đỏ quá', 'nền sáng hơn', 'bớt bão hòa', 'ấm hơn', 'tăng tương phản và lạnh hơn một chút'],
}
