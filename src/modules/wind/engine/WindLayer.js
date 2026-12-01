/**
 * Cesium / GeoVis 风场粒子图层。
 *
 * 移植自 hongfaqiu/cesium-wind-layer（MIT，https://github.com/hongfaqiu/cesium-wind-layer），
 * 保留其公开 API 与参数命名（WindLayer / particlesTextureSize / lineWidth /
 * lineLength / speedFactor / dropRate / colors / domain / displayRange 等），
 * 并按本项目的 GeoVis 1.73 运行时做了兼容处理：
 * - 着色器使用 GeoVis 的 WebGL2 GLSL 约定；
 * - 去掉常驻帧率监控器；
 * - 绘制命令放在 GLOBE 之后的 OPAQUE 通道并使用深度测试，避免写坏地球深度；
 * - 相机/尺寸监听可重复移除，销毁后不再持有场景引用。
 */
import { Cartesian2, Cartesian3, Rectangle, SceneMode } from './cesium.js'
import { DefaultOptions } from './defaults.js'
import { deepMerge } from './utils.js'
import { WindParticleSystem } from './WindParticleSystem.js'

const GLOBAL_LON_RANGE = new Cartesian2(-180, 180)
const GLOBAL_LAT_RANGE = new Cartesian2(-90, 90)

export class WindLayer {
  constructor(viewer, windData, options = {}) {
    if (!viewer?.scene) throw new Error('WindLayer 需要一个 GeoVis/Cesium Viewer 实例')
    this.viewer = viewer
    this.scene = viewer.scene
    this.options = deepMerge(options, { ...DefaultOptions })
    this.windData = this.processWindData(windData)
    this._show = true
    this._isDestroyed = false
    this.primitives = []

    this.viewerParameters = {
      lonRange: new Cartesian2(GLOBAL_LON_RANGE.x, GLOBAL_LON_RANGE.y),
      latRange: new Cartesian2(GLOBAL_LAT_RANGE.x, GLOBAL_LAT_RANGE.y),
      pixelSize: 1000,
      pixelRatio: 2 / Math.max(1, this.scene.canvas?.clientHeight || 800),
      sceneMode: this.scene.mode ?? SceneMode.SCENE3D,
      globeClip: null,
    }
    this.handleViewerChange = this.updateViewerParameters.bind(this)

    this.particleSystem = new WindParticleSystem(
      this.scene.context,
      this.windData,
      this.options,
      this.viewerParameters,
      this.scene
    )
    this.add()
    this.updateViewerParameters()
    this.setupEventListeners()
    // 场景可能开启 requestRenderMode（按需渲染）；风场粒子是连续动画，
    // 每帧渲染结束后主动请求下一帧，关闭图层后停止。
    this.handlePostRender = () => {
      if (this._show && this.options.dynamic) this.scene.requestRender?.()
    }
    try {
      this.scene.postRender.addEventListener(this.handlePostRender)
    } catch {
      /* 部分 GeoVis 版本没有 postRender，忽略。 */
    }
    this.scene.requestRender?.()
  }

  get show() {
    return this._show
  }

  set show(value) {
    if (this._show === value) return
    this._show = value
    this.primitives.forEach((primitive) => { primitive.show = value })
    this.scene.requestRender?.()
  }

  setupEventListeners() {
    try {
      this.viewer.camera.percentageChanged = 0.01
      this.viewer.camera.changed.addEventListener(this.handleViewerChange)
    } catch (error) {
      console.warn('[风场] 相机监听不可用：', error?.message ?? error)
    }
    try {
      this.scene.morphComplete.addEventListener(this.handleViewerChange)
    } catch {
      /* 部分 GeoVis 版本没有 morphComplete，忽略。 */
    }
    window.addEventListener('resize', this.handleViewerChange)
  }

