import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  planTerrainVolumeEntries,
  resolveTerrainVolumeSkips,
} from '../src/utils/terrainVolumeEntries.js'
import { terrainVolumeHidden } from '../src/utils/terrainScene.js'

const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)
const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const terrainScene = await readFile(
  new URL('../src/utils/terrainScene.js', import.meta.url), 'utf8',
)

const texture = name => ({ name, data: new Uint8Array(4), width: 1, height: 1, depth: 1 })
const layer = (id, volume, visible = true) => ({ id, texture: volume, visible })

test('完整链路复用的航迹点声场与历史层共用同一个 GPU 纹理对象', () => {
  // primeSignalWaypointFieldCache 直接把归档层的 texture 放进播放缓存，
  // applyVesselFieldRecord 又把它设为 terrainTexture，于是 current 与历史层同纹理。
  assert.match(view, /function primeSignalWaypointFieldCache/)
  assert.match(view, /texture: layer\.texture,\s*\n\s*receiverTl: sampleReceiverTlDb\(layer\.field/)
  assert.match(view, /terrainTexture\.value = record\.texture/)
})

test('不共用纹理时当前声场排在 GPU 队列首位，历史层各占一项', () => {
  const a = texture('a')
  const b = texture('b')
  const c = texture('c')
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', b), layer('run-1', c)],
  })
  assert.deepEqual(plan.entries.map(entry => entry.id), ['current', 'run-0', 'run-1'])
  assert.deepEqual(plan.dedupedLayerIds, [])
  assert.equal(plan.primaryOwnerId, 'current')
  assert.equal(plan.sharedLayerId, null)
})

test('当前声场复用历史层纹理时只保留历史层条目，避免同一体光线步进两次', () => {
  const a = texture('a')
  const b = texture('b')
  // 完整传输链路 Waypoint 1：当前声场 = 归档的第一份航迹点声场。
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a), layer('run-1', b)],
  })
  assert.deepEqual(plan.entries.map(entry => entry.id), ['run-0', 'run-1'])
  assert.equal(plan.entries.filter(entry => entry.volume === a).length, 1)
  assert.deepEqual(plan.dedupedLayerIds, [])
  // 代表当前声场的是共用纹理的历史层，而不是被省略的 'current'。
  assert.equal(plan.primaryOwnerId, 'run-0')
  assert.equal(plan.sharedLayerId, 'run-0')
})

test('共用纹理的历史层同时是方向线与裁剪目标时仍会被裁剪', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a)],
    activeLayerId: 'run-0',
    clipBody: true,
  })
  assert.equal(plan.entries[0].id, 'run-0')
  assert.equal(plan.entries[0].clip, true)
  // 未选中其它声场（activeLayerId='current'）时，代表当前声场的共用层同样裁剪。
  const currentPlan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a)],
    activeLayerId: 'current',
    clipBody: true,
  })
  assert.equal(currentPlan.entries[0].clip, true)
})

test('隐藏的历史层不能代表共用纹理的当前声场', () => {
  const a = texture('a')
  const b = texture('b')
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a, false), layer('run-1', b)],
  })
  assert.deepEqual(plan.entries.map(entry => entry.id), ['current', 'run-1'])
  assert.equal(plan.sharedLayerId, null)
})

test('多个历史层意外共用纹理时只保留首个条目并记录其余层 id', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    currentVolume: null,
    layers: [layer('run-0', a), layer('run-1', a)],
  })
  assert.deepEqual(plan.entries.map(entry => entry.id), ['run-0'])
  assert.deepEqual(plan.dedupedLayerIds, ['run-1'])
  assert.equal(plan.primaryOwnerId, null)
})

