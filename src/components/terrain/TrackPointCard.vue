<template>
  <Teleport to="body">
  <section class="track-point-card" :style="position" aria-label="航迹点参数">
    <header>
      <span>📍 {{ waterLabel }} · 源深 {{ sourceDepthLabel }} m</span>
      <b>{{ routeLabel }}</b>
      <button type="button" aria-label="关闭航迹点参数" title="关闭" @click="$emit('close')">×</button>
    </header>
    <p class="coordinates">{{ coord(point.lat, 'N', 'S') }}，{{ coord(point.lon, 'E', 'W') }}</p>
    <div class="actions">
      <button type="button" class="param-button" :class="{ active: editing }" @click="editing = !editing">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18M12 3v18M19 3v18M2 8h6M9 16h6M16 9h6" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
        <span>{{ editing ? '收起参数' : '调整参数' }}</span>
      </button>
    </div>
    <div v-if="editing" class="params">
      <label v-if="isRouteStart">
        <span>发射时间</span>
        <input
          v-model="transmitTimeDraft"
          type="text"
          inputmode="numeric"
          placeholder="YYYY-MM-DD HH:mm:ss"
          title="可手动输入，如 2026-01-02 03:04:05"
          @change="updateTransmitTime"
        />
      </label>
      <template v-if="isRouteStart && point.routeSignal">
        <p class="params-section">发射信号（本航线）</p>
        <label>
          <span>发射声源级 (dB)</span>
          <input v-model="signalDraft.sourceLevelDb" type="number" step="1" @change="updateSignalNumber('sourceLevelDb', $event, -100, 300)" />
        </label>
        <label>
          <span>信号类型</span>
          <select :value="point.routeSignal.signalType" @change="updateSignalSelect('signalType', $event)">
            <option value="cw">CW</option>
            <option value="lfm">LFM</option>
          </select>
        </label>
        <label v-if="point.routeSignal.signalType === 'lfm'">
          <span>调频方向</span>
          <select :value="point.routeSignal.chirpDirection" @change="updateSignalSelect('chirpDirection', $event)">
            <option value="up">上扫频</option>
            <option value="down">下扫频</option>
          </select>
        </label>
        <label>
          <span>发射方式</span>
          <select :value="point.routeSignal.transmitMode" @change="updateSignalSelect('transmitMode', $event)">
            <option value="single">单次脉冲</option>
            <option value="periodic">周期脉冲</option>
          </select>
        </label>
        <label>
          <span>中心频率 (Hz)</span>
          <input v-model="signalDraft.centerFrequencyHz" type="number" min="1" step="1" title="本航线中心频率；创建航线时默认取仿真配置的运行频率" @change="updateSignalNumber('centerFrequencyHz', $event, 1, 1000000)" />
        </label>
        <label v-if="point.routeSignal.signalType === 'lfm'">
          <span>信号带宽 (Hz)</span>
          <input v-model="signalDraft.bandwidthHz" type="number" min="0" step="1" @change="updateSignalNumber('bandwidthHz', $event, 0, 1000000)" />
        </label>
        <label>
          <span>脉宽 (ms)</span>
          <input v-model="signalDraft.pulseWidthMs" type="number" min="0.01" step="1" @change="updateSignalNumber('pulseWidthMs', $event, 0.01, 100000)" />
        </label>
        <label>
          <span>重复周期 (ms)</span>
          <input v-model="signalDraft.pulseRepetitionMs" type="number" min="0.01" step="1" @change="updateSignalNumber('pulseRepetitionMs', $event, 0.01, 100000)" />
        </label>
        <TrackSignalPreview :signal="point.routeSignal" />
      </template>
      <label>
        <span>航速 (kn)</span>
        <input v-model="paramDraft.speedKn" type="number" min="0.1" max="60" step="0.1" @change="updateNumber('speedKn', $event, 0.1, 60)" />
      </label>
      <label>
        <span>Src Depth (m)</span>
        <input v-model="paramDraft.sourceDepthM" type="number" min="0" max="20000" step="1" @change="updateNumber('sourceDepthM', $event, 0, 20000)" />
      </label>
      <label>
        <span>距离 (nmi)</span>
        <input v-model="paramDraft.rangeNm" type="number" min="0.1" max="20000" step="0.1" @change="updateNumber('rangeNm', $event, 0.1, 20000)" />
      </label>
      <label>
        <span>俯角 (°)</span>
        <input v-model="paramDraft.grazingAngleMin" type="number" min="-90" max="90" step="1" @change="updateNumber('grazingAngleMin', $event, -90, 90)" />
      </label>
      <label>
        <span>仰角 (°)</span>
        <input v-model="paramDraft.grazingAngleMax" type="number" min="-90" max="90" step="1" @change="updateNumber('grazingAngleMax', $event, -90, 90)" />
      </label>
      <label>
        <span>声线数</span>
        <input v-model="paramDraft.lineCount" type="number" min="0" max="100000" step="1" @change="updateNumber('lineCount', $event, 0, 100000)" />
      </label>
      <label>
        <span>方位数</span>
        <input v-model="paramDraft.sector" type="number" min="1" max="360" step="1" @change="updateNumber('sector', $event, 1, 360)" />
      </label>
      <label>
        <span>模型</span>
        <select :value="params.model" @change="$emit('update-params', { index: point.index, patch: { model: $event.target.value } })">
          <option value="bellhop">射线模型</option>
          <option value="ram">RAM 模型</option>
          <option value="kraken">Kraken 模型</option>
        </select>
      </label>
    </div>
  </section>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  formatTransmitTimeForDisplay,
  normalizeTransmitTimeInput,
} from '@/modules/acoustic/trackPointState.js'
import TrackSignalPreview from './TrackSignalPreview.vue'

