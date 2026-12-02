import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { signalTransmissionControls } from '../src/modules/acoustic/signalTransmissionControls.js'
import {
  addTrackPoint,
  clearTrackPoints,
  createTrackRoute,
  ensureDrawingTrackRoute,
  finishAllTrackRoutes,
  resetTrackPoints,
  trackPointState,
  updateRouteSignal,
} from '../src/modules/acoustic/trackPointState.js'
import {
  routeDurationSeconds,
  routePositionAtTime,
  routeSampleIndexAtTime,
} from '../src/utils/vesselNoiseSimulation.js'

const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const weatherSidebar = await readFile(
  new URL('../src/components/weather/WeatherNoiseSidebar.vue', import.meta.url), 'utf8',
)
const trackPointCard = await readFile(
  new URL('../src/components/terrain/TrackPointCard.vue', import.meta.url), 'utf8',
)
const signalControls = await readFile(
  new URL('../src/components/acoustic/SignalTransmissionControls.vue', import.meta.url), 'utf8',
)
const playbackPanel = await readFile(
  new URL('../src/components/acoustic/VesselNoisePlaybackPanel.vue', import.meta.url), 'utf8',
)
const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)

test('航线声场计算前会收尾所有已落点航线', () => {
  signalTransmissionControls.selectTrackPoints = true
  resetTrackPoints()
  ensureDrawingTrackRoute()
  addTrackPoint({ lon: 116.1, lat: 15.1 })
  addTrackPoint({ lon: 116.2, lat: 15.2 })
  createTrackRoute()
  addTrackPoint({ lon: 117.1, lat: 16.1 })
  assert.equal(trackPointState.routes.length, 2)
  assert.equal(trackPointState.routes[0].finished, false)
  assert.equal(trackPointState.routes[1].finished, false)

  assert.equal(finishAllTrackRoutes(), true)
  assert.equal(trackPointState.routes[0].finished, true)
  assert.equal(trackPointState.routes[1].finished, true)
  assert.equal(trackPointState.finished, true)
  assert.equal(finishAllTrackRoutes(), false)

  clearTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('新建航线的发射信号默认 CW，脉宽与重复周期均为 1000 ms', () => {
  signalTransmissionControls.selectTrackPoints = true
  resetTrackPoints()
  ensureDrawingTrackRoute()
  addTrackPoint({ lon: 116.1, lat: 15.1 })
  const signal = trackPointState.routes[0].signal
  assert.equal(signal.signalType, 'cw')
  assert.equal(signal.pulseWidthMs, 1000)
  assert.equal(signal.pulseRepetitionMs, 1000)
  clearTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('航速默认 20 节，修改后新航迹点沿用该值', () => {
  assert.equal(signalTransmissionControls.vesselSpeedKn, 20)
  signalTransmissionControls.selectTrackPoints = true
  resetTrackPoints()
  addTrackPoint({ lon: 116.1, lat: 15.1 })
  assert.equal(trackPointState.params[0].speedKn, 20)

  signalTransmissionControls.vesselSpeedKn = 14.5
  addTrackPoint({ lon: 116.2, lat: 15.2 })
  assert.equal(trackPointState.params[1].speedKn, 14.5)

  signalTransmissionControls.vesselSpeedKn = 20
  clearTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('航迹点参数删除运行频率，声场频率取线路中心频率', () => {
  assert.doesNotMatch(trackPointCard, /运行频率/)
  assert.match(trackPointCard, /中心频率 \(Hz\)/)
  assert.doesNotMatch(view, /params\.frequencyHz/)
  assert.match(view, /function routeCenterFrequencyHz\(route\)/)
  assert.match(view, /const frequency = Math\.max\(1, Number\(centerFrequencyHz\) \|\| 1\)/)
  assert.match(view, /target\.minFreq = frequency\s*\n\s*target\.maxFreq = frequency/)
})

test('声场站位按逐段航速的累计时间前进', () => {
  // 第二段更慢：前 100 s 走 1 km，后 300 s 再走 1 km。
  const samples = [
    { distanceM: 0, timeS: 0 },
    { distanceM: 1000, timeS: 100 },
    { distanceM: 2000, timeS: 400 },
  ]
  assert.equal(routeDurationSeconds(samples, 20), 400)
  assert.equal(routeSampleIndexAtTime(samples, 0, 400), 0)
  assert.equal(routeSampleIndexAtTime(samples, 50, 400), 0)
  assert.equal(routeSampleIndexAtTime(samples, 100, 400), 1)
  assert.equal(routeSampleIndexAtTime(samples, 250, 400), 1)
  assert.equal(routeSampleIndexAtTime(samples, 400, 400), 2)
})

test('两个航迹点之间使用上一航迹点声场，但船位按时间连续插值', () => {
  const samples = [
    { lon: 116, lat: 16, timeS: 0 },
    { lon: 116.1, lat: 16, timeS: 100 },
    { lon: 116.3, lat: 16, timeS: 400 },
  ]
  const firstHalf = routePositionAtTime(samples, 50)
  assert.equal(firstHalf.index, 0)
  assert.ok(firstHalf.ratio > 0.49 && firstHalf.ratio < 0.51)
  assert.ok(firstHalf.lon > 116.04 && firstHalf.lon < 116.06)
  const secondHalf = routePositionAtTime(samples, 250)
  assert.equal(secondHalf.index, 1)
  assert.ok(secondHalf.ratio > 0.49 && secondHalf.ratio < 0.51)
  assert.ok(secondHalf.lon > 116.19 && secondHalf.lon < 116.21)
  // 到达下一航迹点后，索引切到下一个点。
  assert.equal(routePositionAtTime(samples, 100).index, 1)
})

test('天气与环境噪声的航线声场计算覆盖所有航线', () => {
  assert.match(weatherSidebar, /const trackFieldRoutes = computed\(/)
  assert.match(weatherSidebar, /const trackFieldPointCount = computed\(/)
  assert.match(weatherSidebar, /trackPointState\.routes\.forEach\(\(route, routeIndex\)/)
  assert.match(weatherSidebar, /finishAllTrackRoutes/)
  assert.match(weatherSidebar, /:disabled="trackFieldRunState\.running \|\| !trackFieldPointCount"/)

  assert.match(view, /finishAllTrackRoutes\(\)/)
  assert.match(view, /const routes = trackPointState\.routes\.filter\(route => route\.points\.length && route\.finished\)/)
  assert.match(view, /routes\.forEach\(\(route, routeIndex\) => \{/)
  assert.match(view, /const centerFrequencyHz = routeCenterFrequencyHz\(route\)/)
  // 归档层带航线 id，完整链路播放时不会串用其它航线的同索引声场。
  assert.match(view, /archivedLayer\.routeId = job\.routeId/)
  assert.match(view, /function reusableTrackFieldLayer\(point, index, routeId = ''\)/)
})

test('未预先计算声场时，完整链路按播放站位现场计算并随航速移动', () => {
  // 不再因缺少归档声场而拒绝运行完整传输链路。
  assert.doesNotMatch(view, /尚无可复用声场/)
  assert.doesNotMatch(view, /const missingFields = routePoints/)
  // 现场计算时暂停播放时钟，避免越过当前站位；完成后继续播放。
  assert.match(view, /function pauseVesselPlaybackForFieldLoad\(\)/)
  assert.match(view, /if \(!cached\) pauseVesselPlaybackForFieldLoad\(\)/)
  assert.match(view, /function resumeVesselPlaybackAfterFieldLoad\(\)/)
  assert.match(view, /if \(applied && vesselPlaybackSampleIndex\.value === index\) \{/)
  // 现场计算频率使用本航线中心频率。
  assert.match(view, /const signalFrequencyHz = Number\(vesselPlaybackSignalFrequencyHz\.value\)/)
  assert.match(view, /vesselPlaybackSignalFrequencyHz\.value = selectedAisVessel\.value/)
})

test('多航线按发射时间依次显示多个移动声场', () => {
  assert.match(view, /function buildSignalPlaybackRoutes\(speedKn\)/)
  assert.match(view, /routeTransmitTimeMs\(route\.transmitTime\)/)
  assert.match(view, /state\.offsetS = state\.startMs != null && earliest != null/)
  assert.match(view, /states\.sort\(\(left, right\) => left\.offsetS - right\.offsetS/)
  assert.match(view, /function updateSignalPlaybackFields\(globalTimeS\)/)
  assert.match(view, /signalPlaybackActiveFields\.value = active/)
  assert.match(view, /signalPlaybackActiveFields\.value/)
  // 主航线走 current，其余航线作为独立移动声场参与地形 GPU/Canvas 绘制。
  assert.match(view, /const staticLayers = routeIds\.size/)
  assert.match(view, /\[\.\.\.staticLayers, \.\.\.signalPlaybackActiveFields\.value\]/)
  assert.match(view, /:texture-source="signalPlaybackMode && signalPlaybackRoutes\.length/)
  // 声源位置每帧插值，不等待下一航迹点。
  assert.match(view, /routePositionAtTime\(state\?\.samples, localTimeS\)/)
  assert.match(view, /terrainTextureSource\.value = \{ \.\.\.position\.source \}/)
  // 非主航线的移动声场带独立的 source，GPU 只平移声源、不重传纹理。
  assert.match(view, /source: \{ \.\.\.source \}/)
  assert.match(view, /下一航迹点声场尚未算完时，保持上一航迹点的声场可见/)
  assert.match(terrain, /textureSource: Object/)
  assert.match(terrain, /currentSource: props\.textureSource \|\| null/)
  assert.match(terrain, /watch\(\(\) => \[props\.textureSource\?\.lon, props\.textureSource\?\.lat\]/)
})

test('多声场各自显示一个声场胶囊', () => {
  assert.match(view, /const activeSignalFieldPanels = computed/)
  assert.match(view, /<AcousticRunPanel v-for="panel in activeSignalFieldPanels"/)
  assert.match(view, /readonly ready historical/)
  assert.match(view, /:actions-enabled="Boolean\(panel\.layerId\)"/)
  assert.match(view, /@minimize="minimizeActiveSignalField\(panel\.id\)"/)
  assert.match(view, /@restore="restoreActiveSignalField\(panel\.id\)"/)
  assert.match(view, /:dock-index="runPanelDockIndex\(panel\.id\)"/)
  assert.match(view, /@close="hideActiveSignalField\(panel\.routeId\)"/)
  assert.match(view, /function hideActiveSignalField\(routeId\)/)
  assert.match(view, /hiddenSignalPlaybackRouteIds/)
  // 胶囊位置跟随各自的实时声源中心。
  assert.match(view, /const baseAnchor = terrainJobAnchors\.value\[field\.id\]/)
})

test('中心频率真正作为发射信号频率，而不是旧的 84/126 双频', () => {
  assert.match(view, /const centerFrequencyHz = Math\.max\(1,/)
  assert.match(view, /frequenciesHz: \[centerFrequencyHz\]/)
  assert.match(view, /Number\(routeSignal\.centerFrequencyHz\)/)
  assert.match(view, /const targetFrequencies = selectedAisVessel\.value/)
  assert.match(view, /const sourceBands = \[\.\.\.new Set\(targetFrequencies\.map\(Number\)\)\]/)
  assert.match(signalControls, /const centerFrequency = Math\.max\(1, Number\(state\.centerFrequencyHz\) \|\| 10000\)/)
  assert.match(signalControls, /const frequencies = \[centerFrequency\]/)
  assert.doesNotMatch(signalControls, /Array\.from\(state\.frequenciesHz/)
})

test('侧栏切换信号类型会同步到当前航线', () => {
  signalTransmissionControls.selectTrackPoints = true
  resetTrackPoints()
  ensureDrawingTrackRoute()
  addTrackPoint({ lon: 116.1, lat: 15.1 })
  const previousType = signalTransmissionControls.signalType
  signalTransmissionControls.signalType = 'lfm'
  assert.equal(trackPointState.routes[0].signal.signalType, 'lfm')
  signalTransmissionControls.signalType = previousType
  clearTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('修改一条航线的中心频率不会影响其它航线', () => {
  signalTransmissionControls.selectTrackPoints = true
  resetTrackPoints()
  ensureDrawingTrackRoute()
  addTrackPoint({ lon: 116.1, lat: 15.1 })
  createTrackRoute()
  addTrackPoint({ lon: 116.2, lat: 15.2 })
  const [first, second] = trackPointState.routes
  const secondOriginal = second.signal.centerFrequencyHz
  updateRouteSignal(first.id, { centerFrequencyHz: 7000 })
  assert.equal(first.signal.centerFrequencyHz, 7000)
  assert.equal(second.signal.centerFrequencyHz, secondOriginal)
  updateRouteSignal(second.id, { centerFrequencyHz: 9000 })
  assert.equal(second.signal.centerFrequencyHz, 9000)
  assert.equal(first.signal.centerFrequencyHz, 7000)
  clearTrackPoints()
  signalTransmissionControls.selectTrackPoints = false
})

test('声源时频图可按航迹线目标切换', () => {
  assert.match(view, /const signalTargetOptions = computed/)
  assert.match(view, /目标 \$\{index \+ 1\} ·/)
  assert.match(view, /route\.signal\?\.centerFrequencyHz/)
  assert.match(view, /function buildTargetSourceSpectrogram\(route\)/)
  assert.match(view, /const targetSourceMatrix = computed/)
  assert.match(view, /Number\(vesselTimeFrequencyWindowS\.value\) \|\| 30/)
  assert.match(view, /const targetSourcePreviewCache = new Map\(\)/)
  assert.match(view, /const ambientLevels = frequencies\.map\(ambientNoiseAt\)/)
  assert.match(view, /vesselSpectrogramWindowStartS\.value/)
  assert.match(view, /const axisMinHz = 20/)
  assert.match(view, /const axisMaxHz = Math\.max\(2000, Number\(signalTransmissionControls\.sampleRate\) \/ 2/)
  assert.match(view, /:targets="signalTargetOptions"/)
  assert.match(view, /@select-target="selectSignalTarget"/)
  assert.match(playbackPanel, /aria-label="切换声源目标时频图"/)
  assert.match(playbackPanel, /targets\.length > 1/)
})

test('连续链路各航迹点使用自己的声源深度', () => {
  assert.match(view, /function routeSourceDepthM\(state, index, fallback = 6\)/)
  assert.match(view, /depth_m: routeSourceDepthM\(route, index, fallbackSourceDepth\)/)
  assert.match(view, /srcDepth: sourceDepthM/)
})

test('多航线不同中心频率全部进入连续链路发射频率', () => {
  assert.match(view, /const targetFrequencies = selectedAisVessel\.value/)
  assert.match(view, /transmissionRoutes\.map\(route => routeSignalFields\(route\.signal\)\.center_frequency_hz\)/)
  assert.match(view, /\[\.\.\.new Set\(targetFrequencies\.map\(Number\)\)\]/)
})

test('整条航线已预计算声场时不再新增实时声场胶囊或补算', () => {
  assert.match(view, /primary\.precomputed = reusedFieldCount >= primarySamples\.length/)
  assert.match(view, /state\.precomputed = reused >= state\.samples\.length/)
  assert.match(view, /showPanel: !state\.precomputed/)
  assert.match(view, /\.filter\(field => field\.showPanel !== false\)/)
  assert.match(view, /if \(state\?\.precomputed\) return Promise\.resolve\(null\)/)
  assert.match(view, /if \(!state\.precomputed\) void requestSignalPlaybackField/)
  assert.match(view, /if \(state\.precomputed\) return/)
})

test('完整链路播放不再逐站位自动请求二维动态声线', () => {
  // 高频下自动声线会追踪数万条波束，并可能在个别站位 SHD 全空、打断 Waypoint。
  assert.match(view, /多站位播放默认不自动跑二维动态声线/)
  assert.match(view, /dynamicRaysActivated\.value = false/)
  assert.match(view, /&& dynamicRaysActivated\.value\s*\n\s*&& \(verticalSliceControls\.dynamicRays \|\| verticalSliceControls\.staticRays\)/)
  assert.doesNotMatch(view, /dynamicRaysActivated\.value = true\s*\n\s*scheduleRayDataForAzimuth/)
})

test('完整链路播放的三维显示场使用航迹点局部范围，不扩张到远端接收器', () => {
  assert.match(view, /function routeFieldDisplayParams\(state, index\)/)
  assert.match(view, /const \{ rangeNm, sector \} = routeFieldDisplayParams\(primaryState, index\)/)
  assert.match(view, /const \{ rangeNm, sector \} = routeFieldDisplayParams\(state, index\)/)
  assert.match(view, /const pointRange = Number\(pointParams\.rangeNm\)/)
  assert.match(view, /const pointSector = Number\(pointParams\.sector\)/)
  assert.doesNotMatch(view, /distanceM \/ 1852 \* 1\.08 \+ 0\.1/)
})

test('多航线播放先完成主航线首个显示场，再启动时钟和其它航线预取', () => {
  const start = view.indexOf('async function startSignalRouteFieldPlayback(result)')
  const activate = view.indexOf('await activateVesselRouteSample(0)', start)
  const play = view.indexOf('setVesselPlaybackPlaying(true)', activate)
  const update = view.indexOf('updateSignalPlaybackFields(0)', play)
  assert.ok(start >= 0 && activate > start)
  assert.ok(play > activate)
  assert.ok(update > play)
})

test('未选择 AIS 时航速输入可修改并写回控制状态', () => {
  assert.match(signalControls, /v-else\s*\n\s*v-model\.number="state\.vesselSpeedKn"/)
  assert.match(signalControls, /aria-label="船舶航速"/)
  assert.match(signalControls, /min="0\.1"/)
  assert.match(signalControls, /max="60"/)
  assert.match(signalControls, /kn · 可修改/)
})
