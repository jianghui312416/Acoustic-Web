import { reactive } from 'vue'
import { postJson } from '@/api/httpClient.js'

/** 仿真配置面板底部的当前计算进度与取消状态。 */
export const computeProgressState = reactive({
  active: false,
  label: '声场计算',
  message: '',
  percent: null,
  stopping: false,
  stopRequested: false,
  startedAt: 0,
  elapsedMs: 0,
  lastLabel: '',
  lastMessage: '',
  lastElapsedMs: 0,
  lastCompletedAt: 0,
  runId: 0,
})

let elapsedTimer = 0

function syncElapsed() {
  if (!computeProgressState.active) return
  computeProgressState.elapsedMs = Math.max(0, Date.now() - computeProgressState.startedAt)
}

export function beginComputeProgress(options = {}) {
  const percent = Number(options.percent)
  clearInterval(elapsedTimer)
  computeProgressState.runId += 1
  computeProgressState.active = true
  computeProgressState.label = String(options.label || '声场计算')
  computeProgressState.message = String(options.message || '准备计算…')
  computeProgressState.percent = Number.isFinite(percent)
    ? Math.max(0, Math.min(100, percent))
    : null
  computeProgressState.stopping = false
  computeProgressState.stopRequested = false
  computeProgressState.startedAt = Date.now()
  computeProgressState.elapsedMs = 0
  computeProgressState.lastCompletedAt = 0
  computeProgressState.lastElapsedMs = 0
  computeProgressState.lastLabel = ''
  computeProgressState.lastMessage = ''
  elapsedTimer = setInterval(syncElapsed, 250)
}

export function updateComputeProgress(patch = {}) {
  if (!computeProgressState.active) return
  if (patch.label != null) computeProgressState.label = String(patch.label)
  if (patch.message != null) computeProgressState.message = String(patch.message)
  if (Object.prototype.hasOwnProperty.call(patch, 'percent')) {
    const percent = Number(patch.percent)
    computeProgressState.percent = Number.isFinite(percent)
      ? Math.max(0, Math.min(100, percent))
      : null
  }
}

export function finishComputeProgress(message = '') {
  if (computeProgressState.startedAt) {
    computeProgressState.elapsedMs = Math.max(0, Date.now() - computeProgressState.startedAt)
    computeProgressState.lastElapsedMs = computeProgressState.elapsedMs
    computeProgressState.lastLabel = computeProgressState.label
    computeProgressState.lastMessage = message || computeProgressState.message || '计算完成'
    computeProgressState.lastCompletedAt = Date.now()
    computeProgressState.startedAt = 0
  }
  clearInterval(elapsedTimer)
  elapsedTimer = 0
  computeProgressState.active = false
  computeProgressState.stopping = false
  computeProgressState.stopRequested = false
  computeProgressState.percent = null
  if (message) computeProgressState.message = message
}

export function dismissComputeProgress() {
  computeProgressState.lastCompletedAt = 0
  computeProgressState.lastElapsedMs = 0
  computeProgressState.lastLabel = ''
  computeProgressState.lastMessage = ''
}

export async function stopComputeProgress() {
  if (!computeProgressState.active || computeProgressState.stopping) return
  computeProgressState.stopping = true
  computeProgressState.stopRequested = true
  computeProgressState.message = '正在停止计算…'
  try {
    await postJson('/cancel_compute', {})
  } catch (error) {
    computeProgressState.message = `停止请求失败：${error?.message || error}`
  }
}