  removeEventListeners() {
    try {
      this.scene.postRender.removeEventListener(this.handlePostRender)
    } catch {
      /* 场景可能已销毁。 */
    }
    try {
      this.viewer.camera.changed.removeEventListener(this.handleViewerChange)
    } catch {
      /* 场景可能已销毁。 */
    }
    try {
      this.scene.morphComplete.removeEventListener(this.handleViewerChange)
    } catch {
      /* 同上。 */
    }
    window.removeEventListener('resize', this.handleViewerChange)
  }

  processWindData(windData) {
    const uSource = Array.isArray(windData?.u) ? windData.u : windData?.u?.array
    const vSource = Array.isArray(windData?.v) ? windData.v : windData?.v?.array
    if (!uSource || !vSource) {
      throw new Error('风场数据缺少 u/v 分量')
    }
    const u = Float32Array.from(uSource, (value) => (Number.isFinite(value) ? value : 0))
    const v = Float32Array.from(vSource, (value) => (Number.isFinite(value) ? value : 0))
    if (u.length !== v.length) throw new Error('风场 u/v 分量长度不一致')

    let min = Infinity
    let max = -Infinity
    const speedArray = new Float32Array(u.length)
    for (let i = 0; i < u.length; i += 1) {
      const speed = Math.hypot(u[i], v[i])
      speedArray[i] = speed
      if (speed > 0) {
        if (speed < min) min = speed
        if (speed > max) max = speed
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= 0) {
      min = 0
      max = 1
    } else if (min === max) {
      min = 0
      max = Math.max(max, 0.1)
    }

    return {
      u: { array: u, min: windData.u.min ?? -max, max: windData.u.max ?? max },
      v: { array: v, min: windData.v.min ?? -max, max: windData.v.max ?? max },
      speed: { array: speedArray, min, max },
      width: windData.width,
      height: windData.height,
      bounds: { ...windData.bounds },
    }
  }

  getDataAtLonLat(lon, lat) {
    const { bounds, width, height, u, v, speed } = this.windData
    if (lon < bounds.west || lon > bounds.east || lat < bounds.south || lat > bounds.north) {
      return null
    }
    const xNorm = ((lon - bounds.west) / (bounds.east - bounds.west)) * (width - 1)
    let yNorm = ((lat - bounds.south) / (bounds.north - bounds.south)) * (height - 1)
    if (this.options.flipY) yNorm = height - 1 - yNorm

    const x = Math.floor(xNorm)
    const y = Math.floor(yNorm)
    const x0 = Math.max(0, Math.min(width - 1, x))
    const x1 = Math.max(0, Math.min(width - 1, x + 1))
    const y0 = Math.max(0, Math.min(height - 1, y))
    const y1 = Math.max(0, Math.min(height - 1, y + 1))
    const wx = xNorm - x0
    const wy = yNorm - y0
    const index = y0 * width + x0
    const u00 = u.array[y0 * width + x0]
    const u10 = u.array[y0 * width + x1]
    const u01 = u.array[y1 * width + x0]
    const u11 = u.array[y1 * width + x1]
    const v00 = v.array[y0 * width + x0]
    const v10 = v.array[y0 * width + x1]
    const v01 = v.array[y1 * width + x0]
    const v11 = v.array[y1 * width + x1]
    const uInterp = (1 - wx) * (1 - wy) * u00 + wx * (1 - wy) * u10
      + (1 - wx) * wy * u01 + wx * wy * u11
    const vInterp = (1 - wx) * (1 - wy) * v00 + wx * (1 - wy) * v10
      + (1 - wx) * wy * v01 + wx * wy * v11
    return {
      original: { u: u.array[index], v: v.array[index], speed: speed.array[index] },
      interpolated: {
        u: uInterp,
        v: vInterp,
        speed: Math.hypot(uInterp, vInterp),
      },
    }
  }

  updateViewerParameters() {
    if (this._isDestroyed) return
    const scene = this.viewer.scene
    const canvas = scene.canvas
    if (!canvas || !scene.camera) return

    const corners = [
      { x: 0, y: 0 },
      { x: 0, y: canvas.clientHeight },
      { x: canvas.clientWidth, y: 0 },
      { x: canvas.clientWidth, y: canvas.clientHeight },
    ]

    let minLon = 180
    let maxLon = -180
    let minLat = 90
    let maxLat = -90
    let isOutsideGlobe = false
    const ellipsoid = scene.globe?.ellipsoid

    for (const corner of corners) {
      const cartesian = scene.camera.pickEllipsoid(new Cartesian2(corner.x, corner.y), ellipsoid)
      if (!cartesian) {
        isOutsideGlobe = true
        break
      }
      const cartographic = ellipsoid.cartesianToCartographic(cartesian)
      const lon = (cartographic.longitude * 180) / Math.PI
      const lat = (cartographic.latitude * 180) / Math.PI
      minLon = Math.min(minLon, lon)
      maxLon = Math.max(maxLon, lon)
      minLat = Math.min(minLat, lat)
      maxLat = Math.max(maxLat, lat)
    }

    if (!isOutsideGlobe) {
      const lonRange = new Cartesian2(
        Math.max(this.windData.bounds.west, minLon),
        Math.min(this.windData.bounds.east, maxLon)
      )
      const latRange = new Cartesian2(
        Math.max(this.windData.bounds.south, minLat),
        Math.min(this.windData.bounds.north, maxLat)
      )
      const lonBuffer = (lonRange.y - lonRange.x) * 0.05
      const latBuffer = (latRange.y - latRange.x) * 0.05
      lonRange.x = Math.max(this.windData.bounds.west, lonRange.x - lonBuffer)
      lonRange.y = Math.min(this.windData.bounds.east, lonRange.y + lonBuffer)
      latRange.x = Math.max(this.windData.bounds.south, latRange.x - latBuffer)
      latRange.y = Math.min(this.windData.bounds.north, latRange.y + latBuffer)

      if (lonRange.x < lonRange.y && latRange.x < latRange.y) {
        this.viewerParameters.lonRange = lonRange
        this.viewerParameters.latRange = latRange
        const dataLonRange = this.windData.bounds.east - this.windData.bounds.west
        const dataLatRange = this.windData.bounds.north - this.windData.bounds.south
        const visibleRatio = Math.min(
          (lonRange.y - lonRange.x) / dataLonRange,
          (latRange.y - latRange.x) / dataLatRange
        )
        const pixelSize = 1000 * visibleRatio
        if (pixelSize > 0) this.viewerParameters.pixelSize = Math.max(0, Math.min(1000, pixelSize))
      }
    } else {
      // 视野看到球体外的天空（整球或更远）：必须恢复全球撒点范围。
      // 否则从局部视角缩回整球时，会沿用上一次的局部经纬度范围，
      // 表现为地球顶部/底部（极区）没有风。
      this.viewerParameters.lonRange = new Cartesian2(GLOBAL_LON_RANGE.x, GLOBAL_LON_RANGE.y)
      this.viewerParameters.latRange = new Cartesian2(GLOBAL_LAT_RANGE.x, GLOBAL_LAT_RANGE.y)
      this.viewerParameters.pixelSize = 1000
    }

    this.viewerParameters.sceneMode = scene.mode ?? SceneMode.SCENE3D
    this.viewerParameters.pixelRatio = 2 / Math.max(1, canvas.clientHeight)
    this.viewerParameters.globeClip = this.computeGlobeClip(canvas)
    this.particleSystem?.applyViewerParameters(this.viewerParameters)
  }

  /**
   * 计算地球在屏幕上的近似圆盘（绘制缓冲像素，左下原点），供片元着色器
   * 裁掉球体轮廓外的拖尾。用 WGS84 长半轴球体近似椭球：
   * 球体半径 a 包住椭球，所以投影圆盘是真实轮廓的上界；margin 只留 2%
   * （旧实现留 10%，导致轮廓外一小圈拖尾仍然可见）。
   * 任一前提不满足时返回 null，此时片元着色器不做轮廓裁剪，而不是整层丢弃。
   */
  computeGlobeClip(canvas) {
    const scene = this.scene
    const camera = scene?.camera
    const position = camera?.positionWC
    if (!position || !canvas) return null
    if ((scene.mode ?? SceneMode.SCENE3D) !== SceneMode.SCENE3D) return null
    const width = canvas.width
    const height = canvas.height
    if (!(width > 0 && height > 0) || !(canvas.clientHeight > 0)) return null

    const distance = Math.hypot(position.x, position.y, position.z)
    if (!(distance > 6378137)) return null
    const fovy = Number(camera.frustum?.fovy)
    if (!Number.isFinite(fovy) || fovy <= 0) return null

    const center = this.projectGlobeCenter()
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) return null

    const ellipsoidRadius = 6378137
    const angularRadius = Math.asin(Math.min(1, ellipsoidRadius / distance))
    const cssRadius = (Math.tan(angularRadius) / Math.tan(fovy / 2)) * (canvas.clientHeight / 2)
    const scaleX = width / Math.max(1, canvas.clientWidth)
    const scaleY = height / Math.max(1, canvas.clientHeight)
    return {
      x: center.x * scaleX,
      y: (canvas.clientHeight - center.y) * scaleY,
      radius: cssRadius * scaleY * 1.02,
    }
  }

