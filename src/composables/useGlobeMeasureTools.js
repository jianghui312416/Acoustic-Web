import { onBeforeUnmount, ref } from 'vue'
import { Cesium } from '@/utils/cesium.js'

const EARTH_RADIUS_M = 6371008.8
const TEMP_COLOR = Cesium.Color.fromCssColorString('#ffd66b')
const RECORD_COLOR = Cesium.Color.fromCssColorString('#57d9f2')

export const GLOBE_MEASURE_DRAW_TOOLS = Object.freeze([
  { id: 'point', label: '点' },
  { id: 'line', label: '折线' },
  { id: 'polygon', label: '多边形' },
  { id: 'rectangle', label: '矩形' },
  { id: 'circle', label: '圆形' },
])

export const GLOBE_MEASURE_SPACE_TOOLS = Object.freeze([
  { id: 'distance', label: '距离' },
  { id: 'area', label: '面积' },
  { id: 'bearing', label: '方位角' },
  { id: 'coordinate', label: '坐标' },
])

const TOOL_LABELS = Object.fromEntries(
  [...GLOBE_MEASURE_DRAW_TOOLS, ...GLOBE_MEASURE_SPACE_TOOLS].map(item => [item.id, item.label]),
)
const FIXED_COUNT = Object.freeze({
  point: 1, coordinate: 1, rectangle: 2, circle: 2, bearing: 2, distance: 2,
})
const MIN_COUNT = Object.freeze({ line: 2, polygon: 3, area: 3 })
const POLYGON_TOOLS = new Set(['polygon', 'rectangle', 'circle', 'area'])

function isPolygonTool(tool) {
  return POLYGON_TOOLS.has(tool)
}

function toCartographic(point) {
  return Cesium.Cartographic.fromDegrees(Number(point.lon), Number(point.lat))
}

function toLonLat(cartographic) {
  return {
    lon: Cesium.Math.toDegrees(cartographic.longitude),
    lat: Cesium.Math.toDegrees(cartographic.latitude),
  }
}

function geodesicDistance(a, b) {
  return new Cesium.EllipsoidGeodesic(toCartographic(a), toCartographic(b)).surfaceDistance
}

function polylineLength(points) {
  let total = 0
  for (let index = 1; index < points.length; index += 1) {
    total += geodesicDistance(points[index - 1], points[index])
  }
  return total
}

function bearingDegrees(a, b) {
  const d = Cesium.Math.toRadians(b.lon - a.lon)
  const latA = Cesium.Math.toRadians(a.lat)
  const latB = Cesium.Math.toRadians(b.lat)
  const y = Math.sin(d) * Math.cos(latB)
  const x = Math.cos(latA) * Math.sin(latB) - Math.sin(latA) * Math.cos(latB) * Math.cos(d)
  return (Cesium.Math.toDegrees(Math.atan2(y, x)) + 360) % 360
}

function polygonArea(points) {
  if (points.length < 3) return 0
  let sum = 0
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % points.length]
    const d = Cesium.Math.negativePiToPi(Cesium.Math.toRadians(b.lon - a.lon))
    sum += d * (2 + Math.sin(Cesium.Math.toRadians(a.lat)) + Math.sin(Cesium.Math.toRadians(b.lat)))
  }
  const value = Math.abs(sum) * EARTH_RADIUS_M * EARTH_RADIUS_M / 2
  return Math.min(value, 4 * Math.PI * EARTH_RADIUS_M * EARTH_RADIUS_M - value)
}

function rectangleCorners(a, b) {
  const delta = Cesium.Math.negativePiToPi(Cesium.Math.toRadians(b.lon - a.lon))
  const east = Cesium.Math.toDegrees(Cesium.Math.toRadians(a.lon) + delta)
  return [
    { lon: a.lon, lat: a.lat },
    { lon: east, lat: a.lat },
    { lon: east, lat: b.lat },
    { lon: a.lon, lat: b.lat },
  ]
}

function circlePoints(center, edge, segments = 96) {
  const radius = geodesicDistance(center, edge) / EARTH_RADIUS_M
  const lat = Cesium.Math.toRadians(center.lat)
  const lon = Cesium.Math.toRadians(center.lon)
  const points = []
  for (let index = 0; index < segments; index += 1) {
    const angle = (index * 2 * Math.PI) / segments
    const pointLat = Math.asin(
      Math.sin(lat) * Math.cos(radius) + Math.cos(lat) * Math.sin(radius) * Math.cos(angle),
    )
    const pointLon = lon + Math.atan2(
      Math.sin(angle) * Math.sin(radius) * Math.cos(lat),
      Math.cos(radius) - Math.sin(lat) * Math.sin(pointLat),
    )
    points.push({
      lon: Cesium.Math.toDegrees(Cesium.Math.negativePiToPi(pointLon)),
      lat: Cesium.Math.toDegrees(pointLat),
    })
  }
  return points
}

