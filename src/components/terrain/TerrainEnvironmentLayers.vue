<template>
  <div class="terrain-env-layers">
    <button v-if="!panelOpen" type="button" class="env-layer-launch" :style="{ top }"
      title="环境特征图层" aria-label="环境特征图层" @click="panelOpen = true">
      <svg class="env-layer-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5" />
      </svg>
      <span>图层</span>
    </button>

    <aside v-else class="env-layer-panel" :style="{ top, maxHeight }" aria-label="环境特征图层">
      <div class="env-layer-head">
        <h3>环境特征图层</h3>
        <button type="button" class="env-layer-close" title="收起" aria-label="收起" @click="panelOpen = false">×</button>
      </div>

      <div class="env-layer-body">
        <section v-for="feature in FEATURES" :key="feature.id" class="env-feature"
          :class="{ open: expanded === feature.id }">
          <div class="env-feature-head">
            <button type="button" class="env-feature-toggle" @click="toggleFeature(feature.id)">
              <i aria-hidden="true">{{ feature.icon }}</i>
              <span class="env-feature-copy">
                <b>{{ feature.label }}</b>
                <small>{{ feature.description }}</small>
              </span>
              <i class="env-feature-chev" aria-hidden="true">›</i>
            </button>
            <label class="env-feature-visible" :title="isLayerFeature(feature.id) ? '显示/隐藏场景图层' : '显示/隐藏查询结果'">
              <input
                v-if="isLayerFeature(feature.id)"
                v-model="environmentFeatureOverlayState.layers[feature.id === 'ocean-front' ? 'oceanFront' : 'mesoscaleEddy']"
                type="checkbox"
                :disabled="!hasLayerPayload(feature.id)"
              />
              <input v-else v-model="resultVisible[feature.id]" type="checkbox" :disabled="!results[feature.id]" />
            </label>
          </div>

          <div v-if="expanded === feature.id" class="env-feature-body">
            <nav v-if="feature.modes.length > 1" class="env-mode-tabs" aria-label="查询范围">
              <button v-for="mode in feature.modes" :key="mode" type="button"
                :class="{ active: activeModes[feature.id] === mode }"
                @click="activeModes[feature.id] = mode">{{ MODE_LABELS[mode] }}</button>
            </nav>

            <div v-if="activeModes[feature.id] === 'point'" class="env-fields two">
              <label>经度<input v-model.number="form.lon" type="number" step="0.0001" /></label>
              <label>纬度<input v-model.number="form.lat" type="number" step="0.0001" /></label>
            </div>

            <div v-else-if="activeModes[feature.id] === 'region'" class="env-fields two">
              <label>西经<input v-model.number="form.west" type="number" step="0.0001" /></label>
              <label>东经<input v-model.number="form.east" type="number" step="0.0001" /></label>
              <label>南纬<input v-model.number="form.south" type="number" step="0.0001" /></label>
              <label>北纬<input v-model.number="form.north" type="number" step="0.0001" /></label>
            </div>

            <label v-else-if="activeModes[feature.id] === 'route'" class="env-route">航线（每行“经度, 纬度”）
              <textarea v-model="form.routeText" rows="3"></textarea>
            </label>

            <div class="env-fields two">
              <label>数据源<input v-model="form.dataSource" type="text" /></label>
              <label>时间<input v-model="form.time" type="text" /></label>
            </div>

            <template v-if="feature.id === 'environment'">
              <div class="env-fields two">
                <label>数据类型<input v-model="form.dataType" type="text" /></label>
                <label v-if="activeModes[feature.id] === 'region'">深度 z<input v-model.number="form.z" type="number" step="1" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'mixed-layer'">
              <div class="env-fields two">
                <label>分析深度<input v-model.number="form.analysisDepth" type="number" min="1" step="10" /></label>
                <label>密度阈值<input v-model.number="form.densityThreshold" type="number" step="0.01" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'waveguide'">
              <div class="env-fields two">
                <label>声源深度<input v-model.number="form.srcDepth" type="number" step="10" /></label>
                <label>最小频率<input v-model.number="form.minFreq" type="number" step="1" /></label>
                <label>最大频率<input v-model.number="form.maxFreq" type="number" step="1" /></label>
                <label>最小角度<input v-model.number="form.minDegree" type="number" step="1" /></label>
                <label>最大角度<input v-model.number="form.maxDegree" type="number" step="1" /></label>
                <label>扫描最小频率<input v-model.number="form.minScanFreq" type="number" step="1" /></label>
                <label>扫描最大频率<input v-model.number="form.maxScanFreq" type="number" step="1" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'ocean-front'">
              <div class="env-fields two">
                <label>数据类型<input v-model="form.frontDataType" type="text" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'eddy'">
              <div class="env-fields two">
                <label>连续天数<input v-model.number="form.dayCount" type="number" min="1" max="366" step="1" /></label>
              </div>
            </template>

            <div class="env-actions">
              <button type="button" class="env-query" :disabled="!!querying" @click="runFeature(feature.id)">
                {{ querying === feature.id ? '查询中…' : '查询' }}
              </button>
              <button v-if="results[feature.id]" type="button" class="env-clear" @click="clearResult(feature.id)">清除结果</button>
            </div>

            <p v-if="errors[feature.id]" class="env-error">{{ errors[feature.id] }}</p>
            <pre v-if="results[feature.id] && resultVisible[feature.id]" class="env-result">{{ results[feature.id] }}</pre>
          </div>
        </section>
      </div>
    </aside>
  </div>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import {
  analyseArcticMixedLayer,
  analyseMesoscaleEddy,
  analyseOceanFront,
  analyseSoundLayer,
  analyseWaveguide,
  getEnvDataRegion,
  getEnvDataRoute,
  getEnvDataStation,
} from '@/api/soundFieldApi.js'
import {
  environmentFeatureOverlayState,
  rememberMesoscaleEddyOverlay,
  rememberOceanFrontOverlay,
} from '@/modules/environment/environmentFeatureOverlayState.js'

