/**
 * 天气与环境噪声离线响应。
 *
 * 字段与 AnalyseForecastEnvironmentNoise、GetRegionalWeatherForecast 和
 * AnalyseRegionalForecastEnvironmentNoise 的真实响应保持一致。天气序列固定取自
 * 一次南海海域 48 小时预报快照；频谱和区域网格按请求参数展开，避免把大型 JSON
 * 重复打包进前端。
 */

import recordedResponse from './data/weather-noise-response.json' with { type: 'json' }

const FORECAST_HOURS = 48
const SNAPSHOT_START = recordedResponse.forecast.start_time
const BAND_PRESETS = Object.freeze([
  { id: '100hz-10khz', label: '100 Hz–10 kHz', low_hz: 100, high_hz: 10000, bandwidth_hz: 9900 },
  { id: '1khz-10khz', label: '1–10 kHz', low_hz: 1000, high_hz: 10000, bandwidth_hz: 9000 },
  { id: '10hz-100hz', label: '10–100 Hz', low_hz: 10, high_hz: 100, bandwidth_hz: 90 },
  { id: '50hz-1khz', label: '50 Hz–1 kHz', low_hz: 50, high_hz: 1000, bandwidth_hz: 950 },
])

// 固定快照的逐小时驱动量。离线运行不使用当前时间，因此每次启动结果完全一致。
const RECORDED_WEATHER_SNAPSHOT = recordedResponse.forecast.hourly

const round = (value, digits = 3) => Number(Number(value).toFixed(digits))
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const matrix = (rows, columns, callback) => Array.from(
  { length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => callback(row, column))
)

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function isoHour(index) {
  return new Date(Date.parse(SNAPSHOT_START) + index * 3600_000).toISOString().replace('.000Z', 'Z')
}

function logspace(minimum, maximum, count) {
  const size = clamp(Math.round(Number(count) || 512), 2, 2048)
  const low = Math.log10(Math.max(1, Number(minimum) || 10))
  const high = Math.log10(Math.max(10, Number(maximum) || 100000))
  return Array.from({ length: size }, (_, index) => round(10 ** (low + (high - low) * index / (size - 1)), 6))
}

function shippingCurve(frequency, activity = 0.48) {
  return frequency.map((hz) => {
    const khz = Math.max(hz / 1000, 1e-6)
    return round(20 + 20 * clamp(activity, 0, 1) + 26 * Math.log10(khz) - 60 * Math.log10(khz + 0.03))
  })
}

function windCurve(frequency, windSpeed) {
  const speed = Math.max(0, Number(windSpeed) || 0)
  return frequency.map((hz) => {
    const khz = Math.max(hz / 1000, 1e-6)
    return round(50 + 7.5 * Math.sqrt(speed) + 20 * Math.log10(khz) - 40 * Math.log10(khz + 0.4))
  })
}

function rainCurve(frequency, rainRate) {
  const rain = Math.max(0, Number(rainRate) || 0)
  if (!rain) return null
  return frequency.map((hz) => {
    const khz = Math.max(hz / 1000, 1e-6)
    return round(50 + 17 * Math.log10(rain) + 15 * Math.log10(khz / 5) - 20 * Math.log10(1 + (khz / 5) ** 2))
  })
}

function powerSum(curves, length) {
  return Array.from({ length }, (_, index) => round(10 * Math.log10(
    curves.reduce((sum, curve) => sum + (Array.isArray(curve) ? 10 ** (Number(curve[index]) / 10) : 0), 0)
  )))
}

export function offlineAisSnapshot() {
  return clone(recordedResponse.ais)
}

