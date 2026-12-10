import { buildOceanFrontImage } from './oceanFrontOverlay.js'
import { buildSeaLevelAnomalyImage } from './mesoscaleEddyOverlay.js'

/**
 * 场景模式下的环境特征贴图绘制。
 *
 * 全球视图用 Cesium 影像层把结果贴到椭球表面；场景模式没有影像层，这里把
 * 同一张结果图按经纬度范围分块投影到海面 0 m，再逐块做仿射变换绘制，
 * 以尽量贴合地形的透视，而不是简单地按屏幕矩形拉伸。
 *
 * 分块直接画到主画布时，块与块之间的抗锯齿裁切会留下细网格线；因此先画到
 * 离屏画布（不透明像素 + 少量重叠），再整体合成到地形画布，避免出现网格线。
 */

const imageCache = new Map()
let compositeCanvas = null

function cachedImage(kind, overlay, builder) {
  const payload = overlay?.payload
  if (!payload) return null
  const entry = imageCache.get(kind)
  if (entry && entry.payload === payload && entry.image) return entry
  const image = builder(payload)
  const next = { payload, image, opaque: null }
  imageCache.set(kind, next)
  return next
}

/** 把带透明度的结果图转成“有效像素不透明、无效像素透明”的纹理，便于无缝拼接。 */
function opaqueTexture(entry) {
  if (entry.opaque) return entry.opaque
  const source = entry.image?.canvas
  const doc = globalThis.document
  if (!source || !doc?.createElement) return null
  const canvas = doc.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(source, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const data = pixels.data
  for (let index = 3; index < data.length; index += 4) {
    data[index] = data[index] > 8 ? 255 : 0
  }
  context.putImageData(pixels, 0, 0)
  entry.opaque = canvas
  return canvas
}

function prepareComposite(width, height, dpr) {
  const doc = globalThis.document
  if (!doc?.createElement) return null
  const deviceWidth = Math.max(1, Math.round(width * dpr))
  const deviceHeight = Math.max(1, Math.round(height * dpr))
  if (!compositeCanvas) compositeCanvas = doc.createElement('canvas')
  if (compositeCanvas.width !== deviceWidth || compositeCanvas.height !== deviceHeight) {
    compositeCanvas.width = deviceWidth
    compositeCanvas.height = deviceHeight
  }
  const context = compositeCanvas.getContext('2d')
  if (!context) return null
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, deviceWidth, deviceHeight)
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.imageSmoothingEnabled = true
  return context
}

function drawFeatureImage(canvas, scene, overlay, builder, kind, alpha = 0.9) {
  if (!canvas || typeof scene?.project !== 'function' || !overlay?.bounds) return
  const entry = cachedImage(kind, overlay, builder)
  const texture = entry && opaqueTexture(entry)
  const cols = Number(entry?.image?.cols)
  const rows = Number(entry?.image?.rows)
  if (!texture || !(cols > 0) || !(rows > 0)) return
  const west = Number(overlay.bounds.west)
  const east = Number(overlay.bounds.east)
  const south = Number(overlay.bounds.south)
  const north = Number(overlay.bounds.north)
  if (![west, east, south, north].every(Number.isFinite)) return
  if (!(east > west) || !(north > south)) return
  const box = canvas.getBoundingClientRect?.()
  const width = Number(box?.width) || 0
  const height = Number(box?.height) || 0
  if (!width || !height) return
  const ctx = canvas.getContext?.('2d')
  if (!ctx) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  const layerCtx = prepareComposite(width, height, dpr)
  if (!layerCtx) return

  const tiles = 14
  const pad = 1.5
  for (let ty = 0; ty < tiles; ty++) {
    const v0 = (ty / tiles) * rows
    const v1 = ((ty + 1) / tiles) * rows
    const lat0 = north - (v0 / rows) * (north - south)
    const lat1 = north - (v1 / rows) * (north - south)
    for (let tx = 0; tx < tiles; tx++) {
      const u0 = (tx / tiles) * cols
      const u1 = ((tx + 1) / tiles) * cols
      const lon0 = west + (u0 / cols) * (east - west)
      const lon1 = west + (u1 / cols) * (east - west)
      const p00 = scene.project(lon0, lat0, 0)
      const p10 = scene.project(lon1, lat0, 0)
      const p01 = scene.project(lon0, lat1, 0)
      if (![p00, p10, p01].every(point => (
        point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ))) continue
      const minX = Math.min(p00.x, p10.x, p01.x)
      const maxX = Math.max(p00.x, p10.x, p01.x)
      const minY = Math.min(p00.y, p10.y, p01.y)
      const maxY = Math.max(p00.y, p10.y, p01.y)
      if (maxX < -2 || minX > width + 2 || maxY < -2 || minY > height + 2) continue
      const spanU = u1 - u0
      const spanV = v1 - v0
      if (!(spanU > 0) || !(spanV > 0)) continue
      const a = (p10.x - p00.x) / spanU
      const b = (p10.y - p00.y) / spanU
      const c = (p01.x - p00.x) / spanV
      const d = (p01.y - p00.y) / spanV
      const e = p00.x - a * u0 - c * v0
      const f = p00.y - b * u0 - d * v0
      const u0e = Math.max(0, u0 - pad)
      const u1e = Math.min(cols, u1 + pad)
      const v0e = Math.max(0, v0 - pad)
      const v1e = Math.min(rows, v1 + pad)
      const spanUe = u1e - u0e
      const spanVe = v1e - v0e
      if (!(spanUe > 0) || !(spanVe > 0)) continue
      layerCtx.save()
      layerCtx.transform(a, b, c, d, e, f)
      layerCtx.drawImage(texture, u0e, v0e, spanUe, spanVe, u0e, v0e, spanUe, spanVe)
      layerCtx.restore()
    }
  }

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalAlpha = alpha
  ctx.drawImage(compositeCanvas, 0, 0, width, height)
  ctx.restore()
}

