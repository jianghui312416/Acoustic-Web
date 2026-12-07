const DEFAULT_PORTAL_API_URL = 'http://127.0.0.1:8888/'
const DEFAULT_API_TIMEOUT_MS = 120_000

function runtimeEnv() {
  return import.meta.env ?? {}
}

function normalizedUrl(value, fallback) {
  const url = String(value || fallback).trim()
  return url.endsWith('/') ? url : `${url}/`
}

/** 是否启用账号登录；默认启用，设为 false/0/no/off 时进入免登录模式。 */
export function authEnabled(env = runtimeEnv()) {
  const value = String(env.VITE_AUTH_ENABLED ?? 'true').trim().toLowerCase()
  return !['false', '0', 'no', 'off'].includes(value)
}

/** 运行时配置统一入口，便于开发、测试和部署环境使用不同接口地址。 */
export function portalApiUrl() {
  return normalizedUrl(runtimeEnv().VITE_PORTAL_API_URL, DEFAULT_PORTAL_API_URL)
}

export function apiTimeoutMs() {
  const configured = Number(runtimeEnv().VITE_API_TIMEOUT_MS)
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_API_TIMEOUT_MS
}

/** 天气与环境噪声数据源：online 调用后端，offline 使用前端内置快照。 */
export function weatherNoiseMode() {
  return String(runtimeEnv().VITE_WEATHER_NOISE_MODE || 'online').trim().toLowerCase() === 'offline'
    ? 'offline'
    : 'online'
}

/** 本机 ERA5 风场代理地址；默认走同源 /api/era5/wind。 */
export function era5WindUrl() {
  return String(runtimeEnv().VITE_ERA5_WIND_URL || '/api/era5/wind').trim() || '/api/era5/wind'
}

/** 本机 HYCOM 表层海流代理地址；默认走同源 /api/hycom/current。 */
export function hycomCurrentUrl() {
  return String(runtimeEnv().VITE_HYCOM_CURRENT_URL || '/api/hycom/current').trim()
    || '/api/hycom/current'
}
