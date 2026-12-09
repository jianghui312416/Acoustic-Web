import { buildOceanFrontImage } from './oceanFrontOverlay.js'
import { buildSeaLevelAnomalyImage } from './mesoscaleEddyOverlay.js'

/**
 * 场景模式下的环境特征贴图绘制。
 *
 * 全球视图用 Cesium 影像层把结果贴到椭球表面；场景模式没有影像层，这里把
 * 同一张结果图按经纬度范围分块投影到海面 0 m，再逐块做仿射变换绘制，
 * 以尽量贴合地形的透视，而不是简单地按屏幕矩形拉伸。
 */

const imageCache = new Map()

function cachedImage(kind, overlay, builder) {
  const payload = overlay?.payload
  if (!payload) return null
  const entry = imageCache.get(kind)
  if (entry && entry.payload === payload && entry.image) return entry.image
  const image = builder(payload)
  imageCache.set(kind, { payload, image })
  return image
}

function drawFeatureImage(canvas, scene, overlay, builder, kind, alpha = 0.82) {
  if (!canvas || typeof scene?.project !== 'function' || !overlay?.bounds) return
  const image = cachedImage(kind, overlay, builder)
  const texture = image?.canvas
  const cols = Number(image?.cols)
  const rows = Number(image?.rows)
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
  const tiles = 14
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalAlpha = alpha
  ctx.imageSmoothingEnabled = true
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
      const p11 = scene.project(lon1, lat1, 0)
      const p01 = scene.project(lon0, lat1, 0)
      if (![p00, p10, p11, p01].every(point => (
        point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ))) continue
      const minX = Math.min(p00.x, p10.x, p11.x, p01.x)
      const maxX = Math.max(p00.x, p10.x, p11.x, p01.x)
      const minY = Math.min(p00.y, p10.y, p11.y, p01.y)
      const maxY = Math.max(p00.y, p10.y, p11.y, p01.y)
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
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(p00.x, p00.y)
      ctx.lineTo(p10.x, p10.y)
      ctx.lineTo(p11.x, p11.y)
      ctx.lineTo(p01.x, p01.y)
      ctx.closePath()
      ctx.clip()
      ctx.transform(a, b, c, d, e, f)
      ctx.drawImage(texture, u0, v0, spanU, spanV, u0, v0, spanU, spanV)
      ctx.restore()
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
  }
  if (state.layers?.mesoscaleEddy !== false && state.mesoscaleEddy?.payload) {
    try {
      drawFeatureImage(canvas, scene, state.mesoscaleEddy, buildSeaLevelAnomalyImage, 'mesoscaleEddy', 0.78)
    } catch (error) {
      console.warn('[环境特征] 中尺度涡场景贴图绘制失败：', error?.message ?? error)
    }
  }
}
