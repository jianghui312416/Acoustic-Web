<template>
  <Teleport to="body">
    <section v-if="visible && legend" class="windy-terrain-legend" :aria-label="`${legend.label}色标`">
      <div class="windy-legend-head"><span>{{ legend.label }}</span><b>{{ legend.unit }}</b></div>
      <div class="windy-legend-bar" :style="{ background: gradient }"></div>
      <div class="windy-legend-ticks">
        <span v-for="tick in legend.ticks" :key="tick">{{ tick }}</span>
      </div>
    </section>
  </Teleport>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  visible: { type: Boolean, default: false },
  overlay: { type: String, default: 'wind' },
})

const WINDY_LEGENDS = Object.freeze({
  wind: Object.freeze({
    label: '风速', unit: 'm/s', ticks: ['0', '5', '10', '15', '20', '25+'],
    stops: [[0, '#6271b7'], [0.18, '#3d85c6'], [0.36, '#57a773'], [0.54, '#d8c34f'], [0.72, '#e69138'], [0.88, '#cc3b24'], [1, '#8f1d2c']],
  }),
  temp: Object.freeze({
    label: '温度', unit: '°C', ticks: ['-10', '0', '10', '20', '30', '40'],
    stops: [[0, '#283b8f'], [0.18, '#3c8bd9'], [0.36, '#55c8c0'], [0.54, '#a8d45a'], [0.72, '#f2d14e'], [0.88, '#ee8b39'], [1, '#c62f35']],
  }),
  clouds: Object.freeze({
    label: '云量', unit: '%', ticks: ['0', '20', '40', '60', '80', '100'],
    stops: [[0, '#142536'], [0.3, '#3c5d72'], [0.55, '#8098a3'], [0.75, '#c5d0d2'], [1, '#f4f7f2']],
  }),
  rain: Object.freeze({
    label: '降水', unit: 'mm/h', ticks: ['0', '2', '5', '10', '20', '30+'],
    stops: [[0, '#1b2f47'], [0.25, '#2f72a8'], [0.45, '#36a8c7'], [0.65, '#5c8ed8'], [0.82, '#8b5fc7'], [1, '#d75fc2']],
  }),
  pressure: Object.freeze({
    label: '气压', unit: 'hPa', ticks: ['980', '990', '1000', '1010', '1020', '1040'],
    stops: [[0, '#5b3a9e'], [0.22, '#376fb5'], [0.42, '#3eaaa2'], [0.62, '#9bc45b'], [0.8, '#efcb4d'], [1, '#c86135']],
  }),
  radar: Object.freeze({
    label: '雷达', unit: 'dBZ', ticks: ['0', '10', '20', '30', '40', '60'],
    stops: [[0, '#183a48'], [0.2, '#2d8b75'], [0.4, '#6db84e'], [0.6, '#e6d23c'], [0.8, '#e27a32'], [1, '#b9242e']],
  }),
})

const legend = computed(() => WINDY_LEGENDS[props.overlay] || WINDY_LEGENDS.wind)
const gradient = computed(() => `linear-gradient(90deg, ${
  legend.value.stops.map(([position, color]) => `${color} ${(position * 100).toFixed(1)}%`).join(', ')
})`)
</script>

<style scoped>
.windy-terrain-legend {
  position: fixed;
  right: 18px;
  bottom: 46px;
  /* 地形预览层自身 z-index 为 8；色标必须高于它才能显示在地形之上。 */
  z-index: 30;
  width: 196px;
  padding: 7px 9px 6px;
  box-sizing: border-box;
  border: 1px solid #274255;
  border-radius: 5px;
  background: #061522d9;
  pointer-events: none;
}
.windy-legend-head { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; margin-bottom: 4px; color: #cfe9f6; font-size: 10px; }
.windy-legend-head b { color: #7faec2; font: 9px ui-monospace, monospace; }
.windy-legend-bar { height: 7px; border: 1px solid #2c4c62; border-radius: 2px; }
.windy-legend-ticks { display: flex; justify-content: space-between; margin-top: 3px; color: #8fb8cc; font: 9px ui-monospace, monospace; }
@media (max-width: 720px) {
  .windy-terrain-legend { right: 8px; bottom: 42px; width: 160px; }
}
</style>
