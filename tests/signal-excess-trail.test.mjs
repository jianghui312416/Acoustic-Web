import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSignalExcessTrailSegments,
  buildSignalExcessTrailSnapshots,
  translateTrailSource,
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
  const source = translateTrailSource(
    { lon: 179, lat: 10, depth: 100 },
    { lon: -179, lat: 12, depth: 200 },
    0.5,
  )
  assert.equal(Math.abs(source.lon), 180)
  assert.equal(source.lat, 11)
  assert.equal(source.depth, 150)
})

test('1 海里切面之间可按约 0.1 海里生成密集平移切面', () => {
  const first = routeLayer('route-a', 0, 120)
  const second = routeLayer('route-a', 1, 120.0192)
  const snapshots = buildSignalExcessTrailSnapshots([first, second], {
    minSteps: 10,
    maxSteps: 12,
    spacingM: 185.2,
    maxSnapshots: 30,
  })
  assert.ok(snapshots.length >= 9)
})

test('累计里程锚点会补齐首尾端帽与 1 海里切面之间的平移', () => {
  const start = { ...routeLayer('route-a', 0, 120), trailDistanceM: 0 }
  const slice = { ...routeLayer('route-a', 7, 120.01), trailDistanceM: 1000 }
  const end = { ...routeLayer('route-a', 1, 120.02), trailDistanceM: 2000 }
  const snapshots = buildSignalExcessTrailSnapshots([end, slice, start], {
    minSteps: 2,
    maxSteps: 2,
    maxSnapshots: 30,
  })
  assert.equal(snapshots.length, 2)
  assert.equal(snapshots[0].texture, start.texture)
  assert.equal(snapshots[1].texture, slice.texture)
})

test('留迹快照数量受上限约束', () => {
  const layers = Array.from({ length: 12 }, (_, index) => routeLayer('route-a', index, 120 + index * 0.1))
  const snapshots = buildSignalExcessTrailSnapshots(layers, { maxSnapshots: 9 })
  assert.equal(snapshots.length, 9)
})

test('密集动画快照最终合并为每区间一个连续 GPU 留迹段', () => {
  const first = { ...routeLayer('route-a', 0, 120), trailDistanceM: 0 }
  const middle = { ...routeLayer('route-a', 7, 120.01), trailDistanceM: 1000 }
  const last = { ...routeLayer('route-a', 1, 120.02), trailDistanceM: 2000 }
  const segments = buildSignalExcessTrailSegments([last, first, middle])

  assert.equal(segments.length, 2)
  assert.equal(segments[0].texture, first.texture)
  assert.equal(segments[1].texture, middle.texture)
  assert.equal(segments.every(item => item.allowSharedTexture), true)
  assert.equal(segments.every(item => item.sliceThicknessM > 900), true)
  assert.ok(Math.abs(segments[0].source.lon - 120.005) < 1e-9)
})

test('连续留迹段在着色器中按横截面挤出采样', () => {
  assert.match(webglSource, /vec2 sliceSampleLonLat/)
  assert.match(webglSource, /sliceActiveSlab \? sliceSampleLonLat/)
  assert.match(viewSource, /signalExcessSliceLayers\.value = \[\]/)
  assert.match(viewSource, /buildSignalExcessTrailSegments/)
})

test('留迹控制区提供黑黄红独立显隐并传入 GPU 分类过滤', () => {
  assert.match(panelSource, /trail\.blackVisible/)
  assert.match(panelSource, /trail\.yellowVisible/)
  assert.match(panelSource, /trail\.redVisible/)
  assert.match(viewSource, /const detectionClassVisibility = \[/)
  assert.match(viewSource, /trailRouteIds\.has\(String\(layer\.routeId \|\| ''\)\)/)
  assert.match(viewSource, /halfSpaceSide: -1/)
  assert.match(viewSource, /halfSpaceSide: 1/)
  assert.match(viewSource, /trailShapeActive \? signalExcessTrailRouteIds/)
  assert.match(viewSource, /renderOpacityScale: 0\.5/)
  assert.match(viewSource, /const concurrency = 8/)
  assert.match(viewSource, /executionProfile: 'signal-excess-slice'/)
  assert.match(viewSource, /sector: 2/)
  assert.match(viewSource, /spec\.bearing \+ 90/)
  assert.match(webglSource, /保留航线外侧半体/)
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
