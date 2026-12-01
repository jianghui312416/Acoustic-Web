import { reactive } from 'vue'
import {
  activeTrackRoute,
  defaultTransmitTimeString,
  normalizeTransmitTimeInput,
} from '@/modules/acoustic/trackPointState.js'
import { signalTransmissionControls } from '@/modules/acoustic/signalTransmissionControls.js'

/**
 * 测量航线共享状态。
 *
 * 接收端不再是互不相关的多个测量点，而是与发射航线一样可布设多条
 * “测量航线”：单击落点、右键撤销、双击结束。侧栏、地形视图和信号
 * 传输请求读取同一份航线集合，避免编号/表格/绘图不同步。
 *
 * `routes` 是权威数据；顶层 `points` / `activeId` 是当前航线的镜像，
 * 保留给按接收航线切换时频图、时域图等既有代码使用。
 */
const DOUBLE_CLICK_DUPLICATE_MS = 600

let measurementRouteSeq = 0
let measurementPointSeq = 0

function newMeasurementRouteId() {
  measurementRouteSeq += 1
  return `measure-route-${Date.now().toString(36)}-${measurementRouteSeq}`
}

function newMeasurementPointId() {
  measurementPointSeq += 1
  return `measure-${Date.now().toString(36)}-${measurementPointSeq}`
}

function finiteNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export const measurementPointState = reactive({
  routes: [],
  activeRouteId: '',
  // 当前测量航线的镜像，供旧代码（时频图/时域图选择、地形取点）读取。
  points: [],
  // 当前测量航线 id；后端 receiver_results 以该 id 作为 receiver_id。
  activeId: '',
  revision: 0,
})

export function activeMeasurementRoute() {
  return measurementPointState.routes.find(route => route.id === measurementPointState.activeRouteId) || null
}

function syncActiveMirror() {
  const route = activeMeasurementRoute()
  measurementPointState.points = route ? route.points : []
  measurementPointState.activeId = route ? route.id : ''
  measurementPointState.revision += 1
}

function createRouteObject() {
  const route = reactive({
    id: newMeasurementRouteId(),
    points: [],
    finished: false,
    lastAddedAt: 0,
    addedAt: [],
    // 测量起始时间：默认与当前发射航线对齐，接收端 AUV 从该时刻开始运动。
    transmitTime: activeTrackRoute()?.transmitTime || defaultTransmitTimeString(),
    // 接收端航速：作用于整条测量航线（参数卡在第一个点上编辑）。
    speedKn: Math.max(0.1, Number(signalTransmissionControls.vesselSpeedKn) || 20),
  })
  measurementPointState.routes.push(route)
  return route
}

function activateRoute(routeId) {
  measurementPointState.activeRouteId = String(routeId || '')
  syncActiveMirror()
}

/** 新建一条空测量航线并设为当前航线，返回航线 id。 */
export function createMeasurementRoute() {
  const route = createRouteObject()
  activateRoute(route.id)
  return route.id
}

export function selectMeasurementRoute(routeId) {
  if (!measurementPointState.routes.some(route => route.id === routeId)) return false
  if (measurementPointState.activeRouteId === routeId) return true
  activateRoute(routeId)
  return true
}

/** 保证存在一条可继续落点的测量航线；当前航线已完成时自动新建。 */
export function ensureDrawingMeasurementRoute() {
  const route = activeMeasurementRoute()
  if (route && !route.finished) return route.id
  return createMeasurementRoute()
}

export function removeMeasurementRoute(routeId) {
  const id = String(routeId || '')
  const index = measurementPointState.routes.findIndex(route => route.id === id)
  if (index < 0) return false
  const wasActive = measurementPointState.activeRouteId === id
  measurementPointState.routes.splice(index, 1)
  if (wasActive) {
    const next = measurementPointState.routes[Math.max(0, index - 1)] || measurementPointState.routes[0] || null
    measurementPointState.activeRouteId = next ? next.id : ''
  }
  syncActiveMirror()
  return true
}

