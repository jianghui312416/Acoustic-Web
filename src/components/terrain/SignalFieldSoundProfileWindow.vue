<template>
  <section
    ref="panelRef"
    class="signal-field-ssp-window"
    :class="{ 'chart-only': controlsHidden }"
    :style="[initialPosition, dragStyle, { '--ssp-accent': accent }]"
    :aria-label="`${timeLabel} 声速剖面`"
  >
    <header @pointerdown="startDragging">
      <span><i></i>声速剖面 · {{ timeLabel }}</span>
      <span class="signal-ssp-actions" @pointerdown.stop>
        <button type="button" :title="controlsHidden ? '显示声速剖面控制按键' : '隐藏控制按键，仅显示声速剖面'" :aria-label="controlsHidden ? '显示声速剖面控制按键' : '仅显示声速剖面'" @click="controlsHidden = !controlsHidden">▣</button>
        <button type="button" title="最小化声速剖面" aria-label="最小化声速剖面" @click="$emit('minimize')">−</button>
        <button type="button" title="关闭声速剖面" aria-label="关闭声速剖面" @click="$emit('close')">×</button>
      </span>
    </header>
    <SoundSpeedProfile
      :profile="displayProfile"
      :local-profile="localProfile"
      :source-mode="sourceMode"
      :custom-profile="customProfile"
      :fetched-profile="fetchedProfile"
      :readout-enabled="readoutEnabled"
      :source-lon="profile.sourceLon"
      :source-lat="profile.sourceLat"
      :seabed-depth="seabedDepth"
      :field-max-depth="fieldMaxDepth"
      :coordinate-format="coordinateFormat"
      :bottom-type-segments="bottomTypeSegments"
      :bottom-type-state="bottomTypeState"
      :running="running"
      :profile-time="profileTime"
      :fetching="fetching"
      :fetch-error="fetchError"
      :controls-hidden="controlsHidden"
      :batch-enabled="batchEnabled"
      :run-params="runParams"
      :export-ready="exportReady"
      :exporting="exporting"
      @source-change="$emit('source-change', $event)"
      @apply-custom="$emit('apply-custom', $event)"
      @run-profile="$emit('run-profile', $event)"
      @fetch-profile="$emit('fetch-profile', $event)"
      @export-results="$emit('export-results')"
    />
    <span class="signal-window-resize-handle" aria-hidden="true"></span>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import SoundSpeedProfile from '@/components/terrain/SoundSpeedProfile.vue'
import { useDraggablePanel } from '@/composables/useDraggablePanel.js'

const props = defineProps({
  profile: { type: Object, required: true },
  soundField: { type: Object, default: null },
  soundProfile: { type: Object, default: null },
  fallbackProfile: { type: Object, default: null },
  timeLabel: { type: String, default: '时间未记录' },
  accent: { type: String, default: '#03d9cf' },
  index: { type: Number, default: 0 },
  sourceMode: { type: String, default: 'local' },
  customProfile: { type: Object, default: null },
  fetchedProfile: { type: Object, default: null },
  coordinateFormat: { type: String, default: 'DD' },
  readoutEnabled: { type: Boolean, default: false },
  bottomTypeSegments: { type: Array, default: () => [] },
  bottomTypeState: { type: String, default: 'idle' },
  running: { type: Boolean, default: false },
  profileTime: { type: String, default: '' },
  fetching: { type: Boolean, default: false },
  fetchError: { type: String, default: '' },
  batchEnabled: { type: Boolean, default: false },
  runParams: { type: Object, default: null },
  exportReady: { type: Boolean, default: false },
  exporting: { type: Boolean, default: false },
})

defineEmits(['minimize', 'close', 'source-change', 'apply-custom', 'run-profile', 'fetch-profile', 'export-results'])