  projectGlobeCenter() {
    const scene = this.scene
    const CesiumNS = typeof window !== 'undefined' ? window.GeoVis : null
    try {
      if (typeof scene?.cartesianToCanvasCoordinates === 'function') {
        const value = scene.cartesianToCanvasCoordinates(Cartesian3.ZERO)
        if (value) return value
      }
    } catch {
      /* 继续尝试其他 API。 */
    }
    try {
      const transforms = CesiumNS?.SceneTransforms
      const project = transforms?.wgs84ToWindowCoordinates || transforms?.worldToWindowCoordinates
      if (typeof project === 'function') {
        const value = project(scene, Cartesian3.ZERO)
        if (value) return value
      }
    } catch {
      /* 投影 API 不可用。 */
    }
    return null
  }

  updateWindData(data) {
    if (this._isDestroyed) return
    this.windData = this.processWindData(data)
    // computing.updateWindData 会重建风场纹理并重置粒子位置，清除旧时次轨迹。
    this.particleSystem.computing.updateWindData(this.windData)
    this.updateViewerParameters()
    this.scene.requestRender?.()
  }

  updateOptions(options) {
    if (this._isDestroyed) return
    this.options = deepMerge(options, this.options)
    // 传入合并后的完整配置，保证 WindLayer / particleSystem / computing /
    // rendering 持有的 options 值同步，不会各自演化出不同的副本。
    this.particleSystem.changeOptions(this.options)
    this.scene.requestRender?.()
  }

  zoomTo(duration = 0) {
    if (!this.windData.bounds) return
    this.viewer.camera.flyTo({
      destination: Rectangle.fromDegrees(
        this.windData.bounds.west,
        this.windData.bounds.south,
        this.windData.bounds.east,
        this.windData.bounds.north
      ),
      duration,
    })
  }

  add() {
    this.primitives = this.particleSystem.getPrimitives()
    this.primitives.forEach((primitive) => this.scene.primitives.add(primitive))
    this.scene.requestRender?.()
  }

  remove() {
    if (!this.scene?.primitives) return
    this.primitives.forEach((primitive) => this.scene.primitives.remove(primitive))
    this.primitives = []
  }

  isDestroyed() {
    return this._isDestroyed
  }

  destroy() {
    if (this._isDestroyed) return
    this.removeEventListeners()
    this.remove()
    this.particleSystem.destroy()
    this._isDestroyed = true
  }
}

export { DefaultOptions }