export function offlineForecastEnvironmentNoise(params = {}) {
  const longitude = Number(params.coordX) || 116
  const latitude = Number(params.coordY) || 16
  const frequency = logspace(params.minFreq, params.maxFreq, params.numPoints)
  const shippingActivity = 0.48
  const shipping = shippingCurve(frequency, shippingActivity)
  const turbulence = frequency.map(hz => round(17 - 30 * Math.log10(hz / 1000)))
  const thermal = frequency.map(hz => round(-15 + 20 * Math.log10(hz / 1000)))
  const frames = Array.from({ length: FORECAST_HOURS }, (_, index) => {
    const wind = RECORDED_WEATHER_SNAPSHOT.wind10[index]
    const rain = RECORDED_WEATHER_SNAPSHOT.rain[index]
    const windNoise = windCurve(frequency, wind)
    const rainNoise = rainCurve(frequency, rain)
    return {
      index,
      time: isoHour(index),
      weather: {
        wind10_mps: wind,
        wind_direction_deg: RECORDED_WEATHER_SNAPSHOT.windDirection[index],
        precipitation_mmh: rain,
        sst_c: round(28.1 - index * 0.008, 2),
        wave_hs_m: RECORDED_WEATHER_SNAPSHOT.waveHeight[index],
        wave_period_s: round(8.5 + Math.sin(index / 8) * 0.35, 2),
        wave_direction_deg: round(170 + index * 0.8, 1),
        swell_hs_m: round(0.8 + Math.sin(index / 9) * 0.08, 2),
        mslp_hpa: round(1010.2 + Math.sin(index / 7) * 1.8, 1),
        gust_mps: round(wind * 1.38, 1),
      },
      drivers: { wind_speed_mps: wind, rain_rate_mmh: rain, shipping_activity: shippingActivity },
      varying_components_db: {
        wind: windNoise,
        rain: rainNoise,
        total: powerSum([turbulence, shipping, thermal, windNoise, rainNoise], frequency.length),
      },
    }
  })
  return {
    model: 'Continuous Wenz Coates/Stojanovic composite driven by fixed AIS and 48-hour weather forecast',
    receiver: { longitude, latitude },
    frequency_hz: frequency,
    frequency_spacing: 'logarithmic',
    spectrum: {
      quantity: 'power_spectral_density',
      unit: 'dB re 1 uPa^2/Hz',
      band_level_unit: 'dB re 1 uPa^2',
      default_band_id: BAND_PRESETS[0].id,
      band_presets: clone(BAND_PRESETS),
      components: [
        { id: 'wind', label: '风速噪声', variability: 'hourly' },
        { id: 'rain', label: '降雨噪声', variability: 'hourly' },
        { id: 'shipping', label: '船舶噪声', variability: 'interactive_fixed_ais' },
        { id: 'turbulence', label: '湍流噪声', variability: 'fixed' },
        { id: 'thermal', label: '热噪声', variability: 'fixed' },
        { id: 'total', label: '总噪声', variability: 'derived' },
      ],
    },
    fixed_ais: {
      source: recordedResponse.ais.source,
      collection_started_at_utc: recordedResponse.ais.collection_started_at_utc,
      collection_ended_at_utc: recordedResponse.ais.collection_ended_at_utc,
      modeled_vessel_count: recordedResponse.noise.fixed_ais.modeled_vessel_count,
      effective_ais_activity: recordedResponse.noise.fixed_ais.effective_ais_activity,
      activity_scale: recordedResponse.noise.fixed_ais.activity_scale,
      shipping_activity: shippingActivity,
    },
    fixed_components_db: { shipping, turbulence, thermal },
    forecast: {
      provider: recordedResponse.forecast.provider,
      ensemble_members: recordedResponse.forecast.ensemble_members,
      fetched_at: recordedResponse.forecast.fetched_at,
      grid_lat: recordedResponse.forecast.grid_lat,
      grid_lon: recordedResponse.forecast.grid_lon,
      hours: FORECAST_HOURS,
    },
    slider: { min: 0, max: FORECAST_HOURS - 1, step: 1, unit: 'hour' },
    frames,
    offline: true,
  }
}

function nativeAxis(start, end, step = 0.125) {
  const first = Math.floor(Number(start) / step + 1e-9)
  const last = Math.ceil(Number(end) / step - 1e-9)
  return Array.from({ length: Math.max(1, last - first + 1) }, (_, index) => round((first + index) * step, 6))
}

function hashUnit(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

function smoothNoise2D(x, y, seed) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const tx = x - x0
  const ty = y - y0
  const sx = tx * tx * (3 - 2 * tx)
  const sy = ty * ty * (3 - 2 * ty)
  const a = hashUnit(x0, y0, seed)
  const b = hashUnit(x0 + 1, y0, seed)
  const c = hashUnit(x0, y0 + 1, seed)
  const d = hashUnit(x0 + 1, y0 + 1, seed)
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
}

function fbmNoise2D(x, y, seed) {
  let value = 0
  let amplitude = 0.6
  let frequency = 1
  for (let octave = 0; octave < 3; octave++) {
    value += smoothNoise2D(x * frequency, y * frequency, seed + octave * 101) * amplitude
    frequency *= 2
    amplitude *= 0.5
  }
  return value / 1.05
}

/** 离线雨场按风场的方式生成大尺度平滑分布，不做高频噪声和硬阈值。 */
function offlineRainValue(row, column, axes, hour, rainBase, multiplier = 1) {
  const lonStart = axes.longitudes[0]
  const lonSpan = Math.max(1e-9, axes.longitudes[axes.longitudes.length - 1] - lonStart)
  const latSouth = axes.latitudes[axes.latitudes.length - 1]
  const latSpan = Math.max(1e-9, axes.latitudes[0] - latSouth)
  const u = (axes.longitudes[column] - lonStart) / lonSpan
  const v = (axes.latitudes[row] - latSouth) / latSpan
  const slowA = fbmNoise2D(u * 2.2 + hour * 0.05, v * 2.2 - hour * 0.03, 1201)
  const slowB = fbmNoise2D(u * 4.5 - hour * 0.02, v * 4.5 + hour * 0.04, 2201)
  const gradient = (u - v) * 0.9
  const rate = Math.max(0, 0.6 + slowA * 2.6 + (slowB - 0.5) * 0.8 + gradient + rainBase * 0.4)
  return round(rate * multiplier, 2)
}

