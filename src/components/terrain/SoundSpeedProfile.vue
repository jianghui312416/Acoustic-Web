<template>
  <div ref="containerEl" class="ssp-chart" :class="{ 'is-zoomed': zoomed, 'controls-hidden': controlsHidden }">
    <div v-show="!controlsHidden" class="ssp-toolbar">
      <div class="ssp-depth-range" aria-label="声速剖面深度显示范围">
        <span>Z</span>
        <input v-model.number="view.depthMin" type="number" :min="fullDomain.depthMin" :max="view.depthMax" step="1" aria-label="最小显示深度" @change="normalizeDepthRange('min')" />
        <i>—</i>
        <input v-model.number="view.depthMax" type="number" :min="view.depthMin" :max="fullDomain.depthMax" step="1" aria-label="最大显示深度" @change="normalizeDepthRange('max')" />
        <em>m</em>
      </div>
      <div class="ssp-time-row">
        <input v-model="selectedTime" type="datetime-local" step="3600" aria-label="声速剖面数据时间" />
        <button type="button" :disabled="fetching || !selectedTime" @click="fetchProfile">
          {{ fetching ? '获取中…' : '获取' }}
        </button>
      </div>
      <p v-if="fetchError" class="ssp-fetch-error" role="alert">{{ fetchError }}</p>
      <div class="ssp-series-legend" aria-label="声速剖面图例">
        <span class="ssp-legend-heading"><b>声速剖面</b><em v-if="hasCoords">位置 {{ coordText }}</em></span>
        <button type="button" :class="{ active: localVisible }" :disabled="!localPoints.length"
          :aria-pressed="localVisible" @click="localVisible = !localVisible">
          <i class="local"></i>本地
        </button>
        <button type="button" :class="{ active: customVisible }" :disabled="!customPoints.length"
          :aria-pressed="customVisible" @click="customVisible = !customVisible">
          <i class="custom"></i>自定义
        </button>
        <button type="button" :class="{ active: fetchedVisible }" :disabled="!fetchedPoints.length"
          :aria-pressed="fetchedVisible" @click="fetchedVisible = !fetchedVisible">
          <i class="fetched"></i>获取
        </button>
        <button type="button" class="edit" @click="openEditor">自定义编辑</button>
        <button v-if="batchEnabled" type="button" class="settings" :class="{ active: settingsOpen }"
          title="声速剖面计算参数" aria-label="参数设置" @click="settingsOpen = !settingsOpen">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 3-1 3-3 1-2 5 2 5 3 1 1 3h6l1-3 3-1 2-5-2-5-3-1-1-3Z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
        </button>
        <button type="button" class="run" :disabled="running || !points.length" @click="runProfile">
          <i aria-hidden="true">▶</i>{{ running ? '运行中' : '应用并运行' }}
        </button>
        <button type="button" class="export" :disabled="!exportReady || exporting || running" @click="$emit('export-results')">
          {{ exporting ? '导出中' : '导出结果' }}
        </button>
      </div>
      <section v-if="batchEnabled && settingsOpen" class="ssp-run-settings" aria-label="声速剖面计算参数">
        <label><span>纬度</span><input v-model.number="settings.coordY" type="number" step="0.000001" /></label>
        <label><span>经度</span><input v-model.number="settings.coordX" type="number" step="0.000001" /></label>
        <label><span>声源深度</span><input v-model.number="settings.srcDepth" type="number" min="0" step="1" /><em>m</em></label>
        <label><span>运行频率</span><input v-model.number="settings.frequency" type="number" min="1" step="1" /><em>Hz</em></label>
        <label><span>距离</span><input v-model.number="settings.range" type="number" min="0.1" step="0.1" /><em>nmi</em></label>
        <label><span>俯角</span><input v-model.number="settings.grazingAngleMin" type="number" min="-90" max="90" step="1" /><em>°</em></label>
        <label><span>仰角</span><input v-model.number="settings.grazingAngleMax" type="number" min="-90" max="90" step="1" /><em>°</em></label>
        <label><span>声线数</span><input v-model.number="settings.lineCount" type="number" min="0" step="1" /></label>
        <label><span>方位数</span><input v-model.number="settings.sector" type="number" min="1" max="360" step="1" /></label>
      </section>
    </div>
    <div v-if="hasProfileData" class="ssp-plot">
      <svg ref="svgEl" viewBox="0 0 300 350" preserveAspectRatio="none" role="img"
        aria-label="声速随深度变化剖面，横轴声速米每秒，纵轴深度米"
        @wheel.prevent="onWheel" @pointerdown="onPointerDown" @pointermove="onPointerMove"
        @pointerup="onPointerUp" @pointercancel="onPointerCancel" @pointerleave="onPointerLeave"
        @dblclick.prevent="resetZoom">
      <defs>
        <clipPath :id="clipId">
          <rect :x="PLOT_LEFT" :y="PLOT_TOP" :width="PLOT_WIDTH" :height="PLOT_HEIGHT" />
        </clipPath>
      </defs>
      <text x="155" y="15" text-anchor="middle">声速 (m/s)</text>
      <template v-for="tick in speedTicks" :key="`x-${tick.value}`">
        <line :x1="tick.x" :x2="tick.x" y1="38" y2="318" />
        <text :x="tick.x" y="30" text-anchor="middle">{{ tick.label }}</text>
      </template>
      <template v-for="tick in depthTicks" :key="`y-${tick.value}`">
        <line :x1="PLOT_LEFT" :x2="PLOT_RIGHT" :y1="tick.y" :y2="tick.y" />
        <text :x="PLOT_LEFT - 8" :y="tick.y + 4" text-anchor="end">{{ tick.label }}</text>
      </template>
      <text transform="translate(11,190) rotate(-90)" text-anchor="middle">深度 (m)</text>
      <g :clip-path="`url(#${clipId})`">
        <polyline v-if="localVisible && localPolyline" :points="localPolyline" fill="none" stroke="#00e2cf" stroke-width="2" />
        <polyline v-if="customVisible && customPolyline" :points="customPolyline" fill="none" stroke="#ffb454" stroke-width="2" />
        <polyline v-if="fetchedVisible && fetchedPolyline" :points="fetchedPolyline" fill="none" stroke="#a78bfa" stroke-width="2" />
      </g>
      <circle v-if="hoverPoint" :cx="hoverPoint.x" :cy="hoverPoint.y" r="4"
        fill="#f8fafc" :stroke="hoverPoint.color" stroke-width="2" />
      </svg>
      <canvas ref="nativeCopyCanvas" class="ssp-native-copy-canvas" aria-label="声速剖面图像"
        @pointerdown="forwardNativeCanvasEvent" @pointermove="forwardNativeCanvasEvent"
        @pointerup="forwardNativeCanvasEvent" @pointercancel="forwardNativeCanvasEvent"
        @pointerleave="forwardNativeCanvasEvent" @wheel.prevent="forwardNativeCanvasEvent"
        @dblclick="forwardNativeCanvasEvent"></canvas>
      <button v-if="zoomed" type="button" class="ssp-zoom-reset" title="复位缩放" aria-label="复位缩放"
        @click.stop="resetZoom">
        <i aria-hidden="true">↻</i>{{ zoomFactor.toFixed(1) }}X
      </button>
    </div>
    <div v-if="!hasProfileData" class="ssp-empty">当前结果未包含声速剖面数据</div>
    <div v-if="hoverPoint" class="ssp-tooltip" :style="{ left: `${hoverPoint.tipLeft}px`, top: `${hoverPoint.tipTop}px` }">
      <div>{{ hoverPoint.label }}剖面</div>
      <div>声速 {{ hoverPoint.speed.toFixed(1) }} m/s</div>
      <div>深度 {{ hoverPoint.depth.toFixed(1) }} m</div>
    </div>
    <Teleport to="body">
      <section v-if="editorOpen && !editorMinimized" ref="editorEl" class="ssp-editor-window" :style="editorStyle" aria-label="自定义声速剖面编辑器">
        <header @pointerdown="startEditorDrag">
          <span>自定义声速剖面</span>
          <div @pointerdown.stop>
            <button type="button" title="最小化" aria-label="最小化自定义声速剖面编辑器" @click="editorMinimized = true">−</button>
            <button type="button" title="关闭" aria-label="关闭自定义声速剖面编辑器" @click="closeEditor">×</button>
          </div>
        </header>
        <div class="ssp-editor-body">
          <p>第一行为表头；从第二行起每行一组深度 Z 与声速 C（m/s），可用空格、逗号或 Tab 分隔，至少两行有效数据。</p>
          <div class="ssp-editor-actions">
            <button type="button" @click="loadLocalProfile">载入本地</button>
            <button type="button" @click="clearEditor">清空</button>
            <button type="button" class="primary" @click="applyEditor">应用</button>
          </div>
          <div class="ssp-editor-input">
            <pre ref="editorHighlightEl" aria-hidden="true"><span
              v-for="line in editorHighlightedLines" :key="line.number"
              class="ssp-editor-line" :class="{ error: line.number === editorErrorLine }"
            ><i>{{ line.number }}</i><span v-if="line.header" class="header">{{ line.text || ' ' }}</span><template v-else><span>{{ line.leading }}</span><b class="depth">{{ line.depth }}</b><span>{{ line.separator }}</span><b class="speed">{{ line.speed }}</b><span>{{ line.trailing || (!line.depth ? ' ' : '') }}</span></template></span></pre>
            <textarea v-model="editorText" wrap="off" spellcheck="false" aria-label="自定义声速剖面数据"
              @input="onEditorInput" @scroll="syncEditorHighlight"></textarea>
          </div>
          <footer :class="{ error: editorError }">{{ editorError || editorStatus }}</footer>
        </div>
        <span class="ssp-editor-resize-handle" aria-hidden="true"></span>
      </section>
      <button v-if="editorOpen && editorMinimized" type="button" class="ssp-editor-restore" @click="editorMinimized = false">
        <span>自定义声速剖面</span><b>恢复</b>
      </button>
    </Teleport>
  </div>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { formatCoordPair } from '@/utils/coordinateFormat.js'

