<template>
  <i v-if="false" aria-hidden="true"></i>
</template>

<script setup>
import { onActivated, onBeforeUnmount, onDeactivated, watch } from 'vue'
import { WindLayer } from '@/modules/wind/engine/index.js'
import { WindSpeedLayer } from '@/modules/wind/WindSpeedLayer.js'
import {
  setWindViewport,
  windFieldOptions,
  windFieldState,
  windSpeedLayerOptions,
} from '@/modules/wind/windFieldStore.js'

const props = defineProps({
  viewer: { type: Object, default: null },
  active: { type: Boolean, default: false },
})

let layer = null
let speedLayer = null
let viewportTimer = 0

function destroyParticleLayer() {
  if (!layer) return
  try {
    layer.destroy()
  } catch (error) {
    console.warn('[风场] 释放粒子图层失败：', error?.message ?? error)
  }
  layer = null
}

function destroySpeedLayer() {
  if (!speedLayer) return
  try {
    speedLayer.destroy()
  } catch (error) {
    console.warn('[风场] 释放风速标量图层失败：', error?.message ?? error)
  }
  speedLayer = null
}

function destroyLayers() {
  destroyParticleLayer()
  destroySpeedLayer()
}

function rebuildParticleLayer() {
  destroyParticleLayer()
  if (!props.active || !props.viewer || !windFieldState.data || !windFieldState.enabled) return
  try {
    layer = new WindLayer(props.viewer, windFieldState.data, windFieldOptions.value)
  } catch (error) {
    layer = null
    windFieldState.error = `风场粒子图层创建失败：${error?.message ?? error}`
    console.error('[风场] 粒子图层创建失败：', error)
  }
}

function rebuildSpeedLayer() {
  destroySpeedLayer()
  if (!props.active || !props.viewer || !windFieldState.data || !windFieldState.speedLayerEnabled) return
  try {
    speedLayer = new WindSpeedLayer(props.viewer, windFieldState.data, windSpeedLayerOptions.value)
  } catch (error) {
    speedLayer = null
    windFieldState.error = `风速标量图层创建失败：${error?.message ?? error}`
    console.error('[风场] 风速标量图层创建失败：', error)
  }
}

function rebuildLayers() {
  rebuildParticleLayer()
  rebuildSpeedLayer()
}

/**
 * 用相机可见矩形选择请求范围：整球视野用 1.5°–2°，拉近后自动到 0.25°。
 * 顶部/底部（极区）始终保留在 bbox 内，避免只加载画面中间。
 */
function computeViewport() {
  const viewer = props.viewer
  const scene = viewer?.scene
  const rectangle = viewer?.camera?.computeViewRectangle?.(scene?.globe?.ellipsoid)
  if (!rectangle) {
    return { west: -180, south: -90, east: 180, north: 90, resolutionDeg: 2 }
  }
  const toDegrees = (value) => (Number(value) * 180) / Math.PI
  let west = toDegrees(rectangle.west)
  let east = toDegrees(rectangle.east)
  let south = toDegrees(rectangle.south)
  let north = toDegrees(rectangle.north)
  if (![west, east, south, north].every(Number.isFinite)) {
    return { west: -180, south: -90, east: 180, north: 90, resolutionDeg: 2 }
  }
  // 跨日期变更线时退回整球，避免区域纹理接缝。
  if (east <= west || east - west >= 350) {
    return { west: -180, south: -90, east: 180, north: 90, resolutionDeg: 2 }
  }
  west = Math.max(-180, west)
  east = Math.min(180, east)
  south = Math.max(-90, south)
  north = Math.min(90, north)
  const lonPad = Math.max(2, (east - west) * 0.08)
  const latPad = Math.max(2, (north - south) * 0.08)
  west = Math.max(-180, west - lonPad)
  east = Math.min(180, east + lonPad)
  south = Math.max(-90, south - latPad)
  north = Math.min(90, north + latPad)
  if (north > 84) north = 90
  if (south < -84) south = -90

  const rawResolution = Math.max(0.25, (east - west) / 260)
  const steps = [0.25, 0.5, 0.75, 1, 1.5, 2]
  const resolutionDeg = steps.find((step) => step >= rawResolution) || 2
  return { west, south, east, north, resolutionDeg }
}

function scheduleViewportUpdate(delay = 700) {
  clearTimeout(viewportTimer)
  viewportTimer = setTimeout(() => {
    if (!props.active || !props.viewer) return
    if (!windFieldState.enabled && !windFieldState.panelOpen) return
    setWindViewport(computeViewport())
  }, delay)
}

watch(
  () => [props.viewer, props.active],
  () => {
    rebuildLayers()
    scheduleViewportUpdate(200)
  },
  { immediate: true }
)

watch(
  () => windFieldState.enabled,
  () => {
    rebuildParticleLayer()
    scheduleViewportUpdate(200)
  }
)

watch(
  () => windFieldState.speedLayerEnabled,
  rebuildSpeedLayer
)

watch(
  () => windFieldState.panelOpen,
  () => scheduleViewportUpdate(200)
)

watch(
  () => windFieldState.data,
  rebuildLayers
)

watch(
  windFieldOptions,
  (options) => {
    if (!layer) return
    try {
      layer.updateOptions(options)
    } catch (error) {
      console.warn('[风场] 更新粒子参数失败：', error?.message ?? error)
    }
  },
  { deep: true }
)

watch(
  windSpeedLayerOptions,
  (options) => {
    if (!speedLayer) return
    try {
      speedLayer.updateOptions(options)
    } catch (error) {
      console.warn('[风场] 更新风速标量图层参数失败：', error?.message ?? error)
    }
  },
  { deep: true }
)

let camera = null
const onCameraChanged = () => scheduleViewportUpdate()

watch(
  () => props.viewer,
  (viewer) => {
    if (camera) camera.changed.removeEventListener(onCameraChanged)
    camera = viewer?.camera || null
    if (camera) camera.changed.addEventListener(onCameraChanged)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearTimeout(viewportTimer)
  if (camera) camera.changed.removeEventListener(onCameraChanged)
  camera = null
  destroyLayers()
})

// AcousticFieldView 在 KeepAlive 中；切走时停止粒子的连续渲染并释放图层。
onDeactivated(destroyLayers)
onActivated(() => {
  rebuildLayers()
  scheduleViewportUpdate(200)
})
</script>
