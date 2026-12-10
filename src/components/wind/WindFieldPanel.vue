<template>
  <aside
    v-if="windFieldState.panelOpen"
    ref="windPanelRef"
    class="wind-field-panel"
    :class="{ dragging: windPanelDragging }"
    :style="windPanelDragStyle"
    :aria-label="`本机 ${flowKind.title} 控制`"
  >
    <header title="拖动移动参数窗口，双击复位" @pointerdown="startWindPanelDrag" @dblclick="resetWindPanelPosition">
      <span><i aria-hidden="true"></i>{{ flowKind.title }}</span>
      <button type="button" title="关闭流场面板" aria-label="关闭流场面板" @click="closeWindFieldPanel">×</button>
    </header>

    <div class="wf-status" :class="{ error: Boolean(windFieldState.error), loading: windFieldState.loading }">
      <span class="wf-dot" aria-hidden="true"></span>
      <span class="wf-status-text" :title="windFieldStatus">{{ windFieldStatus }}</span>
      <button type="button" class="wf-refresh" :title="`重新读取${flowKind.sourceLabel}`" :aria-label="`重新读取${flowKind.sourceLabel}`" :disabled="windFieldState.loading" @click="refresh">↻</button>
    </div>

    <div class="wf-row">
      <label for="wf-kind">流场类型</label>
      <select id="wf-kind" :value="windFieldState.fieldKind" :disabled="windFieldState.loading" @change="onKindChange">
        <option v-for="item in kindOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </div>

    <label class="wf-switch">
      <span>显示{{ flowKind.noun }}粒子</span>
      <input type="checkbox" :checked="windFieldState.enabled" @change="toggleEnabled" />
      <i aria-hidden="true"></i>
    </label>

    <div class="wf-row">
      <label for="wf-time">{{ flowKind.timeLabel }}</label>
      <select id="wf-time" :value="windFieldState.time" :disabled="windFieldState.loading || !timeOptions.length" @change="onTimeChange">
        <option v-for="time in timeOptions" :key="time" :value="time">
          {{ formatUtcTime(time) }}
        </option>
      </select>
    </div>

    <div class="wf-row">
      <label>网格精度</label>
      <span class="wf-static">{{ windFieldState.resolutionDeg }}° · 跟随视野</span>
    </div>

    <div class="wf-row wf-slider">
      <label for="wf-particles">粒子数量</label>
      <input id="wf-particles" v-model.number="windFieldState.particlesTextureSize" type="range" min="48" max="200" step="8" />
      <b>{{ particleLabel }}</b>
    </div>

    <div class="wf-row wf-slider">
      <label for="wf-speed">动画速度</label>
      <input id="wf-speed" v-model.number="windFieldState.speedFactor" type="range" min="0.3" :max="speedFactorMax" :step="speedFactorStep" />
      <b>{{ windFieldState.speedFactor.toFixed(1) }}×</b>
    </div>

    <div class="wf-row">
      <label for="wf-trail">拖尾</label>
      <select id="wf-trail" v-model="windFieldState.trailId">
        <option v-for="item in trailOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </div>

    <div class="wf-row">
      <label for="wf-palette">色标</label>
      <select id="wf-palette" v-model="windFieldState.paletteId">
        <option v-for="item in paletteOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </div>

    <div class="wf-row wf-slider">
      <label for="wf-p-opacity">粒子透明度</label>
      <input id="wf-p-opacity" v-model.number="windFieldState.particleOpacity" type="range" min="0.2" max="1" step="0.05" />
      <b>{{ Math.round(windFieldState.particleOpacity * 100) }}%</b>
    </div>

    <div class="wf-row">
      <label for="wf-p-mode">粒子模式</label>
      <select id="wf-p-mode" v-model="windFieldState.particleColorMode">
        <option v-for="item in particleModes" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </div>

    <div v-if="windFieldState.particleColorMode === 'mono'" class="wf-row">
      <label for="wf-p-color">单色颜色</label>
      <input id="wf-p-color" v-model="windFieldState.particleMonoColor" type="color" />
    </div>

    <label class="wf-switch">
      <span>风速标量图层</span>
      <input type="checkbox" :checked="windFieldState.speedLayerEnabled" @change="toggleSpeedLayer" />
      <i aria-hidden="true"></i>
    </label>

    <div v-if="windFieldState.speedLayerEnabled" class="wf-row wf-slider">
      <label for="wf-s-opacity">标量透明度</label>
      <input id="wf-s-opacity" v-model.number="windFieldState.speedLayerOpacity" type="range" min="0.1" max="0.6" step="0.02" />
      <b>{{ Math.round(windFieldState.speedLayerOpacity * 100) }}%</b>
    </div>

    <div class="wf-legend" :aria-label="`${flowKind.legendLabel}色标 0 至 ${windDisplayMax} ${flowKind.unit}`">
      <div class="wf-legend-head"><span>{{ flowKind.legendLabel }}</span><b>{{ windDisplayMax }} {{ flowKind.unit }}</b></div>
      <div class="wf-legend-bar" :style="{ background: legendGradient }"></div>
      <div class="wf-legend-ticks">
        <span v-for="tick in legendTicks" :key="tick">{{ tick }}</span>
      </div>
    </div>

    <div v-if="windFieldState.data" class="wf-meta">
      <span>{{ windFieldState.data.file || flowKind.sourceLabel }}</span>
      <span>{{ windFieldState.data.width }}×{{ windFieldState.data.height }}</span>
      <span>{{ windFieldState.data.speedRange?.[0] ?? 0 }}–{{ windFieldState.data.speedRange?.[1] ?? 0 }} {{ flowKind.unit }}</span>
    </div>
    <p v-else-if="windFieldState.error" class="wf-error">{{ windFieldState.error }}</p>

    <footer>{{ flowKind.footer }}</footer>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import { useDraggablePanel } from '@/composables/useDraggablePanel.js'
