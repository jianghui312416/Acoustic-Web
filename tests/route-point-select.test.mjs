import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { signalTransmissionControls } from '../src/modules/acoustic/signalTransmissionControls.js'
import {
  restoreTrackPoints,
  resetTrackPoints,
  selectTrackPoint,
  selectTrackRoute,
  trackPointState,
} from '../src/modules/acoustic/trackPointState.js'

const signalControls = await readFile(
  new URL('../src/components/acoustic/SignalTransmissionControls.vue', import.meta.url),
  'utf8',
)
const trackPointCard = await readFile(
  new URL('../src/components/terrain/TrackPointCard.vue', import.meta.url),
  'utf8',
)

test('展开航线后可直接点选航迹点打开“调整参数”', () => {
  // 航线明细里的每一行都可点击、可用键盘选中，并有选中高亮与提示文案。
  assert.match(signalControls, /class="st-route-point"/)
  assert.match(signalControls, /@click="selectRoutePoint\(route\.id, pointIndex\)"/)
  assert.match(signalControls, /@keydown\.enter\.prevent="selectRoutePoint\(route\.id, pointIndex\)"/)
  assert.match(signalControls, /:class="\{ selected: isRoutePointSelected\(route\.id, pointIndex\) \}"/)
  assert.match(signalControls, /单击航迹点可选中它/)
  // 处理函数先切换当前航线，再选中该点，卡片才会定位到正确的航线/点位。
  assert.match(signalControls, /function selectRoutePoint\(routeId, index\)/)
  assert.match(signalControls, /if \(!selectTrackRoute\(routeId\)\) return/)
  assert.match(signalControls, /selectTrackPoint\(index\)/)
  // 已完成航线默认只读：从列表点选参数时自动打开“航线编辑”，
  // 否则卡片会出现，但输入改不了，用户仍会觉得“航迹参数调不了”。
  assert.match(signalControls, /if \(route\?\.finished && !state\.routeEditMode\) \{/)
  assert.match(signalControls, /state\.routeEditMode = true/)
  assert.match(signalControls, /state\.selectTrackPoints = false/)
})

test('点选航线列表里的航迹点会切换到该航线并选中同一点', () => {
  resetTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
  restoreTrackPoints({
    routes: [
      {
        finished: true,
        points: [{ lon: 116.1, lat: 15.1 }, { lon: 116.2, lat: 15.2 }],
        params: [{ speedKn: 4 }, { speedKn: 5 }],
      },
      {
        finished: true,
        points: [{ lon: 117.1, lat: 16.1 }, { lon: 117.2, lat: 16.2 }, { lon: 117.3, lat: 16.3 }],
        params: [{ speedKn: 6 }, { speedKn: 7 }, { speedKn: 8 }],
      },
    ],
  })

  const secondRoute = trackPointState.routes[1]
  assert.equal(selectTrackRoute(secondRoute.id), true)
  selectTrackPoint(1)

  assert.equal(trackPointState.activeRouteId, secondRoute.id)
  assert.equal(trackPointState.selectedIndex, 1)
  // 顶层镜像是当前航线，参数卡片读取的正是这一份数据。
  assert.equal(trackPointState.points.length, 3)
  assert.equal(trackPointState.points[1].lon, 117.2)
  assert.equal(trackPointState.params[1].speedKn, 7)
  assert.equal(trackPointState.routes[0].params[1].speedKn, 5)

  // 越界索引不会选中，避免卡片拿到错误的点。
  selectTrackPoint(9)
  assert.equal(trackPointState.selectedIndex, -1)

  resetTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('航迹点参数输入使用本地草稿，地形刷新不会覆盖正在编辑的内容', () => {
  // 卡片位置随地形画布持续刷新，直接用 :value 绑定 props 会在 change 触发前
  // 把输入内容写回旧值；v-model 草稿应一直保留到用户提交。
  assert.match(trackPointCard, /const paramDraft = reactive\(\{\}\)/)
  assert.match(trackPointCard, /const signalDraft = reactive\(\{\}\)/)
  assert.match(trackPointCard, /v-model="transmitTimeDraft"/)
  assert.match(trackPointCard, /v-model="paramDraft\.speedKn"/)
  assert.match(trackPointCard, /v-model="signalDraft\.centerFrequencyHz"/)
  assert.doesNotMatch(trackPointCard, /<input[^>]+:value="param\('/)
  assert.doesNotMatch(trackPointCard, /:value="point\.routeSignal\.[^"]+" type="number"/)
})
