/**
 * 风速标量图层（独立于粒子图层）。
 *
 * 把 ERA5 u/v 合成风速按色标绘制成一张覆盖数据范围的等经纬度纹理，
 * 作为 Cesium ImageryLayer 叠加在卫星底图之上、粒子图层之下：
 *   卫星底图 → 风速标量图层 → 动态粒子图层。
 *
 * 与粒子图层完全独立：可单独开关、单独调透明度，关闭时释放纹理和
 * 影像图层；不会因为粒子重绘而反复重建。
 *
 * 该图层默认关闭（windFieldState.speedLayerEnabled = false），避免半透明
 * 色块默认遮挡底图。打开后透明度由调用方控制（建议 0.2~0.4）。
 */
import { buildColorLut, sampleBilinearField } from './engine/windMath.js'

const DEFAULT_COLORS = ['#0a4f7a', '#1f9e8f', '#d8c84a', '#f08a3c', '#e04456']
const MIN_WIDTH = 128
const MAX_WIDTH = 1440
const MIN_HEIGHT = 64
const MAX_HEIGHT = 720

function cesiumNamespace() {
  return typeof window !== 'undefined' ? window.GeoVis : null
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

function normalizeBounds(bounds) {
  if (!bounds) return null
  const west = Number(bounds.west)
  const south = Number(bounds.south)
  const east = Number(bounds.east)
  const north = Number(bounds.north)
  if (![west, south, east, north].every(Number.isFinite)) return null
  if (!(east > west && north > south)) return null
  return { west, south, east, north }
}

function normalizeField(windData) {
  const u = Array.isArray(windData?.u) ? windData.u : windData?.u?.array
  const v = Array.isArray(windData?.v) ? windData.v : windData?.v?.array
  if (!u || !v || u.length !== v.length) return null
  return { u, v }
}

/**
 * 生成等经纬度风速纹理。返回 canvas 和对应的经纬度矩形，供 ImageryLayer 使用。
 * 不修改 windData 的 u/v；只做可视化颜色映射。
 */
export function buildWindSpeedRaster(windData, options = {}) {
  if (typeof document === 'undefined') return null
  const bounds = normalizeBounds(windData?.bounds)
  const field = normalizeField(windData)
  const width = Number(windData?.width)
  const height = Number(windData?.height)
  if (!bounds || !field || !(width > 0) || !(height > 0)) return null

  const lonSpan = bounds.east - bounds.west
  const latSpan = bounds.north - bounds.south
  const pxPerDegree = clamp(
    Math.max(width / lonSpan, height / latSpan, 2),
    2,
    4
  )
  const canvas = document.createElement('canvas')
  canvas.width = clamp(Math.round(lonSpan * pxPerDegree), MIN_WIDTH, MAX_WIDTH)
  canvas.height = clamp(Math.round(latSpan * pxPerDegree), MIN_HEIGHT, MAX_HEIGHT)
  const context = canvas.getContext('2d')
  if (!context) return null

  const colors = Array.isArray(options.colors) && options.colors.length
    ? options.colors
    : DEFAULT_COLORS
  const lut = buildColorLut(colors, 256)
  const displayMin = Number(options.displayRange?.min)
  const displayMax = Number(options.displayRange?.max)
  const rangeMin = Number.isFinite(displayMin) ? displayMin : 0
  const fallbackMax = Number(windData?.speedRange?.[1])
  const rangeMax = Number.isFinite(displayMax) && displayMax > rangeMin
    ? displayMax
    : Number.isFinite(fallbackMax) && fallbackMax > rangeMin
      ? fallbackMax
      : rangeMin + 1

  const image = context.createImageData(canvas.width, canvas.height)
  const data = image.data
  const flipY = Boolean(options.flipY)
  const srcWidth = canvas.width
  const srcHeight = canvas.height

  for (let py = 0; py < srcHeight; py += 1) {
    const latitude = bounds.north - ((py + 0.5) / srcHeight) * latSpan
    for (let px = 0; px < srcWidth; px += 1) {
      const longitude = bounds.west + ((px + 0.5) / srcWidth) * lonSpan
      const offset = (py * srcWidth + px) * 4
      const sample = sampleBilinearField(field, width, height, bounds, longitude, latitude, flipY)
      if (!sample || !Number.isFinite(sample.speed)) {
        data[offset + 3] = 0
        continue
      }
      const normalized = clamp((sample.speed - rangeMin) / (rangeMax - rangeMin), 0, 1)
      const index = Math.round(normalized * 255)
      data[offset] = lut[index * 3]
      data[offset + 1] = lut[index * 3 + 1]
      data[offset + 2] = lut[index * 3 + 2]
      data[offset + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
  return { canvas, bounds }
}

export class WindSpeedLayer {
  constructor(viewer, windData, options = {}) {
    if (!viewer?.imageryLayers) {
      throw new Error('WindSpeedLayer 需要一个带有 imageryLayers 的 GeoVis Viewer')
    }
    this.viewer = viewer
    this.windData = windData
    this.options = {
      colors: DEFAULT_COLORS,
      opacity: 0.32,
      displayRange: undefined,
      ...options,
    }
    this.layer = null
    this._show = options.show !== false
    this._isDestroyed = false
    this.handleLayerAdded = this.handleLayerAdded.bind(this)
    this.build()
  }

  get show() {
    return this._show
  }

  set show(value) {
    this._show = Boolean(value)
    if (this.layer) this.layer.show = this._show
    this.viewer.scene?.requestRender?.()
  }

  get opacity() {
    return this.options.opacity
  }

  set opacity(value) {
    this.options.opacity = clamp(Number(value) || 0, 0, 1)
    if (this.layer) this.layer.alpha = this.options.opacity
    this.viewer.scene?.requestRender?.()
  }

  build() {
    if (this._isDestroyed) return
    const Cesium = cesiumNamespace()
    if (!Cesium?.SingleTileImageryProvider) {
      console.warn('[风场] 当前 GeoVis 不支持 SingleTileImageryProvider，风速标量图层不可用')
      return
    }
    const raster = buildWindSpeedRaster(this.windData, this.options)
    if (!raster) return
    try {
      const provider = new Cesium.SingleTileImageryProvider({
        url: raster.canvas.toDataURL('image/png'),
        rectangle: Cesium.Rectangle.fromDegrees(
          raster.bounds.west,
          raster.bounds.south,
          raster.bounds.east,
          raster.bounds.north
        ),
        tileWidth: raster.canvas.width,
        tileHeight: raster.canvas.height,
      })
      this.layer = this.viewer.imageryLayers.addImageryProvider(provider)
      this.layer.alpha = clamp(Number(this.options.opacity) || 0, 0, 1)
      this.layer.show = this._show
      this.bindLayerAdded()
      this.raise()
    } catch (error) {
      this.layer = null
      console.warn('[风场] 风速标量图层创建失败：', error?.message ?? error)
    }
  }

  release() {
    this.unbindLayerAdded()
    if (this.layer && this.viewer?.imageryLayers) {
      try {
        this.viewer.imageryLayers.remove(this.layer, true)
      } catch (error) {
        console.warn('[风场] 释放风速标量图层失败：', error?.message ?? error)
      }
    }
    this.layer = null
  }

  rebuild() {
    this.release()
    this.build()
    this.viewer.scene?.requestRender?.()
  }

  bindLayerAdded() {
    const collection = this.viewer.imageryLayers
    if (!collection?.layerAdded?.addEventListener) return
    collection.layerAdded.addEventListener(this.handleLayerAdded)
  }

  unbindLayerAdded() {
    const collection = this.viewer?.imageryLayers
    if (!collection?.layerAdded?.removeEventListener) return
    collection.layerAdded.removeEventListener(this.handleLayerAdded)
  }

  handleLayerAdded() {
    // 近地高分辨率影像可能在风速图层之后才加入，重新置顶保证风速图层
    // 仍位于影像之上、粒子之下。
    if (!this._isDestroyed) this.raise()
  }

  raise() {
    if (!this.layer || !this.viewer?.imageryLayers) return
    try {
      this.viewer.imageryLayers.raiseToTop(this.layer)
    } catch {
      /* 图层可能已被移除。 */
    }
  }

  updateWindData(data) {
    if (this._isDestroyed) return
    this.windData = data
    this.rebuild()
  }

  updateOptions(options = {}) {
    if (this._isDestroyed) return
    const nextColors = options.colors || this.options.colors
    const nextRange = options.displayRange || this.options.displayRange
    const colorsChanged = JSON.stringify(nextColors) !== JSON.stringify(this.options.colors)
    const rangeChanged = JSON.stringify(nextRange) !== JSON.stringify(this.options.displayRange)
    this.options = { ...this.options, ...options }
    if (colorsChanged || rangeChanged) {
      this.rebuild()
    } else {
      this.opacity = this.options.opacity
      if (options.show !== undefined) this.show = options.show
    }
  }

  destroy() {
    if (this._isDestroyed) return
    this.release()
    this._isDestroyed = true
  }
}
