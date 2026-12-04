<template>
  <section class="track-bathy-window" :class="{ minimized }" :style="windowStyle" aria-label="航迹海深地形剖面">
    <header @pointerdown="startWindowDrag" @pointermove="moveWindowDrag" @pointerup="endWindowDrag" @pointercancel="endWindowDrag">
      <span class="title">
        <svg class="track-bathy-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 4v16h18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 15l3-2 3 3 4-7 3 4 3-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 15l3-2 3 3 4-7 3 4 3-2V20H4Z" fill="currentColor" opacity="0.22" />
        </svg>
        <span>航迹海深地形剖面<em v-if="selectedRoute"> · {{ selectedRoute.label }}</em></span>
      </span>
      <span class="actions" @pointerdown.stop>
        <button type="button" :title="minimized ? '展开剖面' : '最小化剖面'" :aria-label="minimized ? '展开剖面' : '最小化剖面'" @click="minimized = !minimized">{{ minimized ? '▢' : '−' }}</button>
        <button v-if="!minimized" type="button" title="重新加载" aria-label="重新加载" :disabled="loading" @click="reload">↻</button>
        <button type="button" title="关闭" aria-label="关闭" @click="$emit('close')">×</button>
      </span>
    </header>

    <div v-if="!minimized" class="meta">
      <label class="route-picker">
        <span>显示航迹</span>
        <select v-model="selectedId" :disabled="!routes.length" @change="onSelectChange">
          <option v-for="route in routes" :key="route.id" :value="route.id">{{ route.label }}</option>
        </select>
      </label>
      <span v-if="totalKm > 0">航程 {{ fmt(totalKm, 1) }} km</span>
      <span v-if="depthRange">水深 {{ fmt(depthRange[0], 0) }}–{{ fmt(depthRange[1], 0) }} m</span>
      <span>{{ timeLabel }}</span>
      <span v-if="dataSource">{{ dataSource }}</span>
      <button v-if="zoomed" type="button" class="zoom-reset" @click="resetView">{{ zoomFactor.toFixed(1) }}× 复位</button>
      <span class="hint">滚轮缩放 · 拖动平移 · 双击复位</span>
    </div>

    <div v-if="!minimized" class="body">
      <div v-if="!routes.length" class="state">暂无已完成的航迹线。</div>
      <div v-else-if="loading" class="state">正在加载航迹海深与沉积层参数…</div>
      <div v-else-if="error" class="state error">
        <span>{{ error }}</span>
        <button type="button" @click="reload">重试</button>
      </div>
      <template v-else>
        <div class="chart-wrap">
          <canvas ref="chartEl" class="chart" aria-label="海深地形剖面图"
            @wheel.prevent="onChartWheel" @pointerdown="onChartPointerDown"
            @pointermove="onChartPointerMove" @pointerup="onChartPointerUp"
            @pointercancel="onChartPointerUp" @pointerleave="onChartPointerUp"
            @dblclick="resetView"></canvas>
        </div>
      </template>
    </div>
    <span v-if="!minimized" class="track-bathy-resize" title="拖动调整窗口大小" aria-label="拖动调整窗口大小" @pointerdown.prevent.stop="startResize" @pointermove="moveResize" @pointerup="endResize" @pointercancel="endResize"></span>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getEnvDataRoute } from '@/api/soundFieldApi.js'
import {
  BOTTOM_ACOUSTIC_DATA_TYPES,
  BOTTOM_TYPE_DATA_TYPE,
  bottomTypeColor,
  buildBottomTypeSegments,
  distanceBetween,
  enrichBottomTypeSegments,
  extractRouteDepths,
} from '@/utils/bottomTypeModel.js'

const props = defineProps({
  /** 可切换的航迹：[{ id, label, signature, points: [{ lon, lat, elevation }] }] */
  routes: { type: Array, default: () => [] },
  /** 新完成航迹时由父组件指定的默认航迹。 */
  focusId: { type: String, default: '' },
  dataset: { type: String, default: 'HYCOM' },
  time: { type: String, default: '' },
})
defineEmits(['close'])

const loading = ref(false)
const error = ref('')
const chartEl = ref(null)
const selectedId = ref('')
const totalKm = ref(0)
const distanceKm = ref([])
const depthM = ref([])
const segments = ref([])
const loadedKey = ref('')
const minimized = ref(false)
const view = ref({ start: 0, end: 1 })
const CHART_PADDING = Object.freeze({ left: 48, right: 12, top: 12, bottom: 30 })
const profileCache = new Map()
let requestToken = 0
let resizeObserver = null
let panState = null

