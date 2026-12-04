<template>
  <section
    ref="panelRef"
    class="signal-field-slice-window"
    :class="{ dragging }"
    :style="[initialPosition, dragStyle, { '--slice-accent': accent }]"
    :aria-label="`${timeLabel} 垂直切面`"
  >
    <header class="signal-slice-title" @pointerdown="startDragging">
      <span><i></i>垂直切面 · {{ timeLabel }} · {{ angleLabel }}</span>
      <span class="signal-slice-actions" @pointerdown.stop>
        <button type="button" title="最小化二维切面" aria-label="最小化二维切面" @click="$emit('minimize')">−</button>
        <button type="button" title="关闭二维切面" aria-label="关闭二维切面" @click="$emit('close')">×</button>
      </span>
    </header>
    <TransmissionLossProfileChart
      ref="chartRef"
      :data="profile.data"
      :ray-data="profile.rayData"
      :animated="profile.animated && dynamicRays"
      :static-rays="staticRays"
      source-id="tlrd"
      :azimuth-deg="profile.azimuth"
      :max-radius-m="profile.maxRadiusM"
      :bottom-type-segments="profile.bottomTypeSegments || []"
      :bottom-type-state="profile.bottomTypeState || 'idle'"
      :receiver-marker="receiverMarker"
      :db-min="dbMin"
      :db-max="dbMax"
      :source-depth-m="Number(profile.sourceDepthM)"
      :show-seabed="showSeabed"
      :show-seabed-mask="showSeabedMask"
      :readout-enabled="readoutEnabled"
      :click-markers="clickMarkers"
      :signal-excess="signalExcess"
      :refresh-token="refreshToken"
      :suspended="dragging"
      height="100%"
    />
    <span class="signal-window-resize-handle" aria-hidden="true"></span>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import TransmissionLossProfileChart from '@/components/TransmissionLossProfileChart.vue'
import { useDraggablePanel } from '@/composables/useDraggablePanel.js'
import { internalAzimuthToCompassBearing } from '@/sdk'

const props = defineProps({
  profile: { type: Object, required: true },
  timeLabel: { type: String, default: '时间未记录' },
  accent: { type: String, default: '#03d9cf' },
  index: { type: Number, default: 0 },
  receiverMarker: { type: Object, default: null },
  dbMin: { type: Number, default: -120 },
  dbMax: { type: Number, default: 0 },
  signalExcess: { type: Object, default: null },
  /** 垂直切面菜单开关：海底线 / 底质掩膜 / 光标读取 / 声线播放。 */
  showSeabed: { type: Boolean, default: true },
  showSeabedMask: { type: Boolean, default: true },
  readoutEnabled: { type: Boolean, default: true },
  clickMarkers: { type: Boolean, default: false },
  staticRays: { type: Boolean, default: true },
  dynamicRays: { type: Boolean, default: true },
})

defineEmits(['minimize', 'close'])

const chartRef = ref(null)
const refreshToken = ref(0)
const { panelRef, dragging, dragStyle, startDragging } = useDraggablePanel()
const initialPosition = computed(() => ({
  top: `${60 + (props.index % 5) * 34}px`,
  right: `${24 + (props.index % 5) * 26}px`,
}))
const angleLabel = computed(() => {
  const compass = ((Math.round(internalAzimuthToCompassBearing(Number(props.profile?.azimuth) || 0)) % 360) + 360) % 360
  const cardinal = compass === 0 ? 'N' : compass === 90 ? 'E' : compass === 180 ? 'S' : compass === 270 ? 'W' : ''
  return `${compass}°${cardinal ? ` ${cardinal}` : ''}`
})

onMounted(() => nextTick(() => {
  chartRef.value?.refreshLayout?.()
  refreshToken.value += 1
}))
</script>

<style scoped>
.signal-field-slice-window {
  position: absolute;
  z-index: 18;
  width: min(620px, 49%);
  height: 312px;
  min-width: 360px;
  min-height: 220px;
  max-width: calc(100% - 16px);
  max-height: calc(100% - 16px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  resize: both;
  color: #d7edff;
  background: #051321;
  border: 1px solid color-mix(in srgb, var(--slice-accent) 72%, #267089);
  border-radius: 7px;
  box-shadow: 0 14px 30px #00101d80;
}
.signal-field-slice-window.dragging { will-change: transform; contain: layout paint style; }
.signal-field-slice-window :deep(.ray-profile) { flex: 1 1 auto; min-height: 0; height: 100%; }
.signal-window-resize-handle { position: absolute; z-index: 30; right: 2px; bottom: 2px; width: 13px; height: 13px; pointer-events: none; background: repeating-linear-gradient(135deg, transparent 0 3px, rgba(92,207,224,.78) 3px 4px); clip-path: polygon(100% 0,100% 100%,0 100%); }
.signal-slice-title {
  display: flex;
  min-height: 34px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 8px 0 11px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--slice-accent) 18%, #071827), #071827);
  border-bottom: 1px solid #183f52;
  cursor: move;
  user-select: none;
  font: 12px 'Microsoft YaHei', sans-serif;
}
.signal-slice-title > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.signal-slice-title i { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: var(--slice-accent); box-shadow: 0 0 7px var(--slice-accent); }
.signal-slice-actions { display: flex; gap: 3px; }
.signal-slice-actions button { width: 25px; height: 23px; padding: 0; color: #d7edff; border: 0; border-radius: 3px; background: transparent; cursor: pointer; font-size: 16px; }
.signal-slice-actions button:hover { background: #12384a; }
.signal-field-slice-window :deep(.rp-head) { display: none; }
.signal-field-slice-window :deep(.ray-profile) { border: 0; border-radius: 0; }
@media(max-width: 1050px) {
  .signal-field-slice-window { width: min(540px, 66%); }
}
</style>
