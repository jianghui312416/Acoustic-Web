<template>
  <aside class="terrain-dock" :class="{ collapsed }" aria-label="地形缩略图">
    <button class="thumb-collapse" type="button" :title="collapsed ? '展开地图缩略图' : '隐藏地图缩略图'" :aria-label="collapsed ? '展开地图缩略图' : '隐藏地图缩略图'" :aria-expanded="!collapsed" @click="collapsed = !collapsed">{{ collapsed ? '›' : '‹' }}</button>
    <div
      v-show="!collapsed"
      ref="mapEl"
      class="thumb-map"
      @pointerdown="onMapPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel.prevent="onWheel"
    >
      <iframe
        v-if="active && windyEnabled && windySrc"
        class="thumb-windy"
        :class="{ ready: windyReady }"
        :src="windySrc"
        title="Windy 气象图层"
        referrerpolicy="no-referrer"
        tabindex="-1"
        @load="windyReady = true"
      ></iframe>
      <canvas ref="mapCanvas" class="thumb-canvas" :class="{ 'is-windy': windyActive }" aria-hidden="true"></canvas>
      <div class="thumb-shade" :class="{ 'is-windy': windyActive }" aria-hidden="true"></div>
      <div class="thumb-weather-controls" @pointerdown.stop @click.stop>
        <button
          type="button"
          class="thumb-windy-toggle"
          :class="{ active: windyEnabled }"
          :title="windyEnabled ? '关闭 Windy 气象图层' : '打开 Windy 气象图层'"
          @click="toggleWindy"
        >W</button>
        <select v-if="windyEnabled" v-model="windyOverlay" aria-label="Windy 气象图层" @change="scheduleWindyMap(0)">
          <option v-for="item in WINDY_OVERLAYS" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
      </div>
      <span
        v-for="(tick, i) in graticuleTicks.lonTicks"
        :key="`lon-${i}`"
        class="thumb-grid-label thumb-grid-lon"
        :style="tick.style"
      >{{ tick.label }}</span>
      <span
        v-for="(tick, i) in graticuleTicks.latTicks"
        :key="`lat-${i}`"
        class="thumb-grid-label thumb-grid-lat"
        :style="tick.style"
      >{{ tick.label }}</span>

      <div class="thumb-rect" :style="rectStyle" @pointerdown.stop.prevent="onRectPointerDown">
        <span class="thumb-coord thumb-coord-n">{{ coordLabels.north }}</span>
        <span class="thumb-coord thumb-coord-s">{{ coordLabels.south }}</span>
        <span class="thumb-coord thumb-coord-w">{{ coordLabels.west }}</span>
        <span class="thumb-coord thumb-coord-e">{{ coordLabels.east }}</span>
        <span class="thumb-size thumb-size-w">{{ widthKmLabel }}</span>
        <span class="thumb-size thumb-size-h">{{ heightKmLabel }}</span>
        <span class="thumb-resize" @pointerdown.stop.prevent="onResizePointerDown"></span>
      </div>

      <button
        v-if="armed"
        type="button"
        class="thumb-load"
        :style="loadButtonStyle"
        :disabled="loading"
        @pointerdown.stop
        @click.stop="onLoad"
      >
        <span v-if="loading" class="thumb-spinner" aria-hidden="true"></span>
        <span>{{ loading ? '加载中…' : '加载' }}</span>
      </button>

      <span v-if="!thumbnailReady" class="thumb-loading">缩略图加载中…</span>
    </div>
    <WindyLayerLegend :visible="active && windyEnabled" :overlay="windyOverlay" />
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  boundsToViewRect,
  createThumbView,
  formatDistanceKm,
  formatTerrainBoundsEdges,
  mercatorY,
  moveTerrainBounds,
  normalizeLongitude,
  offsetTileColumn,
  panThumbView,
  resizeTerrainBounds,
  lonLatToWorldPoint,
  terrainBoundsKm,
  viewPointToLonLat,
  zoomThumbView,
} from '@/utils/terrainPreview.js'
import { inverseMercatorY } from '@/utils/terrainPreview.js'
import { aisMonitorState } from '@/modules/ais/aisMonitorStore.js'
import { baseMapUrlTemplate, baseMapMaxLevel, buildTileUrl } from '@/config/baseMap.js'
import { WINDY_OVERLAYS, buildWindyEmbedUrl, windyZoomForSpan } from '@/utils/windyEmbed.js'
import { currentWeatherNoiseFrame, weatherNoiseState } from '@/modules/weather/weatherNoiseStore.js'
import WindyLayerLegend from '@/components/weather/WindyLayerLegend.vue'

