import { computed, reactive } from 'vue'
import {
  analyseForecastEnvironmentNoise, analyseRegionalForecastEnvironmentNoise,
  getEnvDataRegion, getRealtimeAis, getRegionalWeatherForecast,
} from '@/api/soundFieldApi.js'
import {
  bandNoiseMetricsDb,
  clampFrameIndex, clampShippingActivity, coatesStojanovicShippingCurve,
  powerSumCurvesDb, spectrumValueAt,
} from '@/utils/weatherNoiseForecast.js'
import { normalizeLongitude } from '@/utils/terrainPreview.js'

export const DEFAULT_NOISE_BANDS = Object.freeze([
  Object.freeze({ id: '100hz-10khz', label: '100 Hz–10 kHz', low_hz: 100, high_hz: 10000 }),
  Object.freeze({ id: '1khz-10khz', label: '1–10 kHz', low_hz: 1000, high_hz: 10000 }),
  Object.freeze({ id: '10hz-100hz', label: '10–100 Hz', low_hz: 10, high_hz: 100 }),
  Object.freeze({ id: '50hz-1khz', label: '50 Hz–1 kHz', low_hz: 50, high_hz: 1000 }),
])

export const weatherNoiseState = reactive({
  point: { lon: 116, lat: 16, elevation: null },
  frameIndex: 0,
  result: null,
  ais: null,
  loading: false,
  error: '',
  hoverSampling: true,
  /** 地形缩略图是否叠加 Windy 天气层；默认关闭。 */
  thumbnailWeatherLayer: false,
  terrainOverlay: false,
  overlayField: 'wind',
  overlayDynamic: false,
  regionalWeather: null,
  regionalWeatherLoading: false,
  regionalWeatherError: '',
  regionalWeatherKey: '',
  regionalNoiseOverlay: false,
  regionalNoise: null,
  regionalNoiseLoading: false,
  regionalNoiseError: '',
  regionalNoiseKey: '',
  oceanCurrentOverlay: false,
  oceanCurrentDynamic: false,
  oceanCurrentDepth: '',
  regionalOceanCurrent: null,
  regionalOceanCurrentLoading: false,
  regionalOceanCurrentError: '',
  regionalOceanCurrentKey: '',
  terrainBounds: { west: 115.4, east: 116.6, south: 15.4, north: 16.6 },
  selectedBandId: DEFAULT_NOISE_BANDS[0].id,
  shippingActivity: 0.5,
  loadedPointKey: '',
  terrainCenter: { lon: 116, lat: 16 },
})

/** 环境噪声探针小窗：open 是否显示，picking 是否处于「在地图上选择」选点模式。 */
export const noiseProbeState = reactive({
  open: false,
  picking: false,
})

let requestGeneration = 0
let activePromise = null

export const currentWeatherNoiseFrame = computed(() => {
  const frames = weatherNoiseState.result?.frames || []
  return frames[clampFrameIndex(weatherNoiseState.frameIndex, frames.length)] || null
})

export const activeShippingActivity = computed(() =>
  clampShippingActivity(weatherNoiseState.shippingActivity)
)

export const weatherNoiseBands = computed(() => {
  const responseBands = weatherNoiseState.result?.spectrum?.band_presets
  return Array.isArray(responseBands) && responseBands.length ? responseBands : DEFAULT_NOISE_BANDS
})

export const activeWeatherNoiseBand = computed(() => {
  const bands = weatherNoiseBands.value
  return bands.find(band => band.id === weatherNoiseState.selectedBandId) || bands[0] || DEFAULT_NOISE_BANDS[0]
})

export const currentWeatherNoiseCurves = computed(() => {
  const result = weatherNoiseState.result
  const frame = currentWeatherNoiseFrame.value
  if (!result || !frame) return { shipping: [], total: [] }
  const fixed = result.fixed_components_db || {}
  const varying = frame.varying_components_db || {}
  const shipping = coatesStojanovicShippingCurve(
    result.frequency_hz,
    activeShippingActivity.value
  )
  return {
    shipping,
    wind: varying.wind || [],
    rain: varying.rain || [],
    turbulence: fixed.turbulence || [],
    thermal: fixed.thermal || [],
    total: powerSumCurvesDb([
      fixed.turbulence, shipping, fixed.thermal, varying.wind, varying.rain,
    ]),
  }
})

