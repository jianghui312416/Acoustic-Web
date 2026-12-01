import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyToken,
  baseMapMaxLevel,
  buildTileUrl,
  mapboxTileTemplate,
  mapTilerTileTemplate,
  resolveBaseMapConfig,
} from '../src/config/baseMap.js'

test('未配置任何环境变量时默认使用 ArcGIS 全球卫星影像', () => {
  const config = resolveBaseMapConfig()
  assert.equal(config.provider, 'arcgis')
  assert.equal(config.layers.length, 1)
  assert.match(config.layers[0].url, /arcgisonline\.com.*World_Imagery/)
  assert.equal(config.layers[0].maximumLevel, 18)
  assert.equal(config.warnings.length, 0)
})

test('Mapbox 模板包含样式、瓦片尺寸、@2x 与 access_token', () => {
  const url = mapboxTileTemplate({ token: 'pk.test', style: 'satellite-streets-v12', tileSize: 512 })
  assert.match(url, /^https:\/\/api\.mapbox\.com\/styles\/v1\/mapbox\/satellite-streets-v12\/tiles\/512\/\{z\}\/\{x\}\/\{y\}@2x\.jpg\?access_token=pk\.test$/)
  assert.equal(mapboxTileTemplate({ token: '' }), '')
})

test('MapTiler 模板只使用 256 瓦片并带 key 参数', () => {
  const url = mapTilerTileTemplate({ key: 'abc', mapId: 'hybrid' })
  assert.equal(url, 'https://api.maptiler.com/maps/hybrid/256/{z}/{x}/{y}@2x.jpg?key=abc')
  assert.equal(mapTilerTileTemplate({ key: '' }), '')
})

test('token 占位符可注入自定义模板且被 URL 编码', () => {
  const template = 'https://t0.tianditu.gov.cn/img_w/wmts?...&tk={token}'
  assert.equal(applyToken(template, 'a b'), 'https://t0.tianditu.gov.cn/img_w/wmts?...&tk=a%20b')
  assert.equal(applyToken(template, ''), template)
  assert.equal(applyToken(template, null), template)
})

test('瓦片模板替换支持 {z}/{x}/{y} 任意顺序', () => {
  assert.equal(buildTileUrl('https://x/{z}/{y}/{x}.png', 3, 1, 2), 'https://x/3/2/1.png')
  assert.equal(buildTileUrl('/tiles1/tiles/{z}/{x}/{y}.png', 7, 12, 34), '/tiles1/tiles/7/12/34.png')
})

test('最大层级缺省为 18，且被导出函数读取', () => {
  assert.equal(baseMapMaxLevel(), 18)
})

test('解析结果里的图层都带 URL，可直接挂到影像图层', () => {
  const config = resolveBaseMapConfig()
  assert.ok(config.layers.length >= 1)
  assert.ok(config.layers.every((layer) => typeof layer.url === 'string' && layer.url.includes('{z}')))
})
