import { AlertCircle, Bookmark, Download, Eye, Loader2, Palette, Redo2, RotateCcw, Undo2, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { ImageItem } from '../api/images'
import { apiErrorMessage } from '../api/errors'
import { getHistory, restoreRevision, type HistoryItem, type RecipeEnvelope } from '../api/recipe'
import { previewUrl } from '../api/previews'
import { useI18n, type Key } from '../i18n'
import { useToast } from '../state/Toast'
import { BrushLayer } from './BrushLayer'
import { ConflictDialog } from './ConflictDialog'
import { SaveThemeDialog } from '../components/SaveThemeDialog'
import { AiPanel } from './AiPanel'
import { CommandBox } from './CommandBox'
import { ControlsPanel } from './ControlsPanel'
import { effectArea, effectNumber, effectsNeedPerson, readEffects } from './effectsEdit'
import { applyEffectProposal } from './commands/effectApply'
import { EffectPositionHandle } from './EffectHandle'
import { EffectsPanel } from './EffectsPanel'
import { MaskTools } from './MaskTools'
import { RegionOverlay } from './RegionOverlay'
import { RegionPanel } from './RegionPanel'
import { ScopeBar } from './ScopeBar'
import { typingIn } from './typingIn'
import { ZoomStage } from './ZoomStage'
import { canRedo, canUndo, initialState, reducer } from './editorState'
import type { EditorEngine } from './engine'
import { HistoryPanel } from './HistoryPanel'
import { setCurve, type Point } from './curve'
import { type CmdScope, type Ctx, type EffectProposal } from './commands/interpret'
import { clampControl, controlSpec, detailPart, getControl, getWb, resetControl, sameRecipe, setControl, setControls, setWb, type ControlId, type DetailPart, type Recipe, type Wb } from './recipeEdit'
import {
  addArea,
  addStroke,
  areaId,
  areaScope,
  areasOf,
  BRUSH_SIZE_SPEC,
  canCreateLayer,
  clearStrokes,
  findRegionLayer,
  getRegionValue,
  getInvert,
  hasMaskEdits,
  isArea,
  MASK_SPECS,
  needsAiMasks,
  objectMaskSemantics,
  NO_PERSON_LIMIT,
  personFraction,
  regionPlane,
  regionSpec,
  removeRegionLayer,
  renameArea,
  setInvert,
  setMaskValue,
  setRegionEnabled,
  setRegionValue,
  type MaskKey,
  type RegionKey,
  type Scope,
  type Stroke,
  type Target,
} from './regions'
import { AskBar } from './AskBar'
import { InspectorTabs, readTab, writeTab, type TabId } from './InspectorTabs'
import { useAutosave, type SaveApi } from './useAutosave'
import { useBrushSettings } from './useBrushSettings'
import type { MasksApi } from './useEditorSession'
import { useRenderLoop } from './useRenderLoop'
import { BatchBackLink } from '../library/BatchBackLink'
import { chooseWb, displayWb, wbFromSlider, type WbEstimate } from './wb'
import { healMethod } from '../api/heal'
import { addHealOp, HEAL_MAX_OPS, healKey, healOps, removeHealOp, setHealMethod, toggleHealOp, type HealMethod } from './heal'
import { HealOverlay, RetouchPanel } from './RetouchPanel'
import { useHealedProxy, type ProxyLoader } from './useHealedProxy'
import type { BrushSettings } from './useBrushSettings'
import { CropChip, CropOverlay } from './crop/CropOverlay'
import { RotatedLayer } from './crop/RotatedLayer'
import { CropPanel } from './crop/CropPanel'
import { isIdentity, readGeometry, rotatedDims, setGeometry, type AspectState, type Geometry } from './crop/geometry'

/** Gọi máy chủ của công cụ Remove và nạp proxy đã xóa; thay được khi test (spec GĐ1d15 mục 5). */
export interface HealApi {
  method: (id: string, strokes: Stroke[]) => Promise<HealMethod>
  proxy: ProxyLoader
}

interface Props {
  image: ImageItem
  initial: RecipeEnvelope
  themeLabel: string
  engine: EditorEngine
  estimate: WbEstimate | null
  /** Mặt nạ vùng của phiên (tải theo yêu cầu; spec GĐ1d6c3a). */
  masks: MasksApi
  /** Chỉ để test: thay cách lưu. */
  saveApi?: SaveApi
  /** Chỉ để test: thay cách gọi máy chủ của công cụ Remove. */
  healApi?: HealApi
}

/**
 * Editor cơ bản (spec GĐ1d6c1): canvas xem trước realtime do WASM vẽ, thanh kéo Cơ bản, Tông, Màu, Undo, Redo, Reset to auto, Before/After (giữ phím `\`),
 * tự lưu, lịch sử và Restore, xung đột phiên bản; HSL và Chi tiết (GĐ1d6c2a); bộ chọn phạm vi Toàn ảnh, Da, Nền, Người với lớp phủ vùng (GĐ1d6c3a);
 * cọ, vùng tự vẽ, Feather, Expand, Invert (GĐ1d6c3b).
 */
export function EditorWorkspace({ image, initial, themeLabel, engine, estimate, masks, saveApi, healApi }: Props) {
  const { t, tk, date } = useI18n()
  const notify = useToast()
  const [state, dispatch] = useReducer(reducer, initial, (i: RecipeEnvelope) => initialState(i.recipe, i.revision))
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const [before, setBefore] = useState(false)
  const [beforeEver, setBeforeEver] = useState(false)
  const [heldKey, setHeldKey] = useState(false)
  const [wbNotice, setWbNotice] = useState(false)
  /** Công cụ Remove đang bật (spec GĐ1d15 mục 5): cọ tô lên ảnh; chỉ giao diện. */
  const [healing, setHealing] = useState(false)
  /** Lần gọi `heal/method` đang chờ (nét đã thả), và nét của thao tác đã thêm nhưng ảnh chưa nạp xong. */
  const [healJobs, setHealJobs] = useState<Array<{ id: number; stroke: Stroke }>>([])
  const [healAwait, setHealAwait] = useState<Stroke[]>([])
  const healStroke = useRef<Stroke | null>(null)
  const healSeq = useRef(0)
  const latestRecipe = useRef(state.recipe)
  latestRecipe.current = state.recipe
  /** Id của thao tác xóa vừa thêm: nếu máy chủ báo thiếu mô hình khi nạp ảnh thì bỏ đúng thao tác đó. */
  const lastHealId = useRef<string | null>(null)
  // ảnh proxy theo Recipe ĐÃ LƯU (có thao tác xóa): tải lại khi khóa đổi (spec GĐ1d15 mục 5)
  const healed = useHealedProxy({ imageId: image.id, engine, saved: state.saved, initial: initial.recipe, reloadMasks: masks.reload, load: healApi?.proxy })
  const healBusy: 'removing' | 'updating' | null = healJobs.length + healAwait.length > 0 ? 'removing' : healed.pending ? 'updating' : null
  /** Thẻ đang mở của bảng bên phải (spec GĐ1d11b mục 3.2); trạng thái ở đây để chuyển thẻ không làm mất chỉnh sửa. */
  const [tab, setTabState] = useState<TabId>(readTab)
  const setTab = (next: TabId) => {
    setTabState(next)
    writeTab(next)
    if (next !== 'adjust') setHealing(false)
    if (next === 'crop') setPainting(false)
  }
  /** Câu gửi từ ô Ask AI nổi dưới ảnh; `seq` tăng mỗi lần để AiPanel biết có câu mới. */
  const [quick, setQuick] = useState<{ text: string; seq: number } | null>(null)
  const askFromBar = (text: string) => {
    setTab('ask')
    setQuick((q) => ({ text, seq: (q?.seq ?? 0) + 1 }))
  }
  const [saveThemeOpen, setSaveThemeOpen] = useState(false)
  /** Tỷ lệ đang chọn của thẻ Cắt ảnh (chỉ giao diện: khóa khi kéo khung; Recipe chỉ giữ khung đã đặt). */
  const [aspect, setAspect] = useState<AspectState>({ id: 'original', swapped: false })
  const [fxSel, setFxSel] = useState<string | null>(null)
  const [history, setHistory] = useState<HistoryItem[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [drawn, setDrawn] = useState<'half' | 'full' | null>(null)
  const [renderError, setRenderError] = useState(false)
  /** Một lần render treo quá lâu (xem `STALL_MS`); hết khi vẽ được ảnh kế tiếp. */
  const [stalled, setStalled] = useState(false)
  /** Thanh Chi tiết đang kéo thuộc phần nào của `detail` (khung tạm chỉ giữ phần này; spec GĐ1d6c2a mục 4.4). */
  const [dragPart, setDragPart] = useState<DetailPart | null>(null)
  /** Phạm vi chỉnh (chỉ giao diện, không nằm trong Recipe) và nút "Hiện vùng" (mặc định bật; spec GĐ1d6c3a mục 3). */
  const [scope, setScope] = useState<Scope>('whole')
  const [showRegion, setShowRegion] = useState(true)
  /** Đang bật cọ (Paint); chỉ giao diện. Cài đặt cọ nhớ theo trình duyệt. */
  const [painting, setPainting] = useState(false)
  const [brush, setBrush] = useBrushSettings()
  /** Thủ công (ô Command từ khóa) hoặc AI (khung AI); chỉ giao diện, không đổi Recipe (spec GĐ1d8a mục 5). */
  const areas = areasOf(state.recipe)
  // không có người, hoặc mặt nạ không tải được: ba nút vùng AI khóa và phạm vi về Toàn ảnh (vùng tự vẽ không phụ thuộc người nên không khóa)
  const noPerson = masks.data !== null && personFraction(masks.data) < NO_PERSON_LIMIT
  const regionsLocked = noPerson || masks.status === 'failed'
  // vùng tự vẽ đã bị xóa (Remove, Undo, Lịch sử) cũng về Toàn ảnh
  const scopeOk = scope === 'whole' ? true : isArea(scope) ? areas.some((a) => areaScope(a.id) === scope) : !regionsLocked
  const effScope: Scope = scopeOk ? scope : 'whole'
  const target: Target | null = effScope === 'whole' ? null : effScope
  const aiTarget = target !== null && !isArea(target)
  /** Vùng AI đang chờ mặt nạ AI (chưa chỉnh được). */
  const finding = aiTarget && masks.status !== 'ready'
  const paintActive = painting && target !== null && !finding

  const fullLong = Math.max(image.width ?? 0, image.height ?? 0) || 1
  // hình học (GĐ1d22): kích thước gốc của ảnh là hệ tham chiếu của khung; Editor không áp hình học khi render
  const origW = image.width ?? 0
  const origH = image.height ?? 0
  const geo = readGeometry(state.recipe)
  useRenderLoop({
    engine,
    canvas,
    recipe: state.recipe,
    dragging: state.gesture !== null,
    keepDetail: state.gesture !== null ? dragPart : null,
    fullLongEdge: fullLong,
    maskEpoch: masks.epoch,
    imageEpoch: healed.imageEpoch,
    onDrawn: (i) => {
      setDrawn(i.half ? 'half' : 'full')
      setRenderError(false)
      setStalled(false)
    },
    onError: () => setRenderError(true),
    onStall: () => setStalled(true),
  })
  /**
   * Mọi thao tác chỉnh của người dùng (kéo, nhập số, Undo, Redo, Restore, Reset) đưa ảnh Trước (nút Before) về ảnh đã chỉnh: nếu Before còn bật thì ảnh Trước phủ lên canvas
   * và kéo thanh trông như không có tác dụng. Tự lưu và các việc nền không đi qua đây. Giữ phím `\` là tạm thời nên không bị ảnh hưởng.
   */
  const userDispatch = useCallback((a: Parameters<typeof dispatch>[0]) => {
    setBefore(false)
    dispatch(a)
  }, [])
  useAutosave(image.id, state, dispatch, saveApi)

  // lịch sử: nạp khi mở và mỗi khi revision đổi
  const loadHistory = useCallback(() => {
    getHistory(image.id).then(setHistory, () => setHistory(null))
  }, [image.id])
  useEffect(() => {
    loadHistory()
  }, [loadHistory, state.baseRevision])

  const showBefore = before || heldKey
  useEffect(() => {
    if (showBefore) setBeforeEver(true)
  }, [showBefore])

  // phím tắt: Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z (Ctrl+Y), giữ `\` để xem ảnh Trước
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === '\\' && !typingIn(e.target) && !e.repeat) {
        setHeldKey(true)
        return
      }
      if ((e.ctrlKey || e.metaKey) && !typingIn(e.target)) {
        const k = e.key.toLowerCase()
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault()
          userDispatch({ type: 'undo' })
        } else if ((k === 'z' && e.shiftKey) || k === 'y') {
          e.preventDefault()
          userDispatch({ type: 'redo' })
        }
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === '\\') setHeldKey(false)
    }
    // mất focus cửa sổ khi đang giữ `\`: không nhận được keyup nên phải tự thả, nếu không ảnh Trước kẹt phủ lên canvas
    const release = () => setHeldKey(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
    }
  }, [userDispatch])

  const apply = useCallback(
    (id: ControlId, v: number, base: Recipe): Recipe => (id === 'kelvin' || id === 'tint' ? wbFromSlider(base, estimate, id, v) : setControl(base, id, v)),
    [estimate],
  )
  const onDrag = (id: ControlId, v: number) => {
    setDragPart(detailPart(id))
    userDispatch({ type: 'drag', recipe: apply(id, v, state.gesture ?? state.recipe) })
  }
  const onSet = (id: ControlId, v: number) => userDispatch({ type: 'edit', recipe: apply(id, v, state.recipe) })
  const onReset = (id: ControlId) => {
    if (id === 'kelvin' || id === 'tint') {
      // về As shot (giữ giá trị Kelvin và tint hiện hành trong Recipe)
      userDispatch({ type: 'edit', recipe: setWb(state.recipe, { ...getWb(state.recipe), mode: 'as_shot' }) })
      return
    }
    userDispatch({ type: 'edit', recipe: resetControl(state.recipe, id) })
  }
  // Color grading (đĩa màu, Reset) và đường cong (spec GĐ1d6c2b): cùng đường kéo → drag, thả → commit, một lần đặt → edit; phép đặt là giá trị tuyệt đối nên dùng được với gesture
  const onEditMany = (updates: Array<[ControlId, number]>, mode: 'drag' | 'set') => {
    if (mode === 'drag') {
      setDragPart(null)
      userDispatch({ type: 'drag', recipe: setControls(state.gesture ?? state.recipe, updates) })
    } else userDispatch({ type: 'edit', recipe: setControls(state.recipe, updates) })
  }
  // hiệu ứng (spec GĐ1d10a mục 5): mỗi thao tác là một hàm trên Recipe gốc (gồm cử chỉ đang kéo); kéo thanh là `drag`, đặt hay chọn mẫu là `set`
  const onEffects = (f: (r: Recipe) => Recipe, mode: 'drag' | 'set') => {
    if (mode === 'drag') {
      setDragPart(null)
      userDispatch({ type: 'drag', recipe: f(state.gesture ?? state.recipe) })
    } else userDispatch({ type: 'edit', recipe: f(state.recipe) })
  }
  const onCurve = (points: Point[] | null, mode: 'drag' | 'set') => {
    if (mode === 'drag') {
      setDragPart(null)
      userDispatch({ type: 'drag', recipe: setCurve(state.gesture ?? state.recipe, points) })
    } else userDispatch({ type: 'edit', recipe: setCurve(state.recipe, points) })
  }
  // hình học (spec GĐ1d22 mục 4): kéo là `drag` (thả là `commit`), một lần đặt là `set` (một bước Undo); `null` là về toàn khung
  const onGeo = (g: Geometry | null, mode: 'drag' | 'set') => {
    if (mode === 'drag') {
      setDragPart(null)
      userDispatch({ type: 'drag', recipe: setGeometry(state.gesture ?? state.recipe, g) })
    } else userDispatch({ type: 'edit', recipe: setGeometry(state.recipe, g) })
  }
  // lệnh câu chữ (spec GĐ1d6c4): giá trị và khoảng của thanh cho bộ diễn giải; Apply ghi mọi dòng đã chọn trong MỘT thao tác `edit` (một bước Undo)
  const cmdCtx: Ctx = {
    value: (sc, key) => (sc === 'whole' ? (key === 'kelvin' ? displayWb(state.recipe, estimate).kelvin : getControl(state.recipe, key as ControlId)) : getRegionValue(state.recipe, sc, key as RegionKey)),
    spec: (sc, key) => (sc === 'whole' ? controlSpec(key as ControlId) : regionSpec(key as RegionKey)),
    effects: readEffects(state.recipe).map((e) => ({ id: e.id as string, name: typeof e.name === 'string' ? e.name : undefined, type: e.type as string, area: effectArea(e), intensity: effectNumber(e, 'intensity') })),
  }
  // Apply: mọi thay đổi (thanh vùng và hiệu ứng) trong MỘT thao tác `edit`, một bước Undo (GĐ1d6c4, GĐ1d10 Task 6)
  const onCommand = (items: Array<{ scope: CmdScope; key: string; to: number }>, fx: EffectProposal[] = []) => {
    let r = state.recipe
    for (const it of items) r = it.scope === 'whole' ? apply(it.key as ControlId, it.to, r) : setRegionValue(r, it.scope, it.key as RegionKey, it.to)
    for (const p of fx) r = applyEffectProposal(r, p)
    if (!sameRecipe(r, state.recipe)) userDispatch({ type: 'edit', recipe: r })
  }
  const onWbMode = (mode: Wb['mode']) => {
    const r = chooseWb(state.recipe, mode, estimate)
    setWbNotice(!r.ok)
    if (r.ok) userDispatch({ type: 'edit', recipe: r.recipe })
  }

  // chỉnh theo vùng: cùng đường với thanh toàn cục (kéo → drag, thả → commit, nhập số hoặc nhấp đúp → edit), không có phần Chi tiết nên khung tạm bỏ hết `detail`
  const onScope = (next: Scope) => {
    setScope(next)
    setPainting(false)
    setHealing(false)
    if (next !== 'whole' && !isArea(next)) masks.load()
  }
  const onRegionDrag = (key: RegionKey, v: number) => {
    if (!target) return
    setDragPart(null)
    userDispatch({ type: 'drag', recipe: setRegionValue(state.gesture ?? state.recipe, target, key, v) })
  }
  const onRegionSet = (key: RegionKey, v: number) => target && userDispatch({ type: 'edit', recipe: setRegionValue(state.recipe, target, key, v) })
  const onRegionReset = (key: RegionKey) => target && userDispatch({ type: 'edit', recipe: setRegionValue(state.recipe, target, key, regionSpec(key).def) })
  const onRegionToggle = (enabled: boolean) => target && userDispatch({ type: 'edit', recipe: setRegionEnabled(state.recipe, target, enabled) })
  const onRegionRemove = () => {
    if (!target) return
    setPainting(false)
    userDispatch({ type: 'edit', recipe: removeRegionLayer(state.recipe, target) })
  }

  // vùng tự vẽ (spec GĐ1d6c3b mục 6): thêm, đổi tên; thêm xong thì chọn vùng đó và bật cọ
  const onAddArea = () => {
    const r = addArea(state.recipe)
    if (!r) return
    userDispatch({ type: 'edit', recipe: r.recipe })
    setScope(areaScope(r.id))
    setPainting(true)
  }
  const onRename = (name: string) => target && isArea(target) && userDispatch({ type: 'edit', recipe: renameArea(state.recipe, areaId(target), name) })
  // mặt nạ: Feather, Expand (thanh kéo như các thanh khác), Invert, xóa nét; vẽ: mỗi lần di chuyển là hành động `drag`, thả là `commit` (một nét là một bước Undo)
  const onMaskDrag = (key: MaskKey, v: number) => {
    if (!target) return
    setDragPart(null)
    userDispatch({ type: 'drag', recipe: setMaskValue(state.gesture ?? state.recipe, target, key, v) })
  }
  const onMaskSet = (key: MaskKey, v: number) => target && userDispatch({ type: 'edit', recipe: setMaskValue(state.recipe, target, key, v) })
  const onMaskReset = (key: MaskKey) => target && userDispatch({ type: 'edit', recipe: setMaskValue(state.recipe, target, key, MASK_SPECS[key].def) })
  const onInvert = (on: boolean) => target && userDispatch({ type: 'edit', recipe: setInvert(state.recipe, target, on) })
  const onClear = () => target && userDispatch({ type: 'edit', recipe: clearStrokes(state.recipe, target) })
  const onStroke = (stroke: Stroke) => {
    if (!target) return
    setDragPart(null)
    userDispatch({ type: 'drag', recipe: addStroke(state.gesture ?? state.recipe, target, stroke) })
  }

  // xóa vật thể (spec GĐ1d15 mục 5): nét thả chuột → máy chủ chọn phương pháp → thêm MỘT thao tác (một bước Undo); ảnh đổi do `useHealedProxy` sau khi tự lưu
  const healBrush: BrushSettings = { ...brush, mode: 'add', smart: false }
  const onHealStroke = (stroke: Stroke) => {
    healStroke.current = stroke
  }
  const onHealCommit = () => {
    const stroke = healStroke.current
    healStroke.current = null
    if (!stroke) return
    if (healOps(latestRecipe.current).length >= HEAL_MAX_OPS) {
      notify(t('editor.heal.full'), 'error')
      return
    }
    const id = ++healSeq.current
    setHealJobs((j) => [...j, { id, stroke }])
    ;(healApi?.method ?? healMethod)(image.id, [stroke])
      .then((method) => {
        const next = addHealOp(latestRecipe.current, [stroke], method)
        if (next === latestRecipe.current) return
        const ops = healOps(next)
        lastHealId.current = ops[ops.length - 1]?.id ?? null
        setHealAwait((a) => [...a, stroke])
        userDispatch({ type: 'edit', recipe: next })
      })
      .catch((e: unknown) => notify(apiErrorMessage(tk, e), 'error'))
      .finally(() => setHealJobs((j) => j.filter((x) => x.id !== id)))
  }
  // nét đã áp mà ảnh chưa nạp xong: bỏ khi Recipe đã lưu khớp Recipe đang chỉnh và không còn đang nạp
  useEffect(() => {
    if (healAwait.length > 0 && !healed.pending && healKey(state.recipe) === healKey(state.saved)) setHealAwait([])
  }, [healAwait.length, healed.pending, healed.imageEpoch, state.recipe, state.saved])
  // lỗi nạp ảnh xóa: thiếu mô hình (503) thì bỏ thao tác vừa thêm, nếu không để lại thao tác hỏng; lỗi khác chỉ báo
  const healErr = healed.error
  useEffect(() => {
    if (!healErr) return
    if (healErr.code !== 'INPAINT_MODEL_UNAVAILABLE') {
      notify(apiErrorMessage(tk, healErr), 'error')
      return
    }
    notify(t('editor.heal.noModel'), 'error')
    const id = lastHealId.current
    lastHealId.current = null
    if (id && healOps(latestRecipe.current).some((o) => o.id === id)) userDispatch({ type: 'edit', recipe: removeHealOp(latestRecipe.current, id) })
    // chỉ chạy khi có lỗi mới (đối tượng lỗi đổi)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [healErr])

  // phím tắt khi đang vẽ: `[` và `]` đổi cỡ cọ, `X` đổi Add và Erase, `Esc` tắt Paint
  useEffect(() => {
    if (!paintActive) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector('dialog[open]')) return
      if (e.key === '[' || e.key === ']') {
        setBrush({ size: clampControl(BRUSH_SIZE_SPEC, brush.size * (e.key === ']' ? 1.25 : 0.8)) })
      } else if (e.key === 'x' || e.key === 'X') {
        setBrush({ mode: brush.mode === 'add' ? 'erase' : 'add' })
      } else if (e.key === 'Escape') {
        setPainting(false)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paintActive, brush.size, brush.mode, setBrush])

  // Recipe có lớp cần mặt nạ AI mà chưa có (Undo, Redo hay khôi phục Lịch sử đưa về bản có lớp AI): tự tải, nếu không render báo LAYER_MASK_MISSING.
  // Recipe chỉ có vùng tự vẽ thì không cần mặt nạ AI.
  const aiNeeded = needsAiMasks(state.recipe) || effectsNeedPerson(state.recipe)
  const loadMasks = masks.load
  useEffect(() => {
    if (aiNeeded && masks.status === 'idle') loadMasks()
  }, [aiNeeded, masks.status, loadMasks])

  // Lớp object thêm giữa phiên (áp lệnh "tạo mask …") phải được tải vào động cơ,
  // nếu không lần render sau báo LAYER_MASK_MISSING và ảnh không vẽ được.
  const objectKey = objectMaskSemantics(state.recipe).join('|')
  const loadObjects = masks.loadObjects
  useEffect(() => {
    if (objectKey !== '') loadObjects?.(objectKey.split('|'))
  }, [objectKey, loadObjects])

  // lớp phủ của đích đang chọn: lớp có chỉnh sửa mặt nạ thì lấy mặt nạ cuối do WASM dựng (đúng thứ engine dùng), không thì mặt phẳng AI thô; `invert` tính ở đây
  const overlay = useMemo(() => {
    if (!target || !showRegion || showBefore) return null
    const layer = findRegionLayer(state.recipe, target)
    const inv = getInvert(state.recipe, target)
    const flip = (p: Float32Array) => (inv ? p.map((v) => 1 - v) : p)
    // lớp object cũng có mặt nạ cuối do WASM dựng (nền SAM 3 + nét cọ); lớp vùng AI thường chỉ khi có chỉnh sửa.
    // Đang kéo (gesture): dựng ở lưới thô như khung tạm, dùng chung đệm với render.
    const maskType = layer && typeof layer.mask === 'object' && layer.mask !== null ? (layer.mask as { type?: unknown }).type : undefined
    if (layer && (hasMaskEdits(layer) || (isArea(target) && maskType === 'object'))) {
      const fast = state.gesture !== null
      try {
        const grid = engine.maskGrid(fast)
        return { plane: flip(engine.layerMask(JSON.stringify(state.recipe), String(layer.id), fast)), width: grid[0], height: grid[1] }
      } catch {
        return null
      }
    }
    if (isArea(target) || !masks.data) return null
    return { plane: flip(regionPlane(masks.data, target)), width: masks.data.width, height: masks.data.height }
  }, [state.recipe, state.gesture, target, showRegion, showBefore, masks.data, masks.epoch, engine])

  const restore = async (revision: number) => {
    setBusy(true)
    try {
      const r = await restoreRevision(image.id, revision, state.baseRevision)
      userDispatch({ type: 'restored', revision: r.revision, recipe: r.recipe })
    } catch (e) {
      notify(apiErrorMessage(tk, e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const lastAuto = useMemo(() => history?.find((h) => h.label === 'auto') ?? null, [history])
  const canReset = lastAuto !== null && lastAuto.revision !== state.baseRevision

  // `imageSizes()` trả mảng rỗng khi một lần render đang chạy (ảnh đang được động cơ mượn qua `await`): giữ kích thước hợp lệ gần nhất, nếu không khung phóng thu
  // mất kích thước đúng lúc kéo và ảnh nhảy về cỡ bitmap (lỗi chủ dự án báo 2026-11-17).
  const sizesRef = useRef<number[]>([])
  const nowSizes = engine.imageSizes()
  if (nowSizes.length >= 4 && nowSizes[0] > 0 && nowSizes[1] > 0) sizesRef.current = nowSizes
  const sizes = sizesRef.current
  // sân khấu: thẻ Crop dùng kích thước sau xoay 90° (GĐ1d22c); các thẻ khác giữ nguyên hướng
  const geometryApplied = state.gesture === null && !isIdentity(geo)
  const stageRotation = tab === 'crop' || geometryApplied ? geo.rotate90 : 0
  const [stageW, stageH] = rotatedDims(stageRotation % 4, sizes[0] ?? 0, sizes[1] ?? 0)
  const alt = t('editor.canvasLabel', { name: image.filename })
  const saveKey = `editor.save.${state.save}` as const
  // tên phạm vi đang sửa, hiện trên ảnh ("Đang sửa: Da"; spec GĐ1d11b mục 3.3)
  const areaIdx = target !== null && isArea(target) ? areas.findIndex((a) => areaScope(a.id) === target) : -1
  const scopeName = target === null ? t('editor.scope.whole') : areaIdx >= 0 ? areas[areaIdx].name || t('editor.area.default', { n: areaIdx + 1 }) : t(`editor.scope.${target}` as Key)

  // năm thẻ của bảng bên phải (spec GĐ1d11b mục 3.2): nội dung nằm sẵn trong từng thẻ, thẻ không chọn ẩn bằng `hidden`
  const panels: Record<TabId, ReactNode> = {
    ask: (
      <>
        {/* dòng chủ đề (vòng 2, mục 2): tên, liên kết đổi chủ đề, lưu thành chủ đề của tôi */}
        <div className="theme-line">
          <span className="theme-line-name">
            <span className="field-label">{t('result.theme')}</span> <strong>{themeLabel}</strong>
          </span>
          <Link to={`/images/${encodeURIComponent(image.id)}/theme`} className="button">
            <Palette aria-hidden="true" size={16} />
            {t('result.change')}
          </Link>
          <BatchBackLink image={image} />
          <button type="button" className="button" title={t('editor.saveThemeHint')} onClick={() => setSaveThemeOpen(true)}>
            <Bookmark aria-hidden="true" size={16} />
            {t('editor.saveTheme')}
          </button>
        </div>
        <AiPanel
          imageId={image.id}
          recipe={state.recipe}
          ctx={cmdCtx}
          ai={masks.status}
          noPerson={regionsLocked && masks.status !== 'failed'}
          canAddLayer={canCreateLayer(state.recipe)}
          hasLayer={(sc) => sc !== 'whole' && findRegionLayer(state.recipe, sc) !== null}
          onNeedMasks={masks.load}
          onApply={onCommand}
          onApplyRecipe={(r) => {
            if (!sameRecipe(r, state.recipe)) userDispatch({ type: 'edit', recipe: r })
          }}
          quick={quick}
        />
        <p className="hint">{t('editor.zoom.hint')}</p>
        <p className="hint">
          {t('result.note')} {state.save === 'saved' && history?.[0] ? t('editor.lastSaved', { date: date(history[0].created_at) }) : ''}
        </p>
        {/* ô lệnh từ khóa (dự phòng của AI, chạy không cần mạng): cuối thẻ Ask AI, thu gọn, mặc định đóng (GĐ1d16 mục 3.3) */}
        <details className="quick-command">
          <summary>{t('editor.quickCommand')}</summary>
          <CommandBox
            ctx={cmdCtx}
            ai={masks.status}
            noPerson={regionsLocked && masks.status !== 'failed'}
            canAddLayer={canCreateLayer(state.recipe)}
            hasLayer={(sc) => sc !== 'whole' && findRegionLayer(state.recipe, sc) !== null}
            onNeedMasks={masks.load}
            onApply={onCommand}
          />
        </details>
      </>
    ),
    adjust: (
      <>
        <RetouchPanel
          ops={healOps(state.recipe)}
          active={healing}
          onActive={setHealing}
          brush={brush}
          onBrush={setBrush}
          busy={healBusy}
          onToggle={(id) => userDispatch({ type: 'edit', recipe: toggleHealOp(state.recipe, id) })}
          onMethod={(id, m) => userDispatch({ type: 'edit', recipe: setHealMethod(state.recipe, id, m) })}
          onRemove={(id) => userDispatch({ type: 'edit', recipe: removeHealOp(state.recipe, id) })}
        />
        {target ? (
          <p className="field-hint">{t('editor.adjust.regionHint')}</p>
        ) : (
          <ControlsPanel
            recipe={state.recipe}
            estimate={estimate}
            wbNotice={wbNotice}
            onDrag={onDrag}
            onCommit={() => dispatch({ type: 'commit' })}
            onSet={onSet}
            onReset={onReset}
            onWbMode={onWbMode}
            onEditMany={onEditMany}
            onCurve={onCurve}
          />
        )}
      </>
    ),
    crop: (
      <CropPanel recipe={state.recipe} width={origW} height={origH} aspect={aspect} onAspect={setAspect} onGeo={onGeo} onCommit={() => dispatch({ type: 'commit' })} />
    ),
    regions: (
      <>
        <ScopeBar scope={effScope} recipe={state.recipe} regionsLocked={regionsLocked} onChange={onScope} onAddArea={onAddArea} canAddArea={canCreateLayer(state.recipe)} />
        {noPerson ? (
          <p className="field-hint" role="status">
            {t('editor.region.noPerson')}
          </p>
        ) : null}
        {masks.status === 'failed' && !aiNeeded ? (
          <p className="field-hint" role="status">
            {t('editor.region.failed')}
          </p>
        ) : null}
        {target ? (
          <>
            <button type="button" className="button region-show" aria-pressed={showRegion} onClick={() => setShowRegion((s) => !s)}>
              {t('editor.region.show')}
            </button>
            <RegionPanel
              recipe={state.recipe}
              target={target}
              finding={finding}
              onDrag={onRegionDrag}
              onCommit={() => dispatch({ type: 'commit' })}
              onSet={onRegionSet}
              onReset={onRegionReset}
              onToggle={onRegionToggle}
              onRemove={onRegionRemove}
              areaName={isArea(target) ? (areas.find((a) => areaScope(a.id) === target)?.name ?? '') : undefined}
              onRename={isArea(target) ? onRename : undefined}
            />
            {finding ? null : (
              <MaskTools
                recipe={state.recipe}
                target={target}
                settings={brush}
                onSettings={setBrush}
                painting={paintActive}
                onPaint={setPainting}
                onMaskDrag={onMaskDrag}
                onMaskCommit={() => dispatch({ type: 'commit' })}
                onMaskSet={onMaskSet}
                onMaskReset={onMaskReset}
                onInvert={onInvert}
                onClear={onClear}
              />
            )}
          </>
        ) : (
          <p className="field-hint">{t('editor.regions.hint')}</p>
        )}
      </>
    ),
    effects: <EffectsPanel recipe={state.recipe} personLocked={regionsLocked} selected={fxSel} onSelect={setFxSel} onEdit={onEffects} onCommit={() => dispatch({ type: 'commit' })} />,
    history: <HistoryPanel items={history} currentRevision={state.baseRevision} busy={busy} onRestore={(r) => void restore(r)} />,
  }

  return (
    <div className="editor">
      <div className="editor-toolbar" role="toolbar" aria-label={t('editor.toolbar')}>
        <span className="editor-name" title={image.filename}>
          {image.filename}
        </span>
        <button type="button" className="button" aria-label={t('editor.undo')} title={t('editor.undo')} onClick={() => userDispatch({ type: 'undo' })} disabled={!canUndo(state)} aria-keyshortcuts="Control+Z">
          <Undo2 aria-hidden="true" size={16} />
          <span className="btn-label">{t('editor.undo')}</span>
        </button>
        <button type="button" className="button" aria-label={t('editor.redo')} title={t('editor.redo')} onClick={() => userDispatch({ type: 'redo' })} disabled={!canRedo(state)} aria-keyshortcuts="Control+Shift+Z">
          <Redo2 aria-hidden="true" size={16} />
          <span className="btn-label">{t('editor.redo')}</span>
        </button>
        <button type="button" className="button" aria-pressed={showBefore} aria-label={t('editor.before')} title={t('editor.before')} onClick={() => setBefore((b) => !b)} aria-keyshortcuts="\">
          <Eye aria-hidden="true" size={16} />
          <span className="btn-label">{t('editor.before')}</span>
        </button>
        <button type="button" className="button" aria-label={t('editor.reset')} title={t('editor.reset')} onClick={() => lastAuto && void restore(lastAuto.revision)} disabled={!canReset || busy}>
          <RotateCcw aria-hidden="true" size={16} />
          <span className="btn-label">{t('editor.reset')}</span>
        </button>
        <span className={`save-status save-${state.save}`} role="status" aria-live="polite">
          {state.save === 'saving' ? <Loader2 aria-hidden="true" size={14} className="spin" /> : state.save === 'offline' ? <WifiOff aria-hidden="true" size={14} /> : null}
          {t(saveKey)} · {t('editor.revision', { n: state.baseRevision })}
        </span>
        <span className="toolbar-spacer" />
        <Link to={`/export?image=${encodeURIComponent(image.id)}`} className="button button-primary" aria-label={t('result.export')} title={t('result.export')}>
          <Download aria-hidden="true" size={16} />
          <span className="btn-label">{t('result.export')}</span>
        </Link>
      </div>

      {masks.status === 'failed' && aiNeeded && !masks.objectsPending ? (
        <div className="banner banner-warn" role="status">
          <AlertCircle aria-hidden="true" size={16} />
          {t('editor.masksFailed')}
        </div>
      ) : null}
      {stalled ? (
        <div className="banner banner-warn" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {t('editor.stalled')}
        </div>
      ) : null}
      {renderError && !masks.objectsPending ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {t('editor.renderError')}
        </div>
      ) : null}
      {state.clamped.length > 0 ? (
        <div className="banner banner-warn" role="status">
          <span>{t('editor.clamped', { fields: state.clamped.join(', ') })}</span>
          <button type="button" className="button" onClick={() => dispatch({ type: 'dismissClamped' })}>
            {t('common.close')}
          </button>
        </div>
      ) : null}
      {state.save === 'error' ? (
        <div className="banner banner-error" role="alert">
          <AlertCircle aria-hidden="true" size={16} />
          {t('editor.save.errorHint')}
        </div>
      ) : null}

      <div className="editor-body">
        <ZoomStage
          imgW={stageW}
          imgH={stageH}
          drawing={paintActive || healing || tab === 'crop'}
          resetKey={tab === 'crop'}
          extra={{ 'data-drawn': drawn ?? 'none', 'data-sizes': sizes.join('x') }}
          overlay={
            <>
              {drawn === null ? (
                <p className="result-status">
                  <Loader2 aria-hidden="true" size={18} className="spin" />
                  {t('editor.rendering')}
                </p>
              ) : null}
              {showBefore ? <p className="before-badge">{t('editor.beforeBadge')}</p> : null}
              <p className="editing-chip">{t('editor.editing', { scope: scopeName })}</p>
              {/* ô Ask AI nổi: mọi thẻ; ẩn khi đang vẽ cọ hoặc đang xem ảnh Trước (vòng 2 mục 1) */}
              {tab === 'ask' || tab === 'crop' || paintActive || healing || showBefore ? null : <AskBar onSend={askFromBar} />}
              {tab === 'crop' ? null : <CropChip g={geo} width={origW} height={origH} />}
            </>
          }
        >
          <RotatedLayer active={geometryApplied} rotate90={geo.rotate90} angle={geo.angle} w={sizes[0] ?? 0} h={sizes[1] ?? 0} geometry={geometryApplied ? geo : undefined}>
            <canvas ref={canvas} className="editor-canvas" role="img" aria-label={alt} />
          {beforeEver ? <img className={`editor-before${showBefore ? '' : ' is-hidden'}`} src={previewUrl(image.id, { base: true })} alt={showBefore ? t('result.beforeAlt', { name: image.filename }) : ''} aria-hidden={showBefore ? undefined : true} decoding="async" /> : null}
          </RotatedLayer>
          {target && overlay && tab !== 'crop' ? <RegionOverlay plane={overlay.plane} width={overlay.width} height={overlay.height} tint={isArea(target) ? 'area' : target} dim={state.gesture !== null} /> : null}
          {paintActive ? <BrushLayer settings={brush} imgW={sizes[0] ?? 0} imgH={sizes[1] ?? 0} strokePreview={false} onStroke={onStroke} onCommit={() => dispatch({ type: 'commit' })} /> : null}
          {healing && !paintActive ? <BrushLayer settings={healBrush} imgW={sizes[0] ?? 0} imgH={sizes[1] ?? 0} onStroke={onHealStroke} onCommit={onHealCommit} /> : null}
          {healJobs.length + healAwait.length > 0 ? <HealOverlay strokes={[...healJobs.map((j) => j.stroke), ...healAwait]} imgW={sizes[0] ?? 0} imgH={sizes[1] ?? 0} /> : null}
          {target || paintActive || healing || tab === 'crop' ? null : <EffectPositionHandle recipe={state.recipe} selected={fxSel} onEdit={onEffects} onCommit={() => dispatch({ type: 'commit' })} />}
          {tab === 'crop' ? <CropOverlay g={geo} width={origW} height={origH} mode="edit" view="frame" aspect={aspect} onCrop={onGeo} onCommit={() => dispatch({ type: 'commit' })} /> : null}
        </ZoomStage>

        <aside className="editor-panel" aria-label={t('editor.panel')}>
          <InspectorTabs value={tab} onChange={setTab} panels={panels} />
        </aside>
      </div>

      <SaveThemeDialog open={saveThemeOpen} recipe={state.recipe} onClose={() => setSaveThemeOpen(false)} />
      <ConflictDialog open={state.save === 'conflict' && state.conflict !== null} latestRevision={state.conflict?.revision ?? 0} onKeepMine={() => dispatch({ type: 'keepMine' })} onUseLatest={() => dispatch({ type: 'useLatest' })} />
    </div>
  )
}