/** 所选频带在全部预报帧上的总噪声级，用于时间滑杆下方的 AN 趋势图。 */
export const weatherNoiseBandTrend = computed(() => {
  const result = weatherNoiseState.result
  const frames = result?.frames || []
  const frequency = result?.frequency_hz || []
  if (!frames.length || !frequency.length) return []
  const fixed = result.fixed_components_db || {}
  const shipping = coatesStojanovicShippingCurve(frequency, activeShippingActivity.value)
  const band = activeWeatherNoiseBand.value
  return frames.map(frame => {
    const varying = frame?.varying_components_db || {}
    const total = powerSumCurvesDb([
      fixed.turbulence, shipping, fixed.thermal, varying.wind, varying.rain,
    ])
    return bandNoiseMetricsDb(frequency, total, band.low_hz, band.high_hz).bandLevelDb
  })
})

export const forecastNoiseSummary = computed(() => {
  const result = weatherNoiseState.result
  const frame = currentWeatherNoiseFrame.value
  if (!result || !frame) return null
  const curves = currentWeatherNoiseCurves.value
  const total = curves.total
  const frequency = result.frequency_hz || []
  const band = activeWeatherNoiseBand.value
  const metrics = bandNoiseMetricsDb(frequency, total, band.low_hz, band.high_hz)
  const componentBandDb = Object.fromEntries(
    ['wind', 'rain', 'shipping', 'turbulence', 'thermal'].map(name => [
      name,
      bandNoiseMetricsDb(frequency, curves[name], band.low_hz, band.high_hz).bandLevelDb,
    ])
  )
  return {
    band,
    ...metrics,
    componentBandDb,
    // 兼容仍在读取旧字段的外部组件；新界面使用 bandLevelDb。
    meanBandDb: metrics.meanPsdDb,
    total1kDb: spectrumValueAt(frequency, total, 1000),
    wind1kDb: spectrumValueAt(frequency, curves.wind, 1000),
    rain1kDb: spectrumValueAt(frequency, curves.rain, 1000),
    shipping1kDb: spectrumValueAt(frequency, curves.shipping, 1000),
    turbulence1kDb: spectrumValueAt(frequency, result.fixed_components_db?.turbulence, 1000),
    thermal1kDb: spectrumValueAt(frequency, result.fixed_components_db?.thermal, 1000),
  }
})

export function selectWeatherNoiseBand(id) {
  if (weatherNoiseBands.value.some(band => band.id === id)) weatherNoiseState.selectedBandId = id
}

function pointKey(point) {
  return `${Number(point.lon).toFixed(4)},${Number(point.lat).toFixed(4)}`
}

export function setWeatherNoiseFrame(index) {
  weatherNoiseState.frameIndex = clampFrameIndex(index, weatherNoiseState.result?.frames?.length || 48)
}

