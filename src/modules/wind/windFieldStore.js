import { computed, reactive } from 'vue'
import { getEra5Wind } from '@/api/era5WindApi.js'
import { getHycomCurrent } from '@/api/hycomCurrentApi.js'

/** 流场色标：风场与海流共用，与深色数字地球背景对比度足够。 */
export const WIND_COLOR_SCALES = Object.freeze({
  ocean: Object.freeze({
    id: 'ocean',
    label: '海风',
    colors: Object.freeze(['#0a4f7a', '#1f9e8f', '#d8c84a', '#f08a3c', '#e04456']),
  }),
  thermal: Object.freeze({
    id: 'thermal',
    label: '暖流',
    colors: Object.freeze(['#2b83ba', '#7bcf9b', '#ffffbf', '#fdae61', '#d7191c']),
  }),
  aurora: Object.freeze({
    id: 'aurora',
    label: '极光',
    colors: Object.freeze(['#8a7bff', '#49b8ff', '#65f0c0', '#e8ff8a', '#ff8a5c']),
  }),
  current: Object.freeze({
    id: 'current',
    label: '海流',
    // 低流速也保持可见：青→绿→黄→橙→红，避免深蓝低端融进深色海面。
    colors: Object.freeze(['#22d3ee', '#34d399', '#fde047', '#fb923c', '#f43f5e']),
  }),
})

export const WIND_TRAIL_PRESETS = Object.freeze({
  short: Object.freeze({ id: 'short', label: '短', lineLength: Object.freeze({ min: 8, max: 16 }) }),
  medium: Object.freeze({ id: 'medium', label: '中', lineLength: Object.freeze({ min: 12, max: 28 }) }),
  long: Object.freeze({ id: 'long', label: '长', lineLength: Object.freeze({ min: 20, max: 45 }) }),
})

export const WIND_PARTICLE_MODES = Object.freeze({
  color: Object.freeze({ id: 'color', label: '彩色（按数值）' }),
  mono: Object.freeze({ id: 'mono', label: '单色' }),
})

/**
 * 全球视图支持的本地流场类型。两种类型都输出同格式的 u/v 网格，
 * 因此共用 WindLayer / WindSpeedLayer，只是单位、色标范围和默认参数不同。
 */
export const FLOW_FIELD_KINDS = Object.freeze({
  wind: Object.freeze({
    id: 'wind',
    label: '本地风场 (ERA5)',
    noun: '风场',
    title: '风场 · ERA5',
    legendLabel: '风速',
    unit: 'm/s',
    timeLabel: 'ERA5 时次',
    footer: 'ERA5 0.25° · 10 m 风 · 本机 NetCDF',
    sourceLabel: 'ERA5',
    defaultPaletteId: 'ocean',
    defaultSpeedFactor: 0.8,
    particleHeight: 120,
    lineWidth: { min: 0.8, max: 1.5 },
    displayMin: 10,
    displayStep: 5,
    loadingText: '正在读取本机 ERA5 风场…',
    emptyText: '尚未加载 ERA5 风场数据',
    errorText: 'ERA5 风场加载失败',
  }),
  current: Object.freeze({
    id: 'current',
    label: '本地海流 (HYCOM 表层)',
    noun: '海流',
    title: '海流 · HYCOM 表层',
    legendLabel: '流速',
    unit: 'm/s',
    timeLabel: 'HYCOM 时次',
    footer: 'HYCOM 0.08° · 表层 0 m · 本机 NetCDF',
    sourceLabel: 'HYCOM 表层',
    defaultPaletteId: 'current',
    defaultSpeedFactor: 6,
    particleHeight: 80,
    lineWidth: { min: 0.9, max: 1.6 },
    displayMin: 1,
    displayStep: 0.5,
    loadingText: '正在读取本机 HYCOM 表层海流…',
    emptyText: '尚未加载 HYCOM 海流数据',
    errorText: 'HYCOM 海流加载失败',
  }),
})

