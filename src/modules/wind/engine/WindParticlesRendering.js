/**
 * 风场粒子绘制阶段：把计算纹理里的粒子位置投影成屏幕上的短线段，
 * 线段宽度/长度随风速变化，颜色取自色标纹理。
 *
 * 移植自 hongfaqiu/cesium-wind-layer（MIT），主要改动：
 * - 使用 GeoVis 1.73 可用的 GLSL 约定；
 * - 不再创建未被使用的全屏深度 framebuffer；
 * - 绘制命令放在 OPAQUE 通道（GLOBE 之后），靠深度测试遮挡远半球粒子。
 */
import {
  Appearance,
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Cartesian4,
  Color,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  Pass,
  PixelDatatype,
  PixelFormat,
  PrimitiveType,
  Rectangle,
  Sampler,
  SceneMode,
  Texture,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureWrap,
} from './cesium.js'
import CustomPrimitive from './CustomPrimitive.js'
import { ShaderManager } from './ShaderManager.js'
import { deepMerge } from './utils.js'
import { DefaultOptions } from './defaults.js'

function clamp01(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return number < 0 ? 0 : number > 1 ? 1 : number
}

export class WindParticlesRendering {
  constructor(context, options, viewerParameters, computing) {
    this.context = context
    this.options = options
    this.viewerParameters = viewerParameters
    this.computing = computing

    if (typeof options.particlesTextureSize !== 'number' || options.particlesTextureSize <= 0) {
      this.options.particlesTextureSize = 256
    }

    this.colorTable = this.createColorTableTexture()
    this.primitives = this.createPrimitives()
  }

  createColorTableTexture() {
    const colors = Array.isArray(this.options.colors) && this.options.colors.length
      ? this.options.colors
      : ['#ffffff']
    const bytes = new Uint8Array(colors.length * 4)
    colors.forEach((css, index) => {
      const color = Color.fromCssColorString(css) || Color.WHITE
      bytes[index * 4] = Math.round(color.red * 255)
      bytes[index * 4 + 1] = Math.round(color.green * 255)
      bytes[index * 4 + 2] = Math.round(color.blue * 255)
      bytes[index * 4 + 3] = Math.round(color.alpha * 255)
    })

    return new Texture({
      context: this.context,
      width: colors.length,
      height: 1,
      pixelFormat: PixelFormat.RGBA,
      pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
      sampler: new Sampler({
        minificationFilter: TextureMinificationFilter.LINEAR,
        magnificationFilter: TextureMagnificationFilter.LINEAR,
        wrapS: TextureWrap.CLAMP_TO_EDGE,
        wrapT: TextureWrap.CLAMP_TO_EDGE,
      }),
      source: {
        width: colors.length,
        height: 1,
        arrayBufferView: bytes,
      },
    })
  }

  createSegmentsGeometry() {
    const repeatVertex = 4
    const textureSize = this.options.particlesTextureSize
    const particleCount = textureSize ** 2
    const st = new Float32Array(particleCount * repeatVertex * 2)
    const normal = new Float32Array(particleCount * repeatVertex * 3)
    const indexes = new Uint32Array(particleCount * 6)

    let cursor = 0
    for (let s = 0; s < textureSize; s += 1) {
      for (let t = 0; t < textureSize; t += 1) {
        const u = s / textureSize
        const v = t / textureSize
        for (let i = 0; i < repeatVertex; i += 1) {
          st[cursor * 2] = u
          st[cursor * 2 + 1] = v
          cursor += 1
        }
      }
    }

    for (let i = 0; i < particleCount; i += 1) {
      const base = i * 4
      // 每个粒子是两个三角形组成的矩形；normal.x 选择用前/中/后哪个点，
      // normal.y 决定向线段哪一侧偏移。
      normal.set([-1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0], base * 3)
      indexes.set([base, base + 1, base + 2, base + 2, base + 1, base + 3], i * 6)
    }

    return new Geometry({
      attributes: new GeometryAttributes({
        st: new GeometryAttribute({
          componentDatatype: ComponentDatatype.FLOAT,
          componentsPerAttribute: 2,
          values: st,
        }),
        normal: new GeometryAttribute({
          componentDatatype: ComponentDatatype.FLOAT,
          componentsPerAttribute: 3,
          values: normal,
        }),
      }),
      indices: indexes,
    })
  }

  createRawRenderState() {
    return Appearance.getDefaultRenderState(true, false, {
      viewport: undefined,
      depthTest: { enabled: true },
      depthMask: false,
      blending: {
        enabled: true,
        blendEquation: 32774, // GL_FUNC_ADD
        blendFuncSource: 770, // GL_SRC_ALPHA
        blendFuncDestination: 771, // GL_ONE_MINUS_SRC_ALPHA
      },
    })
  }

