import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const panel = await readFile(
  new URL('../src/components/acoustic/VesselNoisePlaybackPanel.vue', import.meta.url), 'utf8',
)
const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)
const noise = await readFile(
  new URL('../src/modules/acoustic/signalTransmissionNoise.js', import.meta.url), 'utf8',
)
const session = await readFile(
  new URL('../src/modules/acoustic/signalTransmissionSession.js', import.meta.url), 'utf8',
)

test('播放时钟每帧推进，但响应式时间与图表只按 10 Hz 提交', () => {
  assert.match(view, /const PLAYBACK_UI_INTERVAL_S = 0\.1/)
  // 非响应式时钟是主循环的时间源，避免每个 RAF 帧都触发整页渲染与 4 份滚动数据重建。
  assert.match(view, /let vesselPlaybackClockS = 0/)
  assert.match(view, /const next = vesselPlaybackClockS \+ deltaS \* vesselPlaybackRate\.value/)
  assert.match(view, /vesselPlaybackClockS = next[\s\S]*?if \(next - vesselPlaybackTimeS\.value >= PLAYBACK_UI_INTERVAL_S\)/)
  assert.match(view, /if \(value\) vesselPlaybackClockS = vesselPlaybackTimeS\.value/)
})

test('窗口关闭或最小化时不再计算对应的滚动时频/波形数据', () => {
  assert.match(view, /const receiverSpectrogramVisible = computed\(/)
  assert.match(view, /const receiverWaveformVisible = computed\(/)
  assert.match(view, /const sourceSpectrogramVisible = computed\(/)
  assert.match(view, /const sourceWaveformVisible = computed\(/)
  assert.match(view, /receiverSpectrogramVisible\.value \? receiverDisplaySpectrogram\.value : null/)
  assert.match(view, /receiverWaveformVisible\.value \? signalReceiverWaveform\.value : null/)
  assert.match(view, /:spectrogram="receiverSpectrogramProp"/)
  assert.match(view, /:spectrogram="sourceSpectrogramProp"/)
  assert.match(view, /:waveform="receiverWaveformProp"/)
  assert.match(view, /:waveform="sourceWaveformProp"/)
})

test('时频图绘制预计算频率行、复用 ImageData 并使用色标查找表', () => {
  assert.match(panel, /const JET_LUT = \(\(\) =>/)
  assert.match(panel, /sourceRowForDisplay\[displayFrequencyIndex\]/)
  assert.match(panel, /let spectrogramCanvasCache = null/)
  assert.match(panel, /cache\.canvas !== canvas \|\| cache\.width !== width/)
  assert.match(panel, /pixels\.fill\(0\)/)
  // 频率范围只算一次，不能在每个像素里重建 frequencies 数组。
  assert.doesNotMatch(panel, /for \(let x = 0; x < width; x \+= 1\) \{[\s\S]*?frequencyAtDisplayRatio\(ratio, matrix\.frequencies\)/)
})

test('连续波形按像素列取包络，避免数万条逐点画布指令', () => {
  assert.match(panel, /const useEnvelope = count > width \* 2/)
  assert.match(panel, /new Float64Array\(width\)\.fill\(Infinity\)/)
  assert.match(panel, /columnMinimum\[column\]/)
  assert.match(panel, /columnMaximum\[column\]/)
})

test('时频矩阵使用频率先行稠密等级，滚动时不再逐帧生成三元组', () => {
  assert.match(noise, /const spectrogramSourceCache = new WeakMap\(\)/)
  assert.match(noise, /new Float32Array\(timeCount \* frequencyCount\)/)
  assert.match(noise, /levels\[frequencyIndex \* timeCount \+ timeIndex\]/)
  assert.match(noise, /const levels = new Float32Array\(width \* frequencyCount\)/)
  assert.doesNotMatch(noise, /data\.push\(\[timeIndex, frequencyIndex, level\]\)/)
  // 连续波形用二分 + slice，而不是每帧 map/filter 36 万个点。
  assert.match(noise, /lowerBoundIndex\(times, window\.windowStart, count\)/)
  assert.match(noise, /times\.slice\(first, last\)/)
})

test('会话结果使用浅响应，避免大数组被 Vue Proxy 逐项包裹', () => {
  assert.match(session, /import \{ shallowReactive \} from 'vue'/)
  assert.match(session, /export const signalTransmissionSession = shallowReactive\(\{/)
  // chunk 全部整体替换 result，嵌套原地修改会失去通知，因此不能用 deep reactive。
  assert.match(session, /signalTransmissionSession\.result = appendChunk\(/)
})

test('接收点水波纹与动态覆盖层不再以 60 fps 触发整幅场景重绘', () => {
  assert.match(terrain, /const RECEIVER_ANIMATION_FRAME_MS = 100/)
  assert.match(terrain, /const DYNAMIC_OVERLAY_FRAME_MS = 50/)
  assert.match(terrain, /now - receiverAnimationLastAt >= RECEIVER_ANIMATION_FRAME_MS/)
  assert.match(terrain, /now - dynamicOverlayLastAt >= DYNAMIC_OVERLAY_FRAME_MS/)
})
