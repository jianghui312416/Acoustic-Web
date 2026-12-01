/**
 * 数字地球底图配置（卫星影像 ImageryLayer）。
 *
 * 服务商由 VITE_MAP_PROVIDER 选择：
 *   tianditu  天地图 WMTS（img_w 全球卫星影像 + cia_w 中文注记），需 VITE_TIANDITU_KEY
 *   tiles     本地 public/tiles/img/{z}/{x}/{y}.png（0-7 级）
 *   tiles1    本地 public/tiles1/tiles/{z}/{x}/{y}.png（0-7 级，带中文注记）
 *   local     本地/内网任意 XYZ 模板（VITE_LOCAL_TILE_URL 或 VITE_BASE_MAP_URL）
 *   mapbox    Mapbox Static Tiles（纯卫星 / 卫星+注记 / 街道）
 *   maptiler  MapTiler Maps（satellite / hybrid / streets）
 *   arcgis    ArcGIS World Imagery（默认，免 Key、支持 CORS、WGS84）
 *   osm       OpenStreetMap 标准图
 *   custom    VITE_BASE_MAP_URL 指定的任意 XYZ 模板（可用 {token}/{key} 占位）
 *   none      不加载底图
 *
 * 留空 VITE_MAP_PROVIDER 时自动判断优先级：
 *   Mapbox token > MapTiler key > VITE_LOCAL_TILE_URL > VITE_BASE_MAP_URL > ArcGIS。
 *
 * 所有 provider 最终都产出「URL 模板 + 瓦片参数」的图层数组，由 utils/cesium.js
 * 统一挂成 ImageryLayer；新增服务通常只需要在 .env.local 填 URL/密钥，无需改源码。
 */
const ARCGIS_WORLD_IMAGERY =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const OSM_STANDARD = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const LOCAL_TILES = '/tiles/img/{z}/{x}/{y}.png'
const LOCAL_TILES1 = '/tiles1/tiles/{z}/{x}/{y}.png'
const TIANDITU_SUBDOMAINS = Object.freeze(['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'])

const DEFAULT_MAX_LEVEL = 18
const DEFAULT_LOCAL_MAX_LEVEL = 7
const DEFAULT_MAPBOX_STYLE = 'satellite-streets-v12'
const DEFAULT_MAPTILER_MAP_ID = 'hybrid'

const ATTRIBUTION = Object.freeze({
  arcgis: 'Esri, Maxar, Earthstar Geographics',
  osm: '© OpenStreetMap contributors',
  mapbox: '© Mapbox © OpenStreetMap',
  mapboxSatellite: '© Mapbox © Maxar',
  maptiler: '© MapTiler © OpenStreetMap contributors',
  tianditu: '© 天地图',
  local: '本地瓦片',
})

function env(name) {
  const bag = import.meta.env ?? {}
  return String(bag[name] ?? '').trim()
}

function envNumber(name, fallback = 0) {
  const value = Number(env(name))
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function envBool(name, fallback = false) {
  const value = env(name).toLowerCase()
  if (!value) return fallback
  return value === '1' || value === 'true' || value === 'yes' || value === 'on'
}

function envList(name, fallback = []) {
  const value = env(name)
  if (!value) return fallback.slice()
  const list = value.split(',').map((item) => item.trim()).filter(Boolean)
  return list.length ? list : fallback.slice()
}

function clampAlpha(value, fallback = 1) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : fallback
}

/**
 * 把 token 填进模板里的 {token} / {key} / {access_token} 占位符。
 * 自定义模板（如天地图 `...&tk={token}`）用它注入密钥，避免把密钥写进源码。
 */
export function applyToken(template, token) {
  const text = String(template || '')
  if (!text || !token) return text
  return text
    .replaceAll('{token}', encodeURIComponent(token))
    .replaceAll('{key}', encodeURIComponent(token))
    .replaceAll('{access_token}', encodeURIComponent(token))
}

/**
 * Mapbox Static Tiles 模板。
 * 文档：https://docs.mapbox.com/api/maps/static-tiles/
 */