const props = defineProps({
  top: { type: String, default: '210px' },
  maxHeight: { type: String, default: 'calc(100% - 230px)' },
  bounds: { type: Object, default: null },
  source: { type: Object, default: null },
})

const MODE_LABELS = Object.freeze({ point: '单点', route: '航线', region: '区域' })
const FEATURES = Object.freeze([
  { id: 'environment', label: '环境查询', icon: '⌖', description: '温盐声速等环境场', modes: ['point', 'region', 'route'] },
  { id: 'mixed-layer', label: '海表混合层', icon: '≋', description: '混合层深度与均值', modes: ['point', 'region'] },
  { id: 'sound-layer', label: '声跃层', icon: '↯', description: '声速梯度跃层识别', modes: ['point', 'region'] },
  { id: 'waveguide', label: '波导特征', icon: '⌁', description: '声道轴与截止频率', modes: ['point'] },
  { id: 'ocean-front', label: '海洋峰', icon: '∿', description: '海洋表层锋区域分析', modes: ['region'] },
  { id: 'eddy', label: '中尺度涡', icon: '◉', description: '涡旋识别与轨迹', modes: ['region'] },
])

const panelOpen = ref(false)
const expanded = ref('')
const querying = ref('')
const results = reactive({})
const errors = reactive({})
const resultVisible = reactive(Object.fromEntries(FEATURES.map(feature => [feature.id, true])))
const activeModes = reactive(Object.fromEntries(
  FEATURES.map(feature => [feature.id, feature.modes[0]]),
))

const form = reactive({
  dataSource: 'HYCOM',
  dataType: 'DT_ENV_SOUND',
  time: '2025-01-02T12:00:00',
  lon: 116,
  lat: 16,
  west: 115,
  south: 15,
  east: 117,
  north: 17,
  z: 0,
  analysisDepth: 200,
  densityThreshold: 0.1,
  srcDepth: 150,
  minFreq: 100,
  maxFreq: 100,
  minDegree: -20,
  maxDegree: 20,
  minScanFreq: 5,
  maxScanFreq: 150,
  frontDataType: 'DT_ENV_TEMP',
  dayCount: 1,
  routeText: '116.0, 16.0\n117.0, 17.0',
})

