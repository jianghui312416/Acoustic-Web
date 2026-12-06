import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(
  new URL('../src/components/environment/GlobeEnvironmentMenus.vue', import.meta.url),
  'utf8',
)
const viewSource = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url),
  'utf8',
)

test('environment region picking keeps its cursor and rectangle visible in screen space', () => {
  assert.match(source, /class="environment-selection-screen"/)
  assert.match(source, /v-if="screenSelectionStyle"/)
  assert.match(source, /class="environment-selection-cursor"/)
  assert.match(source, /updateScreenSelection\(event\.endPosition, point\)/)
  assert.match(source, /beginScreenSelection\(event\.position, point\)/)
  assert.match(source, /pointer-events: none; border: 2px solid #63ecff/)
  assert.match(source, /class="environment-selection-load"/)
  assert.match(source, /selectionGeoLocked\.value = true/)
  assert.match(source, /function onViewerPostRender\(\)/)
  assert.match(source, /emit\('load-terrain', \{ \.\.\.selectedBounds \}\)/)
  assert.match(viewSource, /<GlobeEnvironmentMenus[\s\S]*?@load-terrain="loadGlobeTerrain"/)
})

test('the globe selection entities stay above the ellipsoid depth buffer', () => {
  assert.match(source, /height: 1200/)
  assert.match(source, /west, bounds\.south, 1500/)
  assert.match(source, /corners\[index\]\[1\], 1600/)
})
