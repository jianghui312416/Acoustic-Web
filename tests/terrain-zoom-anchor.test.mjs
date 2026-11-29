import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)
const wheelBlock = source.slice(
  source.indexOf('function onWheel('),
  source.indexOf('onMounted(', source.indexOf('function onWheel(')),
)

test('滚轮缩放以鼠标位置为锚点，并同步修正 panX/panY', () => {
  assert.match(wheelBlock, /const rawZoom = currentZoom \* Math\.exp/)
  assert.match(wheelBlock, /if \(deltaY > 0 && rawZoom < MIN_CAMERA_ZOOM\)/)
  assert.match(wheelBlock, /const anchorX = rect/)
  assert.match(wheelBlock, /const anchorY = rect/)
  assert.match(wheelBlock, /panX: anchorX - \(anchorX - \(Number\(camera\.value\.panX\) \|\| 0\)\) \* ratio/)
  assert.match(wheelBlock, /panY: anchorY - \(anchorY - \(Number\(camera\.value\.panY\) \|\| 0\)\) \* ratio/)
})

test('滚轮缩放仍保留缩出到全球视图的过渡', () => {
  assert.match(wheelBlock, /startGlobeTransition\(\)/)
})
