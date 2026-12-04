import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { WINDY_OVERLAYS, buildWindyEmbedUrl, windyForecastParts } from '../src/utils/windyEmbed.js'

const dock = await readFile(
  new URL('../src/components/terrain/TerrainPreviewDock.vue', import.meta.url), 'utf8',
)
const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const globeEnvironmentMenus = await readFile(
  new URL('../src/components/environment/GlobeEnvironmentMenus.vue', import.meta.url), 'utf8',
)
const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)
const weatherSidebar = await readFile(
  new URL('../src/components/weather/WeatherNoiseSidebar.vue', import.meta.url), 'utf8',
)
const weatherStore = await readFile(
  new URL('../src/modules/weather/weatherNoiseStore.js', import.meta.url), 'utf8',
)
const windyLegend = await readFile(
  new URL('../src/components/weather/WindyLayerLegend.vue', import.meta.url), 'utf8',
)

test('Windy 嵌入地址跟随中心、层级和气象图层', () => {
  const url = new URL(buildWindyEmbedUrl({
    lat: 19.8, lon: 126.6, zoom: 6.2, overlay: 'temp', width: 650, height: 450,
  }))
  assert.equal(url.hostname, 'embed.windy.com')
  assert.equal(url.pathname, '/embed2.html')
  assert.equal(url.searchParams.get('lat'), '19.8000')
  assert.equal(url.searchParams.get('lon'), '126.6000')
  assert.equal(url.searchParams.get('zoom'), '6.20')
  assert.equal(url.searchParams.get('overlay'), 'temp')
  assert.equal(url.searchParams.get('product'), 'ecmwf')
  assert.equal(url.searchParams.get('calendar'), 'now')
  assert.deepEqual(windyForecastParts('2026-11-29T12:00'), { calendar: '2026-11-29', hour: '12' })
  const forecastUrl = new URL(buildWindyEmbedUrl({
    forecastTime: '2026-11-29T12:00', lat: 20, lon: 120, zoom: 4,
  }))
  assert.equal(forecastUrl.searchParams.get('calendar'), '2026-11-29')
  assert.equal(forecastUrl.searchParams.get('hour'), '12')
  assert.ok(WINDY_OVERLAYS.some(item => item.id === 'wind'))
  assert.ok(WINDY_OVERLAYS.some(item => item.id === 'radar'))
})

