import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  addEnvironmentPickPoint,
  beginEnvironmentPick,
  clearEnvironmentPickPoints,
  endEnvironmentPick,
  environmentPickState,
  finishEnvironmentPick,
  undoEnvironmentPickPoint,
} from '../src/modules/environment/environmentPickState.js'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('environment pick store builds point and route selections', () => {
  beginEnvironmentPick({ mode: 'point', featureId: 'environment' })
  addEnvironmentPickPoint({ lon: 116.123456, lat: 16.654321 })
  assert.equal(environmentPickState.points.length, 1)
  assert.deepEqual(
    { lon: environmentPickState.points[0].lon, lat: environmentPickState.points[0].lat },
    { lon: 116.1235, lat: 16.6543 },
  )
  endEnvironmentPick()

  beginEnvironmentPick({ mode: 'route', featureId: 'environment' })
  addEnvironmentPickPoint({ lon: 116, lat: 16 })
  addEnvironmentPickPoint({ lon: 117, lat: 17 })
  addEnvironmentPickPoint({ lon: 118, lat: 18 })
  assert.equal(environmentPickState.points.length, 3)
  finishEnvironmentPick()
  assert.equal(environmentPickState.active, false)
  assert.equal(environmentPickState.points.length, 3)
  assert.equal(environmentPickState.featureId, 'environment')
  undoEnvironmentPickPoint()
  assert.equal(environmentPickState.points.length, 2)
  clearEnvironmentPickPoints()
  assert.equal(environmentPickState.points.length, 0)
  endEnvironmentPick()
})

test('double-click finish drops the points created by the double-click gesture', () => {
  beginEnvironmentPick({ mode: 'route', featureId: 'environment' })
  addEnvironmentPickPoint({ lon: 110, lat: 10 }, 0)
  addEnvironmentPickPoint({ lon: 120, lat: 20 })
  addEnvironmentPickPoint({ lon: 121, lat: 21 })
  finishEnvironmentPick({ dropDoubleClick: true })
  assert.equal(environmentPickState.active, false)
  assert.equal(environmentPickState.points.length, 1)
  assert.deepEqual(
    { lon: environmentPickState.points[0].lon, lat: environmentPickState.points[0].lat },
    { lon: 110, lat: 10 },
  )
  endEnvironmentPick()
})

test('global route picking adds measurement-like feedback', async () => {
  const source = await read('../src/components/environment/GlobeEnvironmentMenus.vue')
  assert.match(source, /class="map-pick-bar route-pick-bar"/)
  assert.match(source, /在地球上取航线点/)
  assert.match(source, /function addRouteMapPoint\(point\)/)
  assert.match(source, /PolylineDashMaterialProperty/)
  assert.match(source, /ScreenSpaceEventType\.RIGHT_CLICK/)
  assert.match(source, /ScreenSpaceEventType\.LEFT_DOUBLE_CLICK/)
  assert.match(source, /双击完成/)
  assert.match(source, /routeDistanceLabel/)
  // 取点期间移除 GeoVis 默认双击缩放/跟踪，完成后恢复。
  assert.match(source, /function suppressViewerDoubleClick\(current\)/)
  assert.match(source, /removeInputAction\?\.\(Cesium\.ScreenSpaceEventType\.LEFT_DOUBLE_CLICK\)/)
  assert.match(source, /function restoreViewerDoubleClick\(\)/)
  // 完成后短暂锁定相机，兜底阻止同一次双击改变视角。
  assert.match(source, /function startCameraGuard\(\)/)
  assert.match(source, /cancelFlight/)
  // 双击落点不进入航线。
  assert.match(source, /function finishRoutePick\(\{ dropDoubleClick = false \} = \{\}\)/)
})

