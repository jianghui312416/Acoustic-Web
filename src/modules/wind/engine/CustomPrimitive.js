/**
 * 移植自 hongfaqiu/cesium-wind-layer（MIT）。
 *
 * 一个最小的 Cesium Primitive：每帧把 DrawCommand / ComputeCommand 追加到
 * frameState.commandList，从而在不改动 GeoVis 渲染管线的情况下执行自定义
 * GPU 粒子计算与绘制。
 */
import {
  BufferUsage,
  ClearCommand,
  Color,
  ComputeCommand,
  DrawCommand,
  Matrix4,
  Pass,
  RenderState,
  ShaderProgram,
  VertexArray,
  defined,
  destroyObject,
} from './cesium.js'

export default class CustomPrimitive {
  constructor(options) {
    this.commandType = options.commandType
    this.geometry = options.geometry
    this.attributeLocations = options.attributeLocations
    this.primitiveType = options.primitiveType
    this.pass = options.pass ?? Pass.OPAQUE
    this.uniformMap = options.uniformMap || {}
    this.vertexShaderSource = options.vertexShaderSource
    this.fragmentShaderSource = options.fragmentShaderSource
    this.rawRenderState = options.rawRenderState
    this.boundingVolume = options.boundingVolume
    this.count = options.count
    this.framebuffer = options.framebuffer
    this.outputTexture = options.outputTexture
    this.autoClear = options.autoClear ?? false
    this.preExecute = options.preExecute
    this.show = true
    this.commandToExecute = undefined
    this.clearCommand = undefined
    this.isDynamic = options.isDynamic ?? (() => true)

    if (this.autoClear) {
      this.clearCommand = new ClearCommand({
        color: new Color(0.0, 0.0, 0.0, 0.0),
        depth: 1.0,
        framebuffer: this.framebuffer,
        pass: Pass.OPAQUE,
      })
    }
  }

  createCommand(context) {
    if (this.commandType === 'Draw') {
      const vertexArray = VertexArray.fromGeometry({
        context,
        geometry: this.geometry,
        attributeLocations: this.attributeLocations,
        bufferUsage: BufferUsage.STATIC_DRAW,
      })
      const shaderProgram = ShaderProgram.fromCache({
        context,
        vertexShaderSource: this.vertexShaderSource,
        fragmentShaderSource: this.fragmentShaderSource,
        attributeLocations: this.attributeLocations,
      })
      const renderState = RenderState.fromCache(this.rawRenderState)
      return new DrawCommand({
        owner: this,
        vertexArray,
        primitiveType: this.primitiveType,
        count: this.count,
        modelMatrix: Matrix4.IDENTITY,
        boundingVolume: this.boundingVolume,
        renderState,
        shaderProgram,
        framebuffer: this.framebuffer,
        uniformMap: this.uniformMap,
        pass: this.pass,
      })
    }
    if (this.commandType === 'Compute') {
      return new ComputeCommand({
        owner: this,
        fragmentShaderSource: this.fragmentShaderSource,
        uniformMap: this.uniformMap,
        outputTexture: this.outputTexture,
        persists: true,
      })
    }
    throw new Error('未知的 CustomPrimitive 命令类型')
  }

  update(frameState) {
    if (!this.isDynamic()) return
    if (!this.show || !defined(frameState)) return
    if (!defined(this.commandToExecute)) {
      this.commandToExecute = this.createCommand(frameState.context)
    }
    if (defined(this.preExecute)) this.preExecute()
    if (!frameState.commandList) return

    if (defined(this.clearCommand)) frameState.commandList.push(this.clearCommand)
    if (defined(this.commandToExecute)) frameState.commandList.push(this.commandToExecute)
  }

  setGeometry(context, geometry) {
    this.geometry = geometry
    if (defined(this.commandToExecute)) {
      this.commandToExecute.vertexArray = VertexArray.fromGeometry({
        context,
        geometry,
        attributeLocations: this.attributeLocations,
        bufferUsage: BufferUsage.STATIC_DRAW,
      })
    }
  }

  isDestroyed() {
    return false
  }

  destroy() {
    if (defined(this.commandToExecute)) {
      // 释放 GPU 资源：绘制命令持有顶点数组和着色器程序；计算命令只持有
      // 着色器程序。缺少这一步时反复开关风场会持续泄漏显存。
      this.commandToExecute.vertexArray?.destroy?.()
      this.commandToExecute.vertexArray = undefined
      this.commandToExecute.shaderProgram?.destroy?.()
      this.commandToExecute.shaderProgram = undefined
    }
    this.clearCommand = undefined
    return destroyObject(this)
  }
}
