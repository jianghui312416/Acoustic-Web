/**
 * GeoVis（Cesium 1.73 定制版）适配层。
 *
 * 本项目没有把 `cesium` 作为 npm 依赖，数字地球由 index.html 里的
 * /GeoVis.js 暴露为 window.GeoVis。cesium-wind-layer 引擎源码使用
 * `import { ... } from 'cesium'`，这里把同一个命名空间转成 ES 模块，
 * 让移植过来的引擎无需再打包一份 Cesium。
 */
const Cesium = window.GeoVis

if (!Cesium) {
  throw new Error('GeoVis 未加载：风场渲染引擎需要 window.GeoVis')
}

export const {
  Appearance,
  BoundingSphere,
  BufferUsage,
  Cartesian2,
  Cartesian3,
  Cartesian4,
  ClearCommand,
  Color,
  ComponentDatatype,
  ComputeCommand,
  DrawCommand,
  Framebuffer,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  Matrix4,
  Pass,
  PixelDatatype,
  PixelFormat,
  PrimitiveType,
  Rectangle,
  RenderState,
  Sampler,
  SceneMode,
  ShaderProgram,
  ShaderSource,
  Texture,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureWrap,
  VertexArray,
  defined,
  destroyObject,
} = Cesium

// `Math` 是 Cesium 的 Math 命名空间，与全局 Math 不同；引擎用
// `import { Math as CesiumMath }` 的方式引用它。
export const Math = Cesium.Math
