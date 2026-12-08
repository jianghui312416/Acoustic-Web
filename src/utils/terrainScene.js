import {
  TERRAIN_MAX_MESH_SEGMENTS,
  normalizeExaggeration, terrainLighting, terrainMesh, terrainSegments, hillshade,
  pickBandStep, terrainColorAt, screenHeightGradient, contourLineWidth,
  terrainShadowMask, terrainShadowFactor,
} from './terrainRendering.js'
import { detectionClassColor, standardNormalCdf } from './signalExcess.js'
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const TERRAIN_PICK_MESH_SEGMENTS = 48

/**
 * 每个方位只提取一个实际可见体的最外距离点。
 * 信号余量三色体传 pdThreshold=50；若字段存的是 SE，则在这里换算为 Pd。
 */
export function fieldOuterBoundarySamples(field, {
  sectorIndices = null,
  pdThreshold = null,
  sigma = 6,
} = {}) {
  const grid = field?.grid || {}
  const sectorCount = Math.max(0, Number(grid.sector) || 0)
  const rowCount = Math.max(0, Number(grid.row) || 0)
  const colCount = Math.max(0, Number(grid.col) || 0)
  const distances = Array.isArray(grid.distance) ? grid.distance : []
  if (!sectorCount || !rowCount || !colCount || typeof field?.at !== 'function') return []
  const indices = Array.isArray(sectorIndices)
    ? sectorIndices.map(Number).filter(index => Number.isInteger(index) && index >= 0 && index < sectorCount)
    : Array.from({ length: sectorCount }, (_, index) => index)
  const threshold = Number(pdThreshold)
  const usePdThreshold = Number.isFinite(threshold)
  const spread = Math.max(1e-6, Number(sigma) || 6)
  const visible = (value) => {
    if (!Number.isFinite(value)) return false
    if (!usePdThreshold) return true
    const probability = field.signalExcessPd === true
      ? Number(value)
      : standardNormalCdf(Number(value) / spread) * 100
    return probability >= threshold
  }
  const samples = []
  for (const sectorIndex of indices) {
    let radiusM = NaN
    let distanceIndex = -1
    for (let radial = Math.min(colCount, distances.length) - 1; radial >= 0; radial -= 1) {
      let found = false
      for (let depthIndex = 0; depthIndex < rowCount; depthIndex += 1) {
        if (!visible(Number(field.at(sectorIndex, depthIndex, radial)))) continue
        found = true
        break
      }
      if (!found) continue
      radiusM = Number(distances[radial])
      distanceIndex = radial
      break
    }
    if (Number.isFinite(radiusM)) samples.push({ sectorIndex, distanceIndex, radiusM })
  }
  return samples
}

/**
 * 按体渲染使用的方位扇区做密集扫掠，并提取 Pd50 最外边界。
 * 原始计算方位只是控制节点；相邻节点之间在声强域插值，不能直接连成多边形。
 */
export function sweptPd50BoundarySamples(field, {
  offset,
  low = -Infinity,
  high = Infinity,
  sigma = 6,
  strictNearest = false,
  angularStepDeg = 2.5,
} = {}) {
  const grid = field?.grid || {}
  const sectorCount = Math.max(0, Number(grid.sector) || 0)
  const rowCount = Math.max(0, Number(grid.row) || 0)
  const colCount = Math.max(0, Number(grid.col) || 0)
  const distances = Array.isArray(grid.distance) ? grid.distance : []
  const depths = Array.isArray(grid.depth) ? grid.depth : []
  const thresholdOffset = Number(offset)
  if (!sectorCount || !rowCount || !colCount || !Number.isFinite(thresholdOffset)) return []

  // SE/Pd 字段以原始 TL 字段为原型；距离环始终从 TL 计算，以保证开关前后几何一致。
  const tlField = field.signalExcess === true ? Object.getPrototypeOf(field) : field
  if (!tlField || typeof tlField.at !== 'function') return []
  const bearings = Array.isArray(grid.compassBearings) ? grid.compassBearings : []
  const wrap = index => ((index % sectorCount) + sectorCount) % sectorCount
  const unwrapNear = (angle, reference) => {
    let result = angle
    while (result - reference > Math.PI) result -= Math.PI * 2
    while (result - reference < -Math.PI) result += Math.PI * 2
    return result
  }
  const centers = Array.from({ length: sectorCount }, (_, index) => (
    (90 - Number(bearings[index] ?? index * 360 / sectorCount)) * Math.PI / 180
  ))
  const boundaries = centers.map((center, index) => {
    const previous = unwrapNear(centers[wrap(index - 1)], center)
    return (previous + center) / 2
  })
  const inDepthBand = depthIndex => {
    const depth = Number(depths[depthIndex] ?? depthIndex)
    return Number.isFinite(depth) && depth >= Number(low) && depth <= Number(high)
  }
  const rawTl = (sectorIndex, depthIndex, distanceIndex) => {
    const s = wrap(sectorIndex)
    if (!inDepthBand(depthIndex)) return NaN
    if (typeof tlField.isBelowSeabed === 'function'
      && tlField.isBelowSeabed(s, depthIndex, distanceIndex)) return NaN
    const value = Number(tlField.at(s, depthIndex, distanceIndex))
    return Number.isFinite(value) ? value : NaN
  }
  const averageIntensity = (a, b) => {
    const valid = [a, b].filter(Number.isFinite)
    if (!valid.length) return NaN
    const intensity = valid.reduce((sum, value) => sum + Math.pow(10, -value / 10), 0) / valid.length
    return intensity > 0 ? -10 * Math.log10(intensity) : NaN
  }
  const angularTl = (sectorIndex, fraction, depthIndex, distanceIndex) => {
    if (strictNearest) return rawTl(sectorIndex, depthIndex, distanceIndex)
    const left = averageIntensity(
      rawTl(sectorIndex - 1, depthIndex, distanceIndex),
      rawTl(sectorIndex, depthIndex, distanceIndex),
    )
    const right = averageIntensity(
      rawTl(sectorIndex, depthIndex, distanceIndex),
      rawTl(sectorIndex + 1, depthIndex, distanceIndex),
    )
    return interpolateTlDbByIntensity(left, right, fraction)
  }
  const spread = Math.max(1e-6, Number(sigma) || 6)
  const stepRad = Math.max(Math.PI / 720, Math.abs(Number(angularStepDeg) || 2.5) * Math.PI / 180)
  const sectorSweeps = Array.from({ length: sectorCount }, (_, sectorIndex) => {
    const angle0 = boundaries[sectorIndex]
    const angle1 = unwrapNear(boundaries[wrap(sectorIndex + 1)], angle0)
    return {
      sectorIndex,
      angle0,
      angle1,
      subdivisions: Math.max(1, Math.ceil(Math.abs(angle1 - angle0) / stepRad)),
    }
  })
  const totalSampleCount = sectorSweeps.reduce((sum, sweep) => sum + sweep.subdivisions, 0)
  const samples = []
  let sampleIndex = 0
  for (const { sectorIndex, angle0, angle1, subdivisions } of sectorSweeps) {
    for (let subdivision = 0; subdivision < subdivisions; subdivision += 1) {
      const fraction = subdivision / subdivisions
      const currentSampleIndex = sampleIndex
      sampleIndex += 1
      let radiusM = NaN
      let distanceIndex = -1
      for (let radial = Math.min(colCount, distances.length) - 1; radial >= 0; radial -= 1) {
        let visible = false
        for (let depthIndex = 0; depthIndex < rowCount; depthIndex += 1) {
          const tl = angularTl(sectorIndex, fraction, depthIndex, radial)
          if (!Number.isFinite(tl)) continue
          const pd = standardNormalCdf((thresholdOffset - tl) / spread) * 100
          if (pd < 50) continue
          visible = true
          break
        }
        if (!visible) continue
        radiusM = Number(distances[radial])
        distanceIndex = radial
        break
      }
      if (!Number.isFinite(radiusM)) continue
      samples.push({
        sectorIndex,
        fraction,
        angleRad: angle0 + (angle1 - angle0) * fraction,
        sampleIndex: currentSampleIndex,
        totalSampleCount,
        distanceIndex,
        radiusM,
      })
    }
  }
  return samples
}

/** 按角度连续性拆分 Pd50 外边界；只有 360° 每个采样角都有效时才闭合。 */
export function splitSweptBoundarySamples(samples) {
  const ordered = (Array.isArray(samples) ? samples : [])
    .filter(sample => Number.isInteger(sample?.sampleIndex))
    .slice()
    .sort((a, b) => a.sampleIndex - b.sampleIndex)
  if (!ordered.length) return []
  const total = Math.max(0, Number(ordered[0].totalSampleCount) || 0)
  const complete = total > 0
    && ordered.length === total
    && ordered.every((sample, index) => sample.sampleIndex === index)
  if (complete) return [{ samples: ordered, closed: true }]

  const groups = []
  let group = []
  for (const sample of ordered) {
    if (group.length && sample.sampleIndex !== group[group.length - 1].sampleIndex + 1) {
      groups.push(group)
      group = []
    }
    group.push(sample)
  }
  if (group.length) groups.push(group)
  // 有效边界可能跨过 0°/360° 接缝；这两段实际连续，但仍不闭合。
  if (groups.length > 1
    && groups[0][0].sampleIndex === 0
    && groups[groups.length - 1][groups[groups.length - 1].length - 1].sampleIndex === total - 1) {
    const wrapped = [...groups.pop(), ...groups.shift()]
    groups.unshift(wrapped)
  }
  return groups.map(groupSamples => ({ samples: groupSamples, closed: false }))
}