let boundsReady = false
let sourceReady = false

function normalizeBounds(bounds) {
  const west = Number(bounds?.west)
  const east = Number(bounds?.east)
  const south = Number(bounds?.south)
  const north = Number(bounds?.north)
  if (![west, east, south, north].every(Number.isFinite) || !(east > west) || !(north > south)) return null
  return { west, east, south, north }
}

watch(() => props.bounds, (bounds) => {
  const next = normalizeBounds(bounds)
  if (!next || boundsReady) return
  boundsReady = true
  form.west = Number(next.west.toFixed(4))
  form.east = Number(next.east.toFixed(4))
  form.south = Number(next.south.toFixed(4))
  form.north = Number(next.north.toFixed(4))
  if (!sourceReady) {
    form.lon = Number(((next.west + next.east) / 2).toFixed(4))
    form.lat = Number(((next.south + next.north) / 2).toFixed(4))
  }
  form.routeText = `${next.west.toFixed(3)}, ${next.south.toFixed(3)}\n${next.east.toFixed(3)}, ${next.north.toFixed(3)}`
}, { immediate: true })

watch(() => props.source, (source) => {
  const lon = Number(source?.lon)
  const lat = Number(source?.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  sourceReady = true
  form.lon = Number(lon.toFixed(4))
  form.lat = Number(lat.toFixed(4))
}, { immediate: true })

function toggleFeature(id) {
  expanded.value = expanded.value === id ? '' : id
}

function isLayerFeature(id) {
  return id === 'ocean-front' || id === 'eddy'
}

function hasLayerPayload(id) {
  return id === 'ocean-front'
    ? Boolean(environmentFeatureOverlayState.oceanFront?.payload)
    : Boolean(environmentFeatureOverlayState.mesoscaleEddy?.payload)
}

function apiTime() {
  return String(form.time || '').replace('T', ' ')
}

function basePayload() {
  return { dataSource: form.dataSource, time: apiTime() }
}

function pointPayload() {
  return { coordX: Number(form.lon), coordY: Number(form.lat) }
}

function boundsPayload() {
  const payload = {
    bottomLeftX: Number(form.west),
    bottomLeftY: Number(form.south),
    topRightX: Number(form.east),
    topRightY: Number(form.north),
  }
  if (payload.topRightX < payload.bottomLeftX) payload.topRightX += 360
  if (!(payload.bottomLeftX < payload.topRightX) || !(payload.bottomLeftY < payload.topRightY)) {
    throw new Error('区域范围必须满足左下角小于右上角。')
  }
  return payload
}

function regionBounds() {
  const payload = boundsPayload()
  return {
    west: payload.bottomLeftX,
    south: payload.bottomLeftY,
    east: payload.topRightX,
    north: payload.topRightY,
  }
}

function routePoints() {
  const points = form.routeText.split(/\r?\n/).filter(Boolean).map((line, index) => {
    const [x, y] = line.split(/[,，\s]+/).filter(Boolean).map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`航线第 ${index + 1} 行格式不正确。`)
    return { x, y }
  })
  if (points.length < 2) throw new Error('航线至少需要两个有效点。')
  return points
}

function unwrap(response) {
  return response?.Data?.Units?.[0]?.Response ?? response
}

function regionGrid(maxAxis = 5) {
  const bounds = boundsPayload()
  const points = []
  for (let row = 0; row < maxAxis; row++) {
    for (let col = 0; col < maxAxis; col++) {
      points.push({
        coordX: bounds.bottomLeftX + (bounds.topRightX - bounds.bottomLeftX) * col / (maxAxis - 1),
        coordY: bounds.bottomLeftY + (bounds.topRightY - bounds.bottomLeftY) * row / (maxAxis - 1),
      })
    }
  }
  return points
}