/** 在当前测量航线上追加一个航迹点。 */
export function addMeasurementPoint(point, now = Date.now(), depthFallback = 30) {
  let route = activeMeasurementRoute()
  if (!route || route.finished) {
    const routeId = createMeasurementRoute()
    route = activeMeasurementRoute() || measurementPointState.routes.find(item => item.id === routeId)
  }
  if (!route || route.finished) return false
  const lon = finiteNumber(point?.lon ?? point?.longitude)
  const lat = finiteNumber(point?.lat ?? point?.latitude)
  if (lon === null || lat === null) return false
  const depth = Math.max(0.01, finiteNumber(point?.depthM ?? point?.depth) ?? finiteNumber(depthFallback) ?? 30)
  route.points.push({
    id: newMeasurementPointId(),
    lon: Number(lon.toFixed(6)),
    lat: Number(lat.toFixed(6)),
    depthM: depth,
  })
  route.addedAt.push(now)
  route.lastAddedAt = now
  syncActiveMirror()
  return true
}

/** 撤销当前测量航线的最后一个点。 */
export function undoLastMeasurementPoint() {
  const route = activeMeasurementRoute()
  if (!route || route.finished || !route.points.length) return false
  route.points.pop()
  route.addedAt.pop()
  route.lastAddedAt = route.addedAt.at(-1) || 0
  syncActiveMirror()
  return true
}

/** 双击结束当前测量航线：移除双击过程中产生的重复点。 */
export function finishMeasurementRouteFromDoubleClick(now = Date.now()) {
  const route = activeMeasurementRoute()
  if (!route || route.finished) return false
  let duplicateCount = 0
  for (let index = route.addedAt.length - 1; index >= 0 && duplicateCount < 2; index -= 1) {
    if (now - route.addedAt[index] > DOUBLE_CLICK_DUPLICATE_MS) break
    duplicateCount += 1
  }
  while (duplicateCount > 0 && route.points.length) {
    route.points.pop()
    route.addedAt.pop()
    duplicateCount -= 1
  }
  route.finished = true
  syncActiveMirror()
  return route.points.length > 0
}

/** 触屏等场景可显式完成当前测量航线；单个点表示固定接收位置。 */
export function finishMeasurementRoute() {
  const route = activeMeasurementRoute()
  if (!route || route.finished || route.points.length < 1) return false
  route.finished = true
  syncActiveMirror()
  return true
}

/** 重新打开一条已完成的测量航线，继续添加 / 拖动 / 删除航迹点。 */
export function reopenMeasurementRoute(routeId) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
  if (!route) return false
  route.finished = false
  activateRoute(route.id)
  return true
}

/** 拖动/移动已有测量点，保留该点的深度。 */
export function updateMeasurementPointPosition(routeId, index, position) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
  const targetIndex = Number(index)
  if (!route || !Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= route.points.length) {
    return false
  }
  const lon = finiteNumber(position?.lon)
  const lat = finiteNumber(position?.lat)
  if (lon === null || lat === null) return false
  const target = route.points[targetIndex]
  target.lon = Number(lon.toFixed(6))
  target.lat = Number(lat.toFixed(6))
  syncActiveMirror()
  return true
}

/** 修改测量点的测量深度（缺省作用于当前航线的最后一个点）。 */
export function updateMeasurementPointDepth(depthM, routeId = '', index = -1) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
    || activeMeasurementRoute()
  if (!route || !route.points.length) return false
  const targetIndex = Number.isInteger(Number(index)) && Number(index) >= 0
    ? Math.min(route.points.length - 1, Number(index))
    : route.points.length - 1
  const depth = finiteNumber(depthM)
  if (depth === null) return false
  route.points[targetIndex].depthM = Math.max(0.01, depth)
  syncActiveMirror()
  return true
}

/** 删除指定测量航线上的某个航迹点。 */
export function removeMeasurementPointAt(routeId, index) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
  const targetIndex = Number(index)
  if (!route || !Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= route.points.length) {
    return false
  }
  route.points.splice(targetIndex, 1)
  if (route.addedAt.length > targetIndex) route.addedAt.splice(targetIndex, 1)
  syncActiveMirror()
  return true
}

export function resetMeasurementRoutes() {
  measurementPointState.routes = []
  measurementPointState.activeRouteId = ''
  measurementPointState.points = []
  measurementPointState.activeId = ''
  measurementPointState.revision += 1
}

