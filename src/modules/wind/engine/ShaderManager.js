import { ShaderSource } from './cesium.js'
import {
  calculateSpeedShader,
  postProcessingPositionFragmentShader,
  renderParticlesFragmentShader,
  renderParticlesVertexShader,
  updatePositionShader,
} from './shaders.js'

export class ShaderManager {
  static getCalculateSpeedShader() {
    return new ShaderSource({ sources: [calculateSpeedShader] })
  }

  static getUpdatePositionShader() {
    return new ShaderSource({ sources: [updatePositionShader] })
  }

  static getSegmentDrawVertexShader() {
    return new ShaderSource({ sources: [renderParticlesVertexShader] })
  }

  static getSegmentDrawFragmentShader() {
    return new ShaderSource({ sources: [renderParticlesFragmentShader] })
  }

  static getPostProcessingPositionShader() {
    return new ShaderSource({ sources: [postProcessingPositionFragmentShader] })
  }
}
