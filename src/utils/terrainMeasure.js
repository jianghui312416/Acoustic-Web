/**
 * 地形标绘与量测的纯计算工具。
 *
 * 坐标约定：`{ lon, lat }` 为 WGS84 经纬度（度）；`elev` 为相对海面的高度（米，
 * 海面为 0，水下为负）。距离/面积按局部等距近似计算，满足沙盘量测精度。
 */

const EARTH_R_M = 6371008.8
const RAD = Math.PI / 180

/** 两点间大圆水平距离（米）。 */
export function haversineM(a, b) {
  if (!a || !b) return NaN
  const lat1 = Number(a.lat) * RAD
  const lat2 = Number(b.lat) * RAD
  const dLat = lat2 - lat1
  const dLon = (Number(b.lon) - Number(a.lon)) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_R_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
}

/** 从 a 指向 b 的罗盘方位角（0°=北，顺时针，0–360）。 */
export function bearingDeg(a, b) {
  const lat1 = Number(a.lat) * RAD
  const lat2 = Number(b.lat) * RAD
  const dLon = (Number(b.lon) - Number(a.lon)) * RAD
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

/** 从起点按方位角与距离推算终点经纬度。 */
export function destination(lon, lat, bearing, distanceM) {
  const d = Math.max(0, Number(distanceM) || 0) / EARTH_R_M
  const brg = Number(bearing) * RAD
  const p1 = Number(lat) * RAD
  const l1 = Number(lon) * RAD
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg))
  const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  return { lon: ((l2 / RAD + 540) % 360) - 180, lat: p2 / RAD }
}

/** 折线水平总长（米）。 */
export function polylineLengthM(points) {
  if (!Array.isArray(points) || points.length < 2) return 0
  let total = 0
  for (let i = 1; i < points.length; i += 1) total += haversineM(points[i - 1], points[i])
  return total
}

/** 折线空间总长（米）：同时计入高差。 */
export function polylineSpatialLengthM(points) {
  if (!Array.isArray(points) || points.length < 2) return 0
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const horizontal = haversineM(points[i - 1], points[i])
    const dz = (Number(points[i].elev) || 0) - (Number(points[i - 1].elev) || 0)
    if (Number.isFinite(horizontal)) total += Math.hypot(horizontal, dz)
  }
  return total
}

/** 多边形水平面积（㎡）：以平均纬度做等距近似。 */
export function polygonAreaM2(points) {
  const list = (Array.isArray(points) ? points : []).filter(p => Number.isFinite(Number(p?.lon)) && Number.isFinite(Number(p?.lat)))
  if (list.length < 3) return 0
  const meanLat = list.reduce((sum, p) => sum + Number(p.lat), 0) / list.length
  const kx = EARTH_R_M * RAD * Math.cos(meanLat * RAD)
  const ky = EARTH_R_M * RAD
  let sum = 0
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i]
    const b = list[(i + 1) % list.length]
    sum += (Number(a.lon) * kx) * (Number(b.lat) * ky) - (Number(b.lon) * kx) * (Number(a.lat) * ky)
  }
  return Math.abs(sum) / 2
}

/** 按经纬度线性插值（沙盘距离尺度下足够精确）。 */
export function interpolateLonLat(a, b, t) {
  return {
    lon: Number(a.lon) + (Number(b.lon) - Number(a.lon)) * t,
    lat: Number(a.lat) + (Number(b.lat) - Number(a.lat)) * t,
  }
}

/** 采样地形高程（米，海面 0、水下为负）；越界返回 NaN。 */
export function sampleGridElevation(grid, lon, lat) {
  const bounds = grid?.bounds
  const values = grid?.values
  const width = Number(grid?.width) || 0
  const height = Number(grid?.height) || 0
  if (!bounds || !values || width < 2 || height < 2) return NaN
  const lng = Number(lon)
  const la = Number(lat)
  if (!Number.isFinite(lng) || !Number.isFinite(la)) return NaN
  const u = (lng - bounds.west) / (bounds.east - bounds.west || 1e-9)
  const v = (la - bounds.south) / (bounds.north - bounds.south || 1e-9)
  if (!(u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6)) return NaN
  const fx = Math.min(width - 1, Math.max(0, u * (width - 1)))
  const fy = Math.min(height - 1, Math.max(0, v * (height - 1)))
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(width - 1, x0 + 1)
  const y1 = Math.min(height - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const at = (x, y) => Number(values[y * width + x])
  const top = at(x0, y0) * (1 - tx) + at(x1, y0) * tx
  const bottom = at(x0, y1) * (1 - tx) + at(x1, y1) * tx
  return top * (1 - ty) + bottom * ty
}

/** 沿折线贴地（含地形起伏）的长度（米）。 */
export function drapedLengthM(points, grid) {
  if (!Array.isArray(points) || points.length < 2) return 0
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    const horizontal = haversineM(a, b)
    if (!(horizontal > 0)) continue
    const steps = Math.max(2, Math.min(512, Math.ceil(horizontal / 25)))
    let previous = sampleGridElevation(grid, a.lon, a.lat)
    if (!Number.isFinite(previous)) previous = Number(a.elev) || 0
    const stepH = horizontal / steps
    for (let s = 1; s <= steps; s += 1) {
      const p = interpolateLonLat(a, b, s / steps)
      let elev = sampleGridElevation(grid, p.lon, p.lat)
      if (!Number.isFinite(elev)) elev = previous
      total += Math.hypot(stepH, elev - previous)
      previous = elev
    }
  }
  return total
}

/** 沿直线采样地形剖面，返回 [{ distanceM, lon, lat, elevation }]。 */
export function sampleProfile(grid, a, b, maxSteps = 160) {
  if (!a || !b) return []
  const horizontal = haversineM(a, b)
  if (!(horizontal > 0)) return []
  const steps = Math.max(8, Math.min(maxSteps, Math.ceil(horizontal / 25)))
  const out = []
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const p = interpolateLonLat(a, b, t)
    let elevation = sampleGridElevation(grid, p.lon, p.lat)
    if (!Number.isFinite(elevation)) elevation = 0
    out.push({ distanceM: horizontal * t, lon: p.lon, lat: p.lat, elevation })
  }
  return out
}

export function formatDistance(meters) {
  const n = Number(meters)
  if (!Number.isFinite(n)) return '—'
  return n >= 1000 ? `${(n / 1000).toFixed(3)} km` : `${n.toFixed(2)} m`
}

export function formatArea(m2) {
  const n = Number(m2)
  if (!Number.isFinite(n)) return '—'
  return n >= 1e6 ? `${(n / 1e6).toFixed(3)} km²` : `${n.toFixed(2)} m²`
}