const { panelRef, dragStyle, startDragging } = useDraggablePanel()
const controlsHidden = ref(false)
const initialPosition = computed(() => ({
  top: `${390 + (props.index % 5) * 28}px`,
  right: `${18 + (props.index % 5) * 24}px`,
}))
function hasUsableSamples(profile) {
  const depths = Array.isArray(profile?.depth) ? profile.depth : []
  const speeds = Array.isArray(profile?.speed) ? profile.speed : []
  const count = Math.min(depths.length, speeds.length)
  for (let index = 0; index < count; index += 1) {
    if (Number.isFinite(Number(depths[index])) && Number.isFinite(Number(speeds[index])) && Number(speeds[index]) > 0) return true
  }
  return false
}
const localProfile = computed(() => ([
  props.profile?.soundProfile,
  props.soundProfile,
  props.soundField?.soundProfile,
  props.profile?.data?.soundProfile,
  props.fallbackProfile,
].find(hasUsableSamples) || null))
const displayProfile = computed(() => (
  props.sourceMode === 'custom' && props.customProfile ? props.customProfile : localProfile.value
))
const seabedDepth = computed(() => {
  const field = props.soundField || props.profile?.data
  if (typeof field?.seabedDepthAt === 'function') {
    const value = Number(field.seabedDepthAt(0, 0))
    if (Number.isFinite(value) && value > 0) return value
  }
  const depths = localProfile.value?.depth || []
  return depths.length ? Math.max(...depths.map(Number).filter(Number.isFinite)) : NaN
})
const fieldMaxDepth = computed(() => {
  const field = props.soundField || props.profile?.data
  const direct = Number(field?.depthMax)
  if (Number.isFinite(direct) && direct > 0) return direct
  const depths = Array.isArray(field?.grid?.depth) ? field.grid.depth.map(Number).filter(Number.isFinite) : []
  return depths.length ? Math.max(...depths) : NaN
})
</script>

<style scoped>
.signal-field-ssp-window { position: absolute; z-index: 19; display: flex; flex-direction: column; width: min(310px,32%); height: min(500px,calc(100% - 405px)); min-width: 250px; min-height: 320px; max-width: calc(100% - 16px); max-height: calc(100% - 16px); overflow: hidden; resize: both; color: #d7edff; border: 1px solid color-mix(in srgb,var(--ssp-accent) 68%,#267089); border-radius: 6px; background: #051321; box-shadow: 0 12px 26px #00101d70; }
.signal-field-ssp-window.chart-only { height: min(470px, calc(100% - 405px)); overflow: hidden; }
.signal-field-ssp-window :deep(.ssp-chart) { flex: 1 1 auto; width: 100%; min-height: 0; overflow: hidden; }
.signal-field-ssp-window.chart-only :deep(.ssp-chart) { height: auto; }
.signal-window-resize-handle { position: absolute; z-index: 30; right: 2px; bottom: 2px; width: 13px; height: 13px; pointer-events: none; background: repeating-linear-gradient(135deg, transparent 0 3px, rgba(92,207,224,.78) 3px 4px); clip-path: polygon(100% 0,100% 100%,0 100%); }
.signal-field-ssp-window > header { display: flex; align-items: center; justify-content: space-between; min-height: 32px; gap: 10px; padding: 0 6px 0 10px; color: #cfe3eb; border-bottom: 1px solid #183f52; background: #0a2231; cursor: move; user-select: none; font: 11px 'Microsoft YaHei',sans-serif; }
.signal-field-ssp-window > header > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.signal-field-ssp-window header i { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; background: var(--ssp-accent); }
.signal-ssp-actions { display: flex; gap: 2px; }
.signal-ssp-actions button { width: 25px; height: 24px; padding: 0; color: #9db5c1; border: 0; border-radius: 3px; background: transparent; cursor: pointer; font-size: 17px; }
.signal-ssp-actions button:hover { color: #e2f1f5; background: #12384a; }
@media(max-width:1050px) { .signal-field-ssp-window { right: 10px; width: 240px; } }
</style>
