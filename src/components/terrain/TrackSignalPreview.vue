<template>
  <div class="track-signal-preview" aria-label="航线发射信号预览">
    <section class="tsp-panel">
      <header><span>时域波形</span><b>{{ waveform.signalLabel }}</b></header>
      <svg viewBox="0 0 260 92" role="img" aria-label="发射信号时域波形">
        <g class="tsp-grid">
          <line v-for="tick in waveform.yTicks" :key="`y-${tick.value}`" x1="30" x2="252" :y1="tick.y" :y2="tick.y" />
          <line v-for="tick in waveform.xTicks" :key="`x-${tick.value}`" :x1="tick.x" :x2="tick.x" y1="8" y2="72" />
        </g>
        <path class="tsp-band" :d="waveform.bandPath" />
        <line class="tsp-center" x1="30" x2="252" :y1="waveform.bandMiddle" :y2="waveform.bandMiddle" />
        <path class="tsp-carrier" :d="waveform.carrierPath" />
        <text v-for="tick in waveform.yTicks" :key="`yl-${tick.value}`" x="26" :y="tick.y + 3" text-anchor="end">{{ tick.label }}</text>
        <text v-for="tick in waveform.xTicks" :key="`xl-${tick.value}`" :x="tick.x" y="86" text-anchor="middle">{{ tick.label }}</text>
        <text x="141" y="90" text-anchor="middle">时间 / ms</text>
      </svg>
      <footer>{{ envelope.summary }}</footer>
    </section>

    <section class="tsp-panel">
      <header><span>时频分布</span><b>{{ spectrogram.signalLabel }}</b></header>
      <canvas ref="spectrogramCanvas" class="tsp-spectrogram" width="520" height="184" aria-label="发射信号时频分布"></canvas>
      <footer>{{ spectrogram.axisLabel }}</footer>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  buildTransmitPreview,
  spectrogramColor,
} from '@/utils/transmitSignalPreview.js'

const props = defineProps({
  signal: { type: Object, default: () => ({}) },
})
const spectrogramCanvas = ref(null)
const preview = computed(() => buildTransmitPreview({
  ...props.signal,
  pulseEnvelope: props.signal?.pulseEnvelope || 'tukey',
}))
const waveform = computed(() => preview.value.waveform)
const envelope = computed(() => preview.value.envelope)
const spectrogram = computed(() => preview.value.spectrogram)

function drawSpectrogram() {
  const canvas = spectrogramCanvas.value
  const data = spectrogram.value
  if (!canvas || !data) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  const width = 260
  const height = 92
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
  }
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, width, height)
  context.fillStyle = '#06131f'
  context.fillRect(0, 0, width, height)
  const left = 30
  const right = 252
  const top = 8
  const bottom = 72
  const cellWidth = (right - left) / data.timeBins
  const cellHeight = (bottom - top) / data.frequencyBins
  for (let time = 0; time < data.timeBins; time += 1) {
    for (let frequency = 0; frequency < data.frequencyBins; frequency += 1) {
      const value = data.values[time * data.frequencyBins + frequency]
      const [r, g, b] = spectrogramColor(value)
      context.fillStyle = `rgb(${r},${g},${b})`
      // 频率轴向上增大。
      context.fillRect(
        left + time * cellWidth,
        bottom - (frequency + 1) * cellHeight,
        Math.ceil(cellWidth),
        Math.ceil(cellHeight),
      )
    }
  }
  context.strokeStyle = '#2a4e63'
  context.strokeRect(left, top, right - left, bottom - top)
  context.fillStyle = '#7fa9bd'
  context.font = '8px ui-monospace, monospace'
  context.textAlign = 'right'
  context.fillText(`${(data.maxHz / 1000).toFixed(1)}k`, left - 3, top + 5)
  context.fillText(`${(data.minHz / 1000).toFixed(1)}k`, left - 3, bottom)
  context.textAlign = 'center'
  context.fillText('0', left, 86)
  context.fillText(`${Math.round(data.durationMs)} ms`, right, 86)
}

watch(spectrogram, () => nextTick(drawSpectrogram))
onMounted(() => nextTick(drawSpectrogram))
</script>

<style scoped>
.track-signal-preview { display: grid; gap: 8px; margin-top: 5px; }
.tsp-panel { padding: 6px 7px; border: 1px solid #24455a; border-radius: 5px; background: #071521; }
.tsp-panel header { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; color: #a8c9da; font-size: 9px; }
.tsp-panel header b { color: #69d9f3; font-weight: 500; }
.tsp-panel footer { margin-top: 3px; color: #6d96aa; font-size: 8px; line-height: 1.3; }
.tsp-panel svg { display: block; width: 100%; height: auto; overflow: visible; }
.tsp-grid line { stroke: #183446; stroke-width: 0.7; }
.tsp-band { fill: #00cfa01c; }
.tsp-center { stroke: #2f6e88; stroke-dasharray: 2 3; stroke-width: 0.8; }
.tsp-carrier { fill: none; stroke: #68f3c2; stroke-width: 0.9; }
.tsp-panel text { fill: #6d96aa; font-size: 8px; font-family: ui-monospace, monospace; }
.tsp-spectrogram { display: block; width: 100%; height: 92px; border: 1px solid #1d394b; border-radius: 3px; }
</style>