export const windFieldState = reactive({
  enabled: false,
  panelOpen: false,
  loading: false,
  error: '',
  data: null,
  /** 当前流场类型：wind（ERA5 风）/ current（HYCOM 表层海流）。 */
  fieldKind: 'wind',
  /** 当前选中时次（ISO UTC）；空表示读取最新文件。 */
  time: '',
  availableTimes: [],
  /** 当前相机可见范围；null 表示全球。 */
  viewport: null,
  resolutionDeg: 2,
  // 约 120² = 14400 个粒子，落在建议的 8000~15000 区间。
  particlesTextureSize: 120,
  speedFactor: 0.8,
  trailId: 'medium',
  paletteId: 'ocean',
  /** 粒子图层独立透明度。 */
  particleOpacity: 0.9,
  /** 彩色 / 单色粒子。 */
  particleColorMode: 'color',
  particleMonoColor: '#e8f7ff',
  /** 尾部最低透明度（0~0.15）。 */
  particleTailAlpha: 0.05,
  /** 风速/流速标量图层（独立于粒子），默认关闭避免遮挡底图。 */
  speedLayerEnabled: false,
  speedLayerOpacity: 0.32,
})

export const activeFlowKind = computed(
  () => FLOW_FIELD_KINDS[windFieldState.fieldKind] || FLOW_FIELD_KINDS.wind
)

export const activeWindPalette = computed(
  () => WIND_COLOR_SCALES[windFieldState.paletteId] || WIND_COLOR_SCALES.ocean
)

export const activeWindTrail = computed(
  () => WIND_TRAIL_PRESETS[windFieldState.trailId] || WIND_TRAIL_PRESETS.medium
)

/** 色标 / 粒子显示范围上限（m/s）：风场按 5 取整，海流按 0.5 取整。 */
export const windDisplayMax = computed(() => {
  const kind = activeFlowKind.value
  const max = Number(windFieldState.data?.speedRange?.[1])
  if (!Number.isFinite(max) || max <= 0) {
    return kind.displayMin
  }
  return Math.max(kind.displayMin, Math.ceil(max / kind.displayStep) * kind.displayStep)
})

/** 传给 WindLayer 的引擎参数。 */
export const windFieldOptions = computed(() => {
  const kind = activeFlowKind.value
  return {
    particlesTextureSize: windFieldState.particlesTextureSize,
    // 海面渲染高度：风场 120 m，海流取更贴近海面的 80 m。
    particleHeight: kind.particleHeight,
    speedFactor: windFieldState.speedFactor,
    dropRate: 0.003,
    dropRateBump: 0.01,
    lineWidth: kind.lineWidth,
    lineLength: activeWindTrail.value.lineLength,
    colors: activeWindPalette.value.colors,
    domain: { min: 0, max: windDisplayMax.value },
    displayRange: { min: 0, max: windDisplayMax.value },
    // 图层合成：粒子默认接近不透明，但线宽/渐隐已大幅降低覆盖感。
    opacity: windFieldState.particleOpacity,
    colorMode: windFieldState.particleColorMode,
    monoColor: windFieldState.particleMonoColor,
    tailAlpha: windFieldState.particleTailAlpha,
    speedThreshold: 0,
    dynamic: true,
    useViewerBounds: false,
  }
})

/** 风速/流速标量图层参数（与粒子图层相互独立）。 */
export const windSpeedLayerOptions = computed(() => ({
  colors: activeWindPalette.value.colors,
  opacity: windFieldState.speedLayerOpacity,
  displayRange: { min: 0, max: windDisplayMax.value },
  show: windFieldState.speedLayerEnabled,
}))

export const windFieldStatus = computed(() => {
  const kind = activeFlowKind.value
  if (windFieldState.loading) return kind.loadingText
  if (windFieldState.error) return windFieldState.error
  if (!windFieldState.data) return kind.emptyText
  return `${kind.sourceLabel} ${formatUtcTime(windFieldState.data.validTime)} · ${windFieldState.data.resolutionDeg}°`
})

export function formatUtcTime(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '--'
  const pad = (number) => String(number).padStart(2, '0')
  return `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:00Z`
}

let requestGeneration = 0
let activeController = null

function fetchFlowGrid(params) {
  return windFieldState.fieldKind === 'current'
    ? getHycomCurrent(params)
    : getEra5Wind(params)
}

