import { reactive } from 'vue'

/**
 * 「仿真配置 → 动态分析」控制状态（侧边栏独立折叠菜单）。
 *
 * 一次动态分析只沿一个维度变化：时间、频率或声源深度（三选一）。
 * 其余参数（计算模型、经纬度、俯仰角、距离、扇面数）沿用「仿真配置」。
 *
 * 字段语义：
 *  - axis           动态维度：'time' | 'frequency' | 'sourceDepth'
 *  - timeStart/End  时间区间（本地时间 'YYYY-MM-DDTHH:mm'）
 *  - timeStepHours  时间间隔（小时）
 *  - freqStart/End  频率区间（Hz），按 1/3 倍频程中心频点取样
 *  - depthStart/End/Step  声源深度区间与间隔（米）
 *  - active / labels / values / resultAxis / sliderIndex  最近一次结果与滑杆状态
 */
export const DYNAMIC_AXES = Object.freeze([
  Object.freeze({ id: 'time', label: '时间' }),
  Object.freeze({ id: 'frequency', label: '频率' }),
  Object.freeze({ id: 'sourceDepth', label: '声源深度' }),
])

/** 1/3 倍频程中心频率（Hz，常用标称序列）。 */
const THIRD_OCTAVE_CENTERS = Object.freeze([
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500,
  630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
  10000, 12500, 16000, 20000,
])

export const dynamicAnalysisControls = reactive({
  axis: 'time',
  timeStart: '2025-01-02T12:00',
  timeEnd: '2025-01-03T00:00',
  timeStepHours: 3,
  freqStart: 100,
  freqEnd: 1000,
  depthStart: 150,
  depthEnd: 550,
  depthStep: 50,
  running: false,
  active: false,
  resultAxis: '',
  labels: [],
  values: [],
  sliderIndex: 0,
})

export function dynamicAxisLabel(axis) {
  return DYNAMIC_AXES.find((item) => item.id === axis)?.label ?? axis
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

/** 本地时间 → 'YYYY-MM-DDTHH:mm'（datetime-local 输入值）。 */
export function toLocalInput(date) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** 本地时间 → 门户接口使用的 'YYYY-MM-DD HH:mm:ss'。 */
export function toPortalTime(date) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/** 本地时间 → 滑杆/提示使用的 'YYYY-MM-DD HH:mm'。 */
export function toDisplayTime(date) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** 取区间内所有 1/3 倍频程中心频点（含端点）。 */
export function thirdOctaveBands(min, max) {
  const a = Number(min)
  const b = Number(max)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return []
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  return THIRD_OCTAVE_CENTERS.filter((freq) => freq >= lo - 1e-9 && freq <= hi + 1e-9)
}

const MAX_DYNAMIC_FRAMES = 60

/**
 * 按当前动态分析配置生成要计算的点位。
 * @returns {{ axis: string, values: Array<string|number>, labels: string[] }}
 */
export function buildDynamicValues(controls = dynamicAnalysisControls) {
  const axis = controls.axis === 'frequency' || controls.axis === 'sourceDepth'
    ? controls.axis
    : 'time'

  if (axis === 'time') {
    const start = new Date(controls.timeStart)
    let end = new Date(controls.timeEnd)
    const stepHours = Number(controls.timeStepHours)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return { axis, values: [], labels: [] }
    }
    if (end.getTime() < start.getTime()) [start, end] = [end, start]
    const stepMs = Math.max(1, Number.isFinite(stepHours) ? stepHours : 3) * 3600 * 1000
    const values = []
    const labels = []
    for (let time = start.getTime(); time <= end.getTime() + 1 && values.length < MAX_DYNAMIC_FRAMES; time += stepMs) {
      const date = new Date(time)
      values.push(toPortalTime(date))
      labels.push(toDisplayTime(date))
    }
    return { axis, values, labels }
  }

  if (axis === 'frequency') {
    const bands = thirdOctaveBands(controls.freqStart, controls.freqEnd)
    return {
      axis,
      values: bands,
      labels: bands.map((freq) => `${freq} Hz`),
    }
  }

  const start = Number(controls.depthStart)
  const end = Number(controls.depthEnd)
  const step = Number(controls.depthStep)
  if (![start, end, step].every(Number.isFinite) || step <= 0) {
    return { axis, values: [], labels: [] }
  }
  const lo = Math.min(start, end)
  const hi = Math.max(start, end)
  const values = []
  const labels = []
  for (let depth = lo; depth <= hi + 1e-9 && values.length < MAX_DYNAMIC_FRAMES; depth += step) {
    const rounded = Math.round(depth * 100) / 100
    values.push(rounded)
    labels.push(`${rounded} m`)
  }
  return { axis, values, labels }
}

/** 清除最近一次动态分析结果（切换维度或普通仿真时调用）。 */
export function resetDynamicAnalysisResult() {
  dynamicAnalysisControls.active = false
  dynamicAnalysisControls.running = false
  dynamicAnalysisControls.resultAxis = ''
  dynamicAnalysisControls.labels = []
  dynamicAnalysisControls.values = []
  dynamicAnalysisControls.sliderIndex = 0
}
