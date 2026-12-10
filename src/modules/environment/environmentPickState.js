import { reactive } from 'vue'

/**
 * 环境查询在地形场景中的交互拾取状态。
 *
 * 全球视图的航线拾取直接使用 Cesium 实体；地形场景由 TerrainPreviewMode
 * 负责把屏幕落点投影到地形，再通过该共享状态回传给 TerrainEnvironmentLayers，
 * 用于同步查询参数并绘制“类量测”的落点/连线反馈。
 */
export const environmentPickState = reactive({
  active: false,
  /** 'point' | 'route' */
  mode: 'point',
  featureId: '',
  points: [],
  revision: 0,
})

/** 双击完成航线时，移除双击手势本身产生的最近落点所用的时间窗口。 */
const DOUBLE_CLICK_DUPLICATE_MS = 600

function normalizePoint(point) {
  const lon = Number(point?.lon)
  const lat = Number(point?.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  return {
    lon: Number(lon.toFixed(4)),
    lat: Number(lat.toFixed(4)),
    addedAt: Number(point?.addedAt) || 0,
  }
}

function normalizePoints(points) {
  return (Array.isArray(points) ? points : []).map(normalizePoint).filter(Boolean)
}

export function beginEnvironmentPick({ mode = 'point', featureId = '', points = [] } = {}) {
  environmentPickState.active = true
  environmentPickState.mode = mode === 'route' ? 'route' : 'point'
  environmentPickState.featureId = featureId
  environmentPickState.points = normalizePoints(points)
  environmentPickState.revision += 1
}

/**
 * 结束取点但保留已选点，用于双击完成航线时继续显示落点/连线。
 * 与 endEnvironmentPick 不同，它不清空 points，仅停止继续拾取。
 *
 * `dropDoubleClick` 为 true 时，会像场景模式的航迹选点一样，把双击手势
 * 刚落下的 1~2 个点移除，避免双击位置本身成为航线端点。
 */
export function finishEnvironmentPick({ dropDoubleClick = false, now = Date.now() } = {}) {
  if (!environmentPickState.active) return
  if (dropDoubleClick && environmentPickState.mode === 'route') {
    let removed = 0
    while (removed < 2 && environmentPickState.points.length) {
      const last = environmentPickState.points[environmentPickState.points.length - 1]
      if (now - Number(last.addedAt || 0) > DOUBLE_CLICK_DUPLICATE_MS) break
      environmentPickState.points = environmentPickState.points.slice(0, -1)
      removed += 1
    }
  }
  environmentPickState.active = false
  environmentPickState.revision += 1
}

export function endEnvironmentPick() {
  if (!environmentPickState.active && !environmentPickState.points.length) return
  environmentPickState.active = false
  environmentPickState.featureId = ''
  environmentPickState.points = []
  environmentPickState.revision += 1
}

export function addEnvironmentPickPoint(point, now = Date.now()) {
  const next = normalizePoint({ ...point, addedAt: now })
  if (!next) return false
  if (environmentPickState.mode === 'route') {
    const last = environmentPickState.points[environmentPickState.points.length - 1]
    if (last && last.lon === next.lon && last.lat === next.lat) return false
    environmentPickState.points = [...environmentPickState.points, next]
  } else {
    environmentPickState.points = [next]
  }
  environmentPickState.revision += 1
  return true
}

export function undoEnvironmentPickPoint() {
  if (!environmentPickState.points.length) return false
  environmentPickState.points = environmentPickState.mode === 'route'
    ? environmentPickState.points.slice(0, -1)
    : []
  environmentPickState.revision += 1
  return true
}

export function clearEnvironmentPickPoints() {
  if (!environmentPickState.points.length) return false
  environmentPickState.points = []
  environmentPickState.revision += 1
  return true
}