const dataSource = computed(() => String(props.dataset || ''))
const timeLabel = computed(() => normalizePortalTime(props.time) || '—')
const selectedRoute = computed(() => (
  props.routes.find(route => route.id === selectedId.value) || null
))
const depthRange = computed(() => {
  const finite = depthM.value.filter(value => Number.isFinite(value))
  if (!finite.length) return null
  return [Math.min(...finite), Math.max(...finite)]
})
const zoomed = computed(() => view.value.start > 0.001 || view.value.end < 0.999)
const zoomFactor = computed(() => 1 / Math.max(1e-6, view.value.end - view.value.start))
const windowPosition = ref(null)
const windowSize = ref(null)
const windowStyle = computed(() => {
  const style = {}
  if (windowPosition.value) {
    style.left = `${windowPosition.value.left}px`
    style.top = `${windowPosition.value.top}px`
    style.right = 'auto'
  }
  if (windowSize.value && !minimized.value) {
    style.width = `${windowSize.value.width}px`
    style.height = `${windowSize.value.height}px`
    style.maxWidth = 'none'
    style.maxHeight = 'none'
  }
  return style
})
let windowDrag = null
let windowResize = null

function fmt(value, decimals = 1) {
  const number = Number(value)
  if (!Number.isFinite(number) || Math.abs(number) >= 9999) return '—'
  return number.toFixed(decimals)
}

function fmtPorosity(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return number <= 1.5 ? `${(number * 100).toFixed(1)}%` : number.toFixed(2)
}

function normalizePortalTime(value) {
  const text = String(value || '').trim().replace('T', ' ')
  return text.length === 16 ? `${text}:00` : text
}

function routeKey(route) {
  return `${route?.id || ''}#${route?.signature || ''}`
}

function normalizedRoutePoints(points) {
  return (Array.isArray(points) ? points : [])
    .map(point => ({
      lon: Number(point?.lon ?? point?.x),
      lat: Number(point?.lat ?? point?.y),
      elevation: Number(point?.elevation),
    }))
    .filter(point => Number.isFinite(point.lon) && Number.isFinite(point.lat))
}

/** 沿航迹折线按距离等间距重采样，作为环境路由查询与横轴距离。 */
function resampleRoute(points) {
  if (!points.length) return { samples: [], distances: [], elevations: [], totalM: 0 }
  if (points.length === 1) {
    return {
      samples: [{ x: points[0].lon, y: points[0].lat }],
      distances: [0],
      elevations: [points[0].elevation],
      totalM: 0,
    }
  }
  const cumulative = [0]
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(
      cumulative[index - 1] +
        distanceBetween(
          points[index - 1].lon, points[index - 1].lat,
          points[index].lon, points[index].lat,
        ),
    )
  }
  const totalM = cumulative[cumulative.length - 1]
  const count = Math.max(2, Math.min(260, Math.ceil(totalM / 500) + 2))
  const samples = []
  const distances = []
  const elevations = []
  let segmentIndex = 0
  for (let index = 0; index < count; index += 1) {
    const target = (totalM * index) / (count - 1)
    while (segmentIndex < points.length - 2 && cumulative[segmentIndex + 1] < target) segmentIndex += 1
    const start = points[segmentIndex]
    const end = points[segmentIndex + 1]
    const segmentStart = cumulative[segmentIndex]
    const segmentEnd = cumulative[segmentIndex + 1]
    const span = segmentEnd - segmentStart
    const ratio = span > 0 ? Math.min(1, Math.max(0, (target - segmentStart) / span)) : 0
    let deltaLon = end.lon - start.lon
    deltaLon = ((deltaLon + 540) % 360) - 180
    const lon = ((start.lon + deltaLon * ratio + 540) % 360) - 180
    const lat = start.lat + (end.lat - start.lat) * ratio
    samples.push({ x: Number(lon.toFixed(6)), y: Number(lat.toFixed(6)) })
    distances.push(target)
    elevations.push(
      Number.isFinite(start.elevation) && Number.isFinite(end.elevation)
        ? start.elevation + (end.elevation - start.elevation) * ratio
        : NaN,
    )
  }
  return { samples, distances, elevations, totalM }
}

function fillDepthGaps(values) {
  const list = values.map(value => (Number.isFinite(value) ? Number(value) : null))
  const finiteIndices = list.map((value, index) => (value === null ? -1 : index)).filter(index => index >= 0)
  if (!finiteIndices.length) return list
  for (let index = 0; index < list.length; index += 1) {
    if (list[index] !== null) continue
    let previous = null
    let next = null
    for (const candidate of finiteIndices) {
      if (candidate < index) previous = candidate
      else if (candidate > index) { next = candidate; break }
    }
    if (previous === null) list[index] = list[next]
    else if (next === null) list[index] = list[previous]
    else list[index] = list[previous] + ((list[next] - list[previous]) * (index - previous)) / (next - previous)
  }
  return list
}

