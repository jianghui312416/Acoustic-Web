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
})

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