const props = defineProps({
  profile: { type: Object, default: null },
  localProfile: { type: Object, default: null },
  readoutEnabled: { type: Boolean, default: false },
  sourceLon: { type: Number, default: NaN },
  sourceLat: { type: Number, default: NaN },
  seabedDepth: { type: Number, default: NaN },
  fieldMaxDepth: { type: Number, default: NaN },
  coordinateFormat: { type: String, default: 'DD' },
  bottomTypeSegments: { type: Array, default: () => [] },
  bottomTypeState: { type: String, default: 'idle' },
  sourceMode: { type: String, default: 'local' },
  customProfile: { type: Object, default: null },
  fetchedProfile: { type: Object, default: null },
  running: { type: Boolean, default: false },
  profileTime: { type: String, default: '' },
  fetching: { type: Boolean, default: false },
  fetchError: { type: String, default: '' },
  controlsHidden: { type: Boolean, default: false },
  batchEnabled: { type: Boolean, default: false },
  runParams: { type: Object, default: null },
  exportReady: { type: Boolean, default: false },
  exporting: { type: Boolean, default: false },
})
const emit = defineEmits(['source-change', 'apply-custom', 'run-profile', 'fetch-profile', 'export-results'])

const PLOT_LEFT = 38
const PLOT_TOP = 38
const PLOT_WIDTH = 224
const PLOT_HEIGHT = 280
const PLOT_RIGHT = PLOT_LEFT + PLOT_WIDTH
const PLOT_BOTTOM = PLOT_TOP + PLOT_HEIGHT
const TICK_COUNT = 5

let uidSeed = 0
const clipId = `ssp-clip-${++uidSeed}-${Math.random().toString(36).slice(2, 7)}`

