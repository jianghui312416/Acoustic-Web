const EARTH_RADIUS_M = 6371008.8

function finite(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function shortestLongitudeDelta(from, to) {
  return ((finite(to) - finite(from) + 540) % 360) - 180
}

function normalizeLongitude(value) {
  return ((finite(value) + 540) % 360) - 180
}

function distanceM(a = {}, b = {}) {
  const lat1 = finite(a.lat) * Math.PI / 180
  const lat2 = finite(b.lat) * Math.PI / 180
  const dLat = lat2 - lat1
  const dLon = shortestLongitudeDelta(a.lon, b.lon) * Math.PI / 180
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 航段罗盘方位角（正北 0°、顺时针）。用于把留迹体裁成与航线垂直的竖直面。 */
function bearingDeg(a = {}, b = {}) {
  const lat1 = finite(a.lat) * Math.PI / 180
  const lat2 = finite(b.lat) * Math.PI / 180
  const dLon = shortestLongitudeDelta(a.lon, b.lon) * Math.PI / 180
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  const value = Math.atan2(y, x) * 180 / Math.PI
  return ((value % 360) + 360) % 360
}

/** 仅平移声源/切面位置（不改变起点声场数值），用于航段之间的刚性平移。 */
export function translateTrailSource(from = {}, to = {}, progress = 0) {
  const t = Math.max(0, Math.min(1, finite(progress)))
  const fromDepth = finite(from.depth ?? from.depth_m)
  const toDepth = finite(to.depth ?? to.depth_m, fromDepth)
  return {
    lon: normalizeLongitude(finite(from.lon) + shortestLongitudeDelta(from.lon, to.lon) * t),
    lat: finite(from.lat) + (finite(to.lat) - finite(from.lat)) * t,
    depth: fromDepth + (toDepth - fromDepth) * t,
  }
}

/**
 * 把已经计算完成的航迹点声场转换成“移动留迹”快照。
 * 段内只平移起点声场（复用同一份 field / texture，不插值场值）；
 * 中间的平移部分在 GPU 中只保留与航线垂直的竖直切面；
 * 航迹点自身的完整声场体由原始归档层绘制。
 */
export function buildSignalExcessTrailSnapshots(layers = [], {
  minSteps = 8,
  maxSteps = 24,
  maxSnapshots = 96,
  spacingM = 0,
} = {}) {
  const groups = new Map()
  for (const layer of Array.isArray(layers) ? layers : []) {
    const routeId = String(layer?.routeId || '')
    if (!routeId || !layer?.field || !layer?.texture?.data || !layer?.source) continue
    if (!groups.has(routeId)) groups.set(routeId, [])
    groups.get(routeId).push(layer)
  }

  const snapshots = []
  for (const [routeId, routeLayers] of groups) {
    const hasTrailDistance = routeLayers.every(layer => Number.isFinite(Number(layer.trailDistanceM)))
    routeLayers.sort((a, b) => hasTrailDistance
      ? Number(a.trailDistanceM) - Number(b.trailDistanceM)
      : finite(a.trackPointIndex) - finite(b.trackPointIndex))
    for (let segmentIndex = 0; segmentIndex < routeLayers.length - 1; segmentIndex += 1) {
      const from = routeLayers[segmentIndex]
      const to = routeLayers[segmentIndex + 1]
      if (!hasTrailDistance && finite(to.trackPointIndex) !== finite(from.trackPointIndex) + 1) continue
      if (hasTrailDistance && Number(to.trailDistanceM) <= Number(from.trailDistanceM) + 0.01) continue
      const segmentKm = distanceM(from.source, to.source) / 1000
      const radiusKm = Math.max(0.1, finite(from.radiusKm, 10))
      const desiredSpacingKm = Math.max(0.25, Math.min(radiusKm * 0.35, segmentKm / minSteps || 1))
      const requestedSpacingM = finite(spacingM)
      const steps = requestedSpacingM > 0
        ? Math.max(1, Math.min(maxSteps, Math.ceil(segmentKm * 1000 / requestedSpacingM)))
        : Math.max(minSteps, Math.min(maxSteps, Math.ceil(segmentKm / desiredSpacingKm)))
      const segmentBearing = bearingDeg(from.source, to.source)
      for (let step = 1; step < steps; step += 1) {
        snapshots.push({
          id: `se-trail-${routeId}-${segmentIndex}-${step}`,
          field: from.field,
          texture: from.texture,
          source: translateTrailSource(from.source, to.source, step / steps),
          visible: true,
          accent: from.accent,
          routeId,
          segmentIndex,
          allowSharedTexture: true,
          signalExcessTrail: true,
          // 体渲染据此只保留过声源、且与航线垂直的竖直面。
          sliceBearingDeg: segmentBearing,
        })
      }
    }
  }

  const limit = Math.max(1, Math.floor(finite(maxSnapshots, 96)))
  if (snapshots.length <= limit) return snapshots
  if (limit === 1) return [snapshots[0]]
  // 均匀抽样，既保留起点附近，也保留最后一段附近，限制每帧 GPU 绘制次数。
  return Array.from({ length: limit }, (_, index) => (
    snapshots[Math.round(index * (snapshots.length - 1) / (limit - 1))]
  ))
}

/**
 * 把相邻留迹站位合并成连续厚切面。每个航段只需要一次 GPU 体绘制，着色器
 * 会把声源中心处的垂直横截面沿航线挤出到整个区间，替代密集快照的常驻叠加。
 */
export function buildSignalExcessTrailSegments(layers = []) {
  const groups = new Map()
  for (const layer of Array.isArray(layers) ? layers : []) {
    const routeId = String(layer?.routeId || '')
    if (!routeId || !layer?.field || !layer?.texture?.data || !layer?.source) continue
    if (!groups.has(routeId)) groups.set(routeId, [])
    groups.get(routeId).push(layer)
  }

  const segments = []
  for (const [routeId, routeLayers] of groups) {
    const hasTrailDistance = routeLayers.every(layer => Number.isFinite(Number(layer.trailDistanceM)))
    routeLayers.sort((a, b) => hasTrailDistance
      ? Number(a.trailDistanceM) - Number(b.trailDistanceM)
      : finite(a.trackPointIndex) - finite(b.trackPointIndex))
    for (let segmentIndex = 0; segmentIndex < routeLayers.length - 1; segmentIndex += 1) {
      const from = routeLayers[segmentIndex]
      const to = routeLayers[segmentIndex + 1]
      if (!hasTrailDistance && finite(to.trackPointIndex) !== finite(from.trackPointIndex) + 1) continue
      if (hasTrailDistance && Number(to.trailDistanceM) <= Number(from.trailDistanceM) + 0.01) continue
      const lengthM = distanceM(from.source, to.source)
      if (!(lengthM > 0.5)) continue
      segments.push({
        id: `se-trail-segment-${routeId}-${segmentIndex}`,
        field: from.field,
        texture: from.texture,
        source: translateTrailSource(from.source, to.source, 0.5),
        visible: true,
        accent: from.accent,
        routeId,
        segmentIndex,
        allowSharedTexture: true,
        signalExcessTrail: true,
        sliceBearingDeg: bearingDeg(from.source, to.source),
        sliceThicknessM: lengthM,
      })
    }
  }
  return segments
}