const props = defineProps({
  bounds: { type: Object, required: true },
  loading: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
})
const collapsed = defineModel('collapsed', { type: Boolean, default: false })

const emit = defineEmits(['update:bounds', 'load'])

const mapEl = ref(null)
const mapCanvas = ref(null)
const worldCanvas = shallowRef(null)
const shiftedWorldCanvas = shallowRef(null)
/** 当前缩略视图使用的瓦片缓存；缩略图直接由 XYZ 瓦片拼成，不再用海底地形着色。 */
const tileCache = new Map()
const tileRequests = new Map()
const TILE_CACHE_LIMIT = 320
const thumbnailReady = ref(false)
const armed = ref(false)
const thumbView = ref(createThumbView())
/** Windy 开放气象底图开关与“天气与环境噪声”中的缩略图天气层共用。 */
const windyEnabled = computed({
  get: () => weatherNoiseState?.thumbnailWeatherLayer !== false,
  set: value => {
    if (weatherNoiseState) weatherNoiseState.thumbnailWeatherLayer = Boolean(value)
  },
})
const windyReady = ref(false)
const windyOverlay = ref('wind')
const windySrc = ref('')
let windyTimer = 0
// 与 .thumb-windy 的样式保持一致：向上偏移 30px 隐藏 Windy 顶部标识，
// 底部多留 92px 隐藏时间轴/推广条。iframe 的 map 区域 = 容器高度。
const WINDY_CHROME_TOP = 30
const WINDY_CHROME_BOTTOM = 92
const WINDY_CHROME_HEIGHT = WINDY_CHROME_TOP + WINDY_CHROME_BOTTOM
const windyActive = computed(() => props.active && windyEnabled.value && windyReady.value)
/** 与“天气与环境噪声”的预报时间滑杆共用同一帧时间。 */
const windyForecastTime = computed(() => String(currentWeatherNoiseFrame?.value?.time || ''))
let dragState = null
let disposed = false
const thumbLonOffset = computed(() => {
  const west = Number(props.bounds?.west)
  const east = Number(props.bounds?.east)
  if (!Number.isFinite(west) || !Number.isFinite(east)) return 0
  return east > 180 && east - west < 180 - 1e-9 ? 180 : 0
})
const viewBounds = computed(() => {
  const bounds = props.bounds || {}
  if (!thumbLonOffset.value) return { ...bounds }
  return {
    west: Number(bounds.west) - 180,
    east: Number(bounds.east) - 180,
    south: Number(bounds.south),
    north: Number(bounds.north),
  }
})

function windyEmbedUrl() {
  const view = thumbView.value
  const centerLon = normalizeLongitude(((view.x0 + view.x1) / 2) * 360 - 180 + thumbLonOffset.value)
  const centerLat = inverseMercatorY((view.y0 + view.y1) / 2)
  const spanDeg = Math.max(1e-6, (view.x1 - view.x0) * 360)
  // 按 iframe 实际像素宽度换算 zoom：缩略图宽度会随窗口变化，
  // 不能再用固定的 650×450，否则 Windy 的显示范围与画布不一致。
  const rect = mapEl.value?.getBoundingClientRect?.()
  const width = Math.max(240, Math.round(rect?.width || 650))
  const mapHeight = Math.max(180, Math.round(rect?.height || width / 2))
  const zoom = Math.max(2, Math.min(11, windyZoomForSpan(spanDeg, width)))
  return buildWindyEmbedUrl({
    lat: centerLat,
    lon: centerLon,
    zoom,
    overlay: windyOverlay.value,
    width,
    // 请求的 iframe 高度 = 可见 map 高度 + 被裁掉的顶/底 UI，
    // 这样 Windy 内部地图区域与画布的宽高比一致。
    height: mapHeight + WINDY_CHROME_HEIGHT,
    forecastTime: windyForecastTime.value,
  })
}

