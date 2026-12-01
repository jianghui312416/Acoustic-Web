/**
 * 风场 GPU 粒子计算阶段：把风向/风速写入纹理，在 GPU 上完成
 * 「采样风场 → 位置积分 → 越界/随机重生」三步。
 *
 * 移植自 hongfaqiu/cesium-wind-layer（MIT），并按本项目需求做了修复：
 * - 初始粒子位置改为在数据范围内随机撒点，避免所有粒子从 (0,0) 出发；
 * - 按真实帧间隔计算 frameRateAdjustment，低/高帧率下运动速度一致；
 * - 切换 ERA5 时次时重建粒子位置纹理，清除旧轨迹；
 * - 重生概率随帧间隔缩放，避免帧率影响粒子寿命。
 */
import {
  Cartesian2,
  PixelDatatype,
  PixelFormat,
  Sampler,
  Texture,
  TextureMagnificationFilter,
  TextureMinificationFilter,
} from './cesium.js'
import CustomPrimitive from './CustomPrimitive.js'
import { ShaderManager } from './ShaderManager.js'
import { deepMerge } from './utils.js'
import { areaWeightedLatitude } from './windMath.js'

const REFERENCE_FPS = 60
const MIN_DT = 1 / 240
const MAX_DT = 1 / 20

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

export class WindParticlesComputing {
  constructor(context, windData, options, viewerParameters, scene) {
    this.context = context
    this.options = options
    this.viewerParameters = viewerParameters
    this.windData = windData
    this.scene = scene
    this.frameRateAdjustment = 1
    this.lastFrameTimeMs = 0

    this.createWindTextures()
    this.createParticlesTextures()
    this.createComputingPrimitives()
  }

  createWindTextures() {
    const { width, height } = this.windData
    // GeoVis 1.73 的 RED/FLOAT 纹理在部分 WebGL2 驱动上不可采样；统一用
    // RGBA/FLOAT 存放标量（r 通道），兼容性更好，显存开销也很小。
    const pack = (array) => {
      const packed = new Float32Array(array.length * 4)
      for (let i = 0; i < array.length; i += 1) packed[i * 4] = array[i]
      return packed
    }
    const options = {
      context: this.context,
      width,
      height,
      pixelFormat: PixelFormat.RGBA,
      pixelDatatype: PixelDatatype.FLOAT,
      flipY: this.options.flipY ?? false,
      // 着色器里自己做双线性插值，纹理用 NEAREST 既准确又避免依赖
      // OES_texture_float_linear 扩展。
      sampler: new Sampler({
        minificationFilter: TextureMinificationFilter.NEAREST,
        magnificationFilter: TextureMagnificationFilter.NEAREST,
      }),
    }

    this.windTextures = {
      U: new Texture({
        ...options,
        source: { arrayBufferView: pack(this.windData.u.array) },
      }),
      V: new Texture({
        ...options,
        source: { arrayBufferView: pack(this.windData.v.array) },
      }),
    }
  }

  /** 在数据范围内按面积加权随机撒点，生成初始粒子位置纹理数据。 */
  createInitialParticleBuffer(size) {
    const buffer = new Float32Array(size * size * 4)
    const bounds = this.windData.bounds || { west: -180, south: -90, east: 180, north: 90 }
    const lonSpan = bounds.east - bounds.west
    const south = Math.min(bounds.south, bounds.north)
    const north = Math.max(bounds.south, bounds.north)
    for (let i = 0; i < size * size; i += 1) {
      const lon = bounds.west + Math.random() * lonSpan
      const lat = areaWeightedLatitude(Math.random(), south, north)
      buffer[i * 4] = lon
      buffer[i * 4 + 1] = lat
      buffer[i * 4 + 2] = 0
      buffer[i * 4 + 3] = 0
    }
    return buffer
  }

  createParticlesTextures() {
    const size = Math.max(1, Math.round(this.options.particlesTextureSize))
    const makeOptions = (arrayBufferView) => ({
      context: this.context,
      width: size,
      height: size,
      pixelFormat: PixelFormat.RGBA,
      pixelDatatype: PixelDatatype.FLOAT,
      flipY: false,
      source: { arrayBufferView },
      sampler: new Sampler({
        minificationFilter: TextureMinificationFilter.NEAREST,
        magnificationFilter: TextureMagnificationFilter.NEAREST,
      }),
    })

    const initial = this.createInitialParticleBuffer(size)
    const createPositionTexture = () => new Texture(makeOptions(new Float32Array(initial)))
    const speedTexture = new Texture(makeOptions(new Float32Array(size * size * 4)))

    this.particlesTextures = {
      previousParticlesPosition: createPositionTexture(),
      currentParticlesPosition: createPositionTexture(),
      nextParticlesPosition: createPositionTexture(),
      postProcessingPosition: createPositionTexture(),
      particlesSpeed: speedTexture,
    }
  }

  destroyParticlesTextures() {
    Object.values(this.particlesTextures || {}).forEach((texture) => texture.destroy())
  }

  /** 清空粒子历史（切换时次/经纬度范围时调用），避免旧轨迹残留。 */
  resetParticles() {
    this.destroyParticlesTextures()
    this.createParticlesTextures()
  }