function regionalGrid(params, step = 0.125) {
  const longitudes = nativeAxis(params.bottomLeftX ?? 115.4, params.topRightX ?? 116.6, step)
  const latitudes = nativeAxis(params.bottomLeftY ?? 15.4, params.topRightY ?? 16.6, step).reverse()
  return { longitudes, latitudes, rows: latitudes.length, columns: longitudes.length }
}

export function offlineRegionalWeather(params = {}) {
  const axes = regionalGrid(params)
  const hour = Math.max(0, Math.min(47, Math.round((Date.parse(params.forecastTime) - Date.parse(SNAPSHOT_START)) / 3600_000) || 0))
  const windBase = RECORDED_WEATHER_SNAPSHOT.wind10[hour]
  const rainBase = RECORDED_WEATHER_SNAPSHOT.rain[hour]
  const waveBase = RECORDED_WEATHER_SNAPSHOT.waveHeight[hour]
  const field = callback => matrix(axes.rows, axes.columns, callback)
  const sourceLat = field(row => axes.latitudes[row])
  const sourceLon = field((_row, column) => axes.longitudes[column])
  return {
    provider: `${recordedResponse.forecast.provider}+marine/dwd-gwam`,
    forecast_time: params.forecastTime || isoHour(hour),
    forecast_hours: 1,
    fetched_at: recordedResponse.forecast.fetched_at,
    requested_bounds: { west: Number(params.bottomLeftX), south: Number(params.bottomLeftY), east: Number(params.topRightX), north: Number(params.topRightY) },
    grid: {
      ...axes,
      row_order: 'north_to_south',
      native_resolution_degrees: 0.125,
      sampling_bounds: { west: axes.longitudes[0], south: axes.latitudes.at(-1), east: axes.longitudes.at(-1), north: axes.latitudes[0] },
      source_grid_latitudes: sourceLat,
      source_grid_longitudes: sourceLon,
    },
    ensemble_members: recordedResponse.forecast.ensemble_members,
    units: { wind_speed_mps: 'm/s', wind_direction_deg: 'degree', rain_rate_mmh: 'mm/h', wave_height_m: 'm', wave_direction_deg: 'degree' },
    data: {
      wind_speed_mps: field((row, column) => round(Math.max(0, windBase + (column - row) * 0.22), 2)),
      wind_direction_deg: field((row, column) => round((RECORDED_WEATHER_SNAPSHOT.windDirection[hour] + column * 3 - row * 2 + 360) % 360, 1)),
      wind_speed_p10_mps: field((row, column) => round(Math.max(0, windBase * 0.78 + (column - row) * 0.15), 2)),
      wind_speed_p90_mps: field((row, column) => round(Math.max(0, windBase * 1.25 + (column - row) * 0.28), 2)),
      rain_rate_mmh: field((row, column) => offlineRainValue(row, column, axes, hour, rainBase, 1)),
      rain_rate_p90_mmh: field((row, column) => offlineRainValue(row, column, axes, hour, rainBase, 1.45)),
      wave_height_m: field((row, column) => round(Math.max(0, waveBase + (row + column) * 0.025), 2)),
      wave_direction_deg: field((row, column) => round((170 + hour * 0.8 + column * 2 + row + 360) % 360, 1)),
      wave_period_s: field((row, column) => round(8.5 + Math.sin((hour + row + column) / 8) * 0.35, 2)),
      swell_height_m: field((row, column) => round(0.8 + Math.sin((hour + row + column) / 9) * 0.08, 2)),
      swell_direction_deg: field((row, column) => round((145 + column * 2 - row + 360) % 360, 1)),
      sea_surface_temperature_c: field((row, column) => round(28.1 - row * 0.03 + column * 0.02, 2)),
      mean_sea_level_pressure_hpa: field((row, column) => round(1010.2 + Math.sin((hour + row + column) / 7) * 1.8, 1)),
    },
    offline: true,
  }
}

export function offlineRegionalEnvironmentNoise(params = {}) {
  const weather = offlineRegionalWeather(params)
  const low = Math.max(1, Number(params.minFreq) || 100)
  const high = Math.max(low, Number(params.maxFreq) || 10000)
  const bandwidthCorrection = 10 * Math.log10(Math.max(1, high - low))
  const wind = weather.data.wind_speed_mps
  const rain = weather.data.rain_rate_mmh
  const noise = matrix(weather.grid.rows, weather.grid.columns, (row, column) => round(
    48 + bandwidthCorrection + 2.1 * Math.sqrt(wind[row][column]) + (rain[row][column] > 0 ? 2.5 * Math.log10(1 + rain[row][column]) : 0),
    2
  ))
  return {
    model: 'Regional Wenz Coates/Stojanovic forecast band level',
    forecast_time: weather.forecast_time,
    requested_bounds: weather.requested_bounds,
    grid: weather.grid,
    band: { low_hz: low, high_hz: high, unit: 'dB re 1 uPa^2' },
    fixed_ais: { source: 'AISStream offline captured snapshot', shipping_activity: 0.48, modeled_vessel_count: 156 },
    data: { noise_level_db: noise },
    offline: true,
  }
}