  createPrimitives() {
    const textureSize = this.options.particlesTextureSize
    const indexCount = textureSize * textureSize * 6
    const segments = new CustomPrimitive({
      commandType: 'Draw',
      attributeLocations: { st: 0, normal: 1 },
      geometry: this.createSegmentsGeometry(),
      primitiveType: PrimitiveType.TRIANGLES,
      count: indexCount,
      // 没有包围体时 GeoVis 的视锥裁剪会把自定义命令当成无限远；给一个
      // 覆盖全球的包围球，保证命令进入 OPAQUE 通道。
      boundingVolume: BoundingSphere.fromRectangle3D(
        Rectangle.fromDegrees(-180, -90, 180, 90)
      ),
      // 与上游一致放在 OPAQUE 通道：GeoVis 先渲染 GLOBE 通道写入深度，
      // 粒子在 OPAQUE 通道按深度测试剔除远半球和被地形遮挡的部分。
      // 不要放 TRANSLUCENT：该通道按 boundingVolume 排序，自定义几何体
      // 没有可用的粒子包围体，排序结果不可靠。
      pass: Pass.OPAQUE,
      uniformMap: {
        previousParticlesPosition: () => this.computing.particlesTextures.previousParticlesPosition,
        currentParticlesPosition: () => this.computing.particlesTextures.currentParticlesPosition,
        postProcessingPosition: () => this.computing.particlesTextures.postProcessingPosition,
        particlesSpeed: () => this.computing.particlesTextures.particlesSpeed,
        colorTable: () => this.colorTable,
        domain: () => new Cartesian2(
          this.options.domain?.min ?? this.computing.windData.speed.min,
          this.options.domain?.max ?? this.computing.windData.speed.max
        ),
        displayRange: () => new Cartesian2(
          this.options.displayRange?.min ?? this.computing.windData.speed.min,
          this.options.displayRange?.max ?? this.computing.windData.speed.max
        ),
        particleHeight: () => this.options.particleHeight || 0,
        aspect: () => this.context.drawingBufferWidth / this.context.drawingBufferHeight,
        pixelRatio: () => this.viewerParameters.pixelRatio ?? 2 / Math.max(1, this.context.drawingBufferHeight),
        opacity: () => clamp01(this.options.opacity ?? 0.9),
        colorMode: () => (this.options.colorMode === 'mono' ? 1 : 0),
        monoColor: () => {
          const color = Color.fromCssColorString(this.options.monoColor || '#e8f7ff') || Color.WHITE
          return new Cartesian3(color.red, color.green, color.blue)
        },
        tailAlpha: () => clamp01(this.options.tailAlpha ?? 0.05),
        speedThreshold: () => clamp01(this.options.speedThreshold ?? 0),
        lineWidth: () => {
          const width = this.options.lineWidth || DefaultOptions.lineWidth
          return new Cartesian2(width.min, width.max)
        },
        lineLength: () => {
          const length = this.options.lineLength || DefaultOptions.lineLength
          return new Cartesian2(length.min, length.max)
        },
        is3D: () => this.viewerParameters.sceneMode === SceneMode.SCENE3D,
        globeClip: () => {
          const clip = this.viewerParameters.globeClip
          // w=1 启用轮廓裁剪，w=0 表示不可用（此时不要在片元里丢弃整层）。
          return clip
            ? new Cartesian4(clip.x, clip.y, clip.radius, 1)
            : new Cartesian4(0, 0, 0, 0)
        },
      },
      vertexShaderSource: ShaderManager.getSegmentDrawVertexShader(),
      fragmentShaderSource: ShaderManager.getSegmentDrawFragmentShader(),
      rawRenderState: this.createRawRenderState(),
    })

    return { segments }
  }

  onParticlesTextureSizeChange() {
    const geometry = this.createSegmentsGeometry()
    this.primitives.segments.setGeometry(this.context, geometry)
    const count = this.options.particlesTextureSize ** 2 * 6
    this.primitives.segments.count = count
    if (this.primitives.segments.commandToExecute) {
      this.primitives.segments.commandToExecute.count = count
    }
  }

  onColorTableChange() {
    this.colorTable.destroy()
    this.colorTable = this.createColorTableTexture()
  }

  updateOptions(options) {
    const needUpdateColorTable = options.colors
      && JSON.stringify(options.colors) !== JSON.stringify(this.options.colors)
    this.options = deepMerge(options, this.options)
    if (needUpdateColorTable) this.onColorTableChange()
  }

  destroy() {
    Object.values(this.primitives || {}).forEach((primitive) => primitive.destroy())
    this.colorTable?.destroy()
    this.primitives = {}
  }
}
