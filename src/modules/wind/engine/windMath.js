/**
 * 风场纯数学工具（不依赖 WebGL / Cesium，可在 Node 单测中直接运行）。
 *
 * 着色器里的双线性插值、RK2 积分和极区步长限制都在这里保留一份
 * JavaScript 参考实现，用来：
 * - 生成风速标量图层的纹理（WindSpeedLayer）；
 * - 用人工构造的恒定东向 / 北向 / 零风速场验证运动计算（tests）。
 *
 * 注意：这不会改变 ERA5 原始 u/v 数据，也不参与粒子图层的实时积分；
 * 粒子运动仍然在 GPU 上完成。这里的参考实现必须与 shaders.js 中的公式
 * 保持一致，修改其中一处时需要同步另一处。
 */

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

/** 单帧最大经纬度位移（度），与 shaders.js 的 MAX_STEP_DEGREES 一致。 */
export const MAX_STEP_DEGREES = 0.28

/** 把经度归一化到 [-180, 180)。 */
export function wrapLongitude(lon) {
  const value = Number(lon)
  if (!Number.isFinite(value)) return 0
  return ((((value + 180) % 360) + 360) % 360) - 180
}

/**
 * 一个纬度上 1° 经度 / 1° 纬度对应的地面距离（米）。
 * 极区 lon 距离趋近 0，使用一个下限避免除零。
 */
export function metersPerDegree(latitudeDeg) {
  const latitude = Number(latitudeDeg) * DEG2RAD
  if (!Number.isFinite(latitude)) return { lon: 1, lat: 1 }
  const cosLat = Math.cos(latitude)
  const latLength = 111132.92
    - 559.82 * Math.cos(2 * latitude)
    + 1.175 * Math.cos(4 * latitude)
    - 0.0023 * Math.cos(6 * latitude)
  const lonLength = 111412.84 * cosLat
    - 93.5 * Math.cos(3 * latitude)
    + 0.118 * Math.cos(5 * latitude)
  // 与着色器一致：极区经度距离不能为 0，否则 u → ∞。
  return {
    lon: Math.max(Math.abs(lonLength), 1),
    lat: Math.max(Math.abs(latLength), 1),
  }
}

/** 面积加权纬度采样：全球撒点时纬度按 cos(lat) 加权，避免极区聚集。 */
export function areaWeightedLatitude(random, south, north) {
  const low = Math.min(south, north)
  const high = Math.max(south, north)
  const sinLow = Math.sin(low * DEG2RAD)
  const sinHigh = Math.sin(high * DEG2RAD)
  const t = clamp(random, 0, 1)
  return clamp(Math.asin(sinLow + (sinHigh - sinLow) * t) * RAD2DEG, -90, 90)
}

/**
 * 在规则经纬度网格上做双线性插值。
 * @param {{u:ArrayLike<number>,v:ArrayLike<number>}} field
 * @param {{west:number,south:number,east:number,north:number}} bounds
 * @returns {{u:number,v:number,speed:number}|null}
 */
