/**
 * 组合计算与绘制两套 Primitive。移植自 hongfaqiu/cesium-wind-layer（MIT）。
 */
import { deepMerge } from './utils.js'
import { WindParticlesComputing } from './WindParticlesComputing.js'
import { WindParticlesRendering } from './WindParticlesRendering.js'

export class WindParticleSystem {
  constructor(context, windData, options, viewerParameters, scene) {
    this.context = context
    this.options = options
    this.viewerParameters = viewerParameters
    this.computing = new WindParticlesComputing(context, windData, options, viewerParameters, scene)
    this.rendering = new WindParticlesRendering(context, options, viewerParameters, this.computing)
  }

  getPrimitives() {
    return [
      this.computing.primitives.calculateSpeed,
      this.computing.primitives.updatePosition,
      this.computing.primitives.postProcessingPosition,
      this.rendering.primitives.segments,
    ]
  }

  changeOptions(options) {
    let maxParticlesChanged = false
    if (options.particlesTextureSize && this.options.particlesTextureSize !== options.particlesTextureSize) {
      maxParticlesChanged = true
    }

    const newOptions = deepMerge(options, this.options)
    if (newOptions.particlesTextureSize < 1) {
      throw new Error('particlesTextureSize 必须大于 0')
    }
    this.options = newOptions

    this.rendering.updateOptions(options)
    this.computing.updateOptions(options)
    if (maxParticlesChanged) {
      this.computing.destroyParticlesTextures()
      this.computing.createParticlesTextures()
      this.rendering.onParticlesTextureSizeChange()
    }
  }

  applyViewerParameters(viewerParameters) {
    this.viewerParameters = viewerParameters
    this.computing.viewerParameters = viewerParameters
    this.rendering.viewerParameters = viewerParameters
  }

  destroy() {
    this.computing.destroy()
    this.rendering.destroy()
  }
}