function soundLayerPayload() {
  const common = basePayload()
  if (activeModes['sound-layer'] === 'point') return analyseSoundLayer({ ...common, ...pointPayload() })
  return (async () => {
    const samples = []
    const points = regionGrid()
    for (let index = 0; index < points.length; index += 5) {
      const batch = await Promise.all(points.slice(index, index + 5).map(point => (
        analyseSoundLayer({ ...common, ...point })
      )))
      samples.push(...batch)
    }
    return { mode: 'region', rows: 5, cols: 5, samples: samples.map(unwrap) }
  })()
}

function dispatchFeature(id) {
  const common = basePayload()
  const mode = activeModes[id]
  if (id === 'environment') {
    if (mode === 'point') {
      return getEnvDataStation({
        ...common, ...pointPayload(), dataType: form.dataType, timeRes: 0,
        isReconstruct: false, rdataSource: form.dataSource, rtime: apiTime(), rtimeRes: 0,
      })
    }
    if (mode === 'route') return getEnvDataRoute({ ...common, dataType: form.dataType, timeRes: 0, points: routePoints() })
    return getEnvDataRegion({ ...common, ...boundsPayload(), dataType: form.dataType, timeRes: 0, z: Number(form.z) })
  }
  if (id === 'mixed-layer') {
    return analyseArcticMixedLayer({
      ...common,
      ...(mode === 'point' ? pointPayload() : boundsPayload()),
      analysisDepth: Number(form.analysisDepth),
      densityThreshold: Number(form.densityThreshold),
    })
  }
  if (id === 'sound-layer') return soundLayerPayload()
  if (id === 'waveguide') {
    return analyseWaveguide({
      ...common, ...pointPayload(),
      srcDepth: Number(form.srcDepth), minFreq: Number(form.minFreq), maxFreq: Number(form.maxFreq),
      minDegree: Number(form.minDegree), maxDegree: Number(form.maxDegree),
      minScanFreq: Number(form.minScanFreq), maxScanFreq: Number(form.maxScanFreq),
    })
  }
  if (id === 'ocean-front') {
    return analyseOceanFront({ ...common, ...boundsPayload(), dataType: form.frontDataType })
  }
  if (id === 'eddy') {
    return analyseMesoscaleEddy({ ...common, ...boundsPayload(), dayCount: Number(form.dayCount) })
  }
  throw new Error('未知的环境特征。')
}

async function runFeature(id) {
  if (querying.value) return
  querying.value = id
  errors[id] = ''
  try {
    const bounds = (id === 'ocean-front' || id === 'eddy') ? regionBounds() : null
    const response = await dispatchFeature(id)
    const data = unwrap(response)
    if (id === 'ocean-front') {
      rememberOceanFrontOverlay(data, bounds)
      environmentFeatureOverlayState.layers.oceanFront = true
    } else if (id === 'eddy') {
      rememberMesoscaleEddyOverlay(data, bounds)
      environmentFeatureOverlayState.layers.mesoscaleEddy = true
    }
    resultVisible[id] = true
    results[id] = formatResult(data)
    expanded.value = id
  } catch (error) {
    errors[id] = error?.message || '查询失败。'
  } finally {
    querying.value = ''
  }
}

function formatResult(data) {
  const text = JSON.stringify(data, null, 2)
  if (!text) return '—'
  return text.length > 12000 ? `${text.slice(0, 12000)}\n…（结果过长已截断）` : text
}

function clearResult(id) {
  delete results[id]
  errors[id] = ''
  if (id === 'ocean-front') environmentFeatureOverlayState.oceanFront = null
  if (id === 'eddy') environmentFeatureOverlayState.mesoscaleEddy = null
}
</script>

