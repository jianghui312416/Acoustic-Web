<template>
  <section class="measure-point-card" :style="position" aria-label="测量点参数">
    <header>
      <span>📍 测量点参数</span>
      <button type="button" aria-label="关闭测量点参数" title="关闭" @click="$emit('close')">×</button>
    </header>
    <div class="fields">
      <label v-if="showSpeed">
        <span>航速 (kn)</span>
        <input
          :value="speedKn"
          type="number"
          min="0.1"
          max="60"
          step="0.1"
          :disabled="disabled"
          @change="updateNumber('speedKn', $event, 0.1, 60)"
        />
      </label>
      <label>
        <span>测量深度 (m)</span>
        <input
          :value="depth"
          type="number"
          min="0"
          max="20000"
          step="1"
          :disabled="disabled"
          @change="updateNumber('depthM', $event, 0, 20000)"
        />
      </label>
      <label>
        <span>经度 (°)</span>
        <input
          :value="lon"
          type="number"
          min="-180"
          max="180"
          step="0.000001"
          :disabled="disabled"
          @change="updateNumber('lon', $event, -180, 180)"
        />
      </label>
      <label>
        <span>纬度 (°)</span>
        <input
          :value="lat"
          type="number"
          min="-90"
          max="90"
          step="0.000001"
          :disabled="disabled"
          @change="updateNumber('lat', $event, -90, 90)"
        />
      </label>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  receiver: { type: Object, required: true },
  position: { type: Object, default: () => ({}) },
  /** 仅在测量航线第一个点显示航速（作用于整条接收航线）。 */
  showSpeed: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'update'])

const lon = computed(() => Number(props.receiver?.lon))
const lat = computed(() => Number(props.receiver?.lat))
const depth = computed(() => Math.max(0, Number(props.receiver?.depthM) || 0))
const speedKn = computed(() => {
  const value = Number(props.receiver?.speedKn)
  return Number.isFinite(value) ? value : 20
})

function updateNumber(key, event, min, max) {
  if (props.disabled) return
  const number = Number(event.target.value)
  if (!Number.isFinite(number)) {
    event.target.value = String(
      key === 'depthM' ? depth.value
        : key === 'speedKn' ? speedKn.value
          : key === 'lon' ? lon.value : lat.value,
    )
    return
  }
  const clamped = Math.min(max, Math.max(min, number))
  event.target.value = String(clamped)
  emit('update', { [key]: clamped })
}
</script>

<style scoped>
.measure-point-card {
  position: absolute;
  z-index: 15;
  width: 224px;
  max-width: calc(100% - 16px);
  padding: 8px;
  color: #b6cfdd;
  border: 1px solid #3c819d;
  border-radius: 8px;
  background: #071827f4;
  box-shadow: 0 9px 24px #00132666;
  font: 10px/1.35 'Microsoft YaHei', sans-serif;
}

.measure-point-card * {
  box-sizing: border-box;
}

header {
  display: flex;
  align-items: center;
  gap: 6px;
}

header span {
  color: #9df0e2;
  font-weight: 600;
}

header button {
  margin-left: auto;
  padding: 0 4px;
  color: #9edbec;
  border: 0;
  background: none;
  font-size: 16px;
  cursor: pointer;
}

.fields {
  display: grid;
  gap: 7px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid #294355;
}

.fields label {
  display: grid;
  grid-template-columns: 1fr 110px;
  align-items: center;
  gap: 8px;
  color: #7f9fb1;
}

.fields input {
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  color: #d9f4f5;
  border: 1px solid #35677f;
  border-radius: 5px;
  background: #0d2638;
  font-size: 11px;
}

.fields input:focus {
  outline: none;
  border-color: #5ed8f4;
  box-shadow: 0 0 0 2px rgba(94, 216, 244, 0.18);
}
</style>