test('航迹留迹允许同一体纹理在不同声源位置进入 GPU 队列', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    layers: [
      { ...layer('trail-0', a), source: { lon: 120, lat: 30 }, allowSharedTexture: true },
      { ...layer('trail-1', a), source: { lon: 120.1, lat: 30.1 }, allowSharedTexture: true },
    ],
  })
  assert.deepEqual(plan.entries.map(entry => entry.id), ['trail-0', 'trail-1'])
  assert.deepEqual(plan.entries.map(entry => entry.source.lon), [120, 120.1])
  assert.deepEqual(plan.dedupedLayerIds, [])
})

test('GPU 队列保留航迹体自己的三色分类显隐设置', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    layers: [{
      ...layer('trail', a),
      allowSharedTexture: true,
      detectionClassVisibility: [false, true, false],
    }],
  })
  assert.deepEqual(plan.entries[0].detectionClassVisibility, [false, true, false])
})

test('GPU 队列把首尾余量半体方向传给体渲染器', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    layers: [{
      ...layer('cap', a),
      sliceBearingDeg: 42,
      halfSpaceSide: -1,
    }],
  })
  assert.equal(plan.entries[0].sliceBearingDeg, 42)
  assert.equal(plan.entries[0].halfSpaceSide, -1)
})

test('GPU 队列保留余量切面的亮度归一系数', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    layers: [{ ...layer('slice', a), renderOpacityScale: 0.5 }],
  })
  assert.equal(plan.entries[0].renderOpacityScale, 0.5)
})


test('GPU 已绘制共用纹理时 Canvas 跳过主声场与对应历史层', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a), layer('run-1', texture('b'))],
  })
  const skips = resolveTerrainVolumeSkips({
    gpuLayerIds: plan.entries.map(entry => entry.id),
    dedupedLayerIds: plan.dedupedLayerIds,
    primaryOwnerId: plan.primaryOwnerId,
    sharedLayerId: plan.sharedLayerId,
  })
  assert.equal(skips.primaryRendered, true)
  // 主声场与共用的历史层都已有 GPU 结果，Canvas 不再画任何体面片。
  assert.deepEqual(skips.skipLayerIds, ['run-0', 'run-1'])
})

test('GPU 未绘制共用纹理时 Canvas 只按主声场绘制一次', () => {
  const a = texture('a')
  const plan = planTerrainVolumeEntries({
    currentVolume: a,
    layers: [layer('run-0', a)],
  })
  const skips = resolveTerrainVolumeSkips({
    gpuLayerIds: [],
    dedupedLayerIds: plan.dedupedLayerIds,
    primaryOwnerId: plan.primaryOwnerId,
    sharedLayerId: plan.sharedLayerId,
  })
  assert.equal(skips.primaryRendered, false)
  // 主声场由 Canvas 绘制，代表同一份体的历史层入口必须跳过，避免叠加两层。
  assert.deepEqual(skips.skipLayerIds, ['run-0'])
})

test('地形绘制接到规划结果，并按 skipLayerIds 让 Canvas 跳过已渲染历史层', () => {
  assert.match(terrain, /planTerrainVolumeEntries\(\{/)
  assert.match(terrain, /resolveTerrainVolumeSkips\(\{/)
  assert.match(terrain, /skipPrimaryVolume: primaryRendered,\s*\n\s*skipLayerIds,/)
  // Canvas 侧依据 skipLayerIds 跳过已被 GPU 光线步进绘制的历史层。
  assert.match(
    terrainScene,
    /const skipVolumeFaces = hideVolumeFaces[\s\S]*?gpuLayerIds\.has\(fieldLayer\.id\)/,
  )
})

test('透明度为零时 GPU 和 Canvas 回退都隐藏全部体面片', () => {
  assert.equal(terrainVolumeHidden({ opacity: 0 }), true)
  assert.equal(terrainVolumeHidden({ opacity: 1, alphaScale: 0 }), true)
  assert.equal(terrainVolumeHidden({ opacity: 1 }), false)
  assert.equal(terrainVolumeHidden({ opacity: 1, volumeVisible: false }), true)
  assert.doesNotMatch(terrainScene, /Number\(controls\.opacity\) \|\| 1\.7/)
})