const containerEl = ref(null)
const svgEl = ref(null)
const nativeCopyCanvas = ref(null)
let nativeCopyObserver = null
let nativeCopyRaf = 0
let nativeCopyToken = 0
const hoverPoint = ref(null)
const editorEl = ref(null)
const editorOpen = ref(false)
const editorMinimized = ref(false)
const editorText = ref('')
const editorError = ref('')
const editorErrorLine = ref(0)
const editorStatus = ref('')
const editorHighlightEl = ref(null)
const selectedTime = ref('')
const localVisible = ref(true)
const customVisible = ref(true)
const fetchedVisible = ref(true)
const settingsOpen = ref(false)
const settings = reactive({
  coordX: 0,
  coordY: 0,
  srcDepth: 0,
  frequency: 100,
  range: 10,
  grazingAngleMin: -45,
  grazingAngleMax: 45,
  lineCount: 10,
  sector: 4,
})
const editorPosition = reactive({ left: null, top: 120 })
const editorStyle = computed(() => ({
  left: editorPosition.left == null ? 'calc(100vw - 660px)' : `${editorPosition.left}px`,
  top: `${editorPosition.top}px`,
}))

function timeInputValue(value) {
  const text = String(value || '').trim().replace(' ', 'T')
  const match = text.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/)
  return match?.[1] || ''
}

watch(() => props.profileTime, (value) => {
  const next = timeInputValue(value)
  if (next) selectedTime.value = next
}, { immediate: true })

watch(() => props.runParams, (value) => {
  if (!value || typeof value !== 'object') return
  for (const key of Object.keys(settings)) {
    const number = Number(value[key])
    if (Number.isFinite(number)) settings[key] = number
  }
}, { immediate: true, deep: true })

function fetchProfile() {
  if (!selectedTime.value || props.fetching) return
  emit('fetch-profile', {
    time: selectedTime.value.length === 16 ? `${selectedTime.value}:00` : selectedTime.value,
    lon: Number(props.sourceLon),
    lat: Number(props.sourceLat),
  })
}

function profilePoints(profile) {
  return (profile?.depth || [])
  .map((depth, i) => ({ depth: Number(depth), speed: Number(profile?.speed?.[i]) }))
  .filter((p) => Number.isFinite(p.depth) && Number.isFinite(p.speed) && p.speed > 0)
  .sort((a, b) => a.depth - b.depth)
}

const localAllPoints = computed(() => profilePoints(props.localProfile || (props.sourceMode === 'local' ? props.profile : null)))
const customAllPoints = computed(() => profilePoints(props.customProfile))
const fetchedAllPoints = computed(() => profilePoints(props.fetchedProfile))
const rawSeriesPoints = computed(() => [...localAllPoints.value, ...customAllPoints.value, ...fetchedAllPoints.value])
const hasProfileData = computed(() => rawSeriesPoints.value.length > 0)

function paddedFieldDepth(value) {
  const depth = Number(value)
  return Number.isFinite(depth) && depth > 0 ? (Math.ceil(depth / 100) + 1) * 100 : NaN
}

const profileTargetDepth = computed(() => {
  const fieldDepth = paddedFieldDepth(props.fieldMaxDepth)
  if (Number.isFinite(fieldDepth)) return fieldDepth
  return rawSeriesPoints.value.length ? Math.max(...rawSeriesPoints.value.map(point => point.depth)) : NaN
})

function extendProfileToDepth(list, targetDepth) {
  if (!list.length || !Number.isFinite(targetDepth)) return list
  const last = list[list.length - 1]
  if (last.depth >= targetDepth - 1e-9) return list
  const previous = list.length > 1 ? list[list.length - 2] : last
  const depthDelta = last.depth - previous.depth
  const gradient = depthDelta > 0 ? (last.speed - previous.speed) / depthDelta : 0
  const speed = clamp(last.speed + (targetDepth - last.depth) * gradient, 1400, 1700)
  return [...list, { depth: targetDepth, speed }]
}

// 后端返回的本地剖面是声源位置处、覆盖整个声场计算深度的 SSP，不能按声源点
// 局部海深截断，否则深海区域使用的剖面会被隐藏。
const localPoints = computed(() => extendProfileToDepth(localAllPoints.value, profileTargetDepth.value))
const customPoints = computed(() => extendProfileToDepth(customAllPoints.value, profileTargetDepth.value))
const fetchedPoints = computed(() => extendProfileToDepth(fetchedAllPoints.value, profileTargetDepth.value))
const allSeriesPoints = computed(() => [...localPoints.value, ...customPoints.value, ...fetchedPoints.value])
const points = computed(() => [
  ...(localVisible.value ? localPoints.value : []),
  ...(customVisible.value ? customPoints.value : []),
  ...(fetchedVisible.value ? fetchedPoints.value : []),
])

watch(() => props.fetchedProfile, (profile) => {
  if (profilePoints(profile).length) fetchedVisible.value = true
})

const fullDomain = computed(() => {
  const list = allSeriesPoints.value
  if (!list.length) return { speedMin: 0, speedMax: 10, depthMin: 0, depthMax: 1 }
  const rawMinSpeed = Math.min(...list.map((p) => p.speed))
  const rawMaxSpeed = Math.max(...list.map((p) => p.speed))
  const rawSpeedSpan = Math.max(5, rawMaxSpeed - rawMinSpeed)
  const speedPadding = rawSpeedSpan * 0.2
  const minSpeed = Math.floor((rawMinSpeed - speedPadding) / 5) * 5
  const maxSpeed = Math.max(minSpeed + 10, Math.ceil((rawMaxSpeed + speedPadding) / 5) * 5)
  const profileMaxDepth = Math.max(1, ...list.map((p) => p.depth))
  const fieldDepth = paddedFieldDepth(props.fieldMaxDepth)
  const maxDepth = Number.isFinite(fieldDepth) ? fieldDepth : profileMaxDepth
  return { speedMin: minSpeed, speedMax: maxSpeed, depthMin: 0, depthMax: maxDepth }
})

const view = reactive({ ...fullDomain.value })

watch([allSeriesPoints, () => props.fieldMaxDepth], () => {
  Object.assign(view, fullDomain.value)
  hoverPoint.value = null
}, { immediate: true })

watch(() => props.readoutEnabled, (enabled) => {
  if (!enabled) hoverPoint.value = null
})