/** 绘制经纬度折线；遇到跨 180° 的跳变就断开，避免横穿整张图。 */
function drawGeoLine(ctx, scene, longitude, latitude, { color, width, dash = null }) {
  if (!Array.isArray(longitude) || !Array.isArray(latitude)) return
  const count = Math.min(longitude.length, latitude.length)
  if (count < 2) return
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash || [])
  let drawing = false
  let lastLon = null
  ctx.beginPath()
  for (let index = 0; index < count; index++) {
    const lon = Number(longitude[index])
    const lat = Number(latitude[index])
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      drawing = false
      lastLon = null
      continue
    }
    if (lastLon !== null && Math.abs(lon - lastLon) > 180) drawing = false
    const point = scene.project(lon, lat, 0)
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      drawing = false
      lastLon = null
      continue
    }
    if (drawing) ctx.lineTo(point.x, point.y)
    else {
      ctx.moveTo(point.x, point.y)
      drawing = true
    }
    lastLon = lon
  }
  ctx.stroke()
}

function drawFeatureLines(canvas, scene, kind, payload) {
  const ctx = canvas?.getContext?.('2d')
  if (!ctx) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (kind === 'oceanFront') {
    const axes = Array.isArray(payload?.frontAxes) ? payload.frontAxes : []
    for (const axis of axes) {
      drawGeoLine(ctx, scene, axis?.longitude, axis?.latitude, {
        color: 'rgba(0,0,0,0.95)',
        width: 2.2,
      })
    }
  } else if (kind === 'eddy') {
    const groups = [
      { product: payload?.eddies?.cyclonic, color: 'rgba(36,149,255,0.96)' },
      { product: payload?.eddies?.anticyclonic, color: 'rgba(255,69,69,0.96)' },
    ]
    for (const group of groups) {
      const contours = Array.isArray(group.product?.contour) ? group.product.contour : []
      for (const contour of contours) {
        drawGeoLine(ctx, scene, contour?.longitude, contour?.latitude, {
          color: group.color,
          width: 2.6,
          dash: [9, 7],
        })
      }
    }
  }
  ctx.restore()
}

/** 把已查询到的环境特征图层贴到场景海面 0 m。 */
export function drawEnvironmentFeatureOverlays(canvas, scene, state) {
  if (!canvas || !state) return
  if (state.layers?.oceanFront !== false && state.oceanFront?.payload) {
    try {
      drawFeatureImage(canvas, scene, state.oceanFront, buildOceanFrontImage, 'oceanFront')
    } catch (error) {
      console.warn('[环境特征] 海洋锋场景贴图绘制失败：', error?.message ?? error)
    }
    try {
      drawFeatureLines(canvas, scene, 'oceanFront', state.oceanFront.payload)
    } catch (error) {
      console.warn('[环境特征] 海洋锋锋线绘制失败：', error?.message ?? error)
    }
  }
  if (state.layers?.mesoscaleEddy !== false && state.mesoscaleEddy?.payload) {
    try {
      drawFeatureImage(canvas, scene, state.mesoscaleEddy, buildSeaLevelAnomalyImage, 'mesoscaleEddy', 0.88)
    } catch (error) {
      console.warn('[环境特征] 中尺度涡场景贴图绘制失败：', error?.message ?? error)
    }
    try {
      drawFeatureLines(canvas, scene, 'eddy', state.mesoscaleEddy.payload)
    } catch (error) {
      console.warn('[环境特征] 中尺度涡冷暖涡圈绘制失败：', error?.message ?? error)
    }
  }
}