export function bathymetryColor(height, min = -8000, max = 0) {
  return terrainColorAt(height, min, max)
}

/** GPU 不绘制体时，Canvas 回退也必须遵守同一个隐藏状态。 */
export function terrainVolumeHidden(controls = {}) {
  const alphaScale = Number(controls.alphaScale)
  const opacity = Number(controls.opacity)
  const effectiveOpacity = Number.isFinite(alphaScale) ? alphaScale : opacity
  return controls.volumeVisible === false
    || (Number.isFinite(effectiveOpacity) && effectiveOpacity <= 0)
}

export function createTerrainProjection(bounds, size, floor, camera = {}) {
  const yaw = camera.yaw || 0
  const pitch = camera.pitch ?? 0.68
  const panX = Number(camera.panX) || 0
  const panY = Number(camera.panY) || 0
  const scale = Math.min(size.width * .72, size.height * 1.2) * (camera.zoom || 1)
  const cosLat = Math.max(.1, Math.cos((bounds.north + bounds.south) / 2 * Math.PI / 180))
  const spanX = (bounds.east - bounds.west) * cosLat
  const spanY = bounds.north - bounds.south
  const span = Math.max(spanX, spanY)
  // X/Y 已按经纬跨度等比例归一化；Z 使用相同的物理米制跨度。
  // 因此倍率 1 是真实纵横比例，而不是按“最大水深”再次归一化后的视觉厚度。
  const horizontalSpanM = Math.max(1, span * 110574)
  const verticalExaggeration = normalizeExaggeration(camera.verticalExaggeration)
  // 三角函数与相机无关，提到闭包外，避免逐顶点重复计算。
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const sinPitch = Math.sin(pitch)
  const cosPitch = Math.cos(pitch)
  return (lon, lat, elevation) => {
    const x = (lon - (bounds.west + bounds.east) / 2) * cosLat / span
    const y = ((bounds.north + bounds.south) / 2 - lat) / span
    const rx = x * cosYaw - y * sinYaw
    const ry = x * sinYaw + y * cosYaw
    const z = elevation / horizontalSpanM * verticalExaggeration
    // 透视只属于斜视视角。此前即使 pitch=90°（正俯视）仍按 ry 做远小近大，
    // 会把水平圆形压成蛋形，并让不同深度的声源标记看起来偏离体中心。
    const perspectiveStrength = .35 * Math.abs(cosPitch)
    const perspective = 1 / (1 - ry * perspectiveStrength)
    return { x: size.width * .5 + panX + rx * scale * perspective,
      y: size.height * .40 + panY + (ry * sinPitch - z * cosPitch) * scale * perspective,
      order: ry + z * .3, perspective }
  }
}

/** 视口中心处每屏幕像素对应的水平米数，用于绘制比例尺。 */
export function terrainMetersPerPixel(bounds, size, camera = {}) {
  const cosLat = Math.max(.1, Math.cos((bounds.north + bounds.south) / 2 * Math.PI / 180))
  const spanX = (bounds.east - bounds.west) * cosLat
  const spanY = bounds.north - bounds.south
  const span = Math.max(spanX, spanY)
  const horizontalSpanM = Math.max(1, span * 110574)
  const scale = Math.min(size.width * .72, size.height * 1.2) * (camera.zoom || 1)
  return horizontalSpanM / scale
}

function polygon(ctx, points, color) {
  ctx.beginPath()
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  if (color.startsWith('rgb(')) { ctx.strokeStyle = color; ctx.lineWidth = .5; ctx.stroke() }
}

function averageRgb(colors) {
  if (!colors.length) return [0, 0, 0]
  return [0, 1, 2].map(channel => Math.round(
    colors.reduce((sum, color) => sum + color[channel], 0) / colors.length
  ))
}

/** 方位显示只在声强域插值，避免直接平均对数 dB；不改写原始 TL 数据。 */
function interpolateTlDbByIntensity(a, b, t) {
  if (!Number.isFinite(a)) return Number.isFinite(b) ? b : NaN
  if (!Number.isFinite(b)) return a
  const fraction = clamp(t, 0, 1)
  if (fraction <= 0) return a
  if (fraction >= 1) return b
  const intensity = (1 - fraction) * Math.pow(10, -a / 10) + fraction * Math.pow(10, -b / 10)
  return intensity > 0 ? -10 * Math.log10(intensity) : NaN
}

/**
 * Canvas 没有逐顶点着色；用共享顶点颜色构造面内线性渐变，避免每个网格单元
 * 使用一个常量色而产生棋盘边界。渐变只作用于显示，不改写 TL 数据。
 */
function gradientPolygon(ctx, points, colors, alpha) {
  if (!points?.length || !colors?.length) return
  const left = averageRgb([colors[0], colors[3] ?? colors[0]])
  const right = averageRgb([colors[1] ?? colors[0], colors[2] ?? colors[0]])
  const center = averageRgb(colors)
  const from = {
    x: ((points[0]?.x || 0) + (points[3]?.x ?? points[0]?.x ?? 0)) / 2,
    y: ((points[0]?.y || 0) + (points[3]?.y ?? points[0]?.y ?? 0)) / 2,
  }
  const to = {
    x: ((points[1]?.x ?? points[0]?.x ?? 0) + (points[2]?.x ?? points[0]?.x ?? 0)) / 2,
    y: ((points[1]?.y ?? points[0]?.y ?? 0) + (points[2]?.y ?? points[0]?.y ?? 0)) / 2,
  }
  const gradient = ctx.createLinearGradient(from.x, from.y, to.x, to.y)
  gradient.addColorStop(0, `rgba(${left.join(',')},${alpha})`)
  gradient.addColorStop(0.5, `rgba(${center.join(',')},${alpha})`)
  gradient.addColorStop(1, `rgba(${right.join(',')},${alpha})`)
  ctx.beginPath()
  points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
  ctx.closePath()
  ctx.fillStyle = gradient
  ctx.fill()
  // 半透明面不能逐格描边：共享边会被重复混合成明亮的横竖网笼。相邻面只填充，
  // 浏览器的子像素覆盖负责公共边抗锯齿，不额外叠加任何网格线。
}

const terrainLineGeometryCache = new WeakMap()

function pushLineSegment(target, from, to) {
  target.push(from.lon, from.lat, from.elevation, to.lon, to.lat, to.elevation)
}

function buildTerrainLineGeometry(grid) {
  const cached = terrainLineGeometryCache.get(grid)
  if (cached) return cached

  const segments = Math.max(1, Math.min(
    TERRAIN_MAX_MESH_SEGMENTS,
    grid.width - 1,
    grid.height - 1,
  ))
  const mesh = terrainMesh(grid, segments)
  const waterBand = pickBandStep(Math.max(0, -Math.min(0, Number(grid.min) || 0)), 12)
  const landBand = pickBandStep(Math.max(0, Number(grid.max) || 0), 12)
  const contours = []
  const coastline = []

  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex += 1) {
    const indices = mesh.faces[faceIndex]
    const vertices = indices.map(index => mesh.vertices[index])
    const sea = vertices.map(vertex => vertex.sea === true)

    if (sea.some(Boolean) && !sea.every(Boolean)) {
      const crossings = []
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        if (sea[a] === sea[b]) continue
        const from = vertices[a]
        const to = vertices[b]
        crossings.push({
          lon: (from.lon + to.lon) / 2,
          lat: (from.lat + to.lat) / 2,
          elevation: (from.elevation + to.elevation) / 2,
        })
      }
      if (crossings.length === 2) {
        pushLineSegment(coastline, crossings[0], crossings[1])
      } else if (crossings.length === 4) {
        const centerSea = sea.filter(Boolean).length >= 2
        const links = centerSea ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]]
        for (const [a, b] of links) pushLineSegment(coastline, crossings[a], crossings[b])
      }
    }

    const cell = mesh.cells?.[faceIndex]
    const isSea = cell ? cell[2] === true : false
    const step = isSea ? waterBand : landBand
    if (!(step > 0)) continue

    const values = vertices.map(vertex => isSea
      ? Math.min(vertex.elevation, 0)
      : Math.max(vertex.elevation, 0))
    const start = Math.min(...values)
    const end = Math.max(...values)
    const first = Math.ceil(start / step)
    const last = Math.floor(end / step)
    if (last < first) continue

    const stride = Math.max(1, Math.ceil((last - first + 1) / 6))
    for (let index = first; index <= last; index += stride) {
      const level = index * step
      if (level === 0) continue
      const crossings = []
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        const va = values[a] - level
        const vb = values[b] - level
        if (va * vb > 0) continue
        const t = va / (va - vb || 1e-9)
        const from = vertices[a]
        const to = vertices[b]
        crossings.push({
          lon: from.lon + (to.lon - from.lon) * t,
          lat: from.lat + (to.lat - from.lat) * t,
          elevation: level,
        })
      }
      if (crossings.length === 2) {
        pushLineSegment(contours, crossings[0], crossings[1])
      } else if (crossings.length === 4) {
        const centerAbove = (values[0] + values[1] + values[2] + values[3]) / 4 >= level
        const links = centerAbove ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]]
        for (const [a, b] of links) pushLineSegment(contours, crossings[a], crossings[b])
      }
    }
  }

  const geometry = { contours, coastline }
  terrainLineGeometryCache.set(grid, geometry)
  return geometry
}