function applyProfile(profile) {
  totalKm.value = profile.totalKm
  distanceKm.value = profile.distanceKm
  depthM.value = profile.depthM
  segments.value = profile.segments
  view.value = { start: 0, end: 1 }
  error.value = ''
  loading.value = false
  nextTick(() => {
    observeChart()
    drawChart()
  })
}

async function loadRoute(route) {
  if (!route) return
  const key = routeKey(route)
  const cached = profileCache.get(key)
  if (cached) {
    // 取消仍在进行中的旧航迹请求，避免它稍后覆盖当前选择。
    requestToken += 1
    loadedKey.value = key
    applyProfile(cached)
    return
  }

  const token = ++requestToken
  loading.value = true
  error.value = ''
  totalKm.value = 0
  distanceKm.value = []
  depthM.value = []
  segments.value = []
  loadedKey.value = key

  const points = normalizedRoutePoints(route.points)
  const resampled = resampleRoute(points)
  if (resampled.samples.length < 2 || !(resampled.totalM > 0.5)) {
    loading.value = false
    error.value = '航迹长度过短，无法生成海深剖面。'
    return
  }

  const base = {
    dataSource: props.dataset || 'HYCOM',
    time: normalizePortalTime(props.time),
    timeRes: 0,
  }
  try {
    const classPayload = await getEnvDataRoute({
      ...base,
      dataType: BOTTOM_TYPE_DATA_TYPE,
      points: resampled.samples,
    })
    const rawDepths = extractRouteDepths(classPayload)
    let distances
    let depths
    if (rawDepths.length >= 2 && rawDepths.some(Number.isFinite)) {
      distances = rawDepths.length === resampled.samples.length
        ? resampled.distances.slice()
        : Array.from({ length: rawDepths.length }, (_, index) => (
          (resampled.totalM * index) / (rawDepths.length - 1)
        ))
      depths = rawDepths
    } else {
      distances = resampled.distances.slice()
      depths = resampled.elevations.map(value => (Number.isFinite(value) ? Math.max(0, -value) : NaN))
    }

    const rawSegments = buildBottomTypeSegments(classPayload, {
      fallbackDistanceM: resampled.totalM,
      routePoints: resampled.samples,
    })
    const entries = Object.entries(BOTTOM_ACOUSTIC_DATA_TYPES)
    const propertyResults = await Promise.allSettled(
      entries.map(([, dataType]) => getEnvDataRoute({
        ...base,
        dataType,
        points: resampled.samples,
      })),
    )
    const payloads = {}
    propertyResults.forEach((result, index) => {
      if (result.status === 'fulfilled') payloads[entries[index][0]] = result.value
    })
    const enriched = enrichBottomTypeSegments(rawSegments, payloads, {
      fallbackDistanceM: resampled.totalM,
      routePoints: resampled.samples,
    })

    const filledDepths = fillDepthGaps(depths)
    if (!filledDepths.some(value => value !== null)) {
      throw new Error('查询区域没有有效海底深度。')
    }
    const profile = {
      totalKm: resampled.totalM / 1000,
      distanceKm: distances.map(value => value / 1000),
      depthM: filledDepths,
      segments: enriched.map(segment => ({
        ...segment,
        startKm: segment.startM / 1000,
        endKm: segment.endM / 1000,
      })),
    }
    profileCache.set(key, profile)
    if (profileCache.size > 12) profileCache.delete(profileCache.keys().next().value)
    if (token !== requestToken) return
    applyProfile(profile)
  } catch (cause) {
    if (token !== requestToken) return
    loading.value = false
    error.value = cause?.message || '航迹海深与沉积层参数加载失败。'
  }
}

function selectRoute(routeId) {
  const route = props.routes.find(item => item.id === routeId)
  if (!route) return
  selectedId.value = route.id
  void loadRoute(route)
}

function onSelectChange() {
  selectRoute(selectedId.value)
}

function reload() {
  profileCache.delete(routeKey(selectedRoute.value))
  void loadRoute(selectedRoute.value)
}

