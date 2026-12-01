/**
 * cesium-wind-layer 的默认参数（保持与上游一致的字段名和默认值）。
 */
export const DefaultOptions = Object.freeze({
  particlesTextureSize: 100,
  dropRate: 0.003,
  particleHeight: 120,
  dropRateBump: 0.01,
  speedFactor: 1,
  lineWidth: { min: 0.8, max: 1.5 },
  lineLength: { min: 10, max: 25 },
  colors: ['white'],
  // 图层合成参数：粒子图层与底图 / 标量风速图层解耦。
  opacity: 0.9,
  colorMode: 'color',
  monoColor: '#e8f7ff',
  tailAlpha: 0.05,
  speedThreshold: 0,
  flipY: false,
  useViewerBounds: false,
  domain: undefined,
  displayRange: undefined,
  dynamic: true,
})