test('缩略图嵌入 Windy 并保留选区/经纬网叠加', () => {
  assert.match(dock, /<iframe[\s\S]*?class="thumb-windy"/)
  assert.match(dock, /buildWindyEmbedUrl\(/)
  assert.match(dock, /scheduleWindyMap/)
  assert.match(dock, /thumb-weather-controls/)
  assert.match(dock, /v-model="windyOverlay"/)
  assert.match(dock, /windyActive/)
  assert.match(dock, /currentWeatherNoiseFrame/)
  assert.match(dock, /watch\(windyForecastTime, \(\) => scheduleWindyMap\(120\)\)/)
  // 全球视图不加载缩略图的 Windy WebGL iframe，离开地形时卸载。
  assert.match(dock, /v-if="active && windyEnabled && windySrc"/)
  assert.match(dock, /if \(!props\.active \|\| !windyEnabled\.value\) return/)
  // 裁掉 Windy embed 自带的顶部 windy.com 标识和底部推广条。
  assert.match(dock, /top: -30px/)
  assert.match(dock, /height: calc\(100% \+ 30px \+ 92px\)/)
  assert.match(terrain, /:active="active"/)
})

test('Windy 天气层色标显示在地形右下角', () => {
  assert.match(dock, /<WindyLayerLegend :visible="active && windyEnabled" :overlay="windyOverlay"/)
  assert.match(windyLegend, /position: fixed/)
  assert.match(windyLegend, /right: 18px/)
  assert.match(windyLegend, /bottom: 46px/)
  assert.match(windyLegend, /z-index: 30/)
  assert.match(windyLegend, /wind: Object\.freeze/)
  assert.match(windyLegend, /temp: Object\.freeze/)
  assert.match(windyLegend, /rain: Object\.freeze/)
  assert.match(windyLegend, /pressure: Object\.freeze/)
  assert.match(windyLegend, /radar: Object\.freeze/)
  // 色标只显示气象要素名称，不再带 Windy 前缀。
  assert.doesNotMatch(windyLegend, /label: 'Windy/)
  assert.match(windyLegend, /label: '降水'/)
  assert.match(windyLegend, /label: '风速'/)
})

test('天气与环境噪声提供缩略图天气层显示开关', () => {
  assert.match(weatherStore, /thumbnailWeatherLayer: false/)
  assert.match(weatherSidebar, /<span>缩略图天气层<\/span>/)
  assert.match(weatherSidebar, /v-model="state\.thumbnailWeatherLayer"/)
  assert.match(dock, /weatherNoiseState\?\.thumbnailWeatherLayer !== false/)
  assert.match(dock, /weatherNoiseState\.thumbnailWeatherLayer = Boolean\(value\)/)
  assert.match(dock, /watch\(windyEnabled, \(enabled\) => \{/)
})

test('全球视图通过环境特征菜单提供本机 ERA5 风场入口并移除 Windy 气象面板', () => {
  assert.match(view, /<GlobalWindField/)
  assert.match(view, /<GlobeEnvironmentMenus/)
  assert.match(globeEnvironmentMenus, /aria-label="全球视图动效显示菜单"/)
  assert.match(globeEnvironmentMenus, /title="动效显示"/)
  assert.match(globeEnvironmentMenus, /aria-label="全球视图环境特征菜单"/)
  assert.match(globeEnvironmentMenus, /ERA5 风 · HYCOM 海流/)
  assert.match(view, /<WindFieldPanel/)
  assert.match(globeEnvironmentMenus, /toggleWindFieldPanel/)
  assert.doesNotMatch(view, /WindyWeatherPanel/)
  assert.doesNotMatch(view, /windy-globe-toggle/)
})

test('环境特征菜单按后端协议提供各查询范围与参数入口', () => {
  for (const label of ['环境查询', '海表混合层', '声跃层', '波导特征', '海洋峰', '中尺度涡']) {
    assert.match(globeEnvironmentMenus, new RegExp(`label: '${label}'`))
  }
  assert.match(globeEnvironmentMenus, /modes: \['point', 'route', 'region'\]/)
  assert.match(globeEnvironmentMenus, /id: 'mixed-layer'[\s\S]*?modes: \['point', 'region'\]/)
  assert.match(globeEnvironmentMenus, /id: 'sound-layer'[\s\S]*?modes: \['point', 'region'\]/)
  assert.match(globeEnvironmentMenus, /id: 'ocean-front'[\s\S]*?modes: \['region'\]/)
  assert.match(globeEnvironmentMenus, /id: 'eddy'[\s\S]*?modes: \['region'\]/)
  assert.match(globeEnvironmentMenus, /GetEnvDataStation/)
  assert.match(globeEnvironmentMenus, /AnalyseArcticMixedLayer/)
  assert.match(globeEnvironmentMenus, /AnalyseSoundLayer/)
  assert.match(globeEnvironmentMenus, /AnalyseWaveguide/)
  assert.match(globeEnvironmentMenus, /AnalyseOceanFront/)
  assert.match(globeEnvironmentMenus, /AnalysePetEddy/)
  assert.match(globeEnvironmentMenus, /鼠标框选范围/)
  assert.match(globeEnvironmentMenus, /ScreenSpaceEventType\.LEFT_CLICK/)
  assert.doesNotMatch(globeEnvironmentMenus, /ScreenSpaceEventType\.LEFT_DOWN/)
  assert.match(globeEnvironmentMenus, /name: '环境特征框选边界'/)
  assert.match(globeEnvironmentMenus, /width: 3/)
  assert.match(globeEnvironmentMenus, /depthFailMaterial:/)
  assert.match(globeEnvironmentMenus, /disableDepthTestDistance: Number\.POSITIVE_INFINITY/)
  assert.match(globeEnvironmentMenus, /form\.bottomLeftX = selectedBounds\.west/)
  assert.match(globeEnvironmentMenus, /buildOceanFrontImage/)
  assert.match(globeEnvironmentMenus, /rectangle: resultRectangle\(image, queryBounds\)/)
  assert.match(globeEnvironmentMenus, /const submittedBounds = activeMode\.value === 'region' \? boundsPayload\(\) : null/)
  assert.match(globeEnvironmentMenus, /payload\?\.frontAxes/)
  assert.match(globeEnvironmentMenus, /海洋锋轴线/)
  assert.match(globeEnvironmentMenus, /fromCssColorString\('#000000'\)/)
  assert.match(globeEnvironmentMenus, /buildSeaLevelAnomalyImage/)
  assert.match(globeEnvironmentMenus, /SingleTileImageryProvider/)
  assert.match(globeEnvironmentMenus, /PolylineDashMaterialProperty/)
  assert.match(globeEnvironmentMenus, /fromDegreesArrayHeights/)
  assert.match(globeEnvironmentMenus, /clampToGround: false/)
  assert.match(globeEnvironmentMenus, /responseJsonForDisplay/)
  assert.match(globeEnvironmentMenus, /已省略/)
  assert.match(globeEnvironmentMenus, /payload\?\.eddies\?\.cyclonic, '#2495ff', '冷涡'/)
  assert.match(globeEnvironmentMenus, /payload\?\.eddies\?\.anticyclonic, '#ff4545', '暖涡'/)
  assert.match(view, /<GlobeEnvironmentMenus[\s\S]*?:viewer="activeViewer"/)
  assert.match(view, /滚轮放大框选区域/)
  assert.match(view, /v-model="globeZoomSelectionEnabled"/)
  assert.match(view, /<TerrainGlobeSelector[\s\S]*?:active="globeZoomSelectionEnabled && viewMode === 'globe' && !terrainLeaving"/)
})

test('航迹点圆点缩小到 3.6px', () => {
  assert.match(terrain, /ctx\.arc\(source\.x, source\.y, 3\.6, 0, Math\.PI \* 2\)/)
})
