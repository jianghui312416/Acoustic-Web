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

export function interpolateTrailSource(from = {}, to = {}, progress = 0) {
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
 * 把已经计算完成的航迹点声场转换成“移动体留迹”快照。
 * 每一段复用起点声场的体纹理，只改变声源中心位置；终点由原始归档层绘制。
 */
export function buildSignalExcessTrailSnapshots(layers = [], {
  minSteps = 8,
  maxSteps = 24,
  maxSnapshots = 96,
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
    routeLayers.sort((a, b) => finite(a.trackPointIndex) - finite(b.trackPointIndex))
    for (let segmentIndex = 0; segmentIndex < routeLayers.length - 1; segmentIndex += 1) {
      const from = routeLayers[segmentIndex]
      const to = routeLayers[segmentIndex + 1]
      if (finite(to.trackPointIndex) !== finite(from.trackPointIndex) + 1) continue
      const segmentKm = distanceM(from.source, to.source) / 1000
      const radiusKm = Math.max(0.1, finite(from.radiusKm, 10))
      const desiredSpacingKm = Math.max(0.25, Math.min(radiusKm * 0.35, segmentKm / minSteps || 1))
      const steps = Math.max(minSteps, Math.min(maxSteps, Math.ceil(segmentKm / desiredSpacingKm)))
      for (let step = 1; step < steps; step += 1) {
        snapshots.push({
          id: `se-trail-${routeId}-${segmentIndex}-${step}`,
          field: from.field,
          texture: from.texture,
          source: interpolateTrailSource(from.source, to.source, step / steps),
          visible: true,
          accent: from.accent,
          routeId,
          segmentIndex,
          allowSharedTexture: true,
          signalExcessTrail: true,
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