function measureShape(tool, points) {
  if (points.length >= 2 && tool === 'rectangle') return rectangleCorners(points[0], points[1])
  if (points.length >= 2 && tool === 'circle') return circlePoints(points[0], points[1])
  return points
}

function formatDistance(meters) {
  const value = Number(meters) || 0
  return value >= 1000 ? `${(value / 1000).toFixed(3)} km` : `${value.toFixed(2)} m`
}

function formatArea(squareMeters) {
  const value = Number(squareMeters) || 0
  return value >= 1e6 ? `${(value / 1e6).toFixed(3)} km²` : `${value.toFixed(2)} m²`
}

function measureSummary(tool, points) {
  if (!points.length) return ''
  if (tool === 'point' || tool === 'coordinate') {
    return `经度 ${points[0].lon.toFixed(6)}°\n纬度 ${points[0].lat.toFixed(6)}°`
  }
  if (points.length < 2) return ''
  if (tool === 'bearing') {
    return `方位角 ${bearingDegrees(points[0], points[1]).toFixed(2)}°\n距离 ${formatDistance(geodesicDistance(points[0], points[1]))}`
  }
  if (tool === 'circle') {
    const radius = geodesicDistance(points[0], points[1])
    return `半径 ${formatDistance(radius)}\n面积约 ${formatArea(polygonArea(measureShape(tool, points)))}`
  }
  if (isPolygonTool(tool)) {
    const shape = measureShape(tool, points)
    if (shape.length < 3) return '至少需要三个节点'
    return `面积约 ${formatArea(polygonArea(shape))}\n周长 ${formatDistance(polylineLength([...shape, shape[0]]))}`
  }
  const total = polylineLength(points)
  return `总距离 ${formatDistance(total)}\n海里 ${(total / 1852).toFixed(3)} nmi`
}

function removeEntities(viewer, entities) {
  if (!viewer) return
  for (const entity of entities) {
    try { viewer.entities.remove(entity) } catch { /* ignore */ }
  }
  entities.length = 0
}

/**
 * 全球视图地图标绘与量测：点、折线、多边形、矩形、圆形、距离、面积、方位角、坐标。
 * 交互与参考工具一致：左键落点，右键/完成结束，Esc 取消，Ctrl+Z 撤销。
 */
