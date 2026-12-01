import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const cesiumSource = await readFile(new URL('../src/utils/cesium.js', import.meta.url), 'utf8')
const envExample = await readFile(new URL('../.env.example', import.meta.url), 'utf8')
const dockSource = await readFile(
  new URL('../src/components/terrain/TerrainPreviewDock.vue', import.meta.url), 'utf8',
)

test('数字地球按解析结果逐层挂载影像 ImageryLayer', () => {
  assert.match(cesiumSource, /resolveBaseMapConfig\(\)/)
  assert.match(cesiumSource, /for \(const layer of baseMap\.layers\)/)
  assert.match(cesiumSource, /new Cesium\.UrlTemplateImageryProvider/)
  assert.match(cesiumSource, /e\.imageryLayers\.addImageryProvider\(provider\)/)
  assert.match(cesiumSource, /maximumLevel: layer\.maximumLevel/)
})

test('.env.example 记录底图服务商与密钥配置项', () => {
  for (const key of [
    'VITE_MAP_PROVIDER',
    'VITE_MAPBOX_TOKEN',
    'VITE_MAPBOX_STYLE',
    'VITE_MAPTILER_KEY',
    'VITE_MAPTILER_MAP_ID',
    'VITE_BASE_MAP_URL',
    'VITE_BASE_MAP_MAX_LEVEL',
    'VITE_MAP_TILE_SIZE',
    'VITE_MAP_ATTRIBUTION',
  ]) {
    assert.match(envExample, new RegExp(`^${key}=`, 'm'), `缺少 ${key}`)
  }
})

test('地形缩略图仍然复用同一份底图模板', () => {
  assert.match(dockSource, /baseMapUrlTemplate/)
  assert.match(dockSource, /buildTileUrl/)
})
