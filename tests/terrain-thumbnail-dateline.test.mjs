import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { offsetTileColumn } from '../src/utils/terrainPreview.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('不跨日界线时不改变瓦片列号', () => {
  assert.equal(offsetTileColumn(0, 256, 0), 0)
  assert.equal(offsetTileColumn(128, 256, 0), 128)
  assert.equal(offsetTileColumn(-1, 256, 0), 255)
  assert.equal(offsetTileColumn(257, 256, 0), 1)
})

test('跨日界线时补半张世界图，180° 附近取到瓦片列 0 附近', () => {
  const tileCount = 256 // z=8
  // 视图中心被移到 world x=0.5，对应列 128；平移后应取真实 180° 列 0。
  assert.equal(offsetTileColumn(128, tileCount, 180), 0)
  assert.equal(offsetTileColumn(129, tileCount, 180), 1)
  assert.equal(offsetTileColumn(127, tileCount, 180), 255)
  assert.equal(offsetTileColumn(256, tileCount, 180), 128)
})

test('缩略图 drawTileLayer 使用日界线列偏移', async () => {
  const source = await readFile(
    path.join(root, 'src/components/terrain/TerrainPreviewDock.vue'),
    'utf8'
  )
  assert.match(source, /offsetTileColumn/)
  assert.match(source, /thumbLonOffset\.value\)\s*$/m)
  // 不应再直接对视图列做取模后当真实瓦片列使用
  assert.doesNotMatch(
    source,
    /const wrappedX = \(\(x % tileCount\) \+ tileCount\) % tileCount/
  )
})