function depthAtKm(km) {
  const dists = distanceKm.value
  const depths = depthM.value
  if (!dists.length || !depths.length) return 0
  const last = dists.length - 1
  if (km <= dists[0]) return Number.isFinite(depths[0]) ? depths[0] : 0
  if (km >= dists[last]) return Number.isFinite(depths[last]) ? depths[last] : 0
  let lower = 0
  let upper = last
  while (upper - lower > 1) {
    const mid = (lower + upper) >> 1
    if (dists[mid] <= km) lower = mid
    else upper = mid
  }
  const span = dists[upper] - dists[lower]
  const ratio = span > 0 ? (km - dists[lower]) / span : 0
  const a = Number.isFinite(depths[lower]) ? depths[lower] : 0
  const b = Number.isFinite(depths[upper]) ? depths[upper] : 0
  return a + (b - a) * ratio
}

function uniqueTypeRows() {
  const rows = []
  const seen = new Set()
  for (const segment of segments.value) {
    const key = String(segment.id)
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      id: segment.id,
      label: segment.label || '默认底质',
      color: bottomTypeColor(segment.id),
      acoustics: segment.acoustics || {},
    })
  }
  return rows
}

function drawRoundRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  context.beginPath()
  context.moveTo(x + r, y)
  context.arcTo(x + width, y, x + width, y + height, r)
  context.arcTo(x + width, y + height, x, y + height, r)
  context.arcTo(x, y + height, x, y, r)
  context.arcTo(x, y, x + width, y, r)
  context.closePath()
}

