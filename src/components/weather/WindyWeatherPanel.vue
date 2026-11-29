<template>
  <aside v-if="visible" class="windy-weather-panel" aria-label="Windy 气象图层">
    <header>
      <span><i aria-hidden="true"></i>Windy 气象</span>
      <select v-model="overlay" aria-label="Windy 气象图层">
        <option v-for="item in WINDY_OVERLAYS" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
      <button type="button" title="关闭 Windy 气象图层" aria-label="关闭 Windy 气象图层" @click="$emit('close')">×</button>
    </header>
    <iframe
      :src="src"
      title="Windy 开放气象地图"
      loading="lazy"
      referrerpolicy="no-referrer-when-downgrade"
    ></iframe>
    <footer>风场 / 温度 / 云量 / 降水 / 气压 / 雷达 · 来源 Windy</footer>
  </aside>
</template>

<script setup>
import { computed, ref } from 'vue'
import { WINDY_OVERLAYS, buildWindyEmbedUrl } from '@/utils/windyEmbed.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  lat: { type: Number, default: 20 },
  lon: { type: Number, default: 120 },
  zoom: { type: Number, default: 4 },
  forecastTime: { type: String, default: '' },
})
defineEmits(['close'])
const overlay = ref('wind')
const src = computed(() => buildWindyEmbedUrl({
  lat: props.lat,
  lon: props.lon,
  zoom: props.zoom,
  overlay: overlay.value,
  width: 380,
  height: 300,
  forecastTime: props.forecastTime,
}))
</script>

<style scoped>
.windy-weather-panel {
  position: absolute;
  right: 18px;
  bottom: 64px;
  z-index: 24;
  width: 380px;
  max-width: calc(100% - 36px);
  overflow: hidden;
  border: 1px solid #2e718b;
  border-radius: 8px;
  background: #071a2a;
  box-shadow: 0 14px 38px #000b18a6;
}
.windy-weather-panel header {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 8px;
  border-bottom: 1px solid #21485c;
  color: #c9eefc;
  font: 600 11px 'Microsoft YaHei', sans-serif;
}
.windy-weather-panel header span { flex: 1; display: flex; align-items: center; gap: 6px; }
.windy-weather-panel header i { width: 7px; height: 7px; border-radius: 50%; background: #55e4ff; box-shadow: 0 0 8px #55e4ff; }
.windy-weather-panel header select {
  height: 22px;
  color: #c9eefc;
  border: 1px solid #2e718b;
  border-radius: 4px;
  background: #0b2a3d;
  font-size: 10px;
}
.windy-weather-panel header button {
  width: 22px;
  height: 22px;
  padding: 0;
  color: #dd8d9a;
  border: 0;
  background: transparent;
  font-size: 17px;
  cursor: pointer;
}
.windy-weather-panel iframe {
  display: block;
  width: 100%;
  height: 300px;
  border: 0;
  background: #0b2a3d;
}
.windy-weather-panel footer {
  padding: 5px 8px;
  color: #6f9fb3;
  font-size: 9px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 720px) {
  .windy-weather-panel { right: 8px; bottom: 48px; width: calc(100% - 16px); }
  .windy-weather-panel iframe { height: 220px; }
}
</style>