export function mapboxTileTemplate(options = {}) {
  const token = String(options.token || '').trim()
  if (!token) return ''
  const style = String(options.style || DEFAULT_MAPBOX_STYLE).trim()
  const tileSize = Number(options.tileSize) === 512 ? 512 : 256
  const scale = options.scale === '' ? '' : String(options.scale || '@2x')
  const format = String(options.format || 'jpg').replace(/^\./, '')
  const username = String(options.username || 'mapbox').trim()
  return `https://api.mapbox.com/styles/v1/${username}/${style}/tiles/${tileSize}/{z}/{x}/{y}${scale}.${format}?access_token=${encodeURIComponent(token)}`
}

/**
 * MapTiler Maps 模板（XYZ 只提供 256 尺寸）。
 * 文档：https://docs.maptiler.com/cloud/api/maps/
 */
export function mapTilerTileTemplate(options = {}) {
  const key = String(options.key || '').trim()
  if (!key) return ''
  const mapId = String(options.mapId || DEFAULT_MAPTILER_MAP_ID).trim()
  const scale = options.scale === '' ? '' : String(options.scale || '@2x')
  const format = String(options.format || 'jpg').replace(/^\./, '')
  return `https://api.maptiler.com/maps/${mapId}/256/{z}/{x}/{y}${scale}.${format}?key=${encodeURIComponent(key)}`
}

/**
 * 天地图 WMTS GetTile 模板。使用完整 KVP，UrlTemplateImageryProvider 直接可用，
 * 地形缩略图也能复用（把 {z}/{x}/{y} 替换成具体瓦片）。
 */
export function tiandituTileTemplate(options = {}) {
  const key = String(options.key || '').trim()
  if (!key) return ''
  const layer = String(options.layer || 'img').trim()
  const protocol = String(options.protocol || 'https').replace(/:$/, '')
  const domain = String(options.domain || 'tianditu.gov.cn').trim()
  const style = String(options.style || 'default').trim()
  const matrixSet = String(options.tileMatrixSet || 'w').trim()
  const format = String(options.format || 'tiles').trim()
  return `${protocol}://{s}.${domain}/${layer}_w/wmts`
    + `?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0`
    + `&LAYER=${encodeURIComponent(layer)}&STYLE=${encodeURIComponent(style)}`
    + `&TILEMATRIXSET=${encodeURIComponent(matrixSet)}&FORMAT=${encodeURIComponent(format)}`
    + `&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`
    + `&tk=${encodeURIComponent(key)}`
}

/** 服务商对应的默认最大层级：本地瓦片 0-7，其余 18。 */
function providerMaxLevel(provider) {
  const explicit = envNumber('VITE_BASE_MAP_MAX_LEVEL', 0)
  if (explicit > 0) return explicit
  if (provider === 'tiles' || provider === 'tiles1' || provider === 'local') {
    return envNumber('VITE_LOCAL_TILE_MAX_LEVEL', DEFAULT_LOCAL_MAX_LEVEL)
  }
  return DEFAULT_MAX_LEVEL
}

/** 已配置的最大层级，缺省 18（本地瓦片缺省 7）。 */
export function baseMapMaxLevel() {
  const config = resolveBaseMapConfig()
  const level = Number(config.layers?.[0]?.maximumLevel)
  return Number.isFinite(level) && level > 0 ? level : DEFAULT_MAX_LEVEL
}

function localTileTemplate(provider, token = '') {
  if (provider === 'tiles') return applyToken(env('VITE_TILES_URL') || LOCAL_TILES, token)
  if (provider === 'tiles1') return applyToken(env('VITE_TILES1_URL') || LOCAL_TILES1, token)
  return applyToken(env('VITE_LOCAL_TILE_URL') || env('VITE_BASE_MAP_URL'), token)
}

function previewUrlFor(url, subdomains) {
  const text = String(url || '')
  if (!text.includes('{s}')) return text
  const first = Array.isArray(subdomains) && subdomains.length ? subdomains[0] : 't0'
  return text.replaceAll('{s}', first)
}

function createXyzLayer({ id, url, provider, attribution, subdomains, hasAlphaChannel, alpha, role }) {
  return {
    id,
    providerType: 'xyz',
    role: role || 'base',
    url,
    previewUrl: previewUrlFor(url, subdomains),
    subdomains: Array.isArray(subdomains) && subdomains.length ? subdomains.slice() : undefined,
    maximumLevel: providerMaxLevel(provider),
    attribution,
    hasAlphaChannel: Boolean(hasAlphaChannel),
    alpha: alpha === undefined ? 1 : clampAlpha(alpha),
  }
}