function drawChart() {
  const canvas = chartEl.value
  if (!canvas) return
  const finiteDepths = depthM.value.filter(value => Number.isFinite(value))
  if (!finiteDepths.length) return

  const width = Math.max(260, Math.round(canvas.clientWidth || 420))
  const height = Math.max(180, Math.round(canvas.clientHeight || 244))
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)

  const padding = CHART_PADDING
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom
  const seabedMax = Math.max(...finiteDepths)
  // 与传播损失切面一致：海底线约在绘图区 72% 处，下方留出底质颜色带。
  const maxDepth = Math.max(10, Math.ceil(Math.max(seabedMax / 0.72, seabedMax * 1.08) / 10) * 10)
  const total = distanceKm.value[distanceKm.value.length - 1] || totalKm.value || 1
  const bottomY = padding.top + plotHeight
  const visibleStart = total * Math.max(0, Math.min(0.999, Number(view.value.start) || 0))
  const visibleEnd = total * Math.max(0.001, Math.min(1, Number(view.value.end) || 1))
  const visibleSpan = Math.max(1e-9, visibleEnd - visibleStart)

  const xAt = distance => padding.left + ((Number(distance) - visibleStart) / visibleSpan) * plotWidth
  const yAt = depth => padding.top + (Number(depth) / maxDepth) * plotHeight

  const profileSamples = []
  for (let index = 0; index < distanceKm.value.length; index += 1) {
    const km = distanceKm.value[index]
    const depth = depthM.value[index]
    if (!Number.isFinite(km) || !Number.isFinite(depth)) continue
    if (km < visibleStart || km > visibleEnd) continue
    profileSamples.push({ km, depth })
  }
  if (!profileSamples.length || profileSamples[0].km > visibleStart + 1e-9) {
    profileSamples.unshift({ km: visibleStart, depth: depthAtKm(visibleStart) })
  }
  if (profileSamples[profileSamples.length - 1].km < visibleEnd - 1e-9) {
    profileSamples.push({ km: visibleEnd, depth: depthAtKm(visibleEnd) })
  }

  context.fillStyle = 'rgba(6, 22, 38, 0.96)'
  context.fillRect(0, 0, width, height)

  // 水体填充
  context.beginPath()
  context.moveTo(xAt(visibleStart), yAt(0))
  for (const sample of profileSamples) context.lineTo(xAt(sample.km), yAt(sample.depth))
  context.lineTo(xAt(visibleEnd), yAt(0))
  context.closePath()
  context.fillStyle = 'rgba(48, 132, 186, 0.24)'
  context.fill()

  // 海底以下基础填充，避免底质分段之间存在缝隙
  context.beginPath()
  profileSamples.forEach((sample, index) => {
    if (index === 0) context.moveTo(xAt(sample.km), yAt(sample.depth))
    else context.lineTo(xAt(sample.km), yAt(sample.depth))
  })
  context.lineTo(xAt(visibleEnd), bottomY)
  context.lineTo(xAt(visibleStart), bottomY)
  context.closePath()
  context.fillStyle = 'rgba(36, 52, 62, 0.96)'
  context.fill()

  const maskLabels = []
  context.save()
  context.beginPath()
  context.rect(padding.left, padding.top, plotWidth, plotHeight)
  context.clip()

  // 底质类型区域：从海底填充到图底
  for (const segment of segments.value) {
    const start = Math.max(0, Math.min(total, Number(segment.startKm) || 0))
    const end = Math.max(0, Math.min(total, Number(segment.endKm) || 0))
    if (!(end > start)) continue
    const seabed = []
    for (let index = 0; index < distanceKm.value.length; index += 1) {
      const km = distanceKm.value[index]
      if (km < start || km > end) continue
      const depth = depthM.value[index]
      if (!Number.isFinite(depth)) continue
      seabed.push([xAt(km), yAt(depth)])
    }
    if (!seabed.length || seabed[0][0] > xAt(start) + 0.5) seabed.unshift([xAt(start), yAt(depthAtKm(start))])
    if (seabed[seabed.length - 1][0] < xAt(end) - 0.5) seabed.push([xAt(end), yAt(depthAtKm(end))])
    if (seabed.length < 2) continue

    context.beginPath()
    context.moveTo(seabed[0][0], seabed[0][1])
    for (let index = 1; index < seabed.length; index += 1) context.lineTo(seabed[index][0], seabed[index][1])
    context.lineTo(xAt(end), bottomY)
    context.lineTo(xAt(start), bottomY)
    context.closePath()
    context.fillStyle = bottomTypeColor(segment.id)
    context.globalAlpha = 0.94
    context.fill()
    context.globalAlpha = 1
    context.strokeStyle = 'rgba(3, 10, 16, 0.55)'
    context.lineWidth = 1
    context.stroke()

    // 分段边界竖线（与传播损失切面一致）
    context.beginPath()
    context.moveTo(xAt(start), yAt(depthAtKm(start)))
    context.lineTo(xAt(start), bottomY)
    context.strokeStyle = 'rgba(241, 245, 249, 0.82)'
    context.lineWidth = 1
    context.stroke()

    const labelStart = Math.max(start, visibleStart)
    const labelEnd = Math.min(end, visibleEnd)
    if (labelEnd > labelStart) {
      const midKm = (labelStart + labelEnd) / 2
      maskLabels.push({
        x: xAt(midKm),
        topY: yAt(depthAtKm(midKm)),
        widthPx: xAt(labelEnd) - xAt(labelStart),
        segment,
      })
    }
  }
  context.restore()

  // 网格
  context.strokeStyle = 'rgba(122, 166, 190, 0.2)'
  context.lineWidth = 1
  for (let step = 0; step <= 4; step += 1) {
    const depth = (maxDepth * step) / 4
    const y = yAt(depth)
    context.beginPath()
    context.moveTo(padding.left, y)
    context.lineTo(padding.left + plotWidth, y)
    context.stroke()
  }
  for (let step = 0; step <= 4; step += 1) {
    const distance = visibleStart + (visibleSpan * step) / 4
    const x = xAt(distance)
    context.beginPath()
    context.moveTo(x, padding.top)
    context.lineTo(x, padding.top + plotHeight)
    context.stroke()
  }

  // 海底曲线
  context.beginPath()
  profileSamples.forEach((sample, index) => {
    if (index === 0) context.moveTo(xAt(sample.km), yAt(sample.depth))
    else context.lineTo(xAt(sample.km), yAt(sample.depth))
  })
  context.strokeStyle = '#5fe4ff'
  context.lineWidth = 1.6
  context.stroke()

  // 底质信息标注在海底掩膜内（海底线以下）
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const label of maskLabels) {
    if (label.widthPx < 44) continue
    const available = bottomY - label.topY
    if (available < 15) continue
    const acoustics = label.segment?.acoustics || {}
    const lines = [{ text: label.segment?.label || '底质', font: '10px "Microsoft YaHei", sans-serif' }]
    if (available >= 30 && label.widthPx >= 88) {
      lines.push({ text: `Cp ${fmt(acoustics.cp, 0)} · ρ ${fmt(acoustics.density, 0)}`, font: '9px ui-monospace, monospace' })
    }
    if (available >= 44 && label.widthPx >= 120) {
      const parts = []
      if (Number.isFinite(Number(acoustics.porosity))) parts.push(`φ ${fmtPorosity(acoustics.porosity)}`)
      if (Number.isFinite(Number(acoustics.thickness))) parts.push(`H ${fmt(acoustics.thickness, 0)} m`)
      if (parts.length) lines.push({ text: parts.join(' · '), font: '9px ui-monospace, monospace' })
    }
    let y = label.topY + 10
    const lineHeight = 12
    for (const line of lines) {
      if (y > bottomY - 6) break
      context.font = line.font
      context.strokeStyle = 'rgba(3, 10, 16, 0.92)'
      context.lineWidth = 3
      context.strokeText(line.text, label.x, y)
      context.fillStyle = 'rgba(242, 249, 252, 0.98)'
      context.fillText(line.text, label.x, y)
      y += lineHeight
    }
  }

  // 坐标轴与刻度
  context.strokeStyle = 'rgba(120, 168, 192, 0.7)'
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(padding.left, padding.top)
  context.lineTo(padding.left, bottomY)
  context.lineTo(padding.left + plotWidth, bottomY)
  context.stroke()

  context.fillStyle = 'rgba(154, 190, 208, 0.9)'
  context.font = '10px ui-monospace, monospace'
  context.textAlign = 'right'
  context.textBaseline = 'middle'
  for (let step = 0; step <= 4; step += 1) {
    const depth = (maxDepth * step) / 4
    context.fillText(`${Math.round(depth)} m`, padding.left - 6, yAt(depth))
  }
  context.textAlign = 'center'
  context.textBaseline = 'top'
  for (let step = 0; step <= 4; step += 1) {
    const distance = visibleStart + (visibleSpan * step) / 4
    const x = xAt(distance)
    const decimals = visibleSpan < 10 ? 2 : visibleSpan < 50 ? 1 : 0
    context.fillText(`${distance.toFixed(decimals)} km`, x, bottomY + 15)
  }
}

