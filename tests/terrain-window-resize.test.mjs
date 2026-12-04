import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const view = await readFile(new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8')
const slice = await readFile(new URL('../src/components/terrain/SignalFieldSliceWindow.vue', import.meta.url), 'utf8')
const sspWindow = await readFile(new URL('../src/components/terrain/SignalFieldSoundProfileWindow.vue', import.meta.url), 'utf8')
const ssp = await readFile(new URL('../src/components/terrain/SoundSpeedProfile.vue', import.meta.url), 'utf8')

test('主垂直切面和声速剖面都有右下角缩放手柄与紧凑最小尺寸', () => {
  assert.equal((view.match(/terrain-window-resize-handle/g) || []).length >= 3, true)
  assert.match(view, /\.terrain-slice-window \{[^}]*min-width: 360px;[^}]*min-height: 220px;/)
  assert.match(view, /\.terrain-profile-window \{[^}]*min-width: 250px;[^}]*min-height: 320px;/)
  assert.match(view, /resize: both/)
})

test('航线独立切面和声速剖面窗口同样支持缩放', () => {
  assert.match(slice, /signal-window-resize-handle/)
  assert.match(slice, /resize: both/)
  assert.match(sspWindow, /signal-window-resize-handle/)
  assert.match(sspWindow, /resize: both/)
})

test('声速剖面取消垂直滚动并让绘图区随窗口收缩', () => {
  assert.doesNotMatch(view, /\.terrain-profile-window[^\n]*overflow-y: auto/)
  assert.doesNotMatch(sspWindow, /overflow-y: auto/)
  assert.match(ssp, /\.ssp-chart \{[^}]*overflow: hidden;/)
  assert.match(ssp, /\.ssp-plot \{[^}]*flex: 1 1 auto;[^}]*overflow: hidden;/)
  assert.match(ssp, /\.ssp-plot svg \{[^}]*height: 100%;/)
  assert.match(ssp, /viewBox="0 0 300 350" preserveAspectRatio="none"/)
  assert.doesNotMatch(ssp, /xMidYMid meet/)
})

test('自定义声速剖面编辑器可从右下角缩放且文本区填充剩余高度', () => {
  assert.match(ssp, /ssp-editor-resize-handle/)
  assert.match(ssp, /\.ssp-editor-window \{[^}]*height: 330px;[^}]*min-width: 280px;[^}]*min-height: 240px;[^}]*resize: both;/)
  assert.match(ssp, /\.ssp-editor-body \{[^}]*flex: 1 1 auto;[^}]*min-height: 0;/)
  assert.match(ssp, /\.ssp-editor-input \{[^}]*flex: 1 1 auto;[^}]*min-height: 100px;/)
})

test('声速剖面右键命中同步画布并保留 SVG 的缩放读取交互', () => {
  assert.match(ssp, /class="ssp-native-copy-canvas"/)
  assert.match(ssp, /new XMLSerializer\(\)\.serializeToString\(clone\)/)
  assert.match(ssp, /inlineSvgStyles\(source, clone\)/)
  assert.match(ssp, /pointer-events: auto/)
  assert.match(ssp, /forwardNativeCanvasEvent/)
  assert.match(ssp, /浏览器因此显示原生“图片另存为\/复制图片”/)
})