import {
  FLOW_FIELD_KINDS,
  WIND_COLOR_SCALES,
  WIND_PARTICLE_MODES,
  WIND_TRAIL_PRESETS,
  activeFlowKind,
  activeWindPalette,
  closeWindFieldPanel,
  formatUtcTime,
  loadWindField,
  setWindFieldEnabled,
  setWindFieldKind,
  setWindTime,
  windDisplayMax,
  windFieldState,
  windFieldStatus,
} from '@/modules/wind/windFieldStore.js'

// 参数窗口可拖动；右下角用原生 resize 手柄调整大小。
const {
  panelRef: windPanelRef,
  dragging: windPanelDragging,
  dragStyle: windPanelDragStyle,
  startDragging: startWindPanelDrag,
  resetPanelPosition: resetWindPanelPosition,
} = useDraggablePanel()

const paletteOptions = Object.values(WIND_COLOR_SCALES)
const trailOptions = Object.values(WIND_TRAIL_PRESETS)
const particleModes = Object.values(WIND_PARTICLE_MODES)
const kindOptions = Object.values(FLOW_FIELD_KINDS)
const flowKind = activeFlowKind

const speedFactorMax = computed(() => (flowKind.value.id === 'current' ? 12 : 2))
const speedFactorStep = computed(() => (flowKind.value.id === 'current' ? 0.5 : 0.1))

const timeOptions = computed(() => {
  const times = windFieldState.availableTimes?.length
    ? windFieldState.availableTimes
    : windFieldState.data?.validTime
      ? [windFieldState.data.validTime]
      : []
  return [...times].sort()
})

const particleLabel = computed(() => `${windFieldState.particlesTextureSize}²`)
const legendGradient = computed(() => `linear-gradient(90deg, ${activeWindPalette.value.colors.join(', ')})`)
const legendTicks = computed(() => {
  const max = windDisplayMax.value
  const decimals = max <= 5 ? 1 : 0
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => Number((max * ratio).toFixed(decimals)))
})

async function onKindChange(event) {
  await setWindFieldKind(String(event?.target?.value || 'wind'))
}

async function toggleEnabled(event) {
  await setWindFieldEnabled(Boolean(event?.target?.checked))
}

function toggleSpeedLayer(event) {
  windFieldState.speedLayerEnabled = Boolean(event?.target?.checked)
}

async function onTimeChange(event) {
  await setWindTime(String(event?.target?.value || ''))
}

function refresh() {
  loadWindField()
}
</script>