test('global right menu collapses and expands params inline', async () => {
  const source = await read('../src/components/environment/GlobeEnvironmentMenus.vue')
  assert.match(source, /class="globe-menu-launch"/)
  assert.match(source, /function openEnvironmentMenu\(\)/)
  assert.match(source, /function closeEnvironmentMenu\(\)/)
  assert.match(source, /class="feature-menu-close"/)
  assert.match(source, /\.feature-menu-close \{[^}]*margin-left: auto/)
  // 参数在菜单内向下展开，不再向左弹出独立窗口。
  assert.match(source, /class="environment-feature-group"/)
  assert.match(source, /class="environment-inline-params"/)
  assert.match(source, /class="inline-actions"/)
  assert.match(source, /function toggleFeaturePanel\(id\)/)
  assert.doesNotMatch(source, /class="feature-parameter-panel"/)
  // 打开另一特征时继承相同的点/区域，并保留“加载”。
  assert.match(source, /function copySharedCoords\(targetId\)/)
  assert.match(source, /selectionComplete\.value && selectedBounds/)
  assert.match(source, /stopMapPick\(\{ keepSelection: true \}\)/)
  // 图层显隐与场景模式一致，取消按钮移除。
  assert.match(source, /environmentFeatureOverlayState\.layers\[feature\.id === 'ocean-front'/)
  assert.match(source, /function applyOverlayVisibility\(\)/)
  assert.doesNotMatch(source, /class="inline-cancel"/)
  // 多个特征可同时展开，各自维护模式/参数/结果。
  assert.match(source, /expandedFeatureIds\.includes\(feature\.id\)/)
  assert.match(source, /featureStates\[feature\.id\]\.mode/)
  assert.match(source, /featureStates\[feature\.id\]\.form\.dataSource/)
  assert.match(source, /function setFeatureMode\(id, mode\)/)
  assert.match(source, /function toggleFeatureMapPick\(id\)/)
  assert.match(source, /function submitFeature\(id\)/)
})

test('popup parameter windows are draggable and resizable at the bottom-right', async () => {
  const wind = await read('../src/components/wind/WindFieldPanel.vue')
  const view = await read('../src/views/AcousticFieldView.vue')
  assert.match(wind, /ref="windPanelRef"/)
  assert.match(wind, /startWindPanelDrag/)
  assert.match(wind, /resize: both/)
  assert.match(wind, /right: 68px/)
  assert.match(view, /class="parameter-window-resize-handle"/)
  assert.match(view, /\.parameter-window \{[^}]*resize: both;/)
})

test('global view exposes a collapsible map measure menu', async () => {
  const source = await read('../src/components/environment/GlobeEnvironmentMenus.vue')
  const tools = await read('../src/composables/useGlobeMeasureTools.js')
  assert.match(source, /function openMeasureMenu\(\)/)
  assert.match(source, /class="globe-feature-menu measure-menu"/)
  assert.match(source, /GLOBE_MEASURE_DRAW_TOOLS/)
  assert.match(source, /GLOBE_MEASURE_SPACE_TOOLS/)
  assert.match(source, /class="measure-actions"/)
  assert.match(tools, /export function useGlobeMeasureTools\(getViewer\)/)
  assert.match(tools, /exportGeoJson/)
  assert.match(tools, /ScreenSpaceEventHandler/)
})

test('terrain footer shows a centered FPS readout', async () => {
  const preview = await read('../src/components/terrain/TerrainPreviewMode.vue')
  const view = await read('../src/views/AcousticFieldView.vue')
  assert.match(preview, /class="terrain-fps"/)
  assert.match(preview, /fps: \{ type: Number, default: 0 \}/)
  assert.match(preview, /\.terrain-fps \{ position: absolute; left: 50%; top: 50%; transform: translate\(-50%, -50%\)/)
  assert.match(view, /<TerrainPreviewMode[\s\S]*?:fps="renderFps"/)
})

test('terrain scene picks point and route on the loaded region', async () => {
  const layers = await read('../src/components/terrain/TerrainEnvironmentLayers.vue')
  const preview = await read('../src/components/terrain/TerrainPreviewMode.vue')
  assert.match(layers, /toggleScenePick/)
  assert.match(layers, /environmentPickState/)
  assert.match(layers, /区域范围即当前场景已加载的区域/)
  // 场景侧多个特征可同时展开，参数与查询状态按特征独立。
  assert.match(layers, /expandedIds\.includes\(feature\.id\)/)
  assert.match(layers, /const forms = reactive/)
  assert.match(layers, /forms\[feature\.id\]\.lon/)
  assert.match(layers, /querying\[feature\.id\]/)
  assert.match(preview, /environmentPickState\.active && event\.button === 0/)
  assert.match(preview, /addEnvironmentPickPoint\(picked\)/)
  assert.match(preview, /finishEnvironmentPick\(\{ dropDoubleClick: true \}\)/)
  assert.match(preview, /drawEnvironmentPickOverlay/)
})