function resetView() {
  view.value = { start: 0, end: 1 }
  drawChart()
}

function onChartWheel(event) {
  if (!distanceKm.value.length) return
  const canvas = chartEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const plotWidth = Math.max(1, rect.width - CHART_PADDING.left - CHART_PADDING.right)
  const x = Math.max(0, Math.min(plotWidth, event.clientX - rect.left - CHART_PADDING.left))
  const anchor = plotWidth > 0 ? x / plotWidth : 0.5
  const span = Math.max(1e-4, view.value.end - view.value.start)
  const factor = event.deltaY < 0 ? 0.8 : 1.25
  const nextSpan = Math.min(1, Math.max(0.02, span * factor))
  const anchorFrac = view.value.start + span * anchor
  let start = anchorFrac - nextSpan * anchor
  let end = start + nextSpan
  if (start < 0) { start = 0; end = nextSpan }
  if (end > 1) { end = 1; start = 1 - nextSpan }
  view.value = { start, end }
  drawChart()
}

function onChartPointerDown(event) {
  if (event.button !== 0 || !distanceKm.value.length) return
  const canvas = chartEl.value
  if (!canvas) return
  panState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startView: { ...view.value },
  }
  canvas.setPointerCapture?.(event.pointerId)
  canvas.classList.add('panning')
}

function onChartPointerMove(event) {
  if (!panState || event.pointerId !== panState.pointerId) return
  const canvas = chartEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const plotWidth = Math.max(1, rect.width - CHART_PADDING.left - CHART_PADDING.right)
  const span = panState.startView.end - panState.startView.start
  const delta = -((event.clientX - panState.startX) / plotWidth) * span
  let start = panState.startView.start + delta
  let end = panState.startView.end + delta
  if (start < 0) { end = span; start = 0 }
  if (end > 1) { start = 1 - span; end = 1 }
  view.value = { start, end }
  drawChart()
}

function onChartPointerUp(event) {
  if (!panState || event.pointerId !== panState.pointerId) return
  const canvas = chartEl.value
  canvas?.releasePointerCapture?.(event.pointerId)
  canvas?.classList.remove('panning')
  panState = null
}

function startWindowDrag(event) {
  if (event.button !== 0) return
  if (event.target?.closest?.('.actions')) return
  const header = event.currentTarget
  const windowEl = header?.closest?.('.track-bathy-window')
  const container = windowEl?.offsetParent
  if (!header || !windowEl || !container) return
  const windowRect = windowEl.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  windowDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    left: windowRect.left - containerRect.left,
    top: windowRect.top - containerRect.top,
    width: windowRect.width,
    height: windowRect.height,
    containerWidth: containerRect.width,
    containerHeight: containerRect.height,
  }
  windowPosition.value = { left: windowDrag.left, top: windowDrag.top }
  header.setPointerCapture?.(event.pointerId)
  windowEl.classList.add('dragging')
}

function moveWindowDrag(event) {
  if (!windowDrag || event.pointerId !== windowDrag.pointerId) return
  const dx = event.clientX - windowDrag.startX
  const dy = event.clientY - windowDrag.startY
  const left = Math.min(
    Math.max(8, windowDrag.left + dx),
    Math.max(8, windowDrag.containerWidth - windowDrag.width - 8),
  )
  const top = Math.min(
    Math.max(8, windowDrag.top + dy),
    Math.max(8, windowDrag.containerHeight - windowDrag.height - 8),
  )
  windowPosition.value = { left, top }
}

