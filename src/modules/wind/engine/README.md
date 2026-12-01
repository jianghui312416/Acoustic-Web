# 风场引擎来源与改造说明

本目录是 [hongfaqiu/cesium-wind-layer](https://github.com/hongfaqiu/cesium-wind-layer)
（MIT License，v0.10.1）风场粒子引擎的移植版本，仅保留本数字地球需要的
GPU 粒子计算与绘制部分。

## 保留的公共契约

- `new WindLayer(viewer, windData, options)`
- `WindLayer#add/remove/destroy/updateWindData/updateOptions/getDataAtLonLat/show`
- 参数命名：`particlesTextureSize`、`particleHeight`、`lineWidth`、`lineLength`、
  `speedFactor`、`dropRate`、`dropRateBump`、`colors`、`flipY`、
  `useViewerBounds`、`domain`、`displayRange`、`dynamic`

## 为 GeoVis 1.73 做的改动

1. 不依赖 npm `cesium`，统一从 `window.GeoVis` 取类（见 `cesium.js`）。
2. 着色器去掉 `#version 300 es` 和 `out fragColor`，改用项目现有
   GeoVis 着色器相同的 `gl_FragColor` + `texture()` 写法。
3. 去掉常驻 `FrameRateMonitor` / `setInterval`；速度不再随帧率自动补偿。
4. 绘制命令放入半透明通道并关闭深度写入，粒子被数字地球深度正确遮挡。
5. 用 `czm_globeDepthTexture` + `gl_FragCoord` 判断远半球遮挡。
6. 色标纹理改为 8 位 RGBA，避免依赖浮点线性过滤扩展。
7. 相机、窗口尺寸监听均保存同一引用，可被正确移除。

## 许可

上游代码为 MIT License，移植与修改同样遵循 MIT。原始版权归 hongfaqiu 所有。