export function setTerrainCenter(center) {
  const lon = normalizeLongitude(Number(center?.lon))
  const lat = Number(center?.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  weatherNoiseState.terrainCenter = { lon, lat }
}

export function centerWeatherNoiseToScene() {
  const center = weatherNoiseState.terrainCenter
  if (!center || !Number.isFinite(center.lon) || !Number.isFinite(center.lat)) return
  setWeatherNoisePoint({ lon: center.lon, lat: center.lat })
}

export function setTerrainBounds(bounds) {
  const west = Number(bounds?.west)
  const south = Number(bounds?.south)
  const east = Number(bounds?.east)
  const north = Number(bounds?.north)
  if (![west, south, east, north].every(Number.isFinite)) return
  weatherNoiseState.terrainBounds = { west, south, east, north }
}

/** 把当前预报帧的整点时间转成后端 GetRegionalWeatherForecast 所需的 ISO 8601（UTC）。 */
function frameForecastTimeIso(frame) {
  const text = String(frame?.time || '').trim()
  if (!text) return null
  if (text.endsWith('Z')) return text
  const normalized = text.replace(' ', 'T')
  // 后端逐小时轴形如 2025-01-04T12:00（UTC），补上时区后缀。
  if (normalized.length >= 16) return `${normalized.slice(0, 16)}Z`
  return null
}

/** 当前帧对应的区域预报整点（用于区域风 / 雨 / 海况覆盖层）。 */
export const overlayForecastTimeIso = computed(() => frameForecastTimeIso(currentWeatherNoiseFrame.value))

let regionalRequestGeneration = 0
let regionalActivePromise = null
let regionalActiveKey = ''

/** 请求指定地形范围与当前帧整点的0.25°原生区域风 / 雨 / 海况网格。 */
export async function loadRegionalWeatherForecast(options = {}) {
  const bounds = weatherNoiseState.terrainBounds
  const forecastTime = overlayForecastTimeIso.value
  if (!bounds || !forecastTime) return weatherNoiseState.regionalWeather
  const key = `${bounds.west},${bounds.south},${bounds.east},${bounds.north}|${forecastTime}`
  if (!options.force && weatherNoiseState.regionalWeather && weatherNoiseState.regionalWeatherKey === key) {
    return weatherNoiseState.regionalWeather
  }
  if (!options.force && regionalActivePromise && regionalActiveKey === key) {
    return regionalActivePromise
  }
  const generation = ++regionalRequestGeneration
  regionalActiveKey = key
  if (weatherNoiseState.regionalWeatherKey !== key) {
    // 时间或区域变化后撤下旧帧，避免拉杆已更新但覆盖层仍显示上一时次。
    weatherNoiseState.regionalWeather = null
    weatherNoiseState.regionalWeatherKey = ''
  }
  weatherNoiseState.regionalWeatherLoading = true
  weatherNoiseState.regionalWeatherError = ''
  regionalActivePromise = (async () => {
    try {
      const result = await getRegionalWeatherForecast({
        bottomLeftX: bounds.west,
        bottomLeftY: bounds.south,
        topRightX: bounds.east,
        topRightY: bounds.north,
        forecastTime,
      })
      if (generation !== regionalRequestGeneration) return null
      weatherNoiseState.regionalWeather = result
      weatherNoiseState.regionalWeatherKey = key
      return result
    } catch (error) {
      if (generation === regionalRequestGeneration) {
        weatherNoiseState.regionalWeatherError = '请求失败'
      }
      // 侧边栏只提示「请求失败」，具体错误保留在网络面板与控制台查看。
      console.error('[区域天气覆盖层] 请求失败：', error)
      return null
    } finally {
      if (generation === regionalRequestGeneration) {
        weatherNoiseState.regionalWeatherLoading = false
        regionalActivePromise = null
        regionalActiveKey = ''
      }
    }
  })()
  return regionalActivePromise
}

let regionalNoiseRequestGeneration = 0

/** 请求地形范围、当前预报整点和当前频带对应的0.25°原生区域环境噪声网格。 */
export async function loadRegionalNoiseForecast(options = {}) {
  const bounds = weatherNoiseState.terrainBounds
  const forecastTime = overlayForecastTimeIso.value
  const band = activeWeatherNoiseBand.value
  const ais = weatherNoiseState.ais
  if (!bounds || !forecastTime || !band || !ais) return weatherNoiseState.regionalNoise
  const key = [
    bounds.west, bounds.south, bounds.east, bounds.north, forecastTime,
    band.id, band.low_hz, band.high_hz,
    ais.collection_ended_at_utc || ais.vessel_count || ais.vessels?.length || 0,
  ].join('|')
  if (!options.force && weatherNoiseState.regionalNoise && weatherNoiseState.regionalNoiseKey === key) {
    return weatherNoiseState.regionalNoise
  }

  const generation = ++regionalNoiseRequestGeneration
  if (weatherNoiseState.regionalNoiseKey !== key) {
    // 时间或频带变化后不继续展示上一帧，避免加载期间伪彩图与滑杆错位。
    weatherNoiseState.regionalNoise = null
    weatherNoiseState.regionalNoiseKey = ''
  }
  weatherNoiseState.regionalNoiseLoading = true
  weatherNoiseState.regionalNoiseError = ''
  try {
    const result = await analyseRegionalForecastEnvironmentNoise({
      bottomLeftX: bounds.west,
      bottomLeftY: bounds.south,
      topRightX: bounds.east,
      topRightY: bounds.north,
      forecastTime,
      minFreq: band.low_hz,
      maxFreq: band.high_hz,
      numPoints: 128,
      ais,
    })
    if (generation !== regionalNoiseRequestGeneration) return null
    weatherNoiseState.regionalNoise = result
    weatherNoiseState.regionalNoiseKey = key
    return result
  } catch (error) {
    if (generation === regionalNoiseRequestGeneration) {
      weatherNoiseState.regionalNoiseError = error?.message || '区域环境噪声预报请求失败'
    }
    console.error('[区域环境噪声覆盖层] 请求失败：', error)
    return null
  } finally {
    if (generation === regionalNoiseRequestGeneration) {
      weatherNoiseState.regionalNoiseLoading = false
    }
  }
}

let oceanCurrentRequestGeneration = 0

function unwrapEnvRegion(response) {
  return response?.Data?.Units?.[0]?.Response ?? response
}

function envRegionCurrentTime(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  return text.replace('T', ' ').replace(/Z$/i, '').slice(0, 19)
}

function currentLayerValues(rows, row, col) {
  if (!Array.isArray(rows) || rows.length !== row) throw new Error('区域海流返回 data 行列不正确。')
  return rows.map(values => {
    if (!Array.isArray(values) || values.length !== col) throw new Error('区域海流返回 data 列数不正确。')
    return values.map(value => {
      const number = Number(value)
      return Number.isFinite(number) && Math.abs(number) < 9990 ? number : Number.NaN
    })
  })
}

function regionGridSlices(region) {
  const data = region?.data
  if (!Array.isArray(data) || !data.length) return []
  const layered = Array.isArray(data[0]) && Array.isArray(data[0][0])
  return layered ? data : [data]
}

function regionDepthAxis(region, count) {
  const raw = region?.depths_m
  if (Array.isArray(raw)) {
    const depths = raw.map(Number).filter(Number.isFinite)
    if (depths.length === count) return depths
  }
  return count <= 1 ? [0] : Array.from({ length: count }, (_, index) => index)
}

/**
 * 用 GetEnvDataRegion 查询区域海流 U/V（z=-1 返回全部深度层）。
 * 数据源由后端 DATA_SOURCES.current_u/current_v.mode 决定：file=本地文件，hycom=远端 HYCOM。
 */
export async function loadRegionalOceanCurrent(options = {}) {
  const bounds = weatherNoiseState.terrainBounds
  if (!bounds) return weatherNoiseState.regionalOceanCurrent
  const requestTime = envRegionCurrentTime(overlayForecastTimeIso.value)
  const key = `region|${bounds.west},${bounds.south},${bounds.east},${bounds.north}|${requestTime}`
  if (!options.force && weatherNoiseState.regionalOceanCurrent &&
      weatherNoiseState.regionalOceanCurrentKey === key) {
    return weatherNoiseState.regionalOceanCurrent
  }
  const generation = ++oceanCurrentRequestGeneration
  if (weatherNoiseState.regionalOceanCurrentKey !== key) {
    weatherNoiseState.regionalOceanCurrent = null
    weatherNoiseState.regionalOceanCurrentKey = ''
  }
  weatherNoiseState.regionalOceanCurrentLoading = true
  weatherNoiseState.regionalOceanCurrentError = ''
  try {
    const common = {
      bottomLeftX: bounds.west,
      bottomLeftY: bounds.south,
      topRightX: bounds.east,
      topRightY: bounds.north,
      dataSource: 'HYCOM',
      time: requestTime,
      timeRes: 0,
      z: -1,
    }
    const [uResponse, vResponse] = await Promise.all([
      getEnvDataRegion({ ...common, dataType: 'DT_ENV_CURRENT_U' }),
      getEnvDataRegion({ ...common, dataType: 'DT_ENV_CURRENT_V' }),
    ])
    if (generation !== oceanCurrentRequestGeneration) return null
    const uRegion = unwrapEnvRegion(uResponse)
    const vRegion = unwrapEnvRegion(vResponse)
    const row = Number(uRegion?.row)
    const col = Number(uRegion?.col)
    if (row !== Number(vRegion?.row) || col !== Number(vRegion?.col)) {
      throw new Error('区域海流 U/V 网格不一致。')
    }
    const uSlices = regionGridSlices(uRegion)
    const vSlices = regionGridSlices(vRegion)
    if (!uSlices.length || uSlices.length !== vSlices.length) {
      throw new Error('区域海流 U/V 深度层不一致。')
    }
    const depths = Array.isArray(uRegion?.depths_m)
      ? regionDepthAxis(uRegion, uSlices.length)
      : regionDepthAxis(vRegion, uSlices.length)
    const uLayers = uSlices.map(slice => currentLayerValues(slice, row, col))
    const vLayers = vSlices.map(slice => currentLayerValues(slice, row, col))
    const west = Number(bounds.west)
    const east = Number(bounds.east)
    const south = Number(bounds.south)
    const north = Number(bounds.north)
    const latitudes = Array.from({ length: row }, (_, index) => (
      south + (north - south) * (row <= 1 ? 0 : index / (row - 1))
    ))
    const longitudes = Array.from({ length: col }, (_, index) => (
      west + (east - west) * (col <= 1 ? 0 : index / (col - 1))
    ))
    const result = {
      grid: { latitudes, longitudes, bounds: { west, south, east, north } },
      depths_m: depths,
      data: { u_mps: uLayers, v_mps: vLayers },
      validTime: requestTime,
      source: 'GetEnvDataRegion(DT_ENV_CURRENT_U/V)',
      resolutionDeg: col > 1 ? Math.abs(east - west) / (col - 1) : 0,
    }
    weatherNoiseState.regionalOceanCurrent = result
    weatherNoiseState.regionalOceanCurrentKey = key
    const hasSelectedDepth = weatherNoiseState.oceanCurrentDepth !== '' &&
      depths.some(depth => Math.abs(Number(depth) - Number(weatherNoiseState.oceanCurrentDepth)) < 1e-6)
    if (!hasSelectedDepth) {
      weatherNoiseState.oceanCurrentDepth = depths.length ? String(depths[0]) : ''
    }
    return result
  } catch (error) {
    if (generation === oceanCurrentRequestGeneration) {
      weatherNoiseState.regionalOceanCurrentError = error?.message || '区域海流查询失败'
    }
    console.error('[区域海流] 查询失败：', error)
    return null
  } finally {
    if (generation === oceanCurrentRequestGeneration) {
      weatherNoiseState.regionalOceanCurrentLoading = false
    }
  }
}

export function openNoiseProbe(options = {}) {
  noiseProbeState.open = true
  noiseProbeState.picking = Boolean(options.picking)
}

export function closeNoiseProbe() {
  noiseProbeState.open = false
  noiseProbeState.picking = false
}

export function setNoiseProbePicking(picking) {
  noiseProbeState.picking = Boolean(picking)
}

export function setWeatherNoisePoint(point, options = {}) {
  const lon = normalizeLongitude(Number(point?.lon ?? point?.longitude))
  const lat = Number(point?.lat ?? point?.latitude)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return Promise.resolve(null)
  const next = { lon, lat, elevation: Number.isFinite(Number(point?.elevation)) ? Number(point.elevation) : null }
  const changed = pointKey(next) !== pointKey(weatherNoiseState.point)
  weatherNoiseState.point = next
  if (!changed && weatherNoiseState.result && !options.force) return Promise.resolve(weatherNoiseState.result)
  return options.load === false ? Promise.resolve(null) : loadWeatherNoiseForecast({ force: changed || options.force })
}

export async function loadWeatherNoiseForecast(options = {}) {
  const key = pointKey(weatherNoiseState.point)
  if (!options.force && weatherNoiseState.result && weatherNoiseState.loadedPointKey === key) return weatherNoiseState.result
  if (!options.force && activePromise) return activePromise
  const generation = ++requestGeneration
  weatherNoiseState.loading = true
  weatherNoiseState.error = ''
  activePromise = (async () => {
    try {
      // 前端直接 GET 全球 AIS；快照在当前会话中固定，拖动 48 小时滑杆不会重复采集。
      const ais = weatherNoiseState.ais || await getRealtimeAis({ durationSeconds: 300 })
      if (generation !== requestGeneration) return null
      weatherNoiseState.ais = ais
      const result = await analyseForecastEnvironmentNoise({
        coordX: weatherNoiseState.point.lon,
        coordY: weatherNoiseState.point.lat,
        forecastHours: 48,
        minFreq: 10,
        maxFreq: 100000,
        numPoints: 512,
        ais,
      })
      if (generation !== requestGeneration) return null
      weatherNoiseState.result = result
      weatherNoiseState.shippingActivity = clampShippingActivity(
        result.fixed_ais?.shipping_activity
      )
      weatherNoiseState.loadedPointKey = key
      setWeatherNoiseFrame(weatherNoiseState.frameIndex)
      return result
    } catch (error) {
      if (generation === requestGeneration) weatherNoiseState.error = error?.message || String(error)
      return null
    } finally {
      if (generation === requestGeneration) weatherNoiseState.loading = false
      activePromise = null
    }
  })()
  return activePromise
}

export function refreshWeatherNoiseForecast() {
  weatherNoiseState.ais = null
  return loadWeatherNoiseForecast({ force: true })
}