/**
 * 解析出实际要挂到数字地球上的底图图层。
 * @returns {{provider: string, requestedProvider: string, maximumLevel: number, layers: Array<object>, warnings: string[]}}
 */
export function resolveBaseMapConfig() {
  const requestedProvider = env('VITE_MAP_PROVIDER').toLowerCase()
  const mapboxToken = env('VITE_MAPBOX_TOKEN') || env('VITE_MAPBOX_ACCESS_TOKEN')
  const mapTilerKey = env('VITE_MAPTILER_KEY')
  const genericToken = env('VITE_MAP_TOKEN') || env('VITE_MAP_ACCESS_TOKEN')
  const tiandituKey = env('VITE_TIANDITU_KEY') || env('VITE_TDT_KEY') || env('VITE_TIANDITU_TOKEN') || genericToken
  const localUrl = applyToken(env('VITE_LOCAL_TILE_URL'), genericToken)
  const customTemplate = applyToken(
    env('VITE_BASE_MAP_URL'),
    genericToken || mapboxToken || mapTilerKey
  )
  const warnings = []
  const layers = []

  let provider = requestedProvider
  if (!provider) {
    if (mapboxToken) provider = 'mapbox'
    else if (mapTilerKey) provider = 'maptiler'
    else if (localUrl) provider = 'local'
    else if (customTemplate) provider = 'custom'
    else provider = 'arcgis'
  }

  const fallback = () => {
    if (localUrl) return 'local'
    if (customTemplate) return 'custom'
    return 'arcgis'
  }

  if (provider === 'mapbox' && !mapboxToken) {
    warnings.push('已指定 Mapbox，但 VITE_MAPBOX_TOKEN 为空，回退到备用底图。')
    provider = fallback()
  }
  if (provider === 'maptiler' && !mapTilerKey) {
    warnings.push('已指定 MapTiler，但 VITE_MAPTILER_KEY 为空，回退到备用底图。')
    provider = fallback()
  }
  if (provider === 'tianditu' && !tiandituKey) {
    warnings.push('已指定天地图，但 VITE_TIANDITU_KEY 为空，回退到备用底图。')
    provider = fallback()
  }
  if ((provider === 'custom' || provider === 'local') && !customTemplate && !localUrl) {
    warnings.push('已指定自定义/本地模板，但 URL 为空，回退到 ArcGIS 全球影像。')
    provider = 'arcgis'
  }

  const tileSize = envNumber('VITE_MAP_TILE_SIZE', 0)
  const customSubdomains = envList('VITE_MAP_SUBDOMAINS')
  const customHasAlpha = envBool('VITE_MAP_HAS_ALPHA', false)

  if (provider === 'mapbox') {
    const style = env('VITE_MAPBOX_STYLE') || DEFAULT_MAPBOX_STYLE
    layers.push(createXyzLayer({
      id: 'mapbox',
      provider: 'mapbox',
      url: mapboxTileTemplate({
        token: mapboxToken,
        style,
        tileSize: tileSize === 256 || tileSize === 512 ? tileSize : 512,
        format: env('VITE_MAP_TILE_FORMAT') || 'jpg',
      }),
      attribution: env('VITE_MAP_ATTRIBUTION')
        || (/satellite/i.test(style) && !/streets/i.test(style) ? ATTRIBUTION.mapboxSatellite : ATTRIBUTION.mapbox),
    }))
  } else if (provider === 'maptiler') {
    const mapId = env('VITE_MAPTILER_MAP_ID') || DEFAULT_MAPTILER_MAP_ID
    layers.push(createXyzLayer({
      id: 'maptiler',
      provider: 'maptiler',
      url: mapTilerTileTemplate({
        key: mapTilerKey,
        mapId,
        format: env('VITE_MAP_TILE_FORMAT') || 'jpg',
      }),
      attribution: env('VITE_MAP_ATTRIBUTION') || ATTRIBUTION.maptiler,
    }))
  } else if (provider === 'tianditu') {
    const subdomains = envList('VITE_TIANDITU_SUBDOMAINS', TIANDITU_SUBDOMAINS)
    const imageLayer = env('VITE_TIANDITU_IMAGE_LAYER') || 'img'
    const labelLayer = env('VITE_TIANDITU_LABEL_LAYER') || 'cia'
    const templateOptions = {
      key: tiandituKey,
      protocol: env('VITE_TIANDITU_PROTOCOL') || 'https',
      domain: env('VITE_TIANDITU_DOMAIN') || 'tianditu.gov.cn',
    }
    layers.push(createXyzLayer({
      id: 'tianditu-imagery',
      provider: 'tianditu',
      role: 'base',
      url: tiandituTileTemplate({ ...templateOptions, layer: imageLayer }),
      subdomains,
      attribution: env('VITE_MAP_ATTRIBUTION') || ATTRIBUTION.tianditu,
    }))
    const showLabel = envBool('VITE_TIANDITU_LABEL', true) && labelLayer.toLowerCase() !== 'none'
    if (showLabel) {
      layers.push(createXyzLayer({
        id: 'tianditu-label',
        provider: 'tianditu',
        role: 'label',
        url: tiandituTileTemplate({ ...templateOptions, layer: labelLayer }),
        subdomains,
        attribution: ATTRIBUTION.tianditu,
        hasAlphaChannel: true,
        alpha: clampAlpha(env('VITE_TIANDITU_LABEL_ALPHA'), 1),
      }))
    }
  } else if (provider === 'tiles' || provider === 'tiles1' || provider === 'local') {
    const url = localTileTemplate(provider, genericToken)
    layers.push(createXyzLayer({
      id: provider,
      provider,
      url,
      attribution: env('VITE_MAP_ATTRIBUTION') || ATTRIBUTION.local,
    }))
  } else if (provider === 'custom') {
    layers.push(createXyzLayer({
      id: 'custom',
      provider: 'custom',
      url: customTemplate,
      subdomains: customSubdomains,
      hasAlphaChannel: customHasAlpha,
      attribution: env('VITE_MAP_ATTRIBUTION'),
    }))
  } else if (provider === 'osm') {
    layers.push(createXyzLayer({
      id: 'osm',
      provider: 'osm',
      url: env('VITE_BASE_MAP_URL') || OSM_STANDARD,
      attribution: env('VITE_MAP_ATTRIBUTION') || ATTRIBUTION.osm,
    }))
  } else if (provider === 'arcgis') {
    layers.push(createXyzLayer({
      id: 'arcgis',
      provider: 'arcgis',
      url: env('VITE_BASE_MAP_URL') || ARCGIS_WORLD_IMAGERY,
      attribution: env('VITE_MAP_ATTRIBUTION') || ATTRIBUTION.arcgis,
    }))
  } else if (provider !== 'none') {
    warnings.push(`未知的 VITE_MAP_PROVIDER=${provider}，回退到 ArcGIS 全球影像。`)
    provider = 'arcgis'
    layers.push(createXyzLayer({
      id: 'arcgis',
      provider: 'arcgis',
      url: customTemplate || ARCGIS_WORLD_IMAGERY,
      attribution: ATTRIBUTION.arcgis,
    }))
  }

  const usableLayers = layers.filter((layer) => Boolean(layer.url))
  return {
    provider,
    requestedProvider: requestedProvider || 'auto',
    maximumLevel: usableLayers[0]?.maximumLevel ?? DEFAULT_MAX_LEVEL,
    layers: usableLayers,
    warnings,
  }
}

/** 主影像瓦片模板（缩略图、离线瓦片等按 {z}/{x}/{y} 取图时复用）。 */
export function baseMapUrlTemplate() {
  const layer = resolveBaseMapConfig().layers[0]
  return layer?.previewUrl || layer?.url || ''
}

/**
 * 把 {z}/{x}/{y}（以及可选 {s}）模板替换为具体瓦片地址（供 canvas 缩略图使用）。
 * @param {string[]} [subdomains] 含 {s} 的模板可按 x+y 轮换子域名
 */
export function buildTileUrl(template, z, x, y, subdomains) {
  let url = String(template)
    .replaceAll('{z}', String(z))
    .replaceAll('{x}', String(x))
    .replaceAll('{y}', String(y))
  if (url.includes('{s}') && Array.isArray(subdomains) && subdomains.length) {
    url = url.replaceAll('{s}', subdomains[(Number(x) + Number(y)) % subdomains.length])
  }
  return url
}
