import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { windyZoomForSpan } from '../src/utils/windyEmbed.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('Windy zoom 按 iframe 像素宽度和 256px 瓦片换算', () => {
  // 90° 铺满 650px：log2((360/90) * (650/256)) ≈ 3.344
  const zoom = windyZoomForSpan(90, 650)
  assert.ok(Math.abs(zoom - 3.344) < 0.01, `实际 ${zoom}`)

  // 同样是 90°，宽度只有 256px 时正好是 zoom 2
  assert.equal(windyZoomForSpan(90, 256), 2)

  // 20° 铺满 650px 约为 5.51
  const narrow = windyZoomForSpan(20, 650)
  assert.ok(Math.abs(narrow - 5.514) < 0.01, `实际 ${narrow}`)
})

test('宽度越大 zoom 越大，跨度越大 zoom 越小', () => {
  assert.ok(windyZoomForSpan(90, 1300) > windyZoomForSpan(90, 650))
  assert.ok(windyZoomForSpan(180, 650) < windyZoomForSpan(90, 650))
})

test('缩略图 Windy 使用实际像素尺寸而不是固定 650×450', async () => {
  const source = await readFile(
    path.join(root, 'src/components/terrain/TerrainPreviewDock.vue'),
    'utf8'
  )
  assert.match(source, /windyZoomForSpan/)
  assert.match(source, /getBoundingClientRect/)
  assert.match(source, /height: mapHeight \+ WINDY_CHROME_HEIGHT/)
  assert.doesNotMatch(source, /width:\s*650,\s*\n\s*height:\s*450/)
})