  createComputingPrimitives() {
    const calcSpeed = new CustomPrimitive({
      commandType: 'Compute',
      uniformMap: {
        U: () => this.windTextures.U,
        V: () => this.windTextures.V,
        speedRange: () => new Cartesian2(this.windData.speed.min, this.windData.speed.max),
        currentParticlesPosition: () => this.particlesTextures.currentParticlesPosition,
        speedScaleFactor: () => (this.viewerParameters.pixelSize + 50) * this.options.speedFactor,
        frameRateAdjustment: () => this.frameRateAdjustment,
        dimension: () => new Cartesian2(this.windData.width, this.windData.height),
        minimum: () => new Cartesian2(this.windData.bounds.west, this.windData.bounds.south),
        maximum: () => new Cartesian2(this.windData.bounds.east, this.windData.bounds.north),
      },
      fragmentShaderSource: ShaderManager.getCalculateSpeedShader(),
      outputTexture: this.particlesTextures.particlesSpeed,
      preExecute: () => {
        // 按真实帧间隔补偿：以 60fps 为基准，限制在 [0.25, 3] 倍，
        // 避免切换标签页/暂停后回来时粒子瞬移。
        const now = nowMs()
        if (!this.lastFrameTimeMs) this.lastFrameTimeMs = now - 1000 / REFERENCE_FPS
        const dt = clamp((now - this.lastFrameTimeMs) / 1000, MIN_DT, MAX_DT)
        this.lastFrameTimeMs = now
        this.frameRateAdjustment = clamp(dt * REFERENCE_FPS, 0.25, 3)

        // 三个位置纹理轮转：上一帧的 postProcessing 结果是这一帧的起点。
        const temp = this.particlesTextures.previousParticlesPosition
        this.particlesTextures.previousParticlesPosition = this.particlesTextures.currentParticlesPosition
        this.particlesTextures.currentParticlesPosition = this.particlesTextures.postProcessingPosition
        this.particlesTextures.postProcessingPosition = temp
        if (calcSpeed.commandToExecute) {
          calcSpeed.commandToExecute.outputTexture = this.particlesTextures.particlesSpeed
        }
      },
      isDynamic: () => this.options.dynamic,
    })

    const updatePosition = new CustomPrimitive({
      commandType: 'Compute',
      uniformMap: {
        currentParticlesPosition: () => this.particlesTextures.currentParticlesPosition,
        particlesSpeed: () => this.particlesTextures.particlesSpeed,
      },
      fragmentShaderSource: ShaderManager.getUpdatePositionShader(),
      outputTexture: this.particlesTextures.nextParticlesPosition,
      preExecute: () => {
        if (updatePosition.commandToExecute) {
          updatePosition.commandToExecute.outputTexture = this.particlesTextures.nextParticlesPosition
        }
      },
      isDynamic: () => this.options.dynamic,
    })

    const postProcessingPosition = new CustomPrimitive({
      commandType: 'Compute',
      uniformMap: {
        nextParticlesPosition: () => this.particlesTextures.nextParticlesPosition,
        particlesSpeed: () => this.particlesTextures.particlesSpeed,
        lonRange: () => this.viewerParameters.lonRange,
        latRange: () => this.viewerParameters.latRange,
        dataLonRange: () => new Cartesian2(this.windData.bounds.west, this.windData.bounds.east),
        dataLatRange: () => new Cartesian2(this.windData.bounds.south, this.windData.bounds.north),
        randomCoefficient: () => Math.random(),
        // dropRate 是「每 1/60 秒」的概率，按 frameRateAdjustment 缩放后
        // 在 30fps / 120fps 下粒子寿命保持一致。
        dropRate: () => clamp(this.options.dropRate * this.frameRateAdjustment, 0, 1),
        dropRateBump: () => clamp(this.options.dropRateBump * this.frameRateAdjustment, 0, 1),
        useViewerBounds: () => this.options.useViewerBounds,
      },
      fragmentShaderSource: ShaderManager.getPostProcessingPositionShader(),
      outputTexture: this.particlesTextures.postProcessingPosition,
      preExecute: () => {
        if (postProcessingPosition.commandToExecute) {
          postProcessingPosition.commandToExecute.outputTexture = this.particlesTextures.postProcessingPosition
        }
      },
      isDynamic: () => this.options.dynamic,
    })

    this.primitives = { calculateSpeed: calcSpeed, updatePosition, postProcessingPosition }
  }

  recreateWindTextures() {
    Object.values(this.windTextures || {}).forEach((texture) => texture.destroy())
    this.createWindTextures()
  }

  updateWindData(data) {
    this.windData = data
    this.recreateWindTextures()
    // 新的时次/范围：重建粒子位置，避免旧轨迹与新纹理混在一起。
    this.resetParticles()
  }

  updateOptions(options) {
    const needUpdateWindTextures = options.flipY !== undefined && options.flipY !== this.options.flipY
    this.options = deepMerge(options, this.options)
    if (needUpdateWindTextures) this.recreateWindTextures()
  }

  destroy() {
    Object.values(this.windTextures || {}).forEach((texture) => texture.destroy())
    this.destroyParticlesTextures()
    Object.values(this.primitives || {}).forEach((primitive) => primitive.destroy())
    this.windTextures = {}
    this.particlesTextures = {}
    this.primitives = {}
  }
}