const props = defineProps({
  point: { type: Object, required: true },
})
const emit = defineEmits(['close', 'update-params', 'update-transmit-time', 'update-route-signal'])

const editing = ref(false)
const params = computed(() => props.point.params || {})
const pointIndex = computed(() => {
  const value = Number(props.point.pointIndex ?? props.point.index)
  return Number.isFinite(value) && value >= 0 ? value : 0
})
const routeIndex = computed(() => {
  const value = Number(props.point.routeIndex)
  return Number.isFinite(value) && value >= 0 ? value : -1
})
const isRouteStart = computed(() => props.point.isRouteStart === true || pointIndex.value === 0)
const transmitTime = computed(() => String(props.point.transmitTime || ''))
const transmitTimeDisplay = computed(() => formatTransmitTimeForDisplay(transmitTime.value))
// 地形画布会持续刷新卡片位置。输入框若直接绑定 props 的 :value，刷新会在
// change/失焦之前把用户正在输入的文本覆盖回旧值；本地草稿用于隔离这类重渲染。
const transmitTimeDraft = ref('')
const signalDraft = reactive({})
const paramDraft = reactive({})

function syncInputDrafts() {
  transmitTimeDraft.value = transmitTimeDisplay.value
  Object.assign(signalDraft, props.point.routeSignal || {})
  Object.assign(paramDraft, props.point.params || {})
}

watch(
  () => `${props.point.routeId || ''}:${pointIndex.value}`,
  syncInputDrafts,
  { immediate: true },
)
watch(
  () => props.point.routeSignal?.centerFrequencyHz,
  (value) => {
    const frequency = Number(value)
    if (Number.isFinite(frequency) && frequency > 0) signalDraft.centerFrequencyHz = frequency
  },
)
const routeLabel = computed(() => (
  routeIndex.value >= 0
    ? `航线 ${routeIndex.value + 1} · 航迹点 ${pointIndex.value + 1}`
    : `航迹点 ${pointIndex.value + 1}`
))
const waterLabel = computed(() => (
  Number(props.point.elevation) < 0
    ? `${Math.round(Math.abs(Number(props.point.elevation)))}米水深`
    : `${Math.round(Number(props.point.elevation) || 0)}米高程`
))
const sourceDepthLabel = computed(() => Math.round(Number(params.value.sourceDepthM) || 0))

const CARD_WIDTH = 310
const MARGIN = 8
const viewport = ref({
  width: typeof window !== 'undefined' ? window.innerWidth : 1280,
  height: typeof window !== 'undefined' ? window.innerHeight : 720,
})

function syncViewport() {
  if (typeof window === 'undefined') return
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}

onMounted(() => {
  syncViewport()
  window.addEventListener('resize', syncViewport)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncViewport)
})

const position = computed(() => {
  const { width: viewportWidth, height: viewportHeight } = viewport.value
  // 卡片已 Teleport 到 body，使用视口坐标（TerrainPreviewMode 提供 clientX/clientY）。
  const desiredLeft = Number(props.point.clientX ?? props.point.x) + 18
  const desiredTop = Number(props.point.clientY ?? props.point.y) - 54
  const left = Math.min(
    Math.max(MARGIN, desiredLeft),
    Math.max(MARGIN, viewportWidth - CARD_WIDTH - MARGIN),
  )
  const bottomReserve = MARGIN + 8
  const minVisible = Math.min(
    viewportHeight - MARGIN * 2,
    Math.max(200, viewportHeight * 0.4),
  )
  const top = Math.min(
    Math.max(MARGIN, desiredTop),
    Math.max(MARGIN, viewportHeight - minVisible - bottomReserve),
  )
  const maxHeight = Math.max(140, viewportHeight - top - bottomReserve)
  return {
    left: `${left}px`,
    top: `${top}px`,
    maxHeight: `${maxHeight}px`,
  }
})