<style scoped>
.wind-field-panel {
  position: absolute;
  right: 68px;
  top: 82px;
  z-index: 24;
  width: 286px;
  min-width: 260px;
  min-height: 220px;
  max-width: calc(100% - 84px);
  max-height: calc(100% - 192px);
  overflow-y: auto;
  resize: both;
  scrollbar-width: thin;
  scrollbar-color: #2e718b transparent;
  padding: 0 10px 9px;
  color: #c9eefc;
  border: 1px solid #2e718b;
  border-radius: 8px;
  background: #071a2aF2;
  box-shadow: 0 14px 38px #000b18a6;
  font: 11px 'Microsoft YaHei', sans-serif;
  backdrop-filter: blur(6px);
}
.wind-field-panel.dragging { user-select: none; }
.wind-field-panel header {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  margin: 0 -10px;
  padding: 0 10px;
  border-bottom: 1px solid #21485c;
  font-weight: 600;
  cursor: move;
}
.wind-field-panel.dragging header { cursor: grabbing; }
.wind-field-panel header span { flex: 1; display: flex; align-items: center; gap: 6px; }
.wind-field-panel header i { width: 7px; height: 7px; border-radius: 50%; background: #55e4ff; box-shadow: 0 0 8px #55e4ff; }
.wind-field-panel header button {
  width: 22px;
  height: 22px;
  padding: 0;
  color: #dd8d9a;
  border: 0;
  background: transparent;
  font-size: 17px;
  cursor: pointer;
}
.wf-status { display: flex; align-items: center; gap: 6px; margin: 8px 0 6px; color: #7faec2; font-size: 10px; }
.wf-status-text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-status.error { color: #ff9aa6; }
.wf-dot { width: 6px; height: 6px; border-radius: 50%; background: #557789; }
.wf-status:not(.error):not(.loading) .wf-dot { background: #55e4ff; box-shadow: 0 0 6px #55e4ff; }
.wf-status.loading .wf-dot { background: #f5c96b; animation: wf-pulse 1s infinite; }
.wf-refresh { width: 22px; height: 20px; padding: 0; color: #8fd8ef; border: 1px solid #2d6d86; border-radius: 4px; background: #0b2a3d; cursor: pointer; }
.wf-refresh:disabled { opacity: 0.4; cursor: default; }
.wf-switch { display: flex; align-items: center; gap: 8px; margin: 4px 0 7px; cursor: pointer; }
.wf-switch span { flex: 1; }
.wf-switch input { position: absolute; opacity: 0; pointer-events: none; }
.wf-switch i { position: relative; width: 30px; height: 16px; border: 1px solid #2d6d86; border-radius: 9px; background: #0b2a3d; transition: background 0.18s; }
.wf-switch i::after { content: ''; position: absolute; left: 2px; top: 1px; width: 12px; height: 12px; border-radius: 50%; background: #6c93a6; transition: transform 0.18s, background 0.18s; }
.wf-switch input:checked + i { background: #0f5268; border-color: #55e4ff; }
.wf-switch input:checked + i::after { transform: translateX(14px); background: #55e4ff; box-shadow: 0 0 6px #55e4ff; }
.wf-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
.wf-row > label { width: 56px; flex: none; color: #8fb8cc; }
.wf-row select {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 5px;
  color: #c9eefc;
  border: 1px solid #2e718b;
  border-radius: 4px;
  background: #0b2a3d;
  font-size: 10px;
}
.wf-static { flex: 1; color: #8fd8ef; font: 10px ui-monospace, monospace; }
.wf-slider input[type='range'] { flex: 1; min-width: 0; accent-color: #55e4ff; }
.wf-slider b { width: 34px; flex: none; color: #8fd8ef; font: 10px ui-monospace, monospace; text-align: right; }
.wf-row input[type='color'] { width: 34px; height: 22px; flex: none; padding: 0; border: 1px solid #2e718b; border-radius: 4px; background: #0b2a3d; cursor: pointer; }
.wf-legend { margin: 9px 0 5px; padding: 7px 8px 6px; border: 1px solid #21485c; border-radius: 5px; background: #04131e; }
.wf-legend-head { display: flex; justify-content: space-between; margin-bottom: 4px; color: #9bc8db; font-size: 10px; }
.wf-legend-head b { color: #d9f6ff; font: 10px ui-monospace, monospace; }
.wf-legend-bar { height: 7px; border-radius: 3px; }
.wf-legend-ticks { display: flex; justify-content: space-between; margin-top: 3px; color: #7faec2; font: 9px ui-monospace, monospace; }
.wf-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 5px; color: #6f9fb3; font-size: 9px; }
.wf-error { margin: 6px 0 0; color: #ff9aa6; font-size: 10px; line-height: 1.5; }
.wind-field-panel footer { margin-top: 6px; padding-top: 5px; border-top: 1px solid #16384a; color: #5d8ba0; font-size: 9px; }
@keyframes wf-pulse { 50% { opacity: 0.35; } }
@media (max-width: 720px) {
  .wind-field-panel { right: 206px; top: 70px; width: min(390px, calc(100% - 222px)); max-height: calc(100% - 86px); }
}
@media (max-width: 600px) {
  .wind-field-panel { right: 8px; width: calc(100% - 16px); }
}
</style>
