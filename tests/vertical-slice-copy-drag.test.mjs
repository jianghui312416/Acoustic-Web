import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const chart = await readFile(new URL('../src/components/TransmissionLossProfileChart.vue', import.meta.url), 'utf8')
const draggable = await readFile(new URL('../src/composables/useDraggablePanel.js', import.meta.url), 'utf8')
const sliceWindow = await readFile(new URL('../src/components/terrain/SignalFieldSliceWindow.vue', import.meta.url), 'utf8')

test('垂直切面右键命中合成画布并保留浏览器原生图片菜单', () => {
  assert.match(chart, /@pointerdown\.capture="prepareNativeImageMenu"/)
  assert.match(chart, /root\.querySelectorAll\('canvas'\)/)
  assert.match(chart, /class="rp-native-copy-surface"/)
  assert.match(chart, /getRenderedCanvas/)
  assert.match(chart, /pointer-events: auto/)
  assert.match(chart, /forwardNativeSurfaceEvent/)
})

test('浮窗拖动把高频 pointermove 合并为每帧一次', () => {
  assert.match(draggable, /pendingOffset = \{ x: nextX, y: nextY \}/)
  assert.match(draggable, /requestAnimationFrame\(\(\) =>/)
  assert.match(draggable, /panel\.style\.transform = `translate3d/)
  assert.match(sliceWindow, /:suspended="dragging"/)
  assert.match(sliceWindow, /will-change: transform/)
  assert.match(chart, /is-drag-snapshot/)
})