/** 缩略图每次平移/缩放后只更新一次 Windy 地址，避免拖动时反复加载 iframe。 */
function scheduleWindyMap(delay = 520) {
  clearTimeout(windyTimer)
  // 全球视图下不加载 Windy iframe，避免第二个 WebGL 地图与 Cesium 争用上下文。
  if (!props.active || !windyEnabled.value) return
  windyTimer = setTimeout(() => {
    if (disposed) return
    const next = windyEmbedUrl()
    if (next !== windySrc.value) {
      windyReady.value = false
      windySrc.value = next
    }
  }, Math.max(0, Number(delay) || 0))
}

function toggleWindy() {
  windyEnabled.value = !windyEnabled.value
}

// Start with the selected region in view, leaving room to move the red bounds.
watch(viewBounds, (bounds) => {
  if (dragState) return
  const cx = ((bounds.west + bounds.east) / 2 + 180) / 360
  const cy = mercatorY((bounds.north + bounds.south) / 2)
  const w = Math.min(1, Math.max(.002, (bounds.east - bounds.west) / 360 * 5))
  const h = Math.min(1, Math.max(.001, Math.abs(mercatorY(bounds.north) - mercatorY(bounds.south)) * 3))
  const x0 = Math.max(0, Math.min(1 - w, cx - w / 2))
  const y0 = Math.max(0, Math.min(1 - h, cy - h / 2))
  thumbView.value = { x0, x1: x0 + w, y0, y1: y0 + h }
  renderMap()
}, { immediate: true })

// 预报时间滑杆切换后立即刷新 Windy 的 calendar/hour，保持与天气/噪声帧一致。
watch(windyForecastTime, () => scheduleWindyMap(120))
watch(() => props.active, (active) => {
  if (active) scheduleWindyMap(120)
  else {
    // 离开地形模式时卸载 Windy iframe，释放它的 WebGL 上下文给数字地球。
    windyReady.value = false
  }
})
watch(windyEnabled, (enabled) => {
  clearTimeout(windyTimer)
  if (enabled) {
    scheduleWindyMap(0)
  } else {
    windySrc.value = ''
    windyReady.value = false
  }
  renderMap()
})