function endWindowDrag(event) {
  if (!windowDrag) return
  if (event && event.pointerId !== windowDrag.pointerId) return
  event?.currentTarget?.releasePointerCapture?.(windowDrag.pointerId)
  document.querySelector('.track-bathy-window.dragging')?.classList.remove('dragging')
  windowDrag = null
}

function startResize(event) {
  if (minimized.value) return
  const handle = event.currentTarget
  const windowEl = handle?.closest?.('.track-bathy-window')
  const container = windowEl?.offsetParent
  if (!windowEl || !container) return
  const windowRect = windowEl.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  windowResize = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    width: windowRect.width,
    height: windowRect.height,
    left: windowRect.left - containerRect.left,
    top: windowRect.top - containerRect.top,
    containerWidth: containerRect.width,
    containerHeight: containerRect.height,
  }
  windowPosition.value = { left: windowResize.left, top: windowResize.top }
  windowSize.value = { width: windowResize.width, height: windowResize.height }
  handle.setPointerCapture?.(event.pointerId)
  windowEl.classList.add('resizing')
}

function moveResize(event) {
  if (!windowResize || event.pointerId !== windowResize.pointerId) return
  const dx = event.clientX - windowResize.startX
  const dy = event.clientY - windowResize.startY
  const minWidth = 400
  const minHeight = 300
  const maxWidth = Math.max(minWidth, windowResize.containerWidth - windowResize.left - 8)
  const maxHeight = Math.max(minHeight, windowResize.containerHeight - windowResize.top - 8)
  windowSize.value = {
    width: Math.min(Math.max(minWidth, windowResize.width + dx), maxWidth),
    height: Math.min(Math.max(minHeight, windowResize.height + dy), maxHeight),
  }
}

function endResize(event) {
  if (!windowResize) return
  if (event && event.pointerId !== windowResize.pointerId) return
  event?.currentTarget?.releasePointerCapture?.(windowResize.pointerId)
  document.querySelector('.track-bathy-window.resizing')?.classList.remove('resizing')
  windowResize = null
}

function observeChart() {
  if (typeof ResizeObserver === 'undefined') return
  resizeObserver?.disconnect()
  if (!chartEl.value) return
  resizeObserver = new ResizeObserver(() => drawChart())
  resizeObserver.observe(chartEl.value)
}

watch(() => props.focusId, (routeId) => {
  if (routeId && props.routes.some(route => route.id === routeId)) {
    selectRoute(routeId)
  } else if (!selectedId.value && props.routes.length) {
    selectRoute(props.routes[0].id)
  }
}, { immediate: true })

watch(() => props.routes.map(route => `${route.id}:${route.signature}`).join('|'), () => {
  if (!props.routes.length) {
    requestToken += 1
    selectedId.value = ''
    loadedKey.value = ''
    loading.value = false
    error.value = ''
    totalKm.value = 0
    distanceKm.value = []
    depthM.value = []
    segments.value = []
    return
  }
  const route = props.routes.find(item => item.id === selectedId.value)
    || props.routes.find(item => item.id === props.focusId)
    || props.routes[0]
  if (route && routeKey(route) !== loadedKey.value) selectRoute(route.id)
})

watch(() => [props.dataset, props.time], () => {
  profileCache.clear()
  if (selectedRoute.value) void loadRoute(selectedRoute.value)
})

watch(minimized, (value) => {
  if (value) return
  nextTick(() => {
    observeChart()
    drawChart()
  })
})

onMounted(() => {
  if (!selectedId.value && props.routes.length) {
    selectRoute(props.focusId && props.routes.some(route => route.id === props.focusId)
      ? props.focusId
      : props.routes[0].id)
  }
  nextTick(observeChart)
})