function normalizeDepthRange(changed) {
  const full = fullDomain.value
  let minimum = Number(view.depthMin)
  let maximum = Number(view.depthMax)
  if (!Number.isFinite(minimum)) minimum = full.depthMin
  if (!Number.isFinite(maximum)) maximum = full.depthMax
  minimum = clamp(minimum, full.depthMin, full.depthMax)
  maximum = clamp(maximum, full.depthMin, full.depthMax)
  if (maximum - minimum < 0.1) {
    if (changed === 'min') minimum = Math.max(full.depthMin, maximum - 0.1)
    else maximum = Math.min(full.depthMax, minimum + 0.1)
  }
  view.depthMin = minimum
  view.depthMax = maximum
  hoverPoint.value = null
}

function runProfile() {
  if (props.batchEnabled) {
    const visibleProfiles = [
      localVisible.value && localPoints.value.length ? 'local' : '',
      customVisible.value && customPoints.value.length ? 'custom' : '',
      fetchedVisible.value && fetchedPoints.value.length ? 'fetched' : '',
    ].filter(Boolean)
    emit('run-profile', {
      batch: true,
      params: { ...settings },
      visibleProfiles,
      profiles: {
        local: props.localProfile || props.profile,
        custom: props.customProfile,
        fetched: props.fetchedProfile,
      },
    })
    return
  }
  const source = customVisible.value && customPoints.value.length ? 'custom' : 'local'
  emit('run-profile', source)
}

const EDITOR_HEADER = '#z/depth(m)\tSpeed of sound (m/s)'

function profileToText(profile) {
  const depths = Array.isArray(profile?.depth) ? profile.depth : []
  const speeds = Array.isArray(profile?.speed) ? profile.speed : []
  const rows = depths.map((depth, index) => `${Number(depth).toFixed(2)}\t${Number(speeds[index]).toFixed(3)}`)
  return [EDITOR_HEADER, ...rows].join('\n')
}

function loadLocalProfile() {
  editorText.value = profileToText(props.localProfile)
  editorError.value = ''
  editorErrorLine.value = 0
  const count = props.localProfile?.depth?.length || 0
  editorStatus.value = count ? `已载入 ${count} 行本地数据` : '当前没有可载入的本地数据'
}

function clearEditor() {
  editorText.value = EDITOR_HEADER
  editorError.value = ''
  editorErrorLine.value = 0
  editorStatus.value = ''
}

function openEditor() {
  editorOpen.value = true
  editorMinimized.value = false
  editorError.value = ''
  editorErrorLine.value = 0
  editorStatus.value = ''
  if (!editorText.value) editorText.value = profileToText(props.customProfile || props.profile)
}

function closeEditor() {
  stopEditorDrag()
  editorOpen.value = false
  editorMinimized.value = false
}

const editorHighlightedLines = computed(() => editorText.value.split(/\r?\n/).map((text, index) => {
  const number = index + 1
  if (number === 1) return { number, header: true, text }
  const match = text.match(/^(\s*)([^\s,，]*)([\s,，]*)([^\s,，]*)(.*)$/)
  return {
    number,
    header: false,
    leading: match?.[1] || '',
    depth: match?.[2] || '',
    separator: match?.[3] || '',
    speed: match?.[4] || '',
    trailing: match?.[5] || '',
  }
}))

function syncEditorHighlight(event) {
  const highlight = editorHighlightEl.value
  if (!highlight) return
  highlight.scrollTop = event?.target?.scrollTop || 0
  highlight.scrollLeft = event?.target?.scrollLeft || 0
}

function onEditorInput(event) {
  editorError.value = ''
  editorErrorLine.value = 0
  editorStatus.value = ''
  syncEditorHighlight(event)
}

function editorParseError(message, lineNumber = 0) {
  const error = new Error(message)
  error.lineNumber = lineNumber
  return error
}

function parseEditorProfile() {
  const rows = editorText.value.split(/\r?\n/).slice(1)
  const parsed = []
  rows.forEach((raw, index) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const values = line.split(/[\s,，]+/).filter(Boolean)
    const lineNumber = index + 2
    if (values.length < 2) throw editorParseError(`第 ${lineNumber} 行需要深度和声速两个数值`, lineNumber)
    const depth = Number(values[0])
    const speed = Number(values[1])
    if (!Number.isFinite(depth) || depth < 0) throw editorParseError(`第 ${lineNumber} 行深度无效`, lineNumber)
    if (!Number.isFinite(speed) || speed <= 0) throw editorParseError(`第 ${lineNumber} 行声速无效`, lineNumber)
    parsed.push({ depth, speed, lineNumber })
  })
  if (parsed.length < 2) throw new Error('至少需要两行有效数据')
  parsed.sort((a, b) => a.depth - b.depth)
  for (let index = 1; index < parsed.length; index += 1) {
    if (parsed[index].depth <= parsed[index - 1].depth) {
      const lineNumber = parsed[index].lineNumber
      throw editorParseError(`第 ${lineNumber} 行深度与第 ${parsed[index - 1].lineNumber} 行重复，深度必须唯一且严格递增`, lineNumber)
    }
  }
  return { depth: parsed.map(item => item.depth), speed: parsed.map(item => item.speed) }
}

function applyEditor() {
  try {
    const profile = parseEditorProfile()
    emit('apply-custom', profile)
    customVisible.value = true
    editorError.value = ''
    editorErrorLine.value = 0
    editorStatus.value = `已应用 ${profile.depth.length} 行自定义数据`
  } catch (error) {
    editorError.value = error?.message || String(error)
    editorErrorLine.value = Number(error?.lineNumber) || 0
  }
}

let editorDrag = null
function startEditorDrag(event) {
  if (event.button !== 0 || event.target.closest('button')) return
  const rect = editorEl.value?.getBoundingClientRect()
  if (!rect) return
  editorPosition.left = rect.left
  editorPosition.top = rect.top
  editorDrag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top }
  window.addEventListener('pointermove', moveEditorDrag)
  window.addEventListener('pointerup', stopEditorDrag)
  window.addEventListener('pointercancel', stopEditorDrag)
  event.preventDefault()
}