const rectStyle = computed(() => {
  const rect = boundsToViewRect(viewBounds.value, thumbView.value)
  return {
    left: `${rect.left * 100}%`,
    top: `${rect.top * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  }
})

const boundsKm = computed(() => terrainBoundsKm(props.bounds))
const widthKmLabel = computed(() => formatDistanceKm(boundsKm.value.widthKm))
const heightKmLabel = computed(() => formatDistanceKm(boundsKm.value.heightKm))
const coordLabels = computed(() => formatTerrainBoundsEdges(props.bounds))

const loadButtonStyle = computed(() => {
  const rect = boundsToViewRect(viewBounds.value, thumbView.value)
  const left = Math.min(0.9, Math.max(0.1, rect.left + rect.width / 2))
  const top = Math.min(0.82, Math.max(0.02, rect.top + rect.height + 0.015))
  return {
    left: `${left * 100}%`,
    top: `${top * 100}%`,
  }
})

function tickLabel(value, decimals, isLon) {
  const absolute = Math.abs(value)
  const threshold = 0.5 / Math.pow(10, decimals)
  if (absolute < threshold) return '0°'
  if (isLon && Math.abs(absolute - 180) < threshold) return '180°'
  return `${absolute.toFixed(decimals)}°${isLon ? (value >= 0 ? 'E' : 'W') : (value >= 0 ? 'N' : 'S')}`
}

const graticuleTicks = computed(() => {
  const view = thumbView.value
  const west = view.x0 * 360 - 180
  const east = view.x1 * 360 - 180
  const north = inverseMercatorY(view.y0)
  const south = inverseMercatorY(view.y1)
  const lonSpan = east - west
  const latSpan = north - south
  const lonDecimals = lonSpan >= 10 ? 0 : lonSpan >= 1 ? 1 : 2
  const latDecimals = latSpan >= 10 ? 0 : latSpan >= 1 ? 1 : 2

  const lonTicks = []
  const lonOffset = thumbLonOffset.value
  for (let i = 0; i < 5; i += 1) {
    const f = i / 4
    const lon = normalizeLongitude(west + lonSpan * f + lonOffset)
    const transform = i === 0 ? 'translateX(4px)' : i === 4 ? 'translateX(calc(-100% - 4px))' : 'translateX(-50%)'
    lonTicks.push({ style: { left: `${f * 100}%`, transform }, label: tickLabel(lon, lonDecimals, true) })
  }

  const latTicks = []
  for (let i = 0; i < 4; i += 1) {
    const f = i / 3
    const lat = inverseMercatorY(view.y0 + (view.y1 - view.y0) * f)
    // 左下角的经度标签占据底边，南端纬度标签上移避开，避免两者重合。
    const transform = i === 0 ? 'translateY(4px)' : i === 3 ? 'translateY(calc(-100% - 16px))' : 'translateY(-50%)'
    latTicks.push({ style: { top: `${f * 100}%`, transform }, label: tickLabel(lat, latDecimals, false) })
  }

  return { lonTicks, latTicks }
})

function clamp01(value) {
  return Math.min(1, Math.max(0, value))
}

function pointerPoint(event) {
  const rect = mapEl.value?.getBoundingClientRect()
  if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 }
  return {
    x: clamp01((event.clientX - rect.left) / rect.width),
    y: clamp01((event.clientY - rect.top) / rect.height),
  }
}

function capturePointer(event) {
  try {
    mapEl.value?.setPointerCapture?.(event.pointerId)
  } catch {}
}

function onMapPointerDown(event) {
  if (event.button !== 0) return
  capturePointer(event)
  dragState = {
    type: 'pan',
    pointerId: event.pointerId,
    start: pointerPoint(event),
    startView: { ...thumbView.value },
  }
}

function onRectPointerDown(event) {
  if (event.button !== 0) return
  armed.value = true
  capturePointer(event)
  dragState = {
    type: 'move',
    pointerId: event.pointerId,
    start: pointerPoint(event),
    startBounds: { ...props.bounds },
  }
}

function onResizePointerDown(event) {
  if (event.button !== 0) return
  armed.value = true
  capturePointer(event)
  dragState = {
    type: 'resize',
    handle: 'se',
    pointerId: event.pointerId,
    start: pointerPoint(event),
    startBounds: { ...props.bounds },
  }
}

function onPointerMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  const current = pointerPoint(event)

  if (dragState.type === 'pan') {
    thumbView.value = panThumbView(
      dragState.startView,
      current.x - dragState.start.x,
      current.y - dragState.start.y
    )
    renderMap()
    return
  }

  const startLonLat = viewPointToLonLat(dragState.start.x, dragState.start.y, thumbView.value)
  const currentLonLat = viewPointToLonLat(current.x, current.y, thumbView.value)
  const deltaLon = currentLonLat.lon - startLonLat.lon
  const deltaLat = currentLonLat.lat - startLonLat.lat
  const next =
    dragState.type === 'move'
      ? moveTerrainBounds(dragState.startBounds, deltaLon, deltaLat)
      : resizeTerrainBounds(dragState.startBounds, dragState.handle, deltaLon, deltaLat)

  emit('update:bounds', next)
}

function onPointerUp(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  dragState = null
  try {
    mapEl.value?.releasePointerCapture?.(event.pointerId)
  } catch {}
}

function onWheel(event) {
  if (!thumbnailReady.value) return
  const point = pointerPoint(event)
  const factor = Math.exp(Math.min(300, Math.max(-300, Number(event.deltaY) || 0)) * 0.0015)
  thumbView.value = zoomThumbView(thumbView.value, point.x, point.y, factor)
  renderMap()
}

function onLoad() {
  armed.value = true
  emit('load', { ...props.bounds })
}

onMounted(() => {
  buildWorldThumbnail()
})

function makeShiftedWorld(source) {
  const shifted = document.createElement('canvas')
  shifted.width = source.width
  shifted.height = source.height
  const ctx = shifted.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, source.width / 2, 0)
  ctx.drawImage(source, -source.width / 2, 0)
  return shifted
}

async function buildWorldThumbnail() {
  const zoom = 2
  const tileCount = 1 << zoom
  const tileSize = 256
  const worldSize = tileCount * tileSize
  const offscreen = document.createElement('canvas')
  offscreen.width = worldSize
  offscreen.height = worldSize
  const offCtx = offscreen.getContext('2d')
  if (!offCtx) return

  drawFallbackMap(offCtx, worldSize, worldSize)
  worldCanvas.value = offscreen
  shiftedWorldCanvas.value = makeShiftedWorld(offscreen)
  renderMap()

  const tiles = []
  for (let x = 0; x < tileCount; x += 1) {
    for (let y = 0; y < tileCount; y += 1) {
      tiles.push({ x, y })
    }
  }

  const loaded = await Promise.all(
    tiles.map(({ x, y }) =>
      loadImage(buildTileUrl(baseMapUrlTemplate(), zoom, x, y))
        .then((image) => ({ image, x, y }))
        .catch(() => null)
    )
  )
  if (disposed) return

  let loadedCount = 0
  for (const entry of loaded) {
    if (!entry?.image) continue
    offCtx.drawImage(entry.image, entry.x * tileSize, entry.y * tileSize, tileSize, tileSize)
    loadedCount += 1
  }

  if (!loadedCount) drawFallbackMap(offCtx, worldSize, worldSize)
  worldCanvas.value = offscreen
  shiftedWorldCanvas.value = makeShiftedWorld(offscreen)
  renderMap()
  thumbnailReady.value = true
}

function thumbnailTileZoom(view) {
  const span = Math.max(1e-9, Number(view.x1) - Number(view.x0))
  // 让可视范围大约覆盖 4 块瓦片；放大时自动请求更高层级瓦片。
  const ideal = Math.round(Math.log2(4 / span))
  return Math.max(2, Math.min(Math.min(16, baseMapMaxLevel()), ideal))
}

function loadThumbnailTile(key, zoom, x, y) {
  if (tileCache.has(key) || tileRequests.has(key)) return
  const template = baseMapUrlTemplate()
  const request = loadImage(buildTileUrl(template, zoom, x, y))
    .then((image) => {
      if (disposed) return
      tileCache.set(key, image)
      if (tileCache.size > TILE_CACHE_LIMIT) {
        tileCache.delete(tileCache.keys().next().value)
      }
      renderMap()
    })
    .catch(() => {})
    .finally(() => {
      if (tileRequests.get(key) === request) tileRequests.delete(key)
    })
  tileRequests.set(key, request)
}

/** 按当前视图直接拼接 XYZ 瓦片；缺少的瓦片先由低层级世界底图兜底。 */
function drawTileLayer(ctx, width, height, view) {
  const zoom = thumbnailTileZoom(view)
  const tileCount = 1 << zoom
  const spanX = Math.max(1e-9, view.x1 - view.x0)
  const spanY = Math.max(1e-9, view.y1 - view.y0)
  const firstX = Math.floor(view.x0 * tileCount) - 1
  const lastX = Math.ceil(view.x1 * tileCount) + 1
  const firstY = Math.max(0, Math.floor(view.y0 * tileCount) - 1)
  const lastY = Math.min(tileCount - 1, Math.ceil(view.y1 * tileCount) + 1)
  const tileWidth = (1 / tileCount) / spanX * width
  const tileHeight = (1 / tileCount) / spanY * height
  for (let y = firstY; y <= lastY; y += 1) {
    for (let x = firstX; x <= lastX; x += 1) {
      // 跨日界线时视图整体平移了 180°，瓦片列号要补半张世界图，否则
      // 180° 附近的选择框会显示 0° 附近（如北非）的陆地图。
      const wrappedX = offsetTileColumn(x, tileCount, thumbLonOffset.value)
      const key = `${zoom}/${wrappedX}/${y}`
      const image = tileCache.get(key)
      if (!image) {
        loadThumbnailTile(key, zoom, wrappedX, y)
        continue
      }
      const left = (x / tileCount - view.x0) / spanX * width
      const top = (y / tileCount - view.y0) / spanY * height
      ctx.drawImage(image, left, top, tileWidth + 0.5, tileHeight + 0.5)
    }
  }
}

function renderMap() {
  const canvas = mapCanvas.value
  const world = thumbLonOffset.value
    ? (shiftedWorldCanvas.value || worldCanvas.value)
    : worldCanvas.value
  if (!canvas || !world) return

  const width = 1024
  const height = 512
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const view = thumbView.value
  const worldWidth = world.width
  const worldHeight = world.height
  const sourceX = view.x0 * worldWidth
  const sourceY = view.y0 * worldHeight
  const sourceWidth = (view.x1 - view.x0) * worldWidth
  const sourceHeight = (view.y1 - view.y0) * worldHeight

  ctx.clearRect(0, 0, width, height)
  // 本地底图始终先画；Windy iframe 加载完成后覆盖在上层。
  // 这样网络慢或 Windy 被拦截时缩略图仍有可用底图，不会一片空白。
  ctx.drawImage(world, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height)
  // 用当前视图对应层级的瓦片替换放大的世界底图，避免缩略图模糊。
  drawTileLayer(ctx, width, height, view)
  ctx.fillStyle = 'rgba(7, 38, 72, 0.28)'
  ctx.fillRect(0, 0, width, height)
  drawGraticule(ctx, width, height, view)
  drawAisPresence(ctx, width, height, view)
  scheduleWindyMap()
}

function drawAisPresence(ctx, width, height, view) {
  if (!aisMonitorState.displayEnabled) return
  const viewWidth = Math.max(1e-9, view.x1 - view.x0)
  const viewHeight = Math.max(1e-9, view.y1 - view.y0)
  const occupied = new Set()
  const dots = []
  let selectedDot = null
  const maxDots = 4000

    for (const vessel of aisMonitorState.vessels) {
      const world = lonLatToWorldPoint(
        normalizeLongitude(Number(vessel.longitude) - thumbLonOffset.value),
        vessel.latitude,
      )
      if (world.x < view.x0 || world.x > view.x1 || world.y < view.y0 || world.y > view.y1) continue
    const x = (world.x - view.x0) / viewWidth * width
    const y = (world.y - view.y0) / viewHeight * height
    if (vessel.mmsi === aisMonitorState.selectedMmsi) {
      selectedDot = { x, y }
      continue
    }
    if (dots.length >= maxDots) continue
    const key = `${Math.round(x / 3)}:${Math.round(y / 3)}`
    if (occupied.has(key)) continue
    occupied.add(key)
    dots.push({ x, y })
  }

  ctx.save()
  ctx.beginPath()
  for (const dot of dots) {
    ctx.moveTo(dot.x + 1.6, dot.y)
    ctx.arc(dot.x, dot.y, 1.6, 0, Math.PI * 2)
  }
  ctx.fillStyle = '#f4fbff'
  ctx.shadowColor = '#75dcff'
  ctx.shadowBlur = 2
  ctx.globalAlpha = 0.86
  ctx.fill()
  if (selectedDot) {
    ctx.beginPath()
    ctx.arc(selectedDot.x, selectedDot.y, 3.6, 0, Math.PI * 2)
    ctx.fillStyle = '#ffd04c'
    ctx.shadowColor = '#ffbd32'
    ctx.shadowBlur = 8
    ctx.globalAlpha = 1
    ctx.fill()
  }
  ctx.restore()
}

function drawGraticule(ctx, width, height, view) {
  ctx.save()
  ctx.strokeStyle = 'rgba(105, 196, 230, 0.18)'
  ctx.lineWidth = 1
  for (let i = 0; i < 5; i += 1) {
    const x = (i / 4) * width
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let i = 0; i < 4; i += 1) {
    const y = (i / 3) * height
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }
  ctx.restore()
}

function drawFallbackMap(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  gradient.addColorStop(0, '#0b3153')
  gradient.addColorStop(0.55, '#0a2b4a')
  gradient.addColorStop(1, '#071a2c')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = 'rgba(58, 108, 132, 0.28)'
  ctx.beginPath()
  ctx.ellipse(width * 0.2, height * 0.34, width * 0.12, height * 0.18, -0.2, 0, Math.PI * 2)
  ctx.ellipse(width * 0.52, height * 0.32, width * 0.16, height * 0.14, 0.12, 0, Math.PI * 2)
  ctx.ellipse(width * 0.78, height * 0.44, width * 0.1, height * 0.16, -0.16, 0, Math.PI * 2)
  ctx.fill()
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`无法加载 ${src}`))
    image.src = src
  })
}

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(windyTimer)
})

watch(() => aisMonitorState.vessels, renderMap)
watch(() => aisMonitorState.selectedMmsi, renderMap)
watch(() => aisMonitorState.displayEnabled, renderMap)
</script>

<style scoped>
.terrain-dock {
  position: absolute;
  left: 16px;
  bottom: 16px;
  z-index: 4;
  width: min(650px, 51%);
  overflow: visible;
  border: 1px solid rgba(63, 153, 190, 0.48);
  border-radius: 8px;
  background: #06192a;
  box-shadow: 0 16px 40px rgba(0, 6, 16, 0.48);
}

.thumb-map {
  position: relative;
  width: 100%;
  aspect-ratio: 2 / 1;
  overflow: hidden;
  background: #06192a;
  cursor: grab;
  touch-action: none;
  user-select: none;
  border-radius: 8px;
}

.terrain-dock { bottom: 38px; left: 12px; }
.terrain-dock.collapsed { width: 0; border: 0; }
.thumb-collapse { position: absolute; left: 100%; top: 50%; transform: translateY(-50%); width: 20px; height: 46px; padding: 0; background: #10293fe8; color: #b4e6ff; border: 1px solid #4b7a96; border-radius: 0 6px 6px 0; cursor: pointer; font-size: 20px; }
.terrain-dock.collapsed .thumb-collapse { top: -100px; }

.thumb-map:active {
  cursor: grabbing;
}

.thumb-windy {
  position: absolute;
  /* Windy 嵌入页顶部自带 windy.com 标识，底部还有预报时间轴/播放进度条
     和推广条；向上偏移并把高度向底部多留一段，由 .thumb-map 裁掉这些区域。 */
  top: -30px;
  left: 0;
  z-index: 1;
  width: 100%;
  height: calc(100% + 30px + 92px);
  border: 0;
  opacity: 1;
  pointer-events: none;
}

.thumb-canvas {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  filter: saturate(0.72) brightness(0.74) hue-rotate(6deg);
}
.thumb-canvas.is-windy { filter: none; }

.thumb-shade {
  position: absolute;
  inset: 0;
  z-index: 2;
  background:
    radial-gradient(90% 80% at 50% 40%, rgba(20, 92, 143, 0.08), rgba(2, 12, 24, 0.46)),
    linear-gradient(180deg, rgba(5, 24, 42, 0.16), rgba(3, 14, 26, 0.32));
  pointer-events: none;
}
.thumb-shade.is-windy { opacity: 0.34; }

.thumb-weather-controls {
  position: absolute;
  right: 6px;
  top: 6px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  border: 1px solid rgba(96, 176, 210, 0.45);
  border-radius: 4px;
  background: rgba(4, 20, 33, 0.86);
}
.thumb-weather-controls button {
  width: 20px;
  height: 20px;
  padding: 0;
  color: #86b9cd;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  font: 700 10px ui-monospace, monospace;
  cursor: pointer;
}
.thumb-weather-controls button.active {
  color: #061a25;
  border-color: #53d8ff;
  background: #53d8ff;
}
.thumb-weather-controls select {
  height: 20px;
  max-width: 64px;
  padding: 0 2px;
  color: #c7edfa;
  border: 1px solid #2f6178;
  border-radius: 3px;
  background: #0a2637;
  font-size: 9px;
}

.thumb-grid-label {
  position: absolute;
  z-index: 3;
  color: rgba(205, 235, 250, 0.9);
  font-size: 9px;
  font-weight: 650;
  line-height: 1;
  letter-spacing: 0.3px;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: 0 1px 2px rgba(0, 10, 20, 0.9);
}

.thumb-grid-lon { bottom: 4px; }
.thumb-grid-lat { left: 6px; }

.thumb-rect {
  position: absolute;
  z-index: 4;
  border: 1.5px solid #ff5a52;
  background: rgba(255, 90, 82, 0.08);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), inset 0 0 18px rgba(255, 90, 82, 0.14);
  cursor: move;
}

.thumb-size {
  position: absolute;
  z-index: 1;
  padding: 1px 3px;
  color: #ffe0dd;
  font: 9px ui-monospace, monospace;
  line-height: 1.4;
  white-space: nowrap;
  border-radius: 3px;
  background: rgba(64, 10, 10, 0.72);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}

.thumb-size-w {
  right: 2px;
  top: 100%;
  transform: translateY(2px);
}

.thumb-size-h {
  left: 100%;
  top: calc(50% - 18px);
  transform: translate(2px, -50%);
}

.thumb-coord {
  position: absolute;
  z-index: 1;
  padding: 1px 3px;
  color: #cfe9ff;
  font: 9px ui-monospace, monospace;
  line-height: 1.4;
  white-space: nowrap;
  border-radius: 3px;
  background: rgba(8, 30, 52, 0.72);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}

.thumb-coord-n {
  left: 50%;
  bottom: 100%;
  transform: translate(-50%, -2px);
}

.thumb-coord-s {
  left: 2px;
  top: 100%;
  transform: translateY(2px);
}

.thumb-coord-w {
  right: 100%;
  top: 50%;
  transform: translate(-2px, -50%);
}

.thumb-coord-e {
  left: 100%;
  top: 50%;
  transform: translate(2px, -50%);
}

.thumb-resize {
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 13px;
  height: 13px;
  border: 1px solid rgba(255, 90, 82, 0.7);
  border-radius: 2px;
  background: #ffffff;
  box-shadow: 0 0 6px rgba(255, 255, 255, 0.45);
  cursor: nwse-resize;
}

.thumb-load {
  position: absolute;
  z-index: 7;
  height: 26px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #e8fcff;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 1px;
  border: 1px solid rgba(80, 211, 242, 0.68);
  border-radius: 4px;
  background: rgba(7, 66, 88, 0.92);
  box-shadow: 0 6px 18px rgba(0, 8, 18, 0.45);
  transform: translateX(-50%);
  cursor: pointer;
}

.thumb-load:hover:not(:disabled) {
  border-color: rgba(119, 235, 255, 0.95);
  background: rgba(10, 100, 126, 0.96);
}

.thumb-load:disabled {
  cursor: wait;
  opacity: 0.75;
}

.thumb-spinner {
  width: 10px;
  height: 10px;
  border: 2px solid rgba(191, 244, 255, 0.25);
  border-top-color: #9beeff;
  border-radius: 50%;
  animation: thumb-spin 0.75s linear infinite;
}

.thumb-loading {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: grid;
  place-items: center;
  color: #8db5c7;
  font-size: 11px;
  background: rgba(3, 15, 26, 0.62);
  pointer-events: none;
}

@keyframes thumb-spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 900px) {
  .terrain-dock {
    width: min(360px, 48%);
  }
  .terrain-dock.collapsed { width: 0; }
}
</style>
