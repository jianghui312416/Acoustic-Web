import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(
  new URL('../src/components/terrain/TerrainPreviewDock.vue', import.meta.url), 'utf8',
)

test('地形缩略图由按视图层级请求的 XYZ 瓦片生成', () => {
  assert.match(source, /function thumbnailTileZoom\(view\)/)
  assert.match(source, /Math\.log2\(4 \/ span\)/)
  assert.match(source, /function loadThumbnailTile\(/)
  assert.match(source, /function drawTileLayer\(/)
  assert.match(source, /buildTileUrl\(template, zoom, x, y\)/)
  assert.match(source, /drawTileLayer\(ctx, width, height, view\)/)
})

test('缩略图不再叠加海底地形着色图', () => {
  assert.doesNotMatch(source, /loadBathymetry/)
  assert.doesNotMatch(source, /bathymetryColor/)
  assert.doesNotMatch(source, /bathyImage/)
  assert.doesNotMatch(source, /scheduleBathyMap/)
})
