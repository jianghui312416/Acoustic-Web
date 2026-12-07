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
  runId: 0,
})

let elapsedTimer = 0

function syncElapsed() {
  if (!computeProgressState.active) return
  computeProgressState.elapsedMs = Math.max(0, Date.now() - computeProgressState.startedAt)
}

export function formatComputeElapsed(ms) {
  const total = Math.max(0, Math.floor(Number(ms) / 1000) || 0)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = value => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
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
  }
  clearInterval(elapsedTimer)
  elapsedTimer = 0
  computeProgressState.active = false
  computeProgressState.stopping = false
  computeProgressState.stopRequested = false
  computeProgressState.percent = null
  if (message) computeProgressState.message = message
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