export function useGlobeMeasureTools(getViewer) {
  const tool = ref('')
  const nodes = ref([])
  const hover = ref(null)
  const hint = ref('')
  const result = ref('')
  const records = ref([])
  const recordEntities = new Map()
  let previewEntities = []
  let handler = null
  let serial = 0

  function liveViewer() {
    const viewer = getViewer?.()
    return viewer && !viewer.isDestroyed?.() ? viewer : null
  }

  function pickPoint(position) {
    const viewer = liveViewer()
    if (!viewer || !position) return null
    const ellipsoid = viewer.scene?.globe?.ellipsoid || Cesium.Ellipsoid.WGS84
    const cartesian = viewer.camera?.pickEllipsoid?.(position, ellipsoid)
    if (!cartesian) return null
    return toLonLat(ellipsoid.cartesianToCartographic(cartesian))
  }

  function createEntities(toolId, points, temporary) {
    const viewer = liveViewer()
    if (!viewer) return []
    const color = temporary ? TEMP_COLOR : RECORD_COLOR
    const entities = []
    const add = (options) => {
      const entity = viewer.entities.add(options)
      entities.push(entity)
      return entity
    }
    const positions = measureShape(toolId, points)
    points.forEach((point) => {
      add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat, 8),
        point: {
          pixelSize: 8,
          color,
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      })
    })
    if (positions.length >= 2) {
      const linePoints = isPolygonTool(toolId) && positions.length >= 3
        ? [...positions, positions[0]]
        : positions
      add({
        polyline: {
          positions: linePoints.map(point => Cesium.Cartesian3.fromDegrees(point.lon, point.lat, 0)),
          width: 2.5,
          material: color,
          arcType: Cesium.ArcType.GEODESIC,
        },
      })
    }
    if (isPolygonTool(toolId) && positions.length >= 3) {
      add({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(
            positions.map(point => Cesium.Cartesian3.fromDegrees(point.lon, point.lat, 0)),
          ),
          material: color.withAlpha(0.2),
        },
      })
    }
    if (!temporary && points.length) {
      const last = points[points.length - 1]
      add({
        position: Cesium.Cartesian3.fromDegrees(last.lon, last.lat, 0),
        label: {
          text: measureSummary(toolId, points),
          font: '13px "Microsoft YaHei",sans-serif',
          fillColor: Cesium.Color.WHITE,
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#102333').withAlpha(0.85),
          pixelOffset: new Cesium.Cartesian2(12, 24),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      })
    }
    return entities
  }

  function removePreview() {
    removeEntities(liveViewer(), previewEntities)
    previewEntities = []
  }

  function refresh() {
    removePreview()
    const previewPoints = hover.value && nodes.value.length
      ? [...nodes.value, hover.value]
      : nodes.value
    if (tool.value && previewPoints.length) {
      previewEntities = createEntities(tool.value, previewPoints, true)
      result.value = measureSummary(tool.value, previewPoints)
    } else {
      result.value = ''
    }
    liveViewer()?.scene?.requestRender?.()
  }

  function resetDrawing() {
    removePreview()
    nodes.value = []
    hover.value = null
    tool.value = ''
    result.value = ''
    hint.value = ''
    destroyHandler()
    window.removeEventListener('keydown', onKeyDown)
  }

  function cancel() {
    resetDrawing()
  }

  function undo() {
    if (!tool.value || !nodes.value.length) return
    nodes.value = nodes.value.slice(0, -1)
    hover.value = null
    refresh()
  }

  function onKeyDown(event) {
    if (!tool.value) return
    if (event.key === 'Escape') {
      event.preventDefault()
      cancel()
    } else if (event.ctrlKey && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      undo()
    }
  }

  function destroyHandler() {
    handler?.destroy?.()
    handler = null
  }

  function ensureHandler() {
    const viewer = liveViewer()
    if (!viewer || handler) return
    handler = new Cesium.ScreenSpaceEventHandler(viewer.canvas)
    handler.setInputAction((event) => {
      if (!tool.value) return
      const point = pickPoint(event.position)
      if (!point) return
      hover.value = null
      nodes.value = [...nodes.value, point]
      const fixed = FIXED_COUNT[tool.value]
      if (fixed && nodes.value.length >= fixed) finish()
      else refresh()
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
    handler.setInputAction((event) => {
      if (!tool.value) return
      hover.value = pickPoint(event.endPosition)
      refresh()
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE)
    handler.setInputAction(() => {
      if (tool.value) finish()
    }, Cesium.ScreenSpaceEventType.RIGHT_CLICK)
  }

  function selectTool(id) {
    const label = TOOL_LABELS[id]
    if (!label) return
    resetDrawing()
    tool.value = id
    hint.value = `${label}：左键落点，右键或“完成”结束，Esc 取消，Ctrl+Z 撤销。`
    ensureHandler()
    window.addEventListener('keydown', onKeyDown)
  }

  function finish() {
    if (!tool.value) return
    const toolId = tool.value
    const points = nodes.value.slice()
    const fixed = FIXED_COUNT[toolId]
    const required = fixed || MIN_COUNT[toolId] || 1
    if (points.length < required) {
      hint.value = `节点不足，需要至少 ${required} 个节点。`
      return
    }
    const entities = createEntities(toolId, points, false)
    serial += 1
    const record = {
      id: serial,
      tool: toolId,
      name: `${TOOL_LABELS[toolId]} ${serial}`,
      summary: measureSummary(toolId, points),
      visible: true,
      points,
    }
    recordEntities.set(record.id, entities)
    records.value = [...records.value, record]
    resetDrawing()
    liveViewer()?.scene?.requestRender?.()
  }

  function toggleRecord(id) {
    const record = records.value.find(item => item.id === id)
    if (!record) return
    const next = !record.visible
    const entities = recordEntities.get(id) || []
    for (const entity of entities) entity.show = next
    record.visible = next
    records.value = [...records.value]
    liveViewer()?.scene?.requestRender?.()
  }

  function deleteRecord(id) {
    removeEntities(liveViewer(), recordEntities.get(id) || [])
    recordEntities.delete(id)
    records.value = records.value.filter(item => item.id !== id)
    liveViewer()?.scene?.requestRender?.()
  }

  function clearRecords() {
    const viewer = liveViewer()
    for (const entities of recordEntities.values()) removeEntities(viewer, entities)
    recordEntities.clear()
    records.value = []
    cancel()
    viewer?.scene?.requestRender?.()
  }

  function exportGeoJson() {
    const features = records.value.map((record) => {
      const shape = measureShape(record.tool, record.points)
      const coordinates = shape.map(point => [Number(point.lon.toFixed(6)), Number(point.lat.toFixed(6))])
      let geometry
      if (record.tool === 'point' || record.tool === 'coordinate') {
        geometry = { type: 'Point', coordinates: coordinates[0] }
      } else if (isPolygonTool(record.tool)) {
        geometry = { type: 'Polygon', coordinates: [[...coordinates, coordinates[0]]] }
      } else {
        geometry = { type: 'LineString', coordinates }
      }
      return {
        type: 'Feature',
        geometry,
        properties: {
          id: record.id,
          tool: record.tool,
          name: record.name,
          summary: record.summary,
          visible: record.visible,
        },
      }
    })
    try {
      const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 2)], {
        type: 'application/geo+json',
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'globe-measure.geojson'
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      console.warn('[全球量测] 导出失败：', error?.message ?? error)
    }
  }

  function dispose() {
    resetDrawing()
    clearRecords()
  }

  onBeforeUnmount(dispose)

  return {
    tool,
    hint,
    result,
    records,
    selectTool,
    finish,
    undo,
    cancel,
    clearRecords,
    exportGeoJson,
    toggleRecord,
    deleteRecord,
    dispose,
  }
}
