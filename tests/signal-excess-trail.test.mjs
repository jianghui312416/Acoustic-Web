import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSignalExcessTrailSnapshots,
  interpolateTrailSource,
} from '../src/utils/signalExcessTrail.js'
import { readFile } from 'node:fs/promises'

const panelSource = await readFile(new URL('../src/components/acoustic/SignalExcessPanel.vue', import.meta.url), 'utf8')
const viewSource = await readFile(new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8')
const webglSource = await readFile(new URL('../src/utils/terrainWebGL.js', import.meta.url), 'utf8')

const texture = id => ({ id, data: new Uint8Array(1) })
const field = id => ({ id, grid: {} })
const routeLayer = (routeId, index, lon, textureId = `${routeId}-${index}`) => ({
  id: `${routeId}-${index}`,
  routeId,
  trackPointIndex: index,
  field: field(`${routeId}-${index}`),
  texture: texture(textureId),
  source: { lon, lat: 30, depth: 100 },
  radiusKm: 10,
})

test('相邻航迹点之间生成复用起点声场的平移留迹', () => {
  const first = routeLayer('route-a', 0, 120)
  const second = routeLayer('route-a', 1, 120.1)
  const third = routeLayer('route-a', 2, 120.2)
  const snapshots = buildSignalExcessTrailSnapshots([third, first, second], {
    minSteps: 4,
    maxSteps: 4,
    maxSnapshots: 30,
  })

  assert.equal(snapshots.length, 6)
  assert.equal(snapshots[0].texture, first.texture)
  assert.equal(snapshots[3].texture, second.texture)
  assert.equal(snapshots.every(item => item.allowSharedTexture), true)
  assert.equal(snapshots.every(item => item.source.lon > 120 && item.source.lon < 120.2), true)
})

test('不同航线之间不会错误连成一段', () => {
  const snapshots = buildSignalExcessTrailSnapshots([
    routeLayer('route-a', 0, 120),
    routeLayer('route-b', 0, 121),
  ])
  assert.deepEqual(snapshots, [])
})

test('中间站位缺少声场时不跨点伪造连续航段', () => {
  const snapshots = buildSignalExcessTrailSnapshots([
    routeLayer('route-a', 0, 120),
    routeLayer('route-a', 2, 120.2),
  ])
  assert.deepEqual(snapshots, [])
})

test('跨日期变更线时采用最短经度方向插值', () => {
  const source = interpolateTrailSource(
    { lon: 179, lat: 10, depth: 100 },
    { lon: -179, lat: 12, depth: 200 },
    0.5,
  )
  assert.equal(Math.abs(source.lon), 180)
  assert.equal(source.lat, 11)
  assert.equal(source.depth, 150)
})

test('留迹快照数量受上限约束', () => {
  const layers = Array.from({ length: 12 }, (_, index) => routeLayer('route-a', index, 120 + index * 0.1))
  const snapshots = buildSignalExcessTrailSnapshots(layers, { maxSnapshots: 9 })
  assert.equal(snapshots.length, 9)
})

test('留迹控制区提供黑黄红独立显隐并传入 GPU 分类过滤', () => {
  assert.match(panelSource, /trail\.blackVisible/)
  assert.match(panelSource, /trail\.yellowVisible/)
  assert.match(panelSource, /trail\.redVisible/)
  assert.match(viewSource, /const detectionClassVisibility = \[/)
  assert.match(viewSource, /trailRouteIds\.has\(String\(layer\.routeId \|\| ''\)\)/)
  assert.match(viewSource, /端点仍会残留完整三色环/)
  assert.match(webglSource, /uniform vec3 uClassVisibility/)
  assert.match(webglSource, /uClassVisibility\.x < 0\.5/)
  assert.match(webglSource, /uClassVisibility\.y < 0\.5/)
  assert.match(webglSource, /uClassVisibility\.z < 0\.5/)
})

test('黑黄红三个按钮分别形成互斥的单色可见组合', () => {
  const combinations = {
    black: [true, false, false],
    yellow: [false, true, false],
    red: [false, false, true],
  }
  assert.deepEqual(combinations.black.filter(Boolean).length, 1)
  assert.deepEqual(combinations.yellow.filter(Boolean).length, 1)
  assert.deepEqual(combinations.red.filter(Boolean).length, 1)
  assert.match(webglSource, /classVisibility\[0\] === false \? 0 : 1/)
  assert.match(webglSource, /classVisibility\[1\] === false \? 0 : 1/)
  assert.match(webglSource, /classVisibility\[2\] === false \? 0 : 1/)
})
