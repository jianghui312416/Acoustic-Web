import { reactive } from 'vue'
import { normalizeCoordFormat } from '@/utils/coordinateFormat.js'

/** 声场计算模型下拉选项（与声场计算参数使用同一组模型标识）。 */
export const SIMULATION_MODELS = Object.freeze([
  Object.freeze({ id: 'bellhop', label: '射线模型（Bellhop）' }),
  Object.freeze({ id: 'ram', label: 'PE 模型（RAM）' }),
  Object.freeze({ id: 'kraken', label: '简正波模型（Kraken）' }),
])

/** 噪声模型：当前只有 Wenz 噪声谱模型。 */
export const NOISE_MODELS = Object.freeze([
  Object.freeze({ id: 'wenz', label: 'Wenz 噪声谱模型' }),
])

/** 目标模型：当前只有 JOMOPANS_ECHO。 */
export const TARGET_MODELS = Object.freeze([
  Object.freeze({ id: 'jomopans_echo', label: 'JOMOPANS_ECHO' }),
])

/** 3D 模型：暂时留空，后续再补可选项。 */
export const MODEL_3D_OPTIONS = Object.freeze([])

/**
 * 「仿真配置」控制状态（左侧侧边栏独立一级菜单）。
 * AcousticFieldView 会把这些字段与 calcParams 双向同步。
 *
 * 字段语义：
 *  - model            声场计算模型（bellhop / ram / kraken）
 *  - noiseModel       噪声模型（当前仅 wenz）
 *  - targetModel      目标模型（当前仅 jomopans_echo）
 *  - model3d          3D 模型（暂时为空）
 *  - time             仿真时间（UTC，ISO 字符串）
 *  - coordX / coordY  声源经度 / 纬度
 *  - srcDepth         声源深度（米）
 *  - frequency        运行频率（Hz）
 *  - grazingAngleMin  俯角（度）
 *  - grazingAngleMax  仰角（度）
 *  - range            传播距离（海里）
 *  - sector           方位数
 *  - lineCount        声线条数
 *  - coherent         相干性
 *  - waterChanged     水体声速剖面是否随距离变化
 */
export const simulationControls = reactive({
  /** 侧边栏「仿真配置」是否展开；运行面板参数按钮也通过它打开。 */
  sidebarOpen: false,
  /** 经纬度显示格式：DD / DM / DMS。 */
  coordFormat: 'DD',
  model: 'bellhop',
  noiseModel: 'wenz',
  targetModel: 'jomopans_echo',
  model3d: '',
  time: '2025-01-02T12:00:00',
  coordX: 116,
  coordY: 16,
  srcDepth: 150,
  frequency: 100,
  grazingAngleMin: -25,
  grazingAngleMax: 25,
  range: 10,
  sector: 4,
  lineCount: 10,
  coherent: false,
  waterChanged: false,
})

/** 归一化仿真配置数值，避免非法输入进入计算参数。 */
export function clampSimulationControls(controls = simulationControls) {
  const clamp = (value, min, max, fallback) => {
    const number = Number(value)
    return Math.min(max, Math.max(min, Number.isFinite(number) ? number : fallback))
  }
  const model = SIMULATION_MODELS.some((item) => item.id === controls.model) ? controls.model : 'bellhop'
  controls.model = model
  controls.noiseModel = NOISE_MODELS.some(item => item.id === controls.noiseModel)
    ? controls.noiseModel : NOISE_MODELS[0].id
  controls.targetModel = TARGET_MODELS.some(item => item.id === controls.targetModel)
    ? controls.targetModel : TARGET_MODELS[0].id
  controls.model3d = MODEL_3D_OPTIONS.some(item => item.id === controls.model3d)
    ? controls.model3d : ''
  controls.coordFormat = normalizeCoordFormat(controls.coordFormat)
  controls.coordX = clamp(controls.coordX, -180, 180, 0)
  controls.coordY = clamp(controls.coordY, -90, 90, 0)
  controls.srcDepth = clamp(controls.srcDepth, 0, 20000, 0)
  controls.frequency = clamp(controls.frequency, 1, 1000000, 100)
  controls.grazingAngleMin = clamp(controls.grazingAngleMin, -90, 90, -45)
  controls.grazingAngleMax = clamp(controls.grazingAngleMax, -90, 90, 45)
  controls.range = clamp(controls.range, 0.1, 20000, 39.6)
  controls.sector = Math.round(clamp(controls.sector, 1, 360, 4))
  controls.lineCount = Math.round(clamp(controls.lineCount, 0, 100000, 10))
  controls.coherent = Boolean(controls.coherent)
  controls.waterChanged = Boolean(controls.waterChanged)
  return controls
}
