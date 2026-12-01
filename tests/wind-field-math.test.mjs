import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_STEP_DEGREES,
  advanceParticleRK2,
  areaWeightedLatitude,
  buildColorLut,
  metersPerDegree,
  sampleBilinearField,
  wrapLongitude,
} from '../src/modules/wind/engine/windMath.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFile(path.join(root, file), 'utf8')

function constantField(u, v) {
  const field = { u: [u, u, u, u], v: [v, v, v, v] }
  const bounds = { west: -180, south: -90, east: 180, north: 90 }
  return (lon, lat) => sampleBilinearField(field, 2, 2, bounds, lon, lat)
}

function lcg(seed = 12345) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

test('恒定东向风场：粒子只向东移动', () => {
  const sample = constantField(10, 0)
  const result = advanceParticleRK2(0, 0, sample, 800)
  assert.ok(result.dlon > 0, `dlon 应大于 0，实际 ${result.dlon}`)
  assert.ok(Math.abs(result.dlat) < 1e-9, `dlat 应约为 0，实际 ${result.dlat}`)
  assert.ok(result.dlon <= MAX_STEP_DEGREES + 1e-9)
})

test('恒定北向风场：粒子只向北移动', () => {
  const sample = constantField(0, 10)
  const result = advanceParticleRK2(20, 10, sample, 800)
  assert.ok(result.dlat > 0, `dlat 应大于 0，实际 ${result.dlat}`)
  assert.ok(Math.abs(result.dlon) < 1e-9, `dlon 应约为 0，实际 ${result.dlon}`)
})

test('零风速场：粒子位置保持不变', () => {
  const sample = constantField(0, 0)
  const result = advanceParticleRK2(30, -20, sample, 800)
  assert.equal(result.dlon, 0)
  assert.equal(result.dlat, 0)
})

test('极区经度位移被步长上限约束，不会瞬移', () => {
  const sample = constantField(200, 0)
  const result = advanceParticleRK2(0, 89.9, sample, 5000)
  assert.ok(Math.hypot(result.dlon, result.dlat) <= MAX_STEP_DEGREES + 1e-6)
})

test('面积加权采样在南北半球对称且不聚集极区', () => {
  assert.ok(Math.abs(areaWeightedLatitude(0.5, -90, 90)) < 1e-9)
  assert.ok(Math.abs(areaWeightedLatitude(0, -90, 90) + 90) < 1e-9)
  assert.ok(Math.abs(areaWeightedLatitude(1, -90, 90) - 90) < 1e-9)

  const random = lcg(20240102)
  let polar = 0
  const total = 20000
  for (let i = 0; i < total; i += 1) {
    const lat = areaWeightedLatitude(random(), -90, 90)
    if (Math.abs(lat) > 60) polar += 1
  }
  const fraction = polar / total
  // 球面面积比例 (1 - sin60°) ≈ 0.134；按纬度均匀采样约为 0.333。
  assert.ok(fraction > 0.1 && fraction < 0.17, `|lat|>60° 占比 ${fraction} 应接近 0.134`)

  let uniformPolar = 0
  for (let i = 0; i < total; i += 1) {
    if (Math.abs(-90 + random() * 180) > 60) uniformPolar += 1
  }
  assert.ok(uniformPolar / total > 0.3, '对照组（按纬度均匀采样）应显著更集中于极区')
})

test('双线性插值在区域网格上正确，并处理越界', () => {
  const field = { u: [0, 10, 0, 10], v: [1, 1, 3, 3] }
  const bounds = { west: 100, south: 10, east: 110, north: 20 }
  const center = sampleBilinearField(field, 2, 2, bounds, 105, 15)
  assert.ok(Math.abs(center.u - 5) < 1e-9)
  assert.ok(Math.abs(center.v - 2) < 1e-9)
  assert.equal(sampleBilinearField(field, 2, 2, bounds, 90, 15), null)
  assert.equal(sampleBilinearField(field, 2, 2, bounds, 105, 30), null)
})

test('米/度长度：经度距离随纬度减小，极区不会为零', () => {
  const equator = metersPerDegree(0)
  const high = metersPerDegree(60)
  const pole = metersPerDegree(90)
  assert.ok(equator.lon > 111000 && equator.lon < 111500)
  assert.ok(high.lon > 50000 && high.lon < 60000)
  assert.ok(pole.lon >= 1)
  assert.ok(equator.lat > 110000)
})

test('经度归一化到 [-180, 180)', () => {
  assert.ok(Math.abs(wrapLongitude(190) + 170) < 1e-9)
  assert.ok(Math.abs(wrapLongitude(-190) - 170) < 1e-9)
  // 540° 归一化到 [-180, 180) 的 -180。
  assert.ok(Math.abs(wrapLongitude(540) + 180) < 1e-9)
})

test('色标查找表端点与中值', () => {
  const lut = buildColorLut(['#000000', '#ffffff'], 256)
  assert.equal(lut[0], 0)
  assert.equal(lut[255 * 3], 255)
  const mid = lut[128 * 3]
  assert.ok(mid > 120 && mid < 135)
})

test('着色器包含边界裁剪、半线宽、面积加权与抗锯齿修复', async () => {
  const shaders = await read('src/modules/wind/engine/shaders.js')
  assert.match(shaders, /smoothstep\(0\.0, 0\.22, facing\)/, '轮廓边缘应做 limbFade')
  assert.match(shaders, /\* 0\.5 \* pixelRatio/, '线宽应为半宽计算')
  assert.match(shaders, /globeClip\.w > 0\.5/, '轮廓裁剪不可用时不应整层丢弃')
  assert.match(shaders, /fwidth\(edge\)/, '应使用屏幕导数做抗锯齿')
  assert.match(shaders, /sinLow/, '重生撒点应按 sin(lat) 面积加权')
  assert.match(shaders, /max\(abs\(lonLength\), 1\.0\)/, '极区经度距离应有下限')
  assert.match(shaders, /MAX_STEP_DEGREES/)
})

test('计算阶段按帧间隔补偿并重置粒子历史', async () => {
  const computing = await read('src/modules/wind/engine/WindParticlesComputing.js')
  assert.match(computing, /frameRateAdjustment = clamp\(dt \* REFERENCE_FPS/)
  assert.match(computing, /resetParticles\(\)/)
  assert.match(computing, /dropRate \* this\.frameRateAdjustment/)
})

test('风速标量图层与粒子图层相互独立', async () => {
  const layer = await read('src/modules/wind/WindSpeedLayer.js')
  const store = await read('src/modules/wind/windFieldStore.js')
  assert.match(layer, /SingleTileImageryProvider/)
  assert.match(layer, /raiseToTop/)
  assert.match(store, /speedLayerEnabled/)
  assert.match(store, /speedLayerOpacity/)
  assert.match(store, /particleOpacity/)
  assert.match(store, /particleColorMode/)
})
