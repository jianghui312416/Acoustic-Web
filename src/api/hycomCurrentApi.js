import { hycomCurrentUrl } from '@/config/runtimeConfig.js'

function endpointUrl() {
  const value = String(hycomCurrentUrl() || '/api/hycom/current').trim()
  if (/^https?:\/\//i.test(value)) return value
  return value.startsWith('/') ? value : `/${value}`
}

function abortError() {
  const error = new Error('请求已取消')
  error.name = 'AbortError'
  return error
}

/** 请求本机 HYCOM 表层海流网格；代理读取 NetCDF 并按视口整理成规则网格。 */
export async function getHycomCurrent({
  time = '',
  bbox = null,
  resolutionDeg = 2,
  signal,
  timeoutMs = 120000,
} = {}) {
  const url = new URL(endpointUrl(), window.location.origin)
  if (time) url.searchParams.set('time', String(time))
  if (bbox && [bbox.west, bbox.south, bbox.east, bbox.north].every(Number.isFinite)) {
    url.searchParams.set(
      'bbox',
      [bbox.west, bbox.south, bbox.east, bbox.north].map((value) => Number(value).toFixed(3)).join(',')
    )
  }
  const resolution = Number(resolutionDeg)
  url.searchParams.set('resolution', String(Number.isFinite(resolution) ? resolution : 2))

  if (signal?.aborted) throw abortError()
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    let payload = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    if (!response.ok) {
      throw new Error(payload?.error || `HYCOM 海流服务返回 HTTP ${response.status}`)
    }
    if (!payload || !Array.isArray(payload.u) || !Array.isArray(payload.v)) {
      throw new Error('HYCOM 海流数据格式不正确')
    }
    if (payload.u.length !== payload.v.length || !payload.width || !payload.height) {
      throw new Error('HYCOM 海流网格不完整')
    }
    return payload
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (signal?.aborted) throw abortError()
      throw new Error('HYCOM 海流读取超时，请确认本机数据文件可读')
    }
    if (error instanceof TypeError) {
      throw new Error('无法连接 HYCOM 海流服务，请确认开发代理或 dist 服务已启动')
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