function coord(value, positive, negative) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${Math.abs(number).toFixed(5)}°${number >= 0 ? positive : negative}`
}

function updateNumber(key, event, min, max) {
  const number = Number(event.target.value)
  if (!Number.isFinite(number) || event.target.value === '') {
    paramDraft[key] = params.value[key] ?? ''
    return
  }
  const clamped = Math.min(max, Math.max(min, number))
  paramDraft[key] = clamped
  emit('update-params', { index: props.point.index, patch: { [key]: clamped } })
}

function updateSignalSelect(key, event) {
  emit('update-route-signal', {
    routeId: props.point.routeId || '',
    patch: { [key]: event.target.value },
  })
}

function updateSignalNumber(key, event, min, max) {
  const number = Number(event.target.value)
  if (!Number.isFinite(number) || event.target.value === '') {
    signalDraft[key] = props.point.routeSignal?.[key] ?? ''
    return
  }
  const clamped = Math.min(max, Math.max(min, number))
  signalDraft[key] = clamped
  emit('update-route-signal', {
    routeId: props.point.routeId || '',
    patch: { [key]: clamped },
  })
}

function updateTransmitTime(event) {
  const normalized = normalizeTransmitTimeInput(event.target.value)
  if (!normalized) {
    // 输入无法解析时恢复原值，避免写入非法时间。
    transmitTimeDraft.value = transmitTimeDisplay.value
    return
  }
  transmitTimeDraft.value = formatTransmitTimeForDisplay(normalized)
  emit('update-transmit-time', {
    routeId: props.point.routeId || '',
    value: normalized,
  })
}
</script>

<style scoped>
.track-point-card {
  position: fixed;
  z-index: 9999;
  pointer-events: auto;
  box-sizing: border-box;
  width: 310px;
  max-width: calc(100% - 16px);
  max-height: calc(100% - 42px);
  overflow: auto;
  padding: 8px;
  border: 1px solid #3c819d;
  border-radius: 8px;
  background: #071827f4;
  color: #b6cfdd;
  box-shadow: 0 9px 24px #00132666;
  font: 10px/1.35 'Microsoft YaHei', sans-serif;
}

.track-point-card * {
  box-sizing: border-box;
}

.track-point-card button {
  color: #9edbec;
  border: 1px solid #35677f;
  border-radius: 5px;
  background: #122f40;
  cursor: pointer;
}

.track-point-card button:disabled {
  opacity: 0.45;
  cursor: default;
}

header {
  display: flex;
  align-items: center;
  gap: 5px;
}

header span {
  color: #91bbd2;
}

header b {
  margin-left: auto;
  color: #7195ab;
  font-size: 9px;
  font-weight: 400;
}

header button {
  border: 0;
  background: none;
  padding: 0 3px;
  font-size: 16px;
}

.coordinates {
  margin: 4px 0 7px;
  color: #8aa9bc;
  font: 9px ui-monospace, monospace;
}

.actions {
  display: flex;
}

.param-button {
  width: 100%;
  height: 27px;
  background: #15465a;
}

.param-button span {
  margin-left: 5px;
}

svg {
  width: 14px;
  height: 14px;
  vertical-align: middle;
}

.param-button.active {
  border-color: #5ed8f4;
  background: #175168;
}

.params {
  display: grid;
  gap: 8px;
  margin-top: 8px;
  padding-top: 9px;
  border-top: 1px solid #294355;
}

.params-section {
  margin: 4px 0 0;
  padding-top: 8px;
  color: #6de5c4;
  font-weight: 600;
  border-top: 1px dashed #294355;
}

.params label {
  display: grid;
  grid-template-columns: 1fr minmax(120px, 160px);
  align-items: center;
  gap: 8px;
  color: #7f9fb1;
}

.params input,
.params select {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 9px;
  color: #d9f4f5;
  border: 1px solid #35677f;
  border-radius: 5px;
  background: #0d2638;
  font-size: 12px;
}

.params input:focus,
.params select:focus {
  outline: none;
  border-color: #5ed8f4;
  box-shadow: 0 0 0 2px rgba(94, 216, 244, 0.18);
}
</style>
