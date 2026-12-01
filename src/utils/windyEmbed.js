/** Windy 开放嵌入地图使用的气象图层。 */
export const WINDY_OVERLAYS = Object.freeze([
  Object.freeze({ id: 'wind', label: '风场' }),
  Object.freeze({ id: 'temp', label: '温度' }),
  Object.freeze({ id: 'clouds', label: '云量' }),
  Object.freeze({ id: 'rain', label: '降水' }),
  Object.freeze({ id: 'pressure', label: '气压' }),
  Object.freeze({ id: 'radar', label: '雷达' }),
])

/** Windy embed2 使用 256px 瓦片计算缩放级别。 */
export const WINDY_TILE_SIZE = 256

/**
 * 让一段经度范围正好铺满 iframe 的像素宽度所需的 Windy/Leaflet zoom。
 *
 * 世界在 zoom z 时宽度为 `tileSize * 2^z` 像素，因此：
 *   widthPx / spanDeg * 360 = tileSize * 2^z
 *   z = log2((360 / spanDeg) * (widthPx / tileSize))
 *
 * 旧实现只算 `log2(360 / spanDeg)`，相当于假设 iframe 宽 256px；
 * 实际缩略图 iframe 宽约 650px，Windy 会被缩小约 2.5 倍（显示范围偏大）。
 */
export function windyZoomForSpan(spanDeg, widthPx, tileSize = WINDY_TILE_SIZE) {
  const span = Math.max(1e-6, Number(spanDeg) || 0)
  const width = Math.max(1, Number(widthPx) || 0)
  const tile = Math.max(1, Number(tileSize) || WINDY_TILE_SIZE)
  return Math.log2((360 / span) * (width / tile))
}

/** 生成 Windy embed2 地址；缩略图和全球视图共用同一套图层。 */
export function windyForecastParts(value) {
  const match = String(value || '').match(/(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/)
  if (!match) return null
  return {
    calendar: `${match[1]}-${match[2]}-${match[3]}`,
    hour: match[4] || '00',
  }
}

export function buildWindyEmbedUrl({
  lat = 20,
  lon = 120,
  zoom = 5,
  overlay = 'wind',
  width = 650,
  height = 450,
  forecastTime = '',
} = {}) {
  const forecast = windyForecastParts(forecastTime)
  const latitude = Math.max(-85, Math.min(85, Number(lat) || 0)).toFixed(4)
  const rawLon = Number(lon)
  const longitude = (((Number.isFinite(rawLon) ? rawLon : 0) + 540) % 360) - 180
  const params = new URLSearchParams({
    lat: latitude,
    lon: longitude.toFixed(4),
    detailLat: latitude,
    detailLon: longitude.toFixed(4),
    width: String(Math.max(240, Math.round(Number(width) || 650))),
    height: String(Math.max(180, Math.round(Number(height) || 450))),
    zoom: Math.max(2, Math.min(11, Number(zoom) || 5)).toFixed(2),
    level: 'surface',
    overlay: WINDY_OVERLAYS.some(item => item.id === overlay) ? overlay : 'wind',
    product: 'ecmwf',
    menu: '',
    message: '',
    marker: '',
    // 预报时间滑杆对应 Windy 的 calendar/hour；无预报数据时回到 now，
    // 此时不能带空 hour，否则部分 Windy 嵌入页会停在空白状态。
    calendar: forecast?.calendar || 'now',
    ...(forecast ? { hour: forecast.hour } : {}),
    pressure: '',
    type: 'map',
    location: 'coordinates',
    detail: '',
    metricWind: 'default',
    metricTemp: 'default',
    radarRange: '-1',
  })
  return `https://embed.windy.com/embed2.html?${params.toString()}`
}