function moveEditorDrag(event) {
  if (!editorDrag) return
  const width = editorEl.value?.offsetWidth || 330
  const height = editorEl.value?.offsetHeight || 300
  editorPosition.left = clamp(editorDrag.left + event.clientX - editorDrag.x, 8, Math.max(8, window.innerWidth - width - 8))
  editorPosition.top = clamp(editorDrag.top + event.clientY - editorDrag.y, 8, Math.max(8, window.innerHeight - height - 8))
}

function stopEditorDrag() {
  editorDrag = null
  window.removeEventListener('pointermove', moveEditorDrag)
  window.removeEventListener('pointerup', stopEditorDrag)
  window.removeEventListener('pointercancel', stopEditorDrag)
}

onBeforeUnmount(stopEditorDrag)

const speedSpan = computed(() => Math.max(1e-9, view.speedMax - view.speedMin))
const depthSpan = computed(() => Math.max(1e-9, view.depthMax - view.depthMin))

const hasCoords = computed(() => Number.isFinite(Number(props.sourceLon)) && Number.isFinite(Number(props.sourceLat)))
const coordText = computed(() => formatCoordPair(props.sourceLat, props.sourceLon, props.coordinateFormat))

const zoomed = computed(() => {
  const f = fullDomain.value
  return view.speedMin > f.speedMin + 1e-6 || view.speedMax < f.speedMax - 1e-6
    || view.depthMin > f.depthMin + 1e-6 || view.depthMax < f.depthMax - 1e-6
})

const zoomFactor = computed(() => {
  const f = fullDomain.value
  const speedFactor = (f.speedMax - f.speedMin) / speedSpan.value
  const depthFactor = (f.depthMax - f.depthMin) / depthSpan.value
  return Math.max(1, speedFactor, depthFactor)
})

function tickDigits(step) {
  if (step >= 10) return 0
  if (step >= 1) return 1
  return 2
}

function axisValueLabel(value, step) {
  const digits = tickDigits(step)
  return Number(Number(value).toFixed(digits)).toString()
}

const speedTicks = computed(() => {
  const step = speedSpan.value / (TICK_COUNT - 1)
  return Array.from({ length: TICK_COUNT }, (_, i) => {
    const value = view.speedMin + step * i
    return { value, x: PLOT_LEFT + (PLOT_WIDTH * i) / (TICK_COUNT - 1), label: axisValueLabel(value, step) }
  })
})

const depthTicks = computed(() => {
  const step = depthSpan.value / (TICK_COUNT - 1)
  return Array.from({ length: TICK_COUNT }, (_, i) => {
    const value = view.depthMin + step * i
    return { value, y: PLOT_TOP + (PLOT_HEIGHT * i) / (TICK_COUNT - 1), label: axisValueLabel(value, step) }
  })
})

function pointCoord(point) {
  return {
    x: PLOT_LEFT + ((point.speed - view.speedMin) / speedSpan.value) * PLOT_WIDTH,
    y: PLOT_TOP + ((point.depth - view.depthMin) / depthSpan.value) * PLOT_HEIGHT,
  }
}

function pointsToPolyline(list) {
  return list.map((point) => {
  const coord = pointCoord(point)
  return `${coord.x},${coord.y}`
  }).join(' ')
}
const localPolyline = computed(() => pointsToPolyline(localPoints.value))
const customPolyline = computed(() => pointsToPolyline(customPoints.value))
const fetchedPolyline = computed(() => pointsToPolyline(fetchedPoints.value))

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function inPlot(loc) {
  return loc && loc.x >= PLOT_LEFT && loc.x <= PLOT_RIGHT && loc.y >= PLOT_TOP && loc.y <= PLOT_BOTTOM
}

function eventToSvg(event) {
  const svg = svgEl.value
  if (!svg || typeof svg.createSVGPoint !== 'function') return null
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const local = point.matrixTransform(ctm.inverse())
  return { x: local.x, y: local.y }
}

function svgToClient(coord) {
  const svg = svgEl.value
  if (!svg || typeof svg.createSVGPoint !== 'function') return null
  const point = svg.createSVGPoint()
  point.x = coord.x
  point.y = coord.y
  const screen = point.matrixTransform(svg.getScreenCTM())
  return { x: screen.x, y: screen.y }
}

function applyZoom(factor, anchorX, anchorY) {
  const full = fullDomain.value
  const currentSpeedSpan = speedSpan.value
  const currentDepthSpan = depthSpan.value
  const fullSpeedSpan = full.speedMax - full.speedMin
  const fullDepthSpan = full.depthMax - full.depthMin
  const nextSpeedSpan = clamp(currentSpeedSpan * factor, fullSpeedSpan / 40, fullSpeedSpan)
  const nextDepthSpan = clamp(currentDepthSpan * factor, fullDepthSpan / 40, fullDepthSpan)
  const anchorSpeed = view.speedMin + currentSpeedSpan * anchorX
  const anchorDepth = view.depthMin + currentDepthSpan * anchorY

  let speedMin = anchorSpeed - nextSpeedSpan * anchorX
  speedMin = clamp(speedMin, full.speedMin, full.speedMax - nextSpeedSpan)
  let depthMin = anchorDepth - nextDepthSpan * anchorY
  depthMin = clamp(depthMin, full.depthMin, full.depthMax - nextDepthSpan)

  view.speedMin = speedMin
  view.speedMax = speedMin + nextSpeedSpan
  view.depthMin = depthMin
  view.depthMax = depthMin + nextDepthSpan
}

function onWheel(event) {
  const loc = eventToSvg(event)
  if (!inPlot(loc)) return
  const anchorX = clamp((loc.x - PLOT_LEFT) / PLOT_WIDTH, 0, 1)
  const anchorY = clamp((loc.y - PLOT_TOP) / PLOT_HEIGHT, 0, 1)
  const factor = event.deltaY < 0 ? 0.82 : 1.22
  applyZoom(factor, anchorX, anchorY)
  updateHover(loc)
}

let dragState = null