export function sampleBilinearField(field, width, height, bounds, lon, lat, flipY = false) {
  if (!field || !field.u || !field.v || !(width > 0) || !(height > 0)) return null
  const longitude = Number(lon)
  const latitude = Number(lat)
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null
  if (longitude < bounds.west || longitude > bounds.east) return null
  if (latitude < bounds.south || latitude > bounds.north) return null

  const xNorm = ((longitude - bounds.west) / (bounds.east - bounds.west)) * (width - 1)
  let yNorm = ((latitude - bounds.south) / (bounds.north - bounds.south)) * (height - 1)
  if (flipY) yNorm = height - 1 - yNorm

  const x = Math.floor(xNorm)
  const y = Math.floor(yNorm)
  const x0 = clamp(x, 0, width - 1)
  const x1 = clamp(x + 1, 0, width - 1)
  const y0 = clamp(y, 0, height - 1)
  const y1 = clamp(y + 1, 0, height - 1)
  const wx = xNorm - x0
  const wy = yNorm - y0

  const at = (array, row, col) => {
    const value = Number(array[row * width + col])
    return Number.isFinite(value) ? value : 0
  }
  const u = (1 - wx) * (1 - wy) * at(field.u, y0, x0)
    + wx * (1 - wy) * at(field.u, y0, x1)
    + (1 - wx) * wy * at(field.u, y1, x0)
    + wx * wy * at(field.u, y1, x1)
  const v = (1 - wx) * (1 - wy) * at(field.v, y0, x0)
    + wx * (1 - wy) * at(field.v, y0, x1)
    + (1 - wx) * wy * at(field.v, y1, x0)
    + wx * wy * at(field.v, y1, x1)
  return { u, v, speed: Math.hypot(u, v) }
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

function advanceOnce(lon, lat, u, v, stepScale) {
  const length = metersPerDegree(lat)
  let dLon = (u / length.lon) * stepScale
  let dLat = (v / length.lat) * stepScale
  const magnitude = Math.hypot(dLon, dLat)
  if (magnitude > MAX_STEP_DEGREES) {
    dLon *= MAX_STEP_DEGREES / magnitude
    dLat *= MAX_STEP_DEGREES / magnitude
  }
  return { lon: lon + dLon, lat: clamp(lat + dLat, -89.9999, 89.9999) }
}

/**
 * RK2 粒子积分参考实现，与 shaders.js 的 calculateSpeedByRungeKutta2 对应。
 * @param {(lon:number,lat:number)=>({u:number,v:number}|null)} sample
 * @returns {{lon:number,lat:number,dlon:number,dlat:number}}
 */
export function advanceParticleRK2(lon, lat, sample, stepScale) {
  const h = 0.5
  const f = sample(lon, lat) || { u: 0, v: 0 }
  // 中点：lonLat + 0.5*h*velocity*stepScale
  const midLength = metersPerDegree(lat)
  const midLon = lon + 0.5 * h * (f.u / midLength.lon) * stepScale
  const midLat = lat + 0.5 * h * (f.v / midLength.lat) * stepScale
  const mid = sample(midLon, midLat) || f
  const next = advanceOnce(lon, lat, mid.u * h, mid.v * h, stepScale)
  return { lon: next.lon, lat: next.lat, dlon: next.lon - lon, dlat: next.lat - lat }
}

/**
 * 由色标数组生成 256 级查找表（RGB），供标量风速图层使用。
 * @param {string[]} colors CSS 颜色，按低→高风速排列
 */
export function buildColorLut(colors, size = 256) {
  const parsed = (Array.isArray(colors) && colors.length ? colors : ['#ffffff'])
    .map(parseCssColor)
    .filter(Boolean)
  if (!parsed.length) parsed.push([255, 255, 255])
  const lut = new Uint8ClampedArray(size * 3)
  for (let i = 0; i < size; i += 1) {
    const position = parsed.length === 1 ? 0 : (i / (size - 1)) * (parsed.length - 1)
    const index = Math.min(parsed.length - 2, Math.floor(position))
    const t = parsed.length === 1 ? 0 : position - index
    const from = parsed[Math.max(0, index)]
    const to = parsed[Math.min(parsed.length - 1, index + 1)]
    lut[i * 3] = Math.round(from[0] + (to[0] - from[0]) * t)
    lut[i * 3 + 1] = Math.round(from[1] + (to[1] - from[1]) * t)
    lut[i * 3 + 2] = Math.round(from[2] + (to[2] - from[2]) * t)
  }
  return lut
}

export function parseCssColor(css) {
  const text = String(css || '').trim()
  let match = text.match(/^#([0-9a-f]{3})$/i)
  if (match) {
    const value = match[1]
    return [
      parseInt(value[0] + value[0], 16),
      parseInt(value[1] + value[1], 16),
      parseInt(value[2] + value[2], 16),
    ]
  }
  match = text.match(/^#([0-9a-f]{6})$/i)
  if (match) {
    const value = match[1]
    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16),
    ]
  }
  match = text.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (match) {
    return [
      clamp(Math.round(Number(match[1])), 0, 255),
      clamp(Math.round(Number(match[2])), 0, 255),
      clamp(Math.round(Number(match[3])), 0, 255),
    ]
  }
  return null
}
