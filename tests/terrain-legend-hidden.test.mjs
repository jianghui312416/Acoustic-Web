import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)

test('场景模式不再显示右下角高程色带图例', () => {
  assert.doesNotMatch(terrain, /class="terrain-legend"/)
  assert.doesNotMatch(terrain, /terrainLegend/)
  assert.doesNotMatch(terrain, /terrain-legend-bar/)
})