function onPointerDown(event) {
  if (event.button !== 0) return
  const loc = eventToSvg(event)
  if (!inPlot(loc)) return
  dragState = {
    x: loc.x,
    y: loc.y,
    speedMin: view.speedMin,
    speedMax: view.speedMax,
    depthMin: view.depthMin,
    depthMax: view.depthMax,
  }
  svgEl.value?.setPointerCapture?.(event.pointerId)
  event.preventDefault()
}

function onPointerMove(event) {
  const loc = eventToSvg(event)
  if (!loc) return
  if (dragState) {
    const full = fullDomain.value
    const speedRange = dragState.speedMax - dragState.speedMin
    const depthRange = dragState.depthMax - dragState.depthMin
    const speedMin = clamp(
      dragState.speedMin - ((loc.x - dragState.x) / PLOT_WIDTH) * speedRange,
      full.speedMin,
      full.speedMax - speedRange,
    )
    const depthMin = clamp(
      dragState.depthMin - ((loc.y - dragState.y) / PLOT_HEIGHT) * depthRange,
      full.depthMin,
      full.depthMax - depthRange,
    )
    view.speedMin = speedMin
    view.speedMax = speedMin + speedRange
    view.depthMin = depthMin
    view.depthMax = depthMin + depthRange
    hoverPoint.value = null
    return
  }
  updateHover(loc)
}

function updateHover(loc) {
  if (!props.readoutEnabled || !points.value.length || !inPlot(loc)) {
    hoverPoint.value = null
    return
  }
  let best = null
  let bestDistance = Infinity
  const series = [
    ...(localVisible.value ? [{ label: '本地', color: '#00e2cf', points: localPoints.value }] : []),
    ...(customVisible.value ? [{ label: '自定义', color: '#ffb454', points: customPoints.value }] : []),
    ...(fetchedVisible.value ? [{ label: '获取', color: '#a78bfa', points: fetchedPoints.value }] : []),
  ]
  for (const item of series) for (const point of item.points) {
    const coord = pointCoord(point)
    const dx = coord.x - loc.x
    const dy = coord.y - loc.y
    const distance = dx * dx + dy * dy
    if (distance < bestDistance) {
      bestDistance = distance
      best = { point, coord, label: item.label, color: item.color }
    }
  }
  const threshold = 18
  if (!best || bestDistance > threshold * threshold) {
    hoverPoint.value = null
    return
  }
  const client = svgToClient(best.coord)
  const container = containerEl.value
  let tipLeft = 0
  let tipTop = 0
  if (client && container) {
    const rect = container.getBoundingClientRect()
    const width = container.clientWidth
    const height = container.clientHeight
    const pointLeft = client.x - rect.left
    const pointTop = client.y - rect.top
    const tooltipWidth = 132
    const tooltipHeight = 60
    const markerGap = 14
    tipLeft = pointLeft + markerGap
    if (tipLeft + tooltipWidth > width - 4) tipLeft = pointLeft - tooltipWidth - markerGap
    tipLeft = clamp(tipLeft, 4, Math.max(4, width - tooltipWidth - 4))
    tipTop = clamp(pointTop - tooltipHeight / 2, 4, Math.max(4, height - tooltipHeight - 4))
  }
  hoverPoint.value = {
    x: best.coord.x,
    y: best.coord.y,
    speed: best.point.speed,
    depth: best.point.depth,
    label: best.label,
    color: best.color,
    tipLeft,
    tipTop,
  }
}

function onPointerUp(event) {
  if (!dragState) return
  dragState = null
  svgEl.value?.releasePointerCapture?.(event.pointerId)
  const loc = eventToSvg(event)
  if (loc) updateHover(loc)
}

function onPointerCancel() {
  dragState = null
}

function onPointerLeave() {
  hoverPoint.value = null
}

function resetZoom() {
  Object.assign(view, fullDomain.value)
  hoverPoint.value = null
}

function inlineSvgStyles(source, clone) {
  const sourceNodes = [source, ...source.querySelectorAll('*')]
  const cloneNodes = [clone, ...clone.querySelectorAll('*')]
  const properties = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font', 'font-family', 'font-size', 'font-weight']
  sourceNodes.forEach((node, index) => {
    const target = cloneNodes[index]
    if (!target) return
    const style = getComputedStyle(node)
    properties.forEach(property => target.style.setProperty(property, style.getPropertyValue(property)))
  })
}

async function refreshNativeCopyCanvas() {
  const token = ++nativeCopyToken
  await nextTick()
  const source = svgEl.value
  const canvas = nativeCopyCanvas.value
  if (!source || !canvas) return
  const rect = source.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const clone = source.cloneNode(true)
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(rect.width * ratio))
  clone.setAttribute('height', String(rect.height * ratio))
  inlineSvgStyles(source, clone)
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const image = new Image()
  image.onload = () => {
    URL.revokeObjectURL(url)
    if (token !== nativeCopyToken || !nativeCopyCanvas.value) return
    canvas.width = Math.max(1, Math.round(rect.width * ratio))
    canvas.height = Math.max(1, Math.round(rect.height * ratio))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#041321'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  }
  image.onerror = () => URL.revokeObjectURL(url)
  image.src = url
}

function scheduleNativeCopyCanvas() {
  if (nativeCopyRaf) cancelAnimationFrame(nativeCopyRaf)
  nativeCopyRaf = requestAnimationFrame(() => {
    nativeCopyRaf = 0
    void refreshNativeCopyCanvas()
  })
}

function forwardNativeCanvasEvent(event) {
  // 右键保留给这个 canvas，浏览器因此显示原生“图片另存为/复制图片”。
  if (event.type === 'pointerdown' && event.button === 2) {
    scheduleNativeCopyCanvas()
    return
  }
  const svg = svgEl.value
  if (!svg) return
  const init = {
    bubbles: true, cancelable: true, view: window,
    clientX: event.clientX, clientY: event.clientY,
    screenX: event.screenX, screenY: event.screenY,
    button: event.button, buttons: event.buttons,
    ctrlKey: event.ctrlKey, shiftKey: event.shiftKey,
    altKey: event.altKey, metaKey: event.metaKey,
  }
  let forwarded
  if (event.type === 'wheel') {
    forwarded = new WheelEvent('wheel', { ...init, deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode })
  } else if (event.type === 'dblclick') {
    forwarded = new MouseEvent('dblclick', init)
  } else {
    forwarded = new PointerEvent(event.type, { ...init, pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary })
  }
  svg.dispatchEvent(forwarded)
}

