import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const view = await readFile(new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8')
const controls = await readFile(new URL('../src/components/acoustic/SignalTransmissionControls.vue', import.meta.url), 'utf8')
const card = await readFile(new URL('../src/components/terrain/TrackPointCard.vue', import.meta.url), 'utf8')
const preview = await readFile(new URL('../src/components/terrain/TrackSignalPreview.vue', import.meta.url), 'utf8')

test('带宽只在 LFM 参数中出现', () => {
  assert.match(controls, /v-if="state\.signalType === 'lfm'" class="st-select">\s*<span>信号带宽/)
  assert.match(card, /v-if="point\.routeSignal\.signalType === 'lfm'">\s*<span>信号带宽/)
  assert.match(view, /signalType === 'lfm'/)
  assert.match(view, /: 0,/)
})

test('连续链路把 LFM 映射为中心频率 CW 到达结构，CW/LFM 都能提交', () => {
  assert.match(view, /function continuousSignalFields\(signal\)/)
  assert.match(view, /return \{ \.\.\.fields, signal_type: 'cw', bandwidth_hz: 0 \}/)
  assert.match(view, /\.\.\.continuousSignalFields\(route\.signal\)/)
  assert.match(view, /const primarySignal = continuousSignalFields\(primaryRoute\?\.signal\)/)
  // 顶层 signal_type 必须来自映射后的 cw，避免连续后端拒绝 LFM。
  assert.match(view, /signal_type: primarySignal\.signal_type/)
})

test('每条航线第一个航迹点的调整参数内嵌时域波形和时频分布', () => {
  assert.match(card, /import TrackSignalPreview from '\.\/TrackSignalPreview\.vue'/)
  assert.match(card, /<TrackSignalPreview :signal="point\.routeSignal" \/>/)
  assert.match(preview, /时域波形/)
  assert.match(preview, /时频分布/)
  assert.match(preview, /buildTransmitPreview/)
  assert.match(preview, /spectrogramColor/)
})
