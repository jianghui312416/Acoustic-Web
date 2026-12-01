/**
 * GeoVis 数字地球封装（基于项目 public/GeoVis.js 中的 Cesium 定制版）。
 *
 * window.GeoVis 由 index.html 中的 <script src="/GeoVis.js"> 同步加载，
 * 命名空间下暴露 Cesium 兼容类（Cartesian3 / Viewer 等价物 Earth 等）以及
 * GeoVis 特有类（GeoVisTerrainProvider / TileLayer 等）。
 *
 * 本文件的 Cesium 指向 GeoVis，业务 SDK（sdk/*.js）同样以 `const Cesium = window.GeoVis`
 * 复用同一套 API，因此体渲染 / 声线 / 方位指针等无需改动数据渲染逻辑。
 */
import { installTerrainWorkerCompatibility } from './terrainWorkerCompatibility.js'
import { resolveBaseMapConfig, baseMapMaxLevel } from '../config/baseMap.js'
const Cesium = window.GeoVis

// GeoVis 静态资源（Workers/Assets）基路径，与 public/ 下目录对应
window.CESIUM_BASE_URL = '/'

// 影像底图：默认在线 XYZ 瓦片（ArcGIS World Imagery，免 Key / 支持 CORS），
// 可用 VITE_BASE_MAP_URL 覆盖为本地或内网瓦片服务，详见 config/baseMap.js。
// 近地高清卫星影像：本地 /tiles/img 只缓存到 7 级，可用额外的近距离底图补充。
// 默认不加载：Google 瓦片既无 CORS 头、在内网/国内环境也普遍不可达（会刷 ETIMEDOUT）。
// 需要时用 VITE_DETAIL_MAP_URL 指向可达的**同源 / 内网**影像服务
// （例如内网瓦片服务，或经 vite.config.js 代理后的 '/gmap/...'）。
const DETAIL_MAP_URL = import.meta.env.VITE_DETAIL_MAP_URL || ''

let earth = null

// Cesium/GeoVis 1.73 can create WebGL2 programs containing sampler3D, but its
// uniform dispatcher predates WebGL2 and only recognizes SAMPLER_2D/CUBE.
// Present sampler3D uniforms to that dispatcher as sampler2D; the dispatcher
// still binds the texture object's own _target (TEXTURE_3D), so sampling stays
// fully three-dimensional while the rest of GeoVis remains untouched.
function installSampler3DUniformCompatibility(scene) {
  const gl = scene?.context?._gl || scene?.context?.gl
  if (!gl || typeof gl.texImage3D !== 'function' || gl.__sampler3DUniformCompat) return
  const getActiveUniform = gl.getActiveUniform.bind(gl)
  gl.getActiveUniform = (program, index) => {
    const info = getActiveUniform(program, index)
    if (!info || info.type !== gl.SAMPLER_3D) return info
    return { name: info.name, size: info.size, type: gl.SAMPLER_2D }
  }
  Object.defineProperty(gl, '__sampler3DUniformCompat', { value: true })
}

/**
 * 星空贴图基路径：与参考工程 Acoustic_Field_Display 一致，
 * 使用 Version2_dark_ 六面贴图（已从参考工程拷贝到 public/Assets/Textures/SkyBox）。
 */
const SKY_BOX_BASE = '/Assets/Textures/SkyBox/Version2_dark_'

/**
 * 初始全球视图：以东亚为中心、正北朝上，并让地球在画面中占更大比例。
 * 18,000,000 m 高度下地球直径约占画面高度的八成，接近设计图。
 */
const INITIAL_GLOBE_VIEW = Object.freeze({
  longitude: 116,
  latitude: 16,
  height: 18000000,
  heading: 0,
  pitch: -Math.PI / 2,
  roll: 0,
})

/**
 * 用参考工程同款 Version2_dark_ 贴图重建 skyBox，还原其星空效果。
 * @param {object} scene GeoVis scene
 */
function installStarSkyBox(scene) {
  if (!scene || !Cesium?.SkyBox) return
  try {
    scene.skyBox = new Cesium.SkyBox({
      sources: {
        positiveX: `${SKY_BOX_BASE}px.jpg`,
        negativeX: `${SKY_BOX_BASE}mx.jpg`,
        positiveY: `${SKY_BOX_BASE}py.jpg`,
        negativeY: `${SKY_BOX_BASE}my.jpg`,
        positiveZ: `${SKY_BOX_BASE}pz.jpg`,
        negativeZ: `${SKY_BOX_BASE}mz.jpg`,
      },
    })
    scene.skyBox.show = true
  } catch (err) {
    console.warn('[Cesium] 星空图层初始化失败：', err?.message ?? err)
  }
}

