import { reactive } from 'vue'

/** 航迹三色体平移留迹的跨面板控制状态。 */
export const signalExcessTrailState = reactive({
  availableFieldCount: 0,
  availableRouteCount: 0,
  availableSegmentCount: 0,
  running: false,
  retainedCount: 0,
  progress: 0,
  blackVisible: true,
  yellowVisible: true,
  redVisible: true,
  requestToken: 0,
  stopToken: 0,
  clearToken: 0,
  message: '',
  error: '',
  startedAt: 0,
  elapsedMs: 0,
  lastElapsedMs: 0,
  lastCompletedAt: 0,
  lastMessage: '',
})

let trailElapsedTimer = 0

function syncTrailElapsed() {
  if (!signalExcessTrailState.running || !signalExcessTrailState.startedAt) return
  signalExcessTrailState.elapsedMs = Math.max(
    0,
    Date.now() - signalExcessTrailState.startedAt,
  )
}

export function beginSignalExcessTrailTiming() {
  clearInterval(trailElapsedTimer)
  signalExcessTrailState.startedAt = Date.now()
  signalExcessTrailState.elapsedMs = 0
  signalExcessTrailState.lastElapsedMs = 0
  signalExcessTrailState.lastCompletedAt = 0
  signalExcessTrailState.lastMessage = ''
  trailElapsedTimer = setInterval(syncTrailElapsed, 250)
}

export function finishSignalExcessTrailTiming(message = '') {
  if (!signalExcessTrailState.startedAt) return
  signalExcessTrailState.elapsedMs = Math.max(
    0,
    Date.now() - signalExcessTrailState.startedAt,
  )
  signalExcessTrailState.lastElapsedMs = signalExcessTrailState.elapsedMs
  signalExcessTrailState.lastCompletedAt = Date.now()
  signalExcessTrailState.lastMessage = message || signalExcessTrailState.message || '仿真完成'
  signalExcessTrailState.startedAt = 0
  clearInterval(trailElapsedTimer)
  trailElapsedTimer = 0
}

export function resetSignalExcessTrailTiming() {
  clearInterval(trailElapsedTimer)
  trailElapsedTimer = 0
  signalExcessTrailState.startedAt = 0
  signalExcessTrailState.elapsedMs = 0
  signalExcessTrailState.lastElapsedMs = 0
  signalExcessTrailState.lastCompletedAt = 0
  signalExcessTrailState.lastMessage = ''
}

export function requestSignalExcessTrail() {
  if (signalExcessTrailState.running) {
    signalExcessTrailState.stopToken += 1
    return
  }
  signalExcessTrailState.requestToken += 1
}

export function clearSignalExcessTrail() {
  signalExcessTrailState.clearToken += 1
}