/** 读取当前类型的本机流场（风 / 表层海流）；time 为空时取最新文件。 */
export async function loadWindField() {
  const kind = activeFlowKind.value
  const generation = ++requestGeneration
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  windFieldState.loading = true
  windFieldState.error = ''
  try {
    const data = await fetchFlowGrid({
      time: windFieldState.time,
      bbox: windFieldState.viewport,
      resolutionDeg: windFieldState.resolutionDeg,
      signal: controller.signal,
    })
    if (generation !== requestGeneration) return null
    windFieldState.data = data
    windFieldState.time = data.validTime || windFieldState.time
    if (Number.isFinite(Number(data.resolutionDeg))) {
      windFieldState.resolutionDeg = Number(data.resolutionDeg)
    }
    if (Array.isArray(data.availableTimes) && data.availableTimes.length) {
      windFieldState.availableTimes = data.availableTimes.slice()
    }
    return data
  } catch (error) {
    if (error?.name === 'AbortError') return null
    if (generation === requestGeneration) {
      windFieldState.error = error?.message || kind.errorText
    }
    return null
  } finally {
    if (generation === requestGeneration) {
      windFieldState.loading = false
      activeController = null
    }
  }
}

export function openWindFieldPanel() {
  windFieldState.panelOpen = true
  // 视野范围由 GlobalWindField 计算后再请求，避免先拉一次整球。
}

export function closeWindFieldPanel() {
  windFieldState.panelOpen = false
}

export function toggleWindFieldPanel() {
  if (windFieldState.panelOpen) closeWindFieldPanel()
  else openWindFieldPanel()
}

/** 切换流场类型：清空旧数据/时次，应用该类型的默认色标与速度系数。 */
export async function setWindFieldKind(kind) {
  const next = FLOW_FIELD_KINDS[kind]
  if (!next || windFieldState.fieldKind === next.id) return
  windFieldState.fieldKind = next.id
  windFieldState.time = ''
  windFieldState.availableTimes = []
  windFieldState.data = null
  windFieldState.error = ''
  windFieldState.paletteId = next.defaultPaletteId
  windFieldState.speedFactor = next.defaultSpeedFactor
  if (windFieldState.enabled || windFieldState.panelOpen) await loadWindField()
}

export async function setWindFieldEnabled(value) {
  windFieldState.enabled = Boolean(value)
  // 视野范围由 GlobalWindField 统一计算；这里只在已有视野时兜底加载。
  if (windFieldState.enabled && !windFieldState.data && !windFieldState.loading && windFieldState.viewport) {
    await loadWindField()
  }
}

/** 切换时次（来自当前类型的本机 NetCDF 文件列表）。 */
export async function setWindTime(time) {
  const next = String(time || '')
  if (!next || (next === windFieldState.time && windFieldState.data)) return
  windFieldState.time = next
  if (windFieldState.enabled || windFieldState.panelOpen) await loadWindField()
}

/**
 * 相机可见范围变化后调用：只请求当前视野附近，并按视野大小自动选择
 * 0.25°/0.5°/1°/2° 网格，避免每次都整球高分辨率加载。
 */
export async function setWindViewport(viewport) {
  if (!viewport) return
  const next = {
    west: Number(viewport.west),
    south: Number(viewport.south),
    east: Number(viewport.east),
    north: Number(viewport.north),
    resolutionDeg: Number(viewport.resolutionDeg),
  }
  if (![next.west, next.south, next.east, next.north, next.resolutionDeg].every(Number.isFinite)) {
    return
  }
  const previous = windFieldState.viewport
  const changed = !previous
    || Math.abs(previous.west - next.west) > 0.6
    || Math.abs(previous.south - next.south) > 0.6
    || Math.abs(previous.east - next.east) > 0.6
    || Math.abs(previous.north - next.north) > 0.6
    || Math.abs(previous.resolutionDeg - next.resolutionDeg) > 1e-6
  if (!changed) return
  windFieldState.viewport = next
  windFieldState.resolutionDeg = next.resolutionDeg
  if (windFieldState.enabled || windFieldState.panelOpen) await loadWindField()
}

export function resetWindField() {
  activeController?.abort()
  requestGeneration += 1
  windFieldState.enabled = false
  windFieldState.speedLayerEnabled = false
  windFieldState.fieldKind = 'wind'
  windFieldState.loading = false
  windFieldState.error = ''
  windFieldState.data = null
  windFieldState.viewport = null
  windFieldState.availableTimes = []
}