function drawLineSegments(ctx, project, segments, color, lineWidth) {
  if (!segments.length) return
  ctx.save()
  ctx.beginPath()
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  for (let index = 0; index < segments.length; index += 6) {
    const from = project(segments[index], segments[index + 1], segments[index + 2])
    const to = project(segments[index + 3], segments[index + 4], segments[index + 5])
    if (!Number.isFinite(from?.x) || !Number.isFinite(from?.y) ||
        !Number.isFinite(to?.x) || !Number.isFinite(to?.y)) continue
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
  }
  ctx.stroke()
  ctx.restore()
}

export function drawTerrainScene(canvas, grid, {
  field,
  source,
  fields = [],
  camera,
  controls = {},
  rayScene = null,
  raySource = null,
  directionLine = null,
  directionLines = [],
  receiver = null,
  receivers = [],
  receiverRoutes = [],
  activeReceiverId = '',
  meshMax = TERRAIN_MAX_MESH_SEGMENTS,
  paintTerrain = true,
  fullResolution = false,
  skipPrimaryVolume = false,
  skipLayerIds = [],
  /** 信号传输使用 AUV 模型替代声源点标记时置 false，但保留锚点计算。 */
  showSourceMarkers = true,
} = {}) {
  if (!canvas || !grid) return null
  const { width, height } = canvas.getBoundingClientRect()
  if (!width || !height) return null
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr)
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const b = grid.bounds
  const project = createTerrainProjection(b, { width, height }, grid.min, {
    ...camera,
    verticalExaggeration: controls.terrainExaggeration,
  })
  const rayProjectorForSource = (src) => {
    const lon = Number(src?.lon)
    const lat = Number(src?.lat)
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
    const cosLat = Math.max(.01, Math.cos(lat * Math.PI / 180))
    return (angle, radius, depth = 0) => project(
      lon + (Math.cos(angle) * (Number(radius) || 0)) / (111320 * cosLat),
      lat + (Math.sin(angle) * (Number(radius) || 0)) / 110574,
      -(Number(depth) || 0),
    )
  }
  const lightAzimuth = Number(controls.lightAzimuthDeg)
  const lightAltitude = Number(controls.lightAltitudeDeg)
  const lighting = {
    ...terrainLighting,
    zFactor: normalizeExaggeration(controls.terrainExaggeration),
    hillshadeAzimuth: Number.isFinite(lightAzimuth) ? lightAzimuth : terrainLighting.hillshadeAzimuth,
    hillshadeAltitude: Number.isFinite(lightAltitude) ? lightAltitude : terrainLighting.hillshadeAltitude,
  }
  const brightness = clamp(Number.isFinite(Number(controls.terrainBrightness))
    ? Number(controls.terrainBrightness) : 1, .5, 4)
  // WebGL 已经绘制地形时，Canvas 不再生成完整的 CPU 绘制网格，但点选仍需
  // 屏幕空间三角面来反算经纬度。保留一个固定上限的抽稀拾取网格，避免
  // paintTerrain=false 时 faces 为空导致场景悬停、点击和加点全部失效。
  const requestedSegments = terrainSegments({ width, height }, camera?.zoom || 1, .75, meshMax)
  const meshSegments = paintTerrain
    ? requestedSegments
    : Math.min(requestedSegments, TERRAIN_PICK_MESH_SEGMENTS)
  const mesh = terrainMesh(grid, meshSegments)
  const points = mesh.vertices.map(v => ({ ...v, ...project(v.lon, v.lat, v.elevation) }))
  const showBands = controls.terrainBands === true
  const showFog = controls.terrainFog !== false
  const showContours = controls.terrainContours === true
  const showCoastline = controls.terrainCoastline === true
  const landSpan = Math.max(0, Number(grid.max) || 0)
  const waterSpan = Math.max(0, -Math.min(0, Number(grid.min) || 0))
  const landBand = pickBandStep(landSpan, 12)
  const waterBand = pickBandStep(waterSpan, 12)
  const colorOptions = {
    colorScheme: controls.terrainColorScheme,
    landBand: showBands ? landBand : 0,
    waterBand: showBands ? waterBand : 0,
  }
  // 方向光自阴影：与 WebGL 着色器一致，按月亮方位对高度场做光线步进。
  const shadowMask = paintTerrain && controls.terrainShadows === true
    ? terrainShadowMask(grid, lighting.hillshadeAzimuth, lighting.hillshadeAltitude, lighting.zFactor)
    : null
  const lonSpan = Math.max(1e-9, b.east - b.west)
  const latSpan = Math.max(1e-9, b.north - b.south)
  // 坡度/坡向光照，保留连续明暗；高程色带按网格面离散。
  const shades = paintTerrain ? mesh.vertices.map(v => {
    const shadow = shadowMask
      ? terrainShadowFactor(shadowMask, (v.lon - b.west) / lonSpan, (b.north - v.lat) / latSpan)
      : 1
    return hillshade(v.slopeX, v.slopeY, lighting, shadow)
  }) : null
  const fogColor = Array.isArray(controls.terrainFogColor) && controls.terrainFogColor.length === 3
    ? controls.terrainFogColor.map(value => clamp(Number(value) || 0, 0, 255))
    : [7, 19, 30]
  const fogStrength = showFog
    ? clamp(Number.isFinite(Number(controls.terrainFogStrength)) ? Number(controls.terrainFogStrength) : .6, 0, 1)
    : 0
  let fogFactors = null
  if (paintTerrain) {
    // 透视因子 1/perspective 随相机距离增大，用它给远处地形叠加大气透视雾。
    let invMin = Infinity, invMax = -Infinity
    const invDepths = points.map(point => {
      const value = 1 / Math.max(1e-6, Number(point.perspective) || 1)
      if (value < invMin) invMin = value
      if (value > invMax) invMax = value
      return value
    })
    fogFactors = fogStrength > 0 && invMax > invMin
      ? invDepths.map(value => fogStrength * Math.pow(clamp((value - invMin) / (invMax - invMin), 0, 1), 1.35))
      : invDepths.map(() => 0)
  }
  const faces = mesh.faces.map((indices, index) => {
    const p = indices.map(i => points[i])
    if (!paintTerrain) return { p }
    const cell = mesh.cells?.[index] || null
    const elevations = indices.map(i => mesh.vertices[i].elevation)
    const meanElevation = elevations.reduce((sum, value) => sum + value, 0) / elevations.length
    // 外海连通域会修正海面 ±0.x m 噪声，避免把噪声当成陆地画出一圈碎海岸。
    const isSea = cell ? cell[2] === true : meanElevation <= 0
    const displayElevations = elevations.map(value => isSea ? Math.min(value, 0) : Math.max(value, 0))
    const colorElevation = displayElevations.reduce((sum, value) => sum + value, 0) / displayElevations.length
    const faceColor = showBands
      ? terrainColorAt(colorElevation, grid.min, grid.max, colorOptions)
      : null
    const colors = indices.map((vertexIndex, slot) => {
      const color = faceColor || terrainColorAt(displayElevations[slot], grid.min, grid.max, colorOptions)
      const shade = shades[vertexIndex]
      const fog = fogFactors[vertexIndex]
      return color.map((channel, channelIndex) => {
        const lit = clamp(channel * shade * brightness, 0, 255)
        return Math.round(fog > 0 ? lit + (fogColor[channelIndex] - lit) * fog : lit)
      })
    })
    return {
      p,
      colors,
      order: p.reduce((sum, v) => sum + v.order, 0) / 4,
      seaCorners: indices.map(i => mesh.vertices[i].sea === true),
      screenGradient: screenHeightGradient(p, elevations),
      contourStep: isSea ? waterBand : landBand,
      displayElevations,
      cell,
    }
  })
  const strokeEdge = (from, to, color, lineWidth) => {
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
  const contourColor = 'rgba(232, 255, 244, 0.26)'
  const coastlineColor = 'rgba(196, 246, 230, 0.52)'
  const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  // 二值掩膜的 marching squares：跨海陆边的中点相连，得到斜向平滑海岸线，
  // 而不是沿网格单元逐边描出的直角台阶。
  const drawCoastlineCell = (face) => {
    const sea = face.seaCorners
    const crossings = []
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
      if (sea[a] !== sea[b]) crossings.push(midpoint(face.p[a], face.p[b]))
    }
    if (crossings.length === 2) {
      strokeEdge(crossings[0], crossings[1], coastlineColor, 1.15)
      return
    }
    if (crossings.length !== 4) return
    const centerSea = sea.filter(Boolean).length >= 2
    const links = centerSea ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]]
    for (const [a, b] of links) strokeEdge(crossings[a], crossings[b], coastlineColor, 1.15)
  }
  const drawContourCell = (face) => {
    const step = face.contourStep
    if (!(step > 0)) return
    const values = face.displayElevations
    const start = Math.min(...values)
    const end = Math.max(...values)
    const first = Math.ceil(start / step)
    const last = Math.floor(end / step)
    if (last < first) return
    // 屏幕空间梯度越大（坡越陡）线越细，平地则变粗，视觉密度更均匀。
    const lineWidth = contourLineWidth(step, face.screenGradient)
    const stride = Math.max(1, Math.ceil((last - first + 1) / 6))
    for (let index = first; index <= last; index += stride) {
      const level = index * step
      if (level === 0) continue
      const crossings = []
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        const va = values[a] - level
        const vb = values[b] - level
        if (va * vb > 0) continue
        const t = va / (va - vb || 1e-9)
        crossings.push({
          x: face.p[a].x + (face.p[b].x - face.p[a].x) * t,
          y: face.p[a].y + (face.p[b].y - face.p[a].y) * t,
        })
      }
      if (crossings.length === 2) {
        strokeEdge(crossings[0], crossings[1], contourColor, lineWidth)
      } else if (crossings.length === 4) {
        // 鞍点：用面中心高于或低于当前等高线决定连接方式。
        const centerAbove = (values[0] + values[1] + values[2] + values[3]) / 4 >= level
        const links = centerAbove ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]]
        for (const [a, b] of links) strokeEdge(crossings[a], crossings[b], contourColor, lineWidth)
      }
    }
  }
  if (paintTerrain) {
    faces.slice().sort((a, b) => a.order - b.order).forEach(face => {
      // Close-up views retain native samples but avoid shading off-screen faces.
      if (face.p.every(p => p.x < 0) || face.p.every(p => p.x > width) ||
          face.p.every(p => p.y < 0) || face.p.every(p => p.y > height)) return
      gradientPolygon(ctx, face.p, face.colors, 1)
      if (showCoastline && face.seaCorners.some(Boolean) && !face.seaCorners.every(Boolean)) {
        drawCoastlineCell(face)
      }
      if (showContours) drawContourCell(face)
    })
  } else if (showCoastline || showContours) {
    const lines = buildTerrainLineGeometry(grid)
    if (showCoastline) drawLineSegments(ctx, project, lines.coastline, coastlineColor, 1.15)
    if (showContours) drawLineSegments(ctx, project, lines.contours, contourColor, .9)
  }
  drawTerrainAxes(ctx, project, b, grid)

  let anchor = null
  let rayProjector = null
  /** 方向方位线箭头端点与所属声场体的极坐标投影（供地形模式拖拽命中/反解角度）。 */
  let directionArrow = null
  let directionProjector = null
  const anchors = {}
  const rangeBoundaryContours = []
  const rangeBoundarySliceGroups = new Map()
  const rangeBoundaryCache = new WeakMap()
  const fieldLayers = [
    ...(field && source ? [{ id: 'current', field, source, visible: controls.volumeVisible !== false, primary: true }] : []),
    ...(Array.isArray(fields) ? fields : []),
  ]
  // Layers already rendered by the GPU volume pass must not be painted again by
  // the Canvas mesher, otherwise the blocky faces stack over the ray-marched body.
  const gpuLayerIds = new Set(Array.isArray(skipLayerIds) ? skipLayerIds : [])
  const hideVolumeFaces = terrainVolumeHidden(controls)
  for (const fieldLayer of fieldLayers) {
    if (!fieldLayer?.field || !fieldLayer?.source || fieldLayer.visible === false) continue
    const field = fieldLayer.field
    const source = fieldLayer.source
    const { sector, row, col, depth, distance, compassBearings } = field.grid
    const volumeFaces = []
    // 静止时按接口返回的全部距离/深度节点绘制，不做抽稀；拖动/缩放期间临时降采样，
    // 松手后自动恢复完整分辨率，避免交互被数万面片拖慢。
    const radialStep = fullResolution ? 1 : Math.max(1, Math.ceil(Math.max(1, col - 1) / 54))
    const depthStep = fullResolution ? 1 : Math.max(1, Math.ceil(Math.max(1, row - 1) / 44))
    const opacityValue = Number(controls.opacity)
    const opacity = clamp((Number.isFinite(opacityValue) ? opacityValue : 1) / 5, 0, 1)
    const density = clamp(Number(controls.density) || 3, .25, 8)
    const contrast = clamp(Number(controls.contrast) || 2, .5, 3)
    const edgeSharpness = clamp(Number(controls.edgeSharpness) || 1, .5, 4)
    const dbMin = Number.isFinite(Number(controls.dbMin)) ? Number(controls.dbMin) : 60
    const dbMax = Math.max(dbMin + 1, Number(controls.dbMax) || 120)
    const rotations = [controls.rotationX, controls.rotationY, controls.rotationZ].map(value => (Number(value) || 0) * Math.PI / 180)
    const offsets = [controls.moveX, controls.moveY, controls.moveZ].map(value => Number(value) || 0)
    const colorStops = Array.isArray(controls.colorStops) && controls.colorStops.length >= 2
      ? controls.colorStops
      : [[0, [255,40,0]], [1, [0,0,127]]]
    const colorAt = (ratio) => {
      const t = clamp((clamp(ratio, 0, 1) - .5) * contrast + .5, 0, 1)
      for (let i = 0; i < colorStops.length - 1; i++) {
        const [a, ca] = colorStops[i], [z, cz] = colorStops[i + 1]
        if (t > z && i < colorStops.length - 2) continue
        const q = clamp((t - a) / Math.max(.000001, z - a), 0, 1)
        return ca.map((value, channel) => Math.round(value + (cz[channel] - value) * q))
      }
      return colorStops[colorStops.length - 1][1]
    }
    const threeColor = controls.signalExcess?.threeColor === true
    const probabilityFor = (value) => controls.signalExcess?.pd === true
      ? Number(value)
      : standardNormalCdf(Number(value) / Math.max(1e-6, Number(controls.signalExcess?.sigma) || 6)) * 100
    const rotate = (x, y, z) => {
      const [rx, ry, rz] = rotations
      let y1 = y * Math.cos(rx) - z * Math.sin(rx), z1 = y * Math.sin(rx) + z * Math.cos(rx)
      let x2 = x * Math.cos(ry) + z1 * Math.sin(ry), z2 = -x * Math.sin(ry) + z1 * Math.cos(ry)
      return {
        x: x2 * Math.cos(rz) - y1 * Math.sin(rz) + offsets[0],
        y: x2 * Math.sin(rz) + y1 * Math.cos(rz) + offsets[1],
        z: z2 + offsets[2],
      }
    }
    // 地形高程双线性采样：海底裁剪和声场底边都使用同一条连续高程曲线，
    // 避免最近邻网格单元把声场底部切成阶梯或整块缺失。
    const terrainWidth = Math.max(1, Number(grid.width) || 1)
    const terrainHeight = Math.max(1, Number(grid.height) || 1)
    const terrainValues = grid.values
    const terrainLonSpan = Math.max(1e-9, b.east - b.west)
    const terrainLatSpan = Math.max(1e-9, b.north - b.south)
    const elevationAtLonLat = (lon, lat) => {
      if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) return null
      const fx = ((lon - b.west) / terrainLonSpan) * (terrainWidth - 1)
      const fy = ((b.north - lat) / terrainLatSpan) * (terrainHeight - 1)
      const x0 = Math.max(0, Math.min(terrainWidth - 1, Math.floor(fx)))
      const y0 = Math.max(0, Math.min(terrainHeight - 1, Math.floor(fy)))
      const x1 = Math.min(terrainWidth - 1, x0 + 1)
      const y1 = Math.min(terrainHeight - 1, y0 + 1)
      const tx = fx - x0
      const ty = fy - y0
      const corners = [
        [terrainValues[y0 * terrainWidth + x0], (1 - tx) * (1 - ty)],
        [terrainValues[y0 * terrainWidth + x1], tx * (1 - ty)],
        [terrainValues[y1 * terrainWidth + x0], (1 - tx) * ty],
        [terrainValues[y1 * terrainWidth + x1], tx * ty],
      ]
      let sum = 0
      let weight = 0
      for (const [value, w] of corners) {
        if (!Number.isFinite(value) || w <= 0) continue
        sum += value * w
        weight += w
      }
      return weight > 0 ? sum / weight : null
    }
    const polar = (angle, radius, z) => {
      const local = rotate(Math.cos(angle) * radius, Math.sin(angle) * radius, -z)
      const lon = source.lon + local.x / (111320 * Math.cos(source.lat * Math.PI / 180))
      const lat = source.lat + local.y / 110574
      if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) return null
      const floor = elevationAtLonLat(lon, lat)
      if (!Number.isFinite(floor) || floor >= 0 || local.z < floor) return null
      return project(lon, lat, local.z)
    }
    const projectPolar = (angle, radius, depth = 0) => {
      const local = rotate(Math.cos(angle) * radius, Math.sin(angle) * radius, -depth)
      const lon = source.lon + local.x / (111320 * Math.max(.01, Math.cos(source.lat * Math.PI / 180)))
      const lat = source.lat + local.y / 110574
      return project(lon, lat, local.z)
    }
    /** 某极坐标位置的水深（米，正）；陆地/越界返回 null，浅水返回 0。 */
    const terrainWaterDepthAt = (angle, radius) => {
      const local = rotate(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
      const lon = source.lon + local.x / (111320 * Math.max(.01, Math.cos(source.lat * Math.PI / 180)))
      const lat = source.lat + local.y / 110574
      const elevation = elevationAtLonLat(lon, lat)
      if (!Number.isFinite(elevation)) return null
      return elevation >= 0 ? 0 : -elevation
    }
    if (fieldLayer.primary) rayProjector = projectPolar

    // 裁剪体：每个声场体都沿自己的方向方位线裁掉半个体，并在切边补出 TL 竖直切面。
    const directionTargetId = directionLine?.layerId
    const isDirectionLayer = directionTargetId ? fieldLayer.id === directionTargetId : fieldLayer.primary
    const layerDirectionLine = Array.isArray(directionLines)
      ? directionLines.find(line => String(line?.layerId || line?.routeId || '') === String(fieldLayer.id))
      : null
    const clipAzimuthDeg = Number(layerDirectionLine?.azimuthDeg ?? directionLine?.azimuthDeg)
    const clipAngle = controls.clipBody === true && Number.isFinite(clipAzimuthDeg)
      ? clipAzimuthDeg * Math.PI / 180
      : null
    const isRemovedAngle = (angle) => {
      if (clipAngle == null) return false
      const d = Math.atan2(Math.sin(angle - clipAngle), Math.cos(angle - clipAngle))
      // 保留 [箭头方位, 箭头方位+180°] 的半个圆柱。
      return d < -1e-6
    }

    const axisNodes = (count, step) => {
      const nodes = []
      for (let index = 0; index < count; index += step) nodes.push(index)
      if (nodes[nodes.length - 1] !== count - 1) nodes.push(count - 1)
      return nodes
    }
    const radialNodes = axisNodes(col, radialStep)
    const depthNodes = axisNodes(row, depthStep)
    const wrapSector = index => ((index % sector) + sector) % sector
    const unwrapNear = (angle, reference) => {
      let result = angle
      while (result - reference > Math.PI) result -= Math.PI * 2
      while (result - reference < -Math.PI) result += Math.PI * 2
      return result
    }
    const centerAngles = Array.from({ length: sector }, (_, index) =>
      (90 - (compassBearings[index] ?? index * 360 / sector)) * Math.PI / 180
    )
    // boundaryAngles[s] 是扇区 s 与前一扇区的公共边，保证相邻面真正共边而非互相覆盖。
    const boundaryAngles = centerAngles.map((center, index) => {
      const previous = unwrapNear(centerAngles[wrapSector(index - 1)], center)
      return (previous + center) / 2
    })
    const rawTl = (s, z, r) => {
      const si = wrapSector(s)
      const zi = Math.max(0, Math.min(row - 1, Math.round(z)))
      const ri = Math.max(0, Math.min(col - 1, Math.round(r)))
      if (field.isBelowSeabed(si, zi, ri)) return NaN
      const value = field.at(si, zi, ri)
      return Number.isFinite(value) ? value : NaN
    }
    const averageFiniteIntensity = (...values) => {
      const valid = values.filter(Number.isFinite)
      if (!valid.length) return NaN
      const intensity = valid.reduce((sum, value) => sum + Math.pow(10, -value / 10), 0) / valid.length
      return intensity > 0 ? -10 * Math.log10(intensity) : NaN
    }
    // 公共角边在声强域取两侧扇区均值；相邻表面使用完全相同的边界 TL 值。
    const boundaryTl = (boundary, z, r) => averageFiniteIntensity(
      rawTl(boundary - 1, z, r),
      rawTl(boundary, z, r)
    )
    const boundaryTlAtDepth = (boundary, z, r) => {
      const lo = Math.floor(clamp(z, 0, row - 1))
      const hi = Math.min(row - 1, lo + 1)
      const a = boundaryTl(boundary, lo, r)
      const bValue = boundaryTl(boundary, hi, r)
      if (!Number.isFinite(a)) return bValue
      if (!Number.isFinite(bValue)) return a
      return a + (bValue - a) * (z - lo)
    }
    const angularTl = (sectorIndex, t, z, r) => {
      // 原始节点检查模式下，一个真实方位负责其中心两侧的整个角区，不做方位混合。
      if (controls.strictNearest === true) return rawTl(sectorIndex, z, r)
      const a = boundaryTlAtDepth(sectorIndex, z, r)
      const bValue = boundaryTlAtDepth(sectorIndex + 1, z, r)
      return interpolateTlDbByIntensity(a, bValue, t)
    }
    const depthAt = index => {
      const z = clamp(index, 0, row - 1)
      const lo = Math.floor(z)
      const hi = Math.min(row - 1, lo + 1)
      return Number(depth[lo]) + (Number(depth[hi]) - Number(depth[lo])) * (z - lo)
    }
    const skipVolumeFaces = hideVolumeFaces
      || (fieldLayer.primary && skipPrimaryVolume)
      || gpuLayerIds.has(fieldLayer.id)
    const pushFace = (points, values, baseAlpha) => {
      if (skipVolumeFaces) return
      if (points.some(point => !point) || values.some(value => !Number.isFinite(value))) return
      if (threeColor) {
        const probabilities = values.map(probabilityFor)
        const meanProbability = probabilities.reduce((sum, value) => sum + value, 0) / probabilities.length
        const classColor = detectionClassColor(meanProbability)
        if (!classColor) return
        const alpha = clamp(baseAlpha * density, .12, .98).toFixed(3)
        volumeFaces.push({
          p: points,
          colors: values.map(() => classColor),
          alpha,
          order: points.reduce((sum, point) => sum + point.order, 0) / points.length,
        })
        return
      }
      const ratios = values.map(value => clamp((value - dbMin) / (dbMax - dbMin), 0, 1))
      const colors = ratios.map(colorAt)
      const meanRatio = ratios.reduce((sum, value) => sum + value, 0) / ratios.length
      const valueOpacity = Math.pow(1 - meanRatio * .42, edgeSharpness)
      const alpha = clamp(baseAlpha * valueOpacity * density, .12, .98).toFixed(3)
      volumeFaces.push({
        p: points,
        colors,
        alpha,
        order: points.reduce((sum, point) => sum + point.order, 0) / points.length,
      })
    }
    const sectorGeometry = (s) => {
      const a0 = boundaryAngles[s]
      const a1 = unwrapNear(boundaryAngles[wrapSector(s + 1)], a0)
      const subdivisions = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 18)))
      return { a0, a1, subdivisions }
    }

    if (!skipVolumeFaces) {
    // 顶面：只绘制一个由共享顶点连接的 TL 表面，不再堆叠独立水平圆盘。
    // 信号余量场在目标最小深度取顶面；普通场仍在 0 m（海面）取顶面。
    const topZ = Number.isFinite(field.topDepthIndex) ? clamp(field.topDepthIndex, 0, row - 1) : 0
    for (let s = 0; s < sector; s++) {
      const { a0, a1, subdivisions } = sectorGeometry(s)
      for (let subdivision = 0; subdivision < subdivisions; subdivision++) {
        const t0 = subdivision / subdivisions
        const t1 = (subdivision + 1) / subdivisions
        const angle0 = a0 + (a1 - a0) * t0
        const angle1 = a0 + (a1 - a0) * t1
        if (isRemovedAngle((angle0 + angle1) / 2)) continue
        for (let radial = 0; radial < radialNodes.length - 1; radial++) {
          const r0 = radialNodes[radial]
          const r1 = radialNodes[radial + 1]
          pushFace([
            polar(angle0, distance[r0], depthAt(topZ)),
            polar(angle1, distance[r0], depthAt(topZ)),
            polar(angle1, distance[r1], depthAt(topZ)),
            polar(angle0, distance[r1], depthAt(topZ)),
          ], [
            angularTl(s, t0, topZ, r0), angularTl(s, t1, topZ, r0),
            angularTl(s, t1, topZ, r1), angularTl(s, t0, topZ, r1),
          ], .52 + opacity * .38)
        }
      }
    }

    // 地形贴合：声场底边不再按离散深度层整块裁剪，而是沿双线性采样的真实
    // 海底高程连续收边。这样海山/陡坡处不会出现矩形缺口或阶梯。
    const outerR = col - 1
    const maxTlDepthM = depthAt(row - 1)
    const terrainAngleStep = Math.PI / 30
    const bottomRadialNodes = radialNodes
    const wallSegments = Math.max(2, depthNodes.length - 1)
    const depthIndexNearest = (depthM) => {
      let best = 0
      let bestDiff = Infinity
      for (let index = 0; index < row; index++) {
        const diff = Math.abs((Number(depth[index]) || 0) - depthM)
        if (diff < bestDiff) { bestDiff = diff; best = index }
      }
      return best
    }
    // 在声场底部取当前角度/距离列上仍有效的 TL；地形比 Bellhop 海深更深时
    // 向浅处回退，避免把缺失值当成有效声场。
    const bottomTl = (s, t, depthM, r) => {
      const start = depthIndexNearest(depthM)
      for (let z = start; z >= 0; z--) {
        const value = angularTl(s, t, z, r)
        if (Number.isFinite(value)) return value
      }
      for (let z = start + 1; z < row; z++) {
        const value = angularTl(s, t, z, r)
        if (Number.isFinite(value)) return value
      }
      return NaN
    }
    const bottomDepthAt = (angle, radius) => {
      const waterDepth = terrainWaterDepthAt(angle, radius)
      if (!Number.isFinite(waterDepth)) return null
      return Math.min(waterDepth, maxTlDepthM)
    }

    // 外侧壁：从海面一直连到该方位的真实海底深度，底边连续变化。
    for (let s = 0; s < sector; s++) {
      const { a0, a1 } = sectorGeometry(s)
      const subdivisions = Math.max(1, Math.ceil(Math.abs(a1 - a0) / terrainAngleStep))
      for (let subdivision = 0; subdivision < subdivisions; subdivision++) {
        const t0 = subdivision / subdivisions
        const t1 = (subdivision + 1) / subdivisions
        const angle0 = a0 + (a1 - a0) * t0
        const angle1 = a0 + (a1 - a0) * t1
        if (isRemovedAngle((angle0 + angle1) / 2)) continue
        const bottom0 = bottomDepthAt(angle0, distance[outerR])
        const bottom1 = bottomDepthAt(angle1, distance[outerR])
        if (bottom0 == null || bottom1 == null) continue
        if (bottom0 <= 0 && bottom1 <= 0) continue
        for (let segment = 0; segment < wallSegments; segment++) {
          const f0 = segment / wallSegments
          const f1 = (segment + 1) / wallSegments
          const z00 = bottom0 * f0
          const z01 = bottom0 * f1
          const z10 = bottom1 * f0
          const z11 = bottom1 * f1
          pushFace([
            projectPolar(angle0, distance[outerR], z00),
            projectPolar(angle1, distance[outerR], z10),
            projectPolar(angle1, distance[outerR], z11),
            projectPolar(angle0, distance[outerR], z01),
          ], [
            bottomTl(s, t0, z00, outerR), bottomTl(s, t1, z10, outerR),
            bottomTl(s, t1, z11, outerR), bottomTl(s, t0, z01, outerR),
          ], .32 + opacity * .42)
        }
      }
    }

    // 底面：直接铺在真实海底高程上，四角各自跟随水深，避免整面丢弃。
    for (let s = 0; s < sector; s++) {
      const { a0, a1 } = sectorGeometry(s)
      const subdivisions = Math.max(1, Math.ceil(Math.abs(a1 - a0) / terrainAngleStep))
      for (let subdivision = 0; subdivision < subdivisions; subdivision++) {
        const t0 = subdivision / subdivisions
        const t1 = (subdivision + 1) / subdivisions
        const angle0 = a0 + (a1 - a0) * t0
        const angle1 = a0 + (a1 - a0) * t1
        if (isRemovedAngle((angle0 + angle1) / 2)) continue
        for (let radial = 0; radial < bottomRadialNodes.length - 1; radial++) {
          const r0 = bottomRadialNodes[radial]
          const r1 = bottomRadialNodes[radial + 1]
          const d00 = bottomDepthAt(angle0, distance[r0])
          const d10 = bottomDepthAt(angle1, distance[r0])
          const d11 = bottomDepthAt(angle1, distance[r1])
          const d01 = bottomDepthAt(angle0, distance[r1])
          if ([d00, d10, d11, d01].some(value => value == null)) continue
          if (Math.max(d00, d10, d11, d01) <= 0) continue
          pushFace([
            projectPolar(angle0, distance[r0], d00),
            projectPolar(angle1, distance[r0], d10),
            projectPolar(angle1, distance[r1], d11),
            projectPolar(angle0, distance[r1], d01),
          ], [
            bottomTl(s, t0, d00, r0), bottomTl(s, t1, d10, r0),
            bottomTl(s, t1, d11, r1), bottomTl(s, t0, d01, r1),
          ], .22 + opacity * .28)
        }
      }
    }

    // 沿半体的两条切边补出传播损失切面。
    if (clipAngle != null) {
      const sectorForAngle = (angle) => {
        let best = 0
        let bestDiff = Infinity
        for (let index = 0; index < sector; index++) {
          const diff = Math.abs(Math.atan2(
            Math.sin(angle - centerAngles[index]),
            Math.cos(angle - centerAngles[index])
          ))
          if (diff < bestDiff) {
            bestDiff = diff
            best = index
          }
        }
        return best
      }
      for (const boundaryAngle of [clipAngle, clipAngle + Math.PI]) {
        const s = sectorForAngle(boundaryAngle)
        for (let layer = 0; layer < depthNodes.length - 1; layer++) {
          const z0 = depthNodes[layer]
          const z1 = depthNodes[layer + 1]
          for (let radial = 0; radial < radialNodes.length - 1; radial++) {
            const r0 = radialNodes[radial]
            const r1 = radialNodes[radial + 1]
            pushFace([
              polar(boundaryAngle, distance[r0], depthAt(z0)),
              polar(boundaryAngle, distance[r1], depthAt(z0)),
              polar(boundaryAngle, distance[r1], depthAt(z1)),
              polar(boundaryAngle, distance[r0], depthAt(z1)),
            ], [
              rawTl(s, z0, r0), rawTl(s, z0, r1),
              rawTl(s, z1, r1), rawTl(s, z1, r0),
            ], .5 + opacity * .3)
          }
        }
      }
    }

    volumeFaces.sort((a, bValue) => a.order - bValue.order)
      .forEach(face => gradientPolygon(ctx, face.p, face.colors, face.alpha))
    }
    if (controls.rangeRings) {
      // 距离环始终表示 Pd50；信号余量开关只改变体着色，不改变边界几何。
      const ringPd = controls.rangeRingPd
      const pdBoundary = Number.isFinite(Number(ringPd?.offset))
      const sliceBearing = Number(fieldLayer.sliceBearingDeg)
      const isTrailSlice = pdBoundary && Number.isFinite(sliceBearing)
      let selectedSectors = null
      if (isTrailSlice) {
        // 留迹切面的法线沿航线，切面本身沿横向；固定取航线右侧方向，
        // 因而每个 1 海里/0.1 海里切面只贡献一个 Pd50 最外点。
        const targetCompass = ((sliceBearing + 90) % 360 + 360) % 360
        let nearest = 0
        let nearestDelta = Infinity
        for (let index = 0; index < sector; index += 1) {
          const compass = Number(compassBearings[index] ?? index * 360 / sector)
          const delta = Math.abs(((compass - targetCompass + 540) % 360) - 180)
          if (delta < nearestDelta) { nearestDelta = delta; nearest = index }
        }
        selectedSectors = [nearest]
      }
      const cacheKey = `pd50:${Number(ringPd?.offset)}:${Number(ringPd?.low)}:${Number(ringPd?.high)}:${selectedSectors?.join(',') || 'swept'}`
      let fieldCache = rangeBoundaryCache.get(field)
      if (!fieldCache) { fieldCache = new Map(); rangeBoundaryCache.set(field, fieldCache) }
      let samples = fieldCache.get(cacheKey)
      if (!samples) {
        samples = isTrailSlice
          ? fieldOuterBoundarySamples(field, {
              sectorIndices: selectedSectors,
              pdThreshold: 50,
              sigma: Number(ringPd?.sigma) || 6,
            })
          : sweptPd50BoundarySamples(field, {
              offset: ringPd?.offset,
              low: ringPd?.low,
              high: ringPd?.high,
              sigma: ringPd?.sigma,
              strictNearest: controls.strictNearest === true,
            })
        fieldCache.set(cacheKey, samples)
      }
      // 使用固定的 Pd 目标深度顶边，避免开关信号余量后因字段包装不同产生视觉位移。
      const topDepth = Number.isFinite(Number(ringPd?.low))
        ? Number(ringPd.low)
        : depthAt(Number.isFinite(field.topDepthIndex) ? field.topDepthIndex : 0)
      if (isTrailSlice) {
        const sample = samples[0]
        const point = sample ? projectPolar(centerAngles[sample.sectorIndex], sample.radiusM, topDepth) : null
        const groupKey = String(fieldLayer.routeId || 'signal-excess-trail')
        if (!rangeBoundarySliceGroups.has(groupKey)) rangeBoundarySliceGroups.set(groupKey, [])
        rangeBoundarySliceGroups.get(groupKey).push({
          point,
          order: Number(fieldLayer.trailDistanceM ?? fieldLayer.trackPointIndex) || 0,
          pdBoundary,
        })
      } else {
        for (const segment of splitSweptBoundarySamples(samples)) {
          const points = segment.samples.map(sample => (
            projectPolar(sample.angleRad, sample.radiusM, topDepth)
          )).filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
          if (points.length >= 2) rangeBoundaryContours.push({ points, closed: segment.closed, pdBoundary })
        }
      }
    }
    if (fieldLayer.primary && Array.isArray(rayScene?.motions) && rayScene.motions.length) {
      const rayAngle = (Number(rayScene.azimuthDeg) || 0) * Math.PI / 180
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const projectPoints = (points) => {
        const out = []
        for (const p of points) {
          const pt = projectPolar(rayAngle, Number(p?.[0]) || 0, Number(p?.[1]) || 0)
          if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) out.push(pt)
        }
        return out
      }
      const strokePath = (pts) => {
        ctx.beginPath()
        pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))
        ctx.stroke()
      }
      const layers = [
        { width: 6, factor: 0.13, blur: 9 },
        { width: 2.8, factor: 0.45, blur: 5 },
        { width: 1.3, factor: 0.95, blur: 0 },
      ]
      for (const motion of rayScene.motions) {
        const path = motion?.path
        const tail = motion?.tail
        const head = motion?.head
        // 1) 淡显完整已走路径（生长轨迹）。
        if (Array.isArray(path) && path.length > 1) {
          const pts = projectPoints(path)
          if (pts.length > 1) {
            ctx.strokeStyle = 'rgba(255,255,255,0.18)'
            ctx.lineWidth = 1.2
            strokePath(pts)
          }
        }
        // 2) 头部三层光晕拖尾。
        if (Array.isArray(tail) && tail.length > 1) {
          const pts = tail.map(n => projectPolar(rayAngle, Number(n?.point?.[0]) || 0, Number(n?.point?.[1]) || 0))
            .filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))
          if (pts.length > 1) {
            const tailPoint = pts[0]
            const headPoint = pts[pts.length - 1]
            for (const layer of layers) {
              const gradient = ctx.createLinearGradient(tailPoint.x, tailPoint.y, headPoint.x, headPoint.y)
              gradient.addColorStop(0, 'rgba(255,255,255,0)')
              gradient.addColorStop(0.62, `rgba(255,255,255,${(layer.factor * 0.5).toFixed(3)})`)
              gradient.addColorStop(1, `rgba(255,255,255,${layer.factor.toFixed(3)})`)
              ctx.strokeStyle = gradient
              ctx.lineWidth = layer.width
              ctx.shadowColor = 'rgba(200,240,255,0.85)'
              ctx.shadowBlur = layer.blur
              strokePath(pts)
            }
            ctx.shadowBlur = 0
          }
        }
        // 3) 发光头点：径向光斑 + 白色核心。
        if (head) {
          const hp = projectPolar(rayAngle, Number(head?.[0]) || 0, Number(head?.[1]) || 0)
          if (hp && Number.isFinite(hp.x) && Number.isFinite(hp.y)) {
            const radius = 3.5
            const radial = ctx.createRadialGradient(hp.x, hp.y, 0, hp.x, hp.y, radius * 5)
            radial.addColorStop(0, 'rgba(255,255,255,0.9)')
            radial.addColorStop(0.28, 'rgba(200,240,255,0.5)')
            radial.addColorStop(1, 'rgba(200,240,255,0)')
            ctx.fillStyle = radial
            ctx.beginPath()
            ctx.arc(hp.x, hp.y, radius * 5, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = 'rgba(255,255,255,0.96)'
            ctx.beginPath()
            ctx.arc(hp.x, hp.y, Math.max(1.3, radius * 0.4), 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }
      ctx.restore()
    }
    // 方向方位线由 AUV 叠加层统一绘制（支持多个声场各自一条）；这里只记录
    // 当前活动声场的箭头端点，供拖拽命中与角度反解使用，避免重复绘制。
    if (isDirectionLayer && directionLine?.visible !== false) {
      const directionAzimuth = Number(layerDirectionLine?.azimuthDeg ?? directionLine?.azimuthDeg)
      const maxRadius = Number(layerDirectionLine?.radiusM)
        || Math.max(...distance.map(Number).filter(Number.isFinite), 0)
      if (Number.isFinite(directionAzimuth) && maxRadius > 0) {
        const directionAngle = directionAzimuth * Math.PI / 180
        const start = projectPolar(directionAngle, 0, 0)
        const end = projectPolar(directionAngle, maxRadius, 0)
        if ([start?.x, start?.y, end?.x, end?.y].every(Number.isFinite)) {
          directionArrow = { start, tip: end, azimuthDeg: directionAzimuth, maxRadius }
          directionProjector = projectPolar
        }
      }
    }
    if (source.lon >= b.west && source.lon <= b.east && source.lat >= b.south && source.lat <= b.north) {
      const layerAnchor = project(source.lon, source.lat, -source.depth)
      anchors[fieldLayer.id || `layer-${Object.keys(anchors).length}`] = { x: layerAnchor.x, y: layerAnchor.y }
      if (fieldLayer.primary) anchor = layerAnchor
      if (showSourceMarkers) {
        const markerColor = fieldLayer.accent || '#00ffc2'
        ctx.fillStyle = markerColor; ctx.shadowColor = markerColor; ctx.shadowBlur = 12
        ctx.beginPath(); ctx.arc(layerAnchor.x, layerAnchor.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0
      }
    }
  }
  if (controls.rangeRings && (rangeBoundaryContours.length || rangeBoundarySliceGroups.size)) {
    ctx.save()
    ctx.strokeStyle = 'rgba(102,226,255,.78)'
    ctx.fillStyle = '#9feeff'
    ctx.setLineDash([4, 4])
    ctx.lineWidth = 1.25
    const strokePoints = (points, closed = false) => {
      if (!points.length) return
      ctx.beginPath()
      points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
      if (closed) ctx.closePath()
      ctx.stroke()
    }
    rangeBoundaryContours.forEach(contour => strokePoints(contour.points, contour.closed))
    for (const entries of rangeBoundarySliceGroups.values()) {
      entries.sort((a, bValue) => a.order - bValue.order)
      let segment = []
      const flush = () => {
        if (segment.length > 1) strokePoints(segment)
        for (const point of segment) {
          ctx.beginPath(); ctx.arc(point.x, point.y, 1.8, 0, Math.PI * 2); ctx.fill()
        }
        segment = []
      }
      for (const entry of entries) {
        if (!entry.point || !Number.isFinite(entry.point.x) || !Number.isFinite(entry.point.y)) {
          flush()
          continue
        }
        segment.push(entry.point)
      }
      flush()
    }
    const labelPoint = rangeBoundaryContours[0]?.points?.[0]
      || [...rangeBoundarySliceGroups.values()].flat().find(entry => entry.point)?.point
    if (labelPoint) {
      const label = 'Pd 50% 外边界'
      ctx.setLineDash([])
      ctx.font = '9px ui-monospace, monospace'
      const labelWidth = ctx.measureText(label).width
      ctx.fillStyle = 'rgba(4,20,32,.82)'
      ctx.fillRect(labelPoint.x - 3, labelPoint.y - 9, labelWidth + 6, 12)
      ctx.fillStyle = '#9feeff'
      ctx.fillText(label, labelPoint.x, labelPoint.y)
    }
    ctx.restore()
  }
  if (!anchor && source && source.lon >= b.west && source.lon <= b.east && source.lat >= b.south && source.lat <= b.north) {
    anchor = project(source.lon, source.lat, -source.depth)
    if (showSourceMarkers) {
      ctx.fillStyle = '#00ffc2'
      ctx.beginPath(); ctx.arc(anchor.x, anchor.y, 4, 0, Math.PI * 2); ctx.fill()
    }
  }
  const hasReceiverRoutes = Array.isArray(receiverRoutes) && receiverRoutes.length > 0
  const receiverList = hasReceiverRoutes
    ? []
    : (Array.isArray(receivers) && receivers.length
      ? receivers
      : (receiver ? [receiver] : []))
  // 测量点按侧栏顺序组成接收器移动航迹；先画带方向箭头的连线，再叠加
  // “测量1/2…”定位针，使多点不再被误解为互不相关的静态接收器。
  const receiverTrackPoints = receiverList.map((item, index) => {
    const lon = Number(item?.lon)
    const lat = Number(item?.lat)
    const depth = Number(item?.depthM)
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(depth)) return null
    if (!(lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north)) return null
    return { index, item, point: project(lon, lat, -depth) }
  }).filter(Boolean)
  if (receiverTrackPoints.length > 1) {
    ctx.save()
    ctx.strokeStyle = 'rgba(65,230,192,.92)'
    ctx.fillStyle = '#7dffdf'
    ctx.lineWidth = 2.2
    ctx.setLineDash([8, 5])
    ctx.shadowColor = 'rgba(73,230,139,.8)'
    ctx.shadowBlur = 7
    ctx.beginPath()
    ctx.moveTo(receiverTrackPoints[0].point.x, receiverTrackPoints[0].point.y)
    for (const trackPoint of receiverTrackPoints.slice(1)) {
      ctx.lineTo(trackPoint.point.x, trackPoint.point.y)
    }
    ctx.stroke()
    ctx.setLineDash([])
    ctx.shadowBlur = 0
    for (let index = 1; index < receiverTrackPoints.length; index += 1) {
      const start = receiverTrackPoints[index - 1].point
      const end = receiverTrackPoints[index].point
      const dx = end.x - start.x
      const dy = end.y - start.y
      const length = Math.hypot(dx, dy)
      if (length < 14) continue
      const ux = dx / length
      const uy = dy / length
      const nx = -uy
      const ny = ux
      const x = start.x + dx * 0.58
      const y = start.y + dy * 0.58
      ctx.beginPath()
      ctx.moveTo(x + ux * 7, y + uy * 7)
      ctx.lineTo(x - ux * 5 + nx * 4, y - uy * 5 + ny * 4)
      ctx.lineTo(x - ux * 5 - nx * 4, y - uy * 5 - ny * 4)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
  for (const [index, item] of receiverList.entries()) {
    const lon = Number(item?.lon)
    const lat = Number(item?.lat)
    const depth = Number(item?.depthM)
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(depth)) continue
    if (!(lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north)) continue
    const p = project(lon, lat, -depth)
    const isActive = Boolean(activeReceiverId && item.id === activeReceiverId)
    const nowMs = globalThis.performance?.now?.() ?? Date.now()
    // 水波纹使用 4.2 s 周期慢速扩散；定位针尖端固定在接收坐标。
    const pulse = (nowMs % 4200) / 4200
    ctx.save()
    for (let ring = 0; ring < 3; ring += 1) {
      const progress = (pulse + ring / 3) % 1
      const radius = 5 + progress * 19
      ctx.strokeStyle = `rgba(73,230,139,${(0.58 * (1 - progress)).toFixed(3)})`
      ctx.lineWidth = 1.8 - progress * 0.8
      ctx.beginPath()
      ctx.ellipse(p.x, p.y, radius, Math.max(2.5, radius * 0.42), 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    const pinCenterY = p.y - 12
    ctx.fillStyle = isActive ? '#7dffdf' : '#41e6c0'
    ctx.strokeStyle = '#e7fffb'
    ctx.lineWidth = isActive ? 1.5 : 1
    ctx.shadowColor = '#49e68b'
    ctx.shadowBlur = isActive ? 12 : 9
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.bezierCurveTo(p.x - 2, p.y - 4, p.x - 7, p.y - 7, p.x - 7, pinCenterY)
    ctx.arc(p.x, pinCenterY, 7, Math.PI, 0)
    ctx.bezierCurveTo(p.x + 7, p.y - 7, p.x + 2, p.y - 4, p.x, p.y)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#073d49'
    ctx.beginPath(); ctx.arc(p.x, pinCenterY, 2.4, 0, Math.PI * 2); ctx.fill()
    // 与侧栏测量航迹表格一致：地形上的测量点也标注“测量 1/2…”。
    ctx.shadowBlur = 0
    ctx.font = "600 10px 'Microsoft YaHei', sans-serif"
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = isActive ? '#d9fff6' : '#a9e8d5'
    ctx.fillText(`测量${index + 1}`, p.x, pinCenterY - 13)
    ctx.restore()
  }
  if (hasReceiverRoutes) {
    // 每条测量航线独立绘制成带方向箭头的虚线接收航迹，并在航线起点标注编号。
    receiverRoutes.forEach((route, routeIndex) => {
      const points = (Array.isArray(route?.points) ? route.points : [])
        .map(item => {
          const lon = Number(item?.lon)
          const lat = Number(item?.lat)
          const depth = Number(item?.depthM)
          if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(depth)) return null
          if (!(lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north)) return null
          return { lon, lat, depthM: depth, point: project(lon, lat, -depth) }
        })
        .filter(Boolean)
      if (!points.length) return
      const isActive = Boolean(activeReceiverId && String(route?.id || '') === String(activeReceiverId))
      if (points.length > 1) {
        ctx.save()
        ctx.strokeStyle = isActive ? 'rgba(125,255,223,.96)' : 'rgba(65,230,192,.8)'
        ctx.fillStyle = isActive ? '#7dffdf' : '#41e6c0'
        ctx.lineWidth = isActive ? 2.6 : 2
        ctx.setLineDash([8, 5])
        ctx.shadowColor = 'rgba(73,230,139,.8)'
        ctx.shadowBlur = 7
        ctx.beginPath()
        ctx.moveTo(points[0].point.x, points[0].point.y)
        for (const trackPoint of points.slice(1)) {
          ctx.lineTo(trackPoint.point.x, trackPoint.point.y)
        }
        ctx.stroke()
        ctx.setLineDash([])
        ctx.shadowBlur = 0
        for (let index = 1; index < points.length; index += 1) {
          const start = points[index - 1].point
          const end = points[index].point
          const dx = end.x - start.x
          const dy = end.y - start.y
          const length = Math.hypot(dx, dy)
          if (length < 14) continue
          const ux = dx / length
          const uy = dy / length
          const nx = -uy
          const ny = ux
          const x = start.x + dx * 0.58
          const y = start.y + dy * 0.58
          ctx.beginPath()
          ctx.moveTo(x + ux * 7, y + uy * 7)
          ctx.lineTo(x - ux * 5 + nx * 4, y - uy * 5 + ny * 4)
          ctx.lineTo(x - ux * 5 - nx * 4, y - uy * 5 - ny * 4)
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }
      for (const item of points) {
        const p = item.point
        ctx.save()
        ctx.fillStyle = isActive ? '#7dffdf' : '#41e6c0'
        ctx.strokeStyle = '#e7fffb'
        ctx.lineWidth = 1
        ctx.shadowColor = '#49e68b'
        ctx.shadowBlur = 6
        ctx.beginPath()
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }
      const start = points[0].point
      ctx.save()
      ctx.font = "600 10px 'Microsoft YaHei', sans-serif"
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const label = `测量航线 ${routeIndex + 1}`
      const labelWidth = ctx.measureText(label).width + 10
      const labelHeight = 17
      const labelX = Math.max(labelWidth / 2 + 3, Math.min(width - labelWidth / 2 - 3, start.x))
      const labelY = start.y - 16
      ctx.fillStyle = 'rgba(5, 24, 38, 0.82)'
      ctx.fillRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight)
      ctx.strokeStyle = 'rgba(73,230,139,.7)'
      ctx.lineWidth = 1
      ctx.strokeRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight)
      ctx.fillStyle = isActive ? '#d9fff6' : '#a9e8d5'
      ctx.fillText(label, labelX, labelY)
      ctx.restore()
    })
  }
  const selectedRayProjector = rayProjectorForSource(raySource)
  if (selectedRayProjector) rayProjector = selectedRayProjector
  return {
    points, anchor, anchors, faces, project, mesh, lighting,
    projectPolar: rayProjector,
    directionArrow,
    directionProjector,
  }
}

const AXIS_TICKS = 6
const AXIS_TICK_HALF = 4.5

function formatAxisLon(value) {
  const raw = Number(value)
  const number = ((raw + 180) % 360 + 360) % 360 - 180
  const absolute = Math.abs(number)
  if (absolute < 0.005) return '0.00°'
  if (Math.abs(absolute - 180) < 0.005) return '180.00°'
  return `${absolute.toFixed(2)}°${number >= 0 ? 'E' : 'W'}`
}

function formatAxisLat(value) {
  return `${Math.abs(value).toFixed(2)}°${value >= 0 ? 'N' : 'S'}`
}

function formatAxisDepth(value) {
  return `${Math.round(Math.abs(value)).toLocaleString('en-US')} m`
}

/**
 * 区域地形的三维参考轴。
 *
 * 原点取选区左下角（西/南）的海面位置；两条水平轴是矩形西南角相邻的
 * 长、宽边在海平面的投影，垂直轴从原点向下表示水深。三条轴各 6 个刻度
 * （含原点），不使用箭头。
 */
function drawTerrainAxes(ctx, project, bounds, grid) {
  const origin = project(bounds.west, bounds.south, 0)
  const east = project(bounds.east, bounds.south, 0)
  const north = project(bounds.west, bounds.north, 0)
  const depthMin = Math.min(0, Number(grid.min) || 0)
  const bottom = project(bounds.west, bounds.south, depthMin)
  const center = project(
    (bounds.west + bounds.east) / 2,
    (bounds.south + bounds.north) / 2,
    0
  )
  const points = [origin, east, north, bottom, center]
  if (!points.every(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))) return

  const axes = [
    {
      to: east,
      labelGap: 18,
      label: t => formatAxisLon(bounds.west + (bounds.east - bounds.west) * t),
    },
    {
      to: north,
      labelGap: 56,
      label: t => formatAxisLat(bounds.south + (bounds.north - bounds.south) * t),
    },
  ]
  if (depthMin < 0) {
    axes.push({
      to: bottom,
      labelGap: 14,
      label: t => formatAxisDepth(depthMin * t),
    })
  }

  ctx.save()
  ctx.lineWidth = 1
  ctx.font = '10px monospace'
  ctx.textBaseline = 'middle'

  for (const axis of axes) {
    const dx = axis.to.x - origin.x
    const dy = axis.to.y - origin.y
    const length = Math.hypot(dx, dy)
    if (length < 3) continue

    ctx.strokeStyle = 'rgba(222, 240, 255, 0.78)'
    ctx.beginPath()
    ctx.moveTo(origin.x, origin.y)
    ctx.lineTo(axis.to.x, axis.to.y)
    ctx.stroke()

    // 屏幕空间外法线：刻度文字始终放在远离地形中心的一侧。
    let nx = -dy / length
    let ny = dx / length
    if ((origin.x - center.x) * nx + (origin.y - center.y) * ny < 0) {
      nx = -nx
      ny = -ny
    }

    for (let i = 0; i < AXIS_TICKS; i += 1) {
      const t = i / (AXIS_TICKS - 1)
      const x = origin.x + dx * t
      const y = origin.y + dy * t

      ctx.strokeStyle = 'rgba(235, 248, 255, 0.95)'
      ctx.beginPath()
      ctx.moveTo(x - nx * AXIS_TICK_HALF, y - ny * AXIS_TICK_HALF)
      ctx.lineTo(x + nx * AXIS_TICK_HALF, y + ny * AXIS_TICK_HALF)
      ctx.stroke()

      const gap = axis.labelGap + AXIS_TICK_HALF
      const lx = x + nx * gap
      const ly = y + ny * gap
      ctx.fillStyle = '#d9efff'
      ctx.shadowColor = 'rgba(0, 12, 24, 0.9)'
      ctx.shadowBlur = 3
      if (Math.abs(nx) > 0.45) {
        ctx.textAlign = nx > 0 ? 'left' : 'right'
        ctx.fillText(axis.label(t), lx, ly)
      } else {
        ctx.textAlign = 'center'
        ctx.textBaseline = ny > 0 ? 'top' : 'bottom'
        ctx.fillText(axis.label(t), lx, ly)
        ctx.textBaseline = 'middle'
      }
      ctx.shadowBlur = 0
    }
  }

  // 原点为三条轴共用，画一个小圆点强调六刻度中的共同起点。
  ctx.fillStyle = 'rgba(235, 248, 255, 0.95)'
  ctx.beginPath()
  ctx.arc(origin.x, origin.y, 2.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