onBeforeUnmount(() => {
  requestToken += 1
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<style scoped>
.track-bathy-window { position: absolute; z-index: 32; right: 18px; top: 150px; box-sizing: border-box; width: min(520px, calc(100% - 36px)); max-height: min(600px, calc(100% - 210px)); display: flex; flex-direction: column; overflow: hidden; border: 1px solid rgba(69, 150, 181, 0.72); border-radius: 8px; background: rgba(5, 24, 38, 0.97); color: #bfe3f1; box-shadow: 0 16px 42px rgba(0, 8, 18, 0.62); font-family: 'Microsoft YaHei', sans-serif; backdrop-filter: blur(8px); }
.track-bathy-window header { min-height: 36px; display: flex; align-items: center; justify-content: space-between; padding: 0 8px 0 12px; border-bottom: 1px solid rgba(69, 150, 181, 0.28); background: linear-gradient(90deg, rgba(31, 83, 104, 0.92), rgba(12, 43, 58, 0.94)); font-size: 12px; font-weight: 600; color: #dceff6; cursor: move; user-select: none; }
.track-bathy-window.dragging { user-select: none; }
.track-bathy-window header .title { display: flex; align-items: center; gap: 6px; min-width: 0; }
.track-bathy-window .track-bathy-icon { width: 15px; height: 15px; flex: 0 0 auto; color: #66dcf5; filter: drop-shadow(0 0 4px rgba(85, 228, 255, 0.35)); }
.track-bathy-window header em { color: #8fbfd4; font-style: normal; font-size: 10px; font-weight: 500; }
.track-bathy-window header .actions { display: flex; gap: 2px; }
.track-bathy-window header button { width: 24px; height: 24px; color: #9cc9da; border: 0; background: transparent; border-radius: 4px; cursor: pointer; font-size: 15px; line-height: 1; }
.track-bathy-window header button:hover { color: #e9fcff; background: rgba(48, 124, 150, 0.5); }
.track-bathy-window header button:disabled { opacity: 0.4; cursor: default; }
.track-bathy-window.minimized { width: auto; max-width: calc(100% - 36px); max-height: none; }
.track-bathy-window.minimized header { border-bottom: 0; }
.track-bathy-window .zoom-reset { height: 22px; padding: 0 8px; color: #d8f6ff; border: 1px solid rgba(53, 185, 210, 0.65); border-radius: 4px; background: rgba(18, 100, 126, 0.7); cursor: pointer; font: 10px 'Microsoft YaHei', sans-serif; }
.track-bathy-window .hint { color: #5f8496; font-size: 9px; }
.track-bathy-window .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 6px 12px; color: #7fa7ba; border-bottom: 1px solid rgba(44, 89, 111, 0.45); font: 10px ui-monospace, monospace; }
.track-bathy-window .route-picker { display: inline-flex; align-items: center; gap: 5px; color: #9cc9da; }
.track-bathy-window .route-picker select { height: 22px; max-width: 180px; padding: 0 6px; color: #dcf3fb; border: 1px solid rgba(70, 148, 176, 0.7); border-radius: 4px; background: #0b2a3b; font: 10px 'Microsoft YaHei', sans-serif; outline: none; }
.track-bathy-window .body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 8px 12px 12px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: #245f73 #061a28; }
.track-bathy-window .chart-wrap { position: relative; flex: 1 1 auto; width: 100%; min-height: 200px; }
.track-bathy-window .chart { position: absolute; inset: 0; display: block; box-sizing: border-box; width: 100%; height: 100%; border: 1px solid rgba(44, 89, 111, 0.55); border-radius: 4px; background: #061a28; touch-action: none; cursor: grab; user-select: none; }
.track-bathy-window .chart.panning { cursor: grabbing; }
.track-bathy-window .state { margin: 10px 2px; color: #8db3c4; font-size: 11px; line-height: 1.6; }
.track-bathy-window .state.error { color: #ff9f9f; }
.track-bathy-window .state button { margin-left: 8px; height: 22px; padding: 0 9px; color: #dff8ff; border: 1px solid #35b9d2; border-radius: 4px; background: #12647e; cursor: pointer; font-size: 10px; }
.track-bathy-window .legend { display: grid; gap: 6px; margin-top: 9px; }
.track-bathy-window .seg { display: flex; gap: 8px; align-items: flex-start; }
.track-bathy-window .seg i { width: 10px; height: 10px; margin-top: 3px; flex: none; border-radius: 2px; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.18); }
.track-bathy-window .seg-copy { min-width: 0; display: grid; gap: 2px; }
.track-bathy-window .seg-copy b { color: #d6eff8; font-size: 10px; font-weight: 600; }
.track-bathy-window .seg-copy small { color: #7fa7ba; font: 9px/1.5 ui-monospace, monospace; }
.track-bathy-window .track-bathy-resize { position: absolute; right: 1px; bottom: 1px; width: 18px; height: 18px; cursor: nwse-resize; touch-action: none; }
.track-bathy-window .track-bathy-resize::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 9px; height: 9px; border-right: 2px solid rgba(120, 200, 225, 0.75); border-bottom: 2px solid rgba(120, 200, 225, 0.75); }
.track-bathy-window .track-bathy-resize:hover::after { border-color: #8fe9ff; }
.track-bathy-window.resizing { user-select: none; }
</style>