/**
 * 创建一个 GeoVis 数字地球实例（等价于 Cesium.Viewer）。
 * @param {HTMLElement|string} container 容器 DOM 元素或元素 id
 * @returns {GeoVis.Earth}
 */
export function createCesiumViewer(container, options = {}) {
  if (!Cesium) {
    throw new Error('GeoVis 未加载：请确认 index.html 已引入 /GeoVis.js')
  }

  const el = typeof container === 'string' ? document.getElementById(container) : container
  const earthTarget = el?.id || el
  installTerrainWorkerCompatibility(Cesium)
  const e = new Cesium.Earth(earthTarget, {
    scene3DOnly: false,
    // sampler3D volume rendering requires WebGL2. GeoVis 1.73 translates its
    // built-in GLSL sources for WebGL2, so the globe and the volume can share
    // the same context.
    contextOptions: { requestWebgl2: options.requestWebgl2 !== false },
  })
  installSampler3DUniformCompatibility(e.scene)
  // GeoVis 默认星空贴图（Assets/Textures/SkyBox/Version2_dark_*）未随本项目打包，
  // 导致看不到星空；这里用项目已提供的 tycho 星空贴图重建 skyBox。
  if (options.starSkyBox !== false) installStarSkyBox(e.scene)
  if (options.assignGlobal !== false) window.earth = e

  // 影像底图：服务商 / 样式 / 密钥都在 config/baseMap.js 中解析，
  // 通过 .env.local 的 VITE_MAP_PROVIDER、VITE_MAPBOX_TOKEN 等变量切换。
  const baseMap = options.baseMapUrl
    ? {
        layers: [{
          id: 'options',
          url: options.baseMapUrl,
          maximumLevel: options.baseMapMaxLevel || baseMapMaxLevel(),
          attribution: '',
        }],
        warnings: [],
      }
    : resolveBaseMapConfig()
  for (const warning of baseMap.warnings) console.warn('[GeoVis] 底图配置：', warning)
  if (options.baseMap !== false) {
    const baseMapLayers = []
    for (const layer of baseMap.layers) {
      try {
        const provider = new Cesium.UrlTemplateImageryProvider({
          url: layer.url,
          tilingScheme: new Cesium.WebMercatorTilingScheme(),
          minimumLevel: layer.minimumLevel ?? 0,
          maximumLevel: layer.maximumLevel,
          // 天地图等 WMTS/XYZ 服务用 {s} 轮换 t0~t7 子域名。
          subdomains: layer.subdomains,
          // 注记图层是带透明的 PNG，需要让 Cesium 按 alpha 混合。
          hasAlphaChannel: layer.hasAlphaChannel === true,
          credit: layer.attribution && Cesium.Credit ? new Cesium.Credit(layer.attribution) : undefined,
        })
        const imageryLayer = e.imageryLayers.addImageryProvider(provider)
        // 天地图注记图层可单独调透明度；底图图层默认 1。
        if (layer.alpha !== undefined) imageryLayer.alpha = layer.alpha
        if (layer.role === 'label') imageryLayer.show = true
        baseMapLayers.push(imageryLayer)
      } catch (error) {
        console.warn('[GeoVis] 影像底图加载失败：', error?.message ?? error)
      }
    }

    // GeoVis 初始化后可能异步追加一个内置默认影像层（部分环境带“未授权”水印），
    // 它会压在 .env 配置的底图之上。这里只在启动后的短时间窗口内把配置底图
    // 重新置顶，之后不再干预，避免影响风场标量图层等后来添加的影像层顺序。
    const raiseBaseMapLayers = () => {
      for (const visualLayer of baseMapLayers) {
        try {
          e.imageryLayers.raiseToTop(visualLayer)
        } catch {
          /* 图层可能已被移除。 */
        }
      }
    }
    raiseBaseMapLayers()
    const collection = e.imageryLayers
    const isConfiguredImagery = (layer) => {
      const provider = layer?.imageryProvider
      if (!provider) return false
      // 配置底图使用 UrlTemplateImageryProvider，风场标量图层使用
      // SingleTileImageryProvider；两者都保留。
      if (Cesium.UrlTemplateImageryProvider && provider instanceof Cesium.UrlTemplateImageryProvider) return true
      if (Cesium.SingleTileImageryProvider && provider instanceof Cesium.SingleTileImageryProvider) return true
      return Boolean(provider.url || provider._resource?._url || provider._url || provider._resource?.url)
    }
    const hideDefaultImagery = () => {
      if (!collection) return
      for (let i = 0; i < collection.length; i += 1) {
        const layer = collection.get(i)
        if (isConfiguredImagery(layer)) continue
        // GeoVis 内置默认影像层（通常无 URL，部分环境带“未授权”水印）。
        // .env 已显式选择底图，直接隐藏它，但保留图层对象，避免破坏
        // GeoVis 内部对默认影像层的引用导致球体不渲染。
        try {
          layer.show = false
        } catch {
          /* 图层可能已被移除。 */
        }
      }
    }
    // 内置层可能在 Earth 构造时或若干帧后异步出现，启动窗口内定期隐藏；
    // 之后若再出现，下面的 layerAdded 监听会继续隐藏。
    hideDefaultImagery()
    const defaultHideTimer = setInterval(hideDefaultImagery, 500)
    setTimeout(() => clearInterval(defaultHideTimer), 15000)
    if (collection?.layerAdded?.addEventListener) {
      const onLayerAdded = (addedLayer) => {
        if (isConfiguredImagery(addedLayer)) return
        try {
          addedLayer.show = false
        } catch {
          /* 图层可能已被移除。 */
        }
      }
      collection.layerAdded.addEventListener(onLayerAdded)
    }
  }
  // 瓦片尚未加载或加载失败时，避免球体显示为刺眼的纯白。
  if (e.scene?.globe && Cesium.Color) {
    e.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b3153')
  }

  // Enable high-resolution satellite imagery only when the camera approaches
  // the surface. Cesium imagery providers with minimumLevel=8 render white
  // placeholder ancestors, so keep this provider at its natural level 0 and
  // toggle the layer by camera distance instead.
  let detailLayer = null
  e.scene.postRender.addEventListener(() => {
    if (options.detailMap === false || !DETAIL_MAP_URL) return
    const height = e.camera.positionCartographic?.height
    if (!Number.isFinite(height)) return
    if (height < 1500000 && !detailLayer) {
      try {
        const provider = new Cesium.UrlTemplateImageryProvider({
          url: DETAIL_MAP_URL,
          tilingScheme: new Cesium.WebMercatorTilingScheme(),
          maximumLevel: 18,
        })
        detailLayer = e.imageryLayers.addImageryProvider(provider)
      } catch (error) {
        console.warn('近地影像图层不可用', error)
      }
    }
    if (detailLayer) {
      if (height < 1500000) detailLayer.show = true
      else if (height > 1800000) detailLayer.show = false
    }
  })

  // 适当放宽瓦片细分并关闭昂贵的全屏抗锯齿，
  // 在拖动/滚轮缩放时可显著减少低端显卡的逐帧压力。
  if (e.scene?.globe) e.scene.globe.maximumScreenSpaceError = 3
  if (e.scene && 'fxaa' in e.scene) e.scene.fxaa = false

  // 暂时不接入内网 GeoVis 地形服务，统一使用椭球地形。
  e.scene.terrainProvider = new Cesium.EllipsoidTerrainProvider()

  // 初始以东亚为中心、正北朝上展示较大的数字地球。
  if (options.initialView !== false) {
    const view = typeof options.initialView === 'object'
      ? { ...INITIAL_GLOBE_VIEW, ...options.initialView }
      : INITIAL_GLOBE_VIEW
    const height = Number(view.height) > 0 ? Number(view.height) : INITIAL_GLOBE_VIEW.height
    e.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(Number(view.longitude), Number(view.latitude), height),
      orientation: {
        heading: Number(view.heading) || 0,
        pitch: Number.isFinite(Number(view.pitch)) ? Number(view.pitch) : -Math.PI / 2,
        roll: Number(view.roll) || 0,
      },
    })
  }

  return e
}

/**
 * 单例初始化（供主地图复用）。
 * @param {HTMLElement|string} container
 * @returns {GeoVis.Earth}
 */
export function initCesium(container) {
  if (earth && !earth.isDestroyed?.()) {
    return earth
  }
  earth = createCesiumViewer(container)
  return earth
}

/** 获取已初始化的地球实例 */
export function getCesiumViewer() {
  return earth
}

/** 销毁地球 */
export function destroyCesium() {
  if (earth) {
    earth.destroy?.()
    earth = null
  }
}

export { Cesium }