/** 设置测量航线的起始时间（接收端 AUV 运动起点）。 */
export function updateMeasurementRouteTransmitTime(routeId, value) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
  if (!route) return false
  const normalized = normalizeTransmitTimeInput(value)
  if (!normalized) return false
  route.transmitTime = normalized
  measurementPointState.revision += 1
  return true
}

/** 设置测量航线的接收端航速（参数卡在第一个测量点上编辑）。 */
export function updateMeasurementRouteSpeed(routeId, speedKn) {
  const route = measurementPointState.routes.find(item => item.id === String(routeId || ''))
  if (!route) return false
  const speed = Number(speedKn)
  if (!Number.isFinite(speed)) return false
  route.speedKn = Math.min(60, Math.max(0.1, speed))
  measurementPointState.revision += 1
  return true
}

/** 供侧栏/图表选择器使用的测量航线摘要：每条有落点的航线一行。 */
export function measurementRouteRepresentatives() {
  return measurementPointState.routes
    .filter(route => route.points.length > 0)
    .map((route, index) => {
      const first = route.points[0] || {}
      return {
        id: route.id,
        routeIndex: index,
        label: `测量航线 ${index + 1}`,
        pointCount: route.points.length,
        finished: Boolean(route.finished),
        lon: Number(first.lon),
        lat: Number(first.lat),
        depthM: Number(first.depthM),
        transmitTime: route.transmitTime,
        speedKn: Number(route.speedKn),
        points: route.points,
      }
    })
}

export function serializeMeasurementRoutes() {
  return measurementPointState.routes
    .filter(route => route.points.length)
    .map(route => ({
      finished: Boolean(route.finished),
      transmitTime: route.transmitTime,
      speedKn: Number(route.speedKn),
      points: route.points.map(point => ({
        lon: Number(point.lon),
        lat: Number(point.lat),
        depthM: Number(point.depthM),
      })),
    }))
}

/**
 * 用工作区记录恢复测量航线。兼容旧版“多个测量点”快照（measurementPoints），
 * 此时把点序列转换为一条测量航线。
 */
export function restoreMeasurementRoutes(snapshot) {
  resetMeasurementRoutes()
  const rawRoutes = Array.isArray(snapshot?.measurementRoutes) ? snapshot.measurementRoutes : []
  const rawPoints = Array.isArray(snapshot?.measurementPoints) ? snapshot.measurementPoints : []
  const normalized = []
  if (rawRoutes.length) {
    for (const item of rawRoutes) {
      const points = (Array.isArray(item?.points) ? item.points : [])
        .map(point => ({
          id: newMeasurementPointId(),
          lon: Number(point?.lon),
          lat: Number(point?.lat),
          depthM: Math.max(0.01, Number(point?.depthM ?? point?.depth) || 30),
        }))
        .filter(point => Number.isFinite(point.lon) && Number.isFinite(point.lat))
      if (!points.length) continue
      normalized.push({
        points,
        finished: Boolean(item?.finished ?? true),
        transmitTime: normalizeTransmitTimeInput(item?.transmitTime) || defaultTransmitTimeString(),
        speedKn: Number(item?.speedKn) > 0
          ? Number(item.speedKn)
          : Math.max(0.1, Number(signalTransmissionControls.vesselSpeedKn) || 20),
      })
    }
  } else if (rawPoints.length) {
    const points = rawPoints
      .map(point => ({
        id: newMeasurementPointId(),
        lon: Number(point?.lon),
        lat: Number(point?.lat),
        depthM: Math.max(0.01, Number(point?.depthM ?? point?.depth) || 30),
      }))
      .filter(point => Number.isFinite(point.lon) && Number.isFinite(point.lat))
    if (points.length) normalized.push({
      points,
      finished: true,
      transmitTime: defaultTransmitTimeString(),
      speedKn: Math.max(0.1, Number(signalTransmissionControls.vesselSpeedKn) || 20),
    })
  }
  if (!normalized.length) return false
  measurementPointState.routes = normalized.map(item => reactive({
    id: newMeasurementRouteId(),
    points: item.points,
    addedAt: [],
    finished: item.finished,
    lastAddedAt: 0,
    transmitTime: item.transmitTime,
    speedKn: item.speedKn,
  }))
  measurementPointState.activeRouteId = measurementPointState.routes[0].id
  syncActiveMirror()
  return true
}