<style scoped>
.terrain-env-layers { position: static; }
.env-layer-launch { position: absolute; right: 16px; z-index: 11; width: 52px; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 0; color: #65f0d2; border: 1px solid #218b84; border-radius: 8px; background: #0b1d2ef2; cursor: pointer; box-shadow: 0 8px 22px #00101d88; font: 9px 'Microsoft YaHei', sans-serif; }
.env-layer-launch:hover { background: #153b40; }
.env-layer-ico { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.env-layer-panel { position: absolute; right: 16px; z-index: 11; width: 286px; max-width: calc(100% - 80px); display: flex; flex-direction: column; background: #0b1d2ef5; border: 1px solid #2b5570; border-radius: 8px; color: #b9d0e4; font: 11px/1.5 'Microsoft YaHei', sans-serif; box-shadow: 0 8px 22px #00101d88; overflow: hidden; }
.env-layer-head { flex: none; height: 36px; display: flex; align-items: center; padding: 0 8px 0 12px; border-bottom: 1px solid #244052; }
.env-layer-head h3 { margin: 0; flex: 1; font-size: 12px; font-weight: 600; color: #7bd9f3; }
.env-layer-close { width: 26px; height: 26px; display: grid; place-items: center; padding: 0; color: #dc7181; border: 1px solid transparent; border-radius: 4px; background: transparent; cursor: pointer; font-size: 16px; line-height: 1; }
.env-layer-close:hover { background: #2a1a23; }
.env-layer-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 4px 8px 8px; }
.env-feature { border-bottom: 1px solid #1d3446; }
.env-feature:last-child { border-bottom: 0; }
.env-feature-head { display: flex; align-items: stretch; gap: 2px; }
.env-feature-toggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 8px 4px; color: #a9c6d2; border: 0; background: transparent; text-align: left; cursor: pointer; }
.env-feature-toggle:hover { color: #e7fbff; }
.env-feature-toggle > i:first-child { width: 18px; flex: none; text-align: center; color: #55d6df; font-style: normal; font-size: 14px; }
.env-feature-copy { min-width: 0; display: grid; gap: 1px; }
.env-feature-copy b { font-size: 11px; font-weight: 600; }
.env-feature-copy small { color: #6f8da0; font-size: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.env-feature-chev { flex: none; color: #65f0d2; font-style: normal; transform: rotate(0deg); transition: transform .16s; }
.env-feature.open .env-feature-chev { transform: rotate(90deg); }
.env-feature-visible { flex: none; display: flex; align-items: center; padding: 0 4px; }
.env-feature-visible input { width: 13px; height: 13px; accent-color: #55d6df; }
.env-feature-visible input:disabled { opacity: .35; }
.env-feature-body { padding: 2px 4px 10px; display: grid; gap: 7px; }
.env-mode-tabs { display: flex; gap: 4px; }
.env-mode-tabs button { flex: 1; height: 24px; padding: 0 4px; color: #9bbdd3; border: 1px solid #26465c; border-radius: 4px; background: #12293a; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-mode-tabs button.active { color: #65f0d2; border-color: #218b84; background: #153b40; }
.env-fields { display: grid; gap: 6px; }
.env-fields.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.env-fields label, .env-route { display: grid; gap: 3px; color: #8da9bc; font-size: 9px; }
.env-fields input, .env-route textarea { width: 100%; box-sizing: border-box; height: 24px; padding: 0 6px; color: #d9edf6; border: 1px solid #2b5570; border-radius: 4px; background: #102b3d; outline: none; font: 9px ui-monospace, monospace; }
.env-route textarea { height: auto; padding: 5px 6px; resize: vertical; }
.env-actions { display: flex; gap: 6px; }
.env-query { flex: 1; height: 28px; color: #65f0d2; border: 1px solid #218b84; border-radius: 5px; background: #153b40; font: 600 10px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-query:disabled { opacity: .6; cursor: wait; }
.env-query:hover:not(:disabled) { background: #1b4c4f; }
.env-clear { height: 28px; padding: 0 8px; color: #dc9b9b; border: 1px solid #5c3138; border-radius: 5px; background: #2a1a23; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-error { margin: 0; color: #f1c38c; font-size: 9px; line-height: 1.5; }
.env-result { margin: 0; max-height: 180px; overflow: auto; padding: 6px; color: #cfe9f6; border: 1px solid #294657; border-radius: 4px; background: #081c29; font: 9px/1.45 ui-monospace, monospace; white-space: pre-wrap; word-break: break-all; }
</style>