watch(() => [
  localPolyline.value,
  customPolyline.value,
  fetchedPolyline.value,
  speedTicks.value,
  depthTicks.value,
  localVisible.value,
  customVisible.value,
  fetchedVisible.value,
  hoverPoint.value,
], scheduleNativeCopyCanvas, { flush: 'post' })

onMounted(() => {
  scheduleNativeCopyCanvas()
  if (typeof ResizeObserver !== 'undefined' && svgEl.value) {
    nativeCopyObserver = new ResizeObserver(scheduleNativeCopyCanvas)
    nativeCopyObserver.observe(svgEl.value)
  }
})

onBeforeUnmount(() => {
  nativeCopyToken += 1
  if (nativeCopyRaf) cancelAnimationFrame(nativeCopyRaf)
  nativeCopyRaf = 0
  nativeCopyObserver?.disconnect()
  nativeCopyObserver = null
})
</script>
<style scoped>
.ssp-chart { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; box-sizing: border-box; overflow: hidden; background: #041321; padding: 8px; }
.ssp-toolbar { flex: 0 0 auto; display: grid; gap: 7px; padding: 1px 2px 8px; border-bottom: 1px solid #183344; }
.ssp-depth-range { display: grid; grid-template-columns: 12px 66px 12px 66px 12px; align-items: center; justify-content: start; gap: 4px; color: #779caf; font: 9px ui-monospace, monospace; }
.ssp-depth-range input { min-width: 0; width: 66px; height: 22px; padding: 0 5px; box-sizing: border-box; color: #cfe7ef; border: 1px solid #28546a; border-radius: 3px; background: #092033; outline: 0; font: 9px ui-monospace, monospace; appearance: textfield; }
.ssp-depth-range input:focus { border-color: #2f8392; }
.ssp-depth-range input::-webkit-inner-spin-button { appearance: none; }
.ssp-depth-range i,.ssp-depth-range em { color: #668a9d; text-align: center; font-style: normal; }
.ssp-time-row { display: grid; grid-template-columns: 158px auto; justify-content: start; gap: 6px; }
.ssp-time-row input { min-width: 0; width: 158px; height: 24px; padding: 0 6px; box-sizing: border-box; color: #cfe7ef; color-scheme: dark; border: 1px solid #28546a; border-radius: 3px; background: #092033; outline: 0; font: 9px ui-monospace,monospace; }
.ssp-time-row input:focus { border-color: #2f8392; }
.ssp-time-row button { min-width: 44px; height: 24px; padding: 0 8px; color: #86f0d3; border: 1px solid #247b6d; border-radius: 3px; background: #123b38; cursor: pointer; font-size: 9px; }
.ssp-time-row button:disabled { opacity: .45; cursor: default; }
.ssp-fetch-error { margin: -2px 0 0; color: #ef8c98; font: 8px/1.35 ui-monospace,monospace; }
.ssp-editor-actions button { height: 24px; padding: 0 9px; color: #a9c6d2; border: 1px solid #315267; border-radius: 3px; background: #12283a; cursor: pointer; font-size: 9px; }
.ssp-editor-actions button:hover { border-color: #3b7289; background: #173247; }
.ssp-series-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-height: 24px; }
.ssp-legend-heading { flex-basis: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #abc8d4; font-size: 9px; }
.ssp-legend-heading b { font-weight: 500; }
.ssp-legend-heading em { min-width: 0; overflow: hidden; color: #7398aa; font: 8px ui-monospace,monospace; font-style: normal; text-overflow: ellipsis; white-space: nowrap; }
.ssp-series-legend button { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 7px; color: #6f8996; border: 1px solid #263f50; border-radius: 3px; background: #091a29; cursor: pointer; font-size: 9px; }
.ssp-series-legend button.active { color: #c8dce5; border-color: #365c70; background: #102638; }
.ssp-series-legend button:disabled { opacity: .35; cursor: default; }
.ssp-series-legend i { width: 14px; height: 2px; background: currentColor; }
.ssp-series-legend i.local { color: #00e2cf; }
.ssp-series-legend i.custom { color: #ffb454; }
.ssp-series-legend i.fetched { color: #a78bfa; }
.ssp-series-legend button.edit { color: #a9c6d2; }
.ssp-series-legend button.settings { width: 24px; padding: 0; justify-content: center; color: #9bb3c1; }
.ssp-series-legend button.settings.active { color: #55e7dc; border-color: #247b6d; background: #123b38; }
.ssp-series-legend button.settings svg { width: 15px; height: 15px; }
.ssp-series-legend button.run { color: #86f0d3; border-color: #247b6d; background: #123b38; }
.ssp-series-legend button.run i { width: auto; height: auto; color: inherit; background: none; font-style: normal; }
.ssp-series-legend button.export { color: #9fb8c5; }
.ssp-run-settings { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 8px; padding: 7px; border: 1px solid #1f4658; border-radius: 4px; background: #071a29; }
.ssp-run-settings label { display: grid; grid-template-columns: 48px minmax(0,1fr) 24px; align-items: center; gap: 4px; color: #8eafbd; font-size: 8px; }
.ssp-run-settings label:nth-child(-n+2),.ssp-run-settings label:nth-child(8),.ssp-run-settings label:nth-child(9) { grid-template-columns: 48px minmax(0,1fr); }
.ssp-run-settings input { width: 100%; min-width: 0; height: 22px; box-sizing: border-box; padding: 0 5px; color: #d4e9f0; border: 1px solid #28546a; border-radius: 3px; background: #092033; outline: 0; font: 9px ui-monospace,monospace; }
.ssp-run-settings input:focus { border-color: #2f8392; }
.ssp-run-settings em { color: #668a9d; font-style: normal; font-size: 8px; }
.ssp-plot { position: relative; flex: 1 1 auto; width: 100%; min-height: 0; overflow: hidden; }
.ssp-plot svg { width: 100%; height: 100%; min-height: 0; display: block; max-height: none; cursor: crosshair; touch-action: none; }
.ssp-native-copy-canvas { position: absolute; z-index: 5; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: auto; }
.ssp-chart.controls-hidden { display: flex; width: 100%; height: 100%; min-height: 0; box-sizing: border-box; padding: 0; }
.ssp-chart.controls-hidden .ssp-plot { flex: 1 1 auto; width: 100%; height: 100%; min-width: 0; min-height: 0; }
.ssp-chart.controls-hidden svg { width: 100%; height: 100%; min-width: 0; min-height: 0; max-height: none; }
.ssp-chart.is-zoomed svg { cursor: grab; }
.ssp-chart.is-zoomed svg:active { cursor: grabbing; }
.ssp-chart text { fill: #9dc9dc; font: 9px monospace; }
.ssp-chart line { stroke: #1b3445; stroke-width: 1; }
.ssp-empty { min-height: 180px; display: grid; place-items: center; color: #85a6bb; font-size: 12px; }
.ssp-zoom-reset { position: absolute; z-index: 7; top: 42px; right: 38px; display: inline-flex; align-items: center; gap: 3px; padding: 2px 5px; border: 1px solid rgba(0, 226, 207, 0.55); border-radius: 4px; background: rgba(4, 19, 33, 0.86); color: #7be9df; font: 9px ui-monospace, monospace; cursor: pointer; }
.ssp-zoom-reset:hover { border-color: #00e2cf; color: #d7fffb; }
.ssp-zoom-reset i { font-style: normal; font-size: 10px; }
.ssp-tooltip { position: absolute; z-index: 3; min-width: 108px; padding: 5px 7px; border: 1px solid rgba(0, 226, 207, 0.45); border-radius: 5px; background: rgba(2, 6, 23, 0.94); color: #d9fbff; font: 10px ui-monospace, monospace; line-height: 1.55; pointer-events: none; box-shadow: 0 6px 18px rgba(0, 12, 24, 0.55); }
.ssp-hint { position: absolute; left: 12px; bottom: 10px; color: #577a90; font: 8px ui-monospace, monospace; pointer-events: none; }
.ssp-editor-window { position: fixed; z-index: 10020; display: flex; flex-direction: column; width: 330px; height: 330px; min-width: 280px; min-height: 240px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: hidden; resize: both; color: #aec8d5; border: 1px solid #31566b; border-radius: 5px; background: #071523; box-shadow: 0 12px 28px rgba(0,8,18,.55); font-family: 'Microsoft YaHei',sans-serif; }
.ssp-editor-window > header { display: flex; align-items: center; justify-content: space-between; height: 31px; padding: 0 5px 0 10px; color: #c7dbe5; border-bottom: 1px solid #28495d; background: #102638; cursor: move; font-size: 10px; }
.ssp-editor-window > header div { display: flex; }
.ssp-editor-window > header button { width: 26px; height: 25px; padding: 0; color: #91acba; border: 0; background: transparent; cursor: pointer; font-size: 17px; }
.ssp-editor-window > header button:hover { color: #e3f1f6; background: #19384d; }
.ssp-editor-body { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; padding: 9px; }
.ssp-editor-body p { margin: 0 0 8px; color: #7899a8; font-size: 8px; line-height: 1.5; }
.ssp-editor-actions { display: flex; gap: 6px; margin-bottom: 7px; }
.ssp-editor-actions .primary { margin-left: auto; color: #9de0d6; border-color: #2b766f; background: #143a3c; }
.ssp-editor-input { position: relative; flex: 1 1 auto; width: 100%; min-height: 100px; overflow: hidden; border: 1px solid #28495d; border-radius: 3px; background: #030b14; }
.ssp-editor-input:focus-within { border-color: #3a778b; }
.ssp-editor-input pre,.ssp-editor-input textarea { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; box-sizing: border-box; padding: 7px 7px 7px 0; border: 0; outline: 0; font: 12px/1.55 'Times New Roman',Times,serif; tab-size: 4; white-space: pre; }
.ssp-editor-input pre { overflow: hidden; color: #d1e5ed; pointer-events: none; }
.ssp-editor-input textarea { z-index: 1; resize: none; overflow: auto; padding-left: 42px; color: transparent; caret-color: #f8fafc; background: transparent; }
.ssp-editor-input textarea::selection { color: transparent; background: rgba(69,159,191,.38); }
.ssp-editor-line { display: block; min-height: 1.55em; padding-left: 42px; }
.ssp-editor-line > i { display: inline-block; width: 30px; margin-left: -42px; margin-right: 12px; color: #526b7b; font: 10px/1.86 ui-monospace,monospace; text-align: right; font-style: normal; user-select: none; }
.ssp-editor-line .header { color: #95a9b5; }
.ssp-editor-line .depth { color: #f8fafc; font-weight: 400; }
.ssp-editor-line .speed { color: #54d9f2; font-weight: 400; }
.ssp-editor-line.error { background: rgba(239,68,68,.13); }
.ssp-editor-line.error > i { color: #ff626f; font-weight: 700; }
.ssp-editor-body footer { min-height: 14px; padding-top: 5px; color: #62b89d; font: 8px ui-monospace,monospace; }
.ssp-editor-body footer.error { color: #dc8390; }
.ssp-editor-resize-handle { position: absolute; z-index: 4; right: 2px; bottom: 2px; width: 13px; height: 13px; pointer-events: none; background: repeating-linear-gradient(135deg, transparent 0 3px, rgba(92,207,224,.82) 3px 4px); clip-path: polygon(100% 0,100% 100%,0 100%); }
.ssp-editor-restore { position: fixed; z-index: 10020; right: 330px; bottom: 38px; display: flex; align-items: center; gap: 20px; height: 30px; padding: 0 10px; color: #abc5d1; border: 1px solid #31566b; border-radius: 4px; background: #102638; box-shadow: 0 6px 16px rgba(0,8,18,.45); cursor: pointer; font-size: 9px; }
.ssp-editor-restore b { color: #65c9bc; font-weight: 500; }
</style>
