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
          :class="{ open: expandedIds.includes(feature.id) }">
          <div class="env-feature-head">
            <button type="button" class="env-feature-toggle" @click="toggleFeature(feature.id)">
              <i aria-hidden="true">{{ feature.icon }}</i>
              <span class="env-feature-copy">
                <b>{{ feature.label }}</b>
                <small>{{ feature.description }}</small>
              </span>
              <i class="env-feature-chev" aria-hidden="true">›</i>
            </button>
            <label v-if="isLayerFeature(feature.id)" class="env-feature-visible" title="显示/隐藏场景图层">
              <input
                v-model="environmentFeatureOverlayState.layers[feature.id === 'ocean-front' ? 'oceanFront' : 'mesoscaleEddy']"
                type="checkbox"
                :disabled="!hasLayerPayload(feature.id)"
              />
            </label>
          </div>

          <div v-if="expandedIds.includes(feature.id)" class="env-feature-body">
            <nav v-if="feature.modes.length > 1" class="env-mode-tabs" aria-label="查询范围">
              <button v-for="mode in feature.modes" :key="mode" type="button"
                :class="{ active: activeModes[feature.id] === mode }"
                @click="setMode(feature.id, mode)">{{ MODE_LABELS[mode] }}</button>
            </nav>

            <div v-if="feature.id === 'environment' && (activeModes[feature.id] === 'point' || activeModes[feature.id] === 'route')"
              class="env-pick-bar">
              <button type="button" class="env-pick-toggle" :class="{ active: scenePickActive(feature.id) }"
                @click="toggleScenePick(feature.id)">
                {{ scenePickActive(feature.id) ? '结束地形拾取' : (activeModes[feature.id] === 'route' ? '在地形上取航线点' : '在地形上取点') }}
              </button>
              <small v-if="scenePickActive(feature.id)">
                {{ activeModes[feature.id] === 'route' ? '依次单击落点，双击完成，右键撤销' : '单击海面读取经纬度' }}
              </small>
              <small v-else-if="activeModes[feature.id] === 'route' && environmentPickState.points.length">航线已生成，可再次取点继续编辑</small>
              <small v-else>也可在下方直接输入经纬度</small>
              <div v-if="activeModes[feature.id] === 'route' && environmentPickState.points.length"
                class="env-pick-meta">
                <span>已取 {{ environmentPickState.points.length }} 点</span>
                <button type="button" @click="undoScenePick">撤销</button>
                <button type="button" @click="clearEnvironmentPickPoints">清空</button>
              </div>
            </div>

            <div v-if="activeModes[feature.id] === 'point'" class="env-fields two">
              <label>经度<input v-model.number="forms[feature.id].lon" type="number" step="0.0001" /></label>
              <label>纬度<input v-model.number="forms[feature.id].lat" type="number" step="0.0001" /></label>
            </div>

            <div v-else-if="activeModes[feature.id] === 'region'" class="env-fields two">
              <label>西经<input v-model.number="forms[feature.id].west" type="number" step="0.0001" /></label>
              <label>东经<input v-model.number="forms[feature.id].east" type="number" step="0.0001" /></label>
              <label>南纬<input v-model.number="forms[feature.id].south" type="number" step="0.0001" /></label>
              <label>北纬<input v-model.number="forms[feature.id].north" type="number" step="0.0001" /></label>
            </div>

            <label v-else-if="activeModes[feature.id] === 'route'" class="env-route">航线（每行“经度, 纬度”）
              <textarea v-model="forms[feature.id].routeText" rows="3"></textarea>
            </label>

            <p v-if="feature.id === 'environment' && activeModes[feature.id] === 'region'" class="env-pick-note">
              区域范围即当前场景已加载的区域。
            </p>

            <div class="env-fields two">
              <label>数据源<input v-model="forms[feature.id].dataSource" type="text" /></label>
              <label>时间<input v-model="forms[feature.id].time" type="text" /></label>
            </div>

            <template v-if="feature.id === 'environment'">
              <div class="env-fields two">
                <label>数据类型<input v-model="forms[feature.id].dataType" type="text" /></label>
                <label v-if="activeModes[feature.id] === 'region'">深度 z<input v-model.number="forms[feature.id].z" type="number" step="1" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'mixed-layer'">
              <div class="env-fields two">
                <label>分析深度<input v-model.number="forms[feature.id].analysisDepth" type="number" min="1" step="10" /></label>
                <label>密度阈值<input v-model.number="forms[feature.id].densityThreshold" type="number" step="0.01" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'waveguide'">
              <div class="env-fields two">
                <label>声源深度<input v-model.number="forms[feature.id].srcDepth" type="number" step="10" /></label>
                <label>最小频率<input v-model.number="forms[feature.id].minFreq" type="number" step="1" /></label>
                <label>最大频率<input v-model.number="forms[feature.id].maxFreq" type="number" step="1" /></label>
                <label>最小角度<input v-model.number="forms[feature.id].minDegree" type="number" step="1" /></label>
                <label>最大角度<input v-model.number="forms[feature.id].maxDegree" type="number" step="1" /></label>
                <label>扫描最小频率<input v-model.number="forms[feature.id].minScanFreq" type="number" step="1" /></label>
                <label>扫描最大频率<input v-model.number="forms[feature.id].maxScanFreq" type="number" step="1" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'ocean-front'">
              <div class="env-fields two">
                <label>数据类型<input v-model="forms[feature.id].frontDataType" type="text" /></label>
              </div>
            </template>

            <template v-else-if="feature.id === 'eddy'">
              <div class="env-fields two">
                <label>连续天数<input v-model.number="forms[feature.id].dayCount" type="number" min="1" max="366" step="1" /></label>
              </div>
            </template>

            <div class="env-actions">
              <button type="button" class="env-query" :disabled="!!querying[feature.id]" @click="runFeature(feature.id)">
                {{ querying[feature.id] ? '查询中…' : '查询' }}
              </button>
              <button v-if="completed[feature.id]" type="button" class="env-close" @click="panelOpen = false">关闭</button>
            </div>

            <div v-if="feature.id === 'ocean-front' && oceanFrontLegend" class="env-legend">
              <div class="env-legend-gradient ocean-front"></div>
              <p>
                <span>{{ oceanFrontLegend.min.toFixed(4) }}</span>
                <span>强度 / km</span>
                <span>{{ oceanFrontLegend.max.toFixed(4) }}</span>
              </p>
              <div class="env-legend-key">
                <i class="front"></i><span>锋线</span>
                <em>{{ oceanFrontLegend.axisCount }} 条</em>
              </div>
            </div>
            <div v-else-if="feature.id === 'eddy' && eddyLegend" class="env-legend">
              <div class="env-legend-gradient eddy"></div>
              <p class="eddy-scale">
                <span>-{{ eddyLegend.amplitude.toFixed(3) }}</span>
                <span>0 m</span>
                <span>+{{ eddyLegend.amplitude.toFixed(3) }}</span>
              </p>
              <div class="env-legend-types">
                <span><i class="cold"></i>冷涡</span>
                <span><i class="warm"></i>暖涡</span>
                <time v-if="eddyLegend.time">{{ eddyLegend.time }}</time>
              </div>
            </div>

            <p v-if="errors[feature.id]" class="env-error">{{ errors[feature.id] }}</p>
          </div>
        </section>
      </div>
    </aside>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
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
import {
  beginEnvironmentPick,
  clearEnvironmentPickPoints,
  endEnvironmentPick,
  environmentPickState,
  finishEnvironmentPick,
  undoEnvironmentPickPoint,
} from '@/modules/environment/environmentPickState.js'
import { normaliseOceanFrontGrid } from '@/utils/oceanFrontOverlay.js'
import { normaliseSeaLevelAnomaly } from '@/utils/mesoscaleEddyOverlay.js'

const props = defineProps({
  top: { type: String, default: '210px' },
  maxHeight: { type: String, default: 'calc(100% - 230px)' },
  bounds: { type: Object, default: null },
  source: { type: Object, default: null },
})

const MODE_LABELS = Object.freeze({ point: '单点', route: '航线', region: '区域' })
const FEATURES = Object.freeze([
  { id: 'environment', label: '环境查询', icon: '⌖', description: '', modes: ['point', 'region', 'route'] },
  { id: 'mixed-layer', label: '海表混合层', icon: '≋', description: '', modes: ['point', 'region'] },
  { id: 'sound-layer', label: '声跃层', icon: '↯', description: '', modes: ['point', 'region'] },
  { id: 'waveguide', label: '波导特征', icon: '⌁', description: '', modes: ['point'] },
  { id: 'ocean-front', label: '海洋峰', icon: '∿', description: '', modes: ['region'] },
  { id: 'eddy', label: '中尺度涡', icon: '◉', description: '', modes: ['region'] },
])

const panelOpen = ref(false)
/** 已展开的特征项；多个特征可同时展开，互不收起。 */
const expandedIds = ref([])
const querying = reactive({})
const completed = reactive({})
const errors = reactive({})
const activeModes = reactive(Object.fromEntries(
  FEATURES.map(feature => [feature.id, feature.modes[0]]),
))

function createForm() {
  return {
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
  }
}

const forms = reactive(Object.fromEntries(FEATURES.map(feature => [feature.id, createForm()])))

const oceanFrontLegend = computed(() => {
  const payload = environmentFeatureOverlayState.oceanFront?.payload
  if (!payload) return null
  try {
    const grid = normaliseOceanFrontGrid(payload)
    return {
      min: grid.min,
      max: grid.max,
      axisCount: Array.isArray(payload.frontAxes) ? payload.frontAxes.length : 0,
    }
  } catch {
    return null
  }
})

const eddyLegend = computed(() => {
  const payload = environmentFeatureOverlayState.mesoscaleEddy?.payload
  if (!payload) return null
  try {
    const grid = normaliseSeaLevelAnomaly(payload)
    return { amplitude: grid.amplitude, time: grid.time }
  } catch {
    return null
  }
})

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
  if (!next) return
  // 每次加载/调整地形区域后都用新范围刷新查询区域，避免再次查询仍用旧经纬度。
  for (const form of Object.values(forms)) {
    form.west = Number(next.west.toFixed(4))
    form.east = Number(next.east.toFixed(4))
    form.south = Number(next.south.toFixed(4))
    form.north = Number(next.north.toFixed(4))
  }
  forms.environment.routeText = `${next.west.toFixed(3)}, ${next.south.toFixed(3)}\n${next.east.toFixed(3)}, ${next.north.toFixed(3)}`
}, { immediate: true })

watch(() => Number(props.source?.lon), (lon) => {
  if (!Number.isFinite(lon)) return
  for (const form of Object.values(forms)) form.lon = Number(lon.toFixed(4))
}, { immediate: true })
watch(() => Number(props.source?.lat), (lat) => {
  if (!Number.isFinite(lat)) return
  for (const form of Object.values(forms)) form.lat = Number(lat.toFixed(4))
}, { immediate: true })

function toggleFeature(id) {
  if (expandedIds.value.includes(id)) {
    expandedIds.value = expandedIds.value.filter(item => item !== id)
    if (id === 'environment' && environmentPickState.featureId === 'environment') endEnvironmentPick()
    return
  }
  expandedIds.value = [...expandedIds.value, id]
}

function isLayerFeature(id) {
  return id === 'ocean-front' || id === 'eddy'
}

function hasLayerPayload(id) {
  return id === 'ocean-front'
    ? Boolean(environmentFeatureOverlayState.oceanFront?.payload)
    : Boolean(environmentFeatureOverlayState.mesoscaleEddy?.payload)
}

function scenePickActive(id) {
  return environmentPickState.active && environmentPickState.featureId === id
}

function applyPickPointsToForm() {
  const form = forms.environment
  if (environmentPickState.mode === 'point') {
    const point = environmentPickState.points[environmentPickState.points.length - 1]
    if (point) {
      form.lon = Number(point.lon.toFixed(4))
      form.lat = Number(point.lat.toFixed(4))
    }
    return
  }
  form.routeText = environmentPickState.points.map(point => `${point.lon}, ${point.lat}`).join('\n')
}

function toggleScenePick(id) {
  if (scenePickActive(id)) {
    // 结束取点但保留已选点/航线，便于继续查看反馈。
    finishEnvironmentPick()
    return
  }
  const mode = activeModes[id]
  if (mode !== 'point' && mode !== 'route') return
  // 不把输入框里的旧文本预先铺成航线；仅在上一次已完成且仍属于该特征时继续编辑。
  const points = mode === 'route' && environmentPickState.featureId === id
    ? environmentPickState.points
    : []
  beginEnvironmentPick({ mode, featureId: id, points })
}

function setMode(id, mode) {
  if (activeModes[id] === mode) return
  if (environmentPickState.featureId === id) endEnvironmentPick()
  activeModes[id] = mode
}

function undoScenePick() {
  if (undoEnvironmentPickPoint()) applyPickPointsToForm()
}

watch(() => environmentPickState.revision, () => {
  if (environmentPickState.featureId !== 'environment') return
  applyPickPointsToForm()
})

onBeforeUnmount(() => {
  if (environmentPickState.featureId === 'environment') endEnvironmentPick()
})

function apiTime(form) {
  return String(form.time || '').replace('T', ' ')
}

function basePayload(form) {
  return { dataSource: form.dataSource, time: apiTime(form) }
}

function pointPayload(form) {
  return { coordX: Number(form.lon), coordY: Number(form.lat) }
}

function boundsPayload(form) {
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

function regionBounds(form) {
  const payload = boundsPayload(form)
  return {
    west: payload.bottomLeftX,
    south: payload.bottomLeftY,
    east: payload.topRightX,
    north: payload.topRightY,
  }
}

function routePoints(form) {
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

function regionGrid(form, maxAxis = 5) {
  const bounds = boundsPayload(form)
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

function soundLayerPayload(form, mode) {
  const common = basePayload(form)
  if (mode === 'point') return analyseSoundLayer({ ...common, ...pointPayload(form) })
  return (async () => {
    const samples = []
    const points = regionGrid(form)
    for (let index = 0; index < points.length; index += 5) {
      const batch = await Promise.all(points.slice(index, index + 5).map(point => (
        analyseSoundLayer({ ...common, ...point })
      )))
      samples.push(...batch)
    }
    return { mode: 'region', rows: 5, cols: 5, samples: samples.map(unwrap) }
  })()
}

function dispatchFeature(id, form) {
  const common = basePayload(form)
  const mode = activeModes[id]
  if (id === 'environment') {
    if (mode === 'point') {
      return getEnvDataStation({
        ...common, ...pointPayload(form), dataType: form.dataType, timeRes: 0,
        isReconstruct: false, rdataSource: form.dataSource, rtime: apiTime(form), rtimeRes: 0,
      })
    }
    if (mode === 'route') return getEnvDataRoute({ ...common, dataType: form.dataType, timeRes: 0, points: routePoints(form) })
    return getEnvDataRegion({ ...common, ...boundsPayload(form), dataType: form.dataType, timeRes: 0, z: Number(form.z) })
  }
  if (id === 'mixed-layer') {
    return analyseArcticMixedLayer({
      ...common,
      ...(mode === 'point' ? pointPayload(form) : boundsPayload(form)),
      analysisDepth: Number(form.analysisDepth),
      densityThreshold: Number(form.densityThreshold),
    })
  }
  if (id === 'sound-layer') return soundLayerPayload(form, mode)
  if (id === 'waveguide') {
    return analyseWaveguide({
      ...common, ...pointPayload(form),
      srcDepth: Number(form.srcDepth), minFreq: Number(form.minFreq), maxFreq: Number(form.maxFreq),
      minDegree: Number(form.minDegree), maxDegree: Number(form.maxDegree),
      minScanFreq: Number(form.minScanFreq), maxScanFreq: Number(form.maxScanFreq),
    })
  }
  if (id === 'ocean-front') {
    return analyseOceanFront({ ...common, ...boundsPayload(form), dataType: form.frontDataType })
  }
  if (id === 'eddy') {
    return analyseMesoscaleEddy({ ...common, ...boundsPayload(form), dayCount: Number(form.dayCount) })
  }
  throw new Error('未知的环境特征。')
}

async function runFeature(id) {
  if (querying[id]) return
  // 停止继续拾取，但保留落点/航线继续显示。
  if (scenePickActive(id)) finishEnvironmentPick()
  const form = forms[id]
  querying[id] = true
  errors[id] = ''
  completed[id] = false
  try {
    const bounds = (id === 'ocean-front' || id === 'eddy') ? regionBounds(form) : null
    const response = await dispatchFeature(id, form)
    const data = unwrap(response)
    if (id === 'ocean-front') {
      rememberOceanFrontOverlay(data, bounds)
      environmentFeatureOverlayState.layers.oceanFront = true
    } else if (id === 'eddy') {
      rememberMesoscaleEddyOverlay(data, bounds)
      environmentFeatureOverlayState.layers.mesoscaleEddy = true
    }
    completed[id] = true
    if (!expandedIds.value.includes(id)) expandedIds.value = [...expandedIds.value, id]
  } catch (error) {
    errors[id] = error?.message || '查询失败。'
  } finally {
    querying[id] = false
  }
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
.env-pick-bar { display: grid; gap: 4px; padding: 6px; border: 1px solid #26465c; border-radius: 5px; background: #0a2333; }
.env-pick-toggle { height: 26px; color: #a9d3df; border: 1px solid #315267; border-radius: 4px; background: #12293a; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-pick-toggle.active { color: #10201a; border-color: #65f0d2; background: #65f0d2; }
.env-pick-toggle:hover { border-color: #3b7289; }
.env-pick-bar small { color: #6f8da0; font-size: 8px; line-height: 1.4; }
.env-pick-meta { display: flex; align-items: center; gap: 5px; padding-top: 4px; border-top: 1px solid #1d3446; }
.env-pick-meta span { flex: 1; min-width: 0; color: #d9d18a; font: 8px ui-monospace, monospace; }
.env-pick-meta button { height: 20px; padding: 0 6px; color: #9bbdd3; border: 1px solid #315267; border-radius: 3px; background: #12293a; font: 8px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-pick-meta button:hover { color: #dff6ff; border-color: #3b7289; }
.env-pick-note { margin: 0; color: #6f8da0; font-size: 8px; line-height: 1.5; }
.env-fields { display: grid; gap: 6px; }
.env-fields.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.env-fields label, .env-route { display: grid; gap: 3px; color: #8da9bc; font-size: 9px; }
.env-fields input, .env-route textarea { width: 100%; box-sizing: border-box; height: 24px; padding: 0 6px; color: #d9edf6; border: 1px solid #2b5570; border-radius: 4px; background: #102b3d; outline: none; font: 9px ui-monospace, monospace; }
.env-route textarea { height: auto; padding: 5px 6px; resize: vertical; }
.env-actions { display: flex; gap: 6px; }
.env-query { flex: 1; height: 28px; color: #65f0d2; border: 1px solid #218b84; border-radius: 5px; background: #153b40; font: 600 10px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-query:disabled { opacity: .6; cursor: wait; }
.env-query:hover:not(:disabled) { background: #1b4c4f; }
.env-close { height: 28px; padding: 0 10px; color: #9bbdd3; border: 1px solid #315267; border-radius: 5px; background: #12293a; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.env-close:hover { color: #dff6ff; border-color: #3b7289; background: #173247; }
.env-legend { display: grid; gap: 4px; padding: 6px; border: 1px solid #294657; border-radius: 5px; background: #081c29; }
.env-legend-gradient { height: 8px; border: 1px solid rgba(255,255,255,.18); border-radius: 2px; }
.env-legend-gradient.ocean-front { background: linear-gradient(90deg,#30123b,#433ea7,#287ddc,#1abcb4,#5cde61,#cadd35,#faa12c,#e24923,#7a0403); }
.env-legend-gradient.eddy { background: linear-gradient(90deg,#14349c,#226fd2,#6fb1e8,#ebf4f7,#f4a98b,#d34c3e,#800026); }
.env-legend p { display: flex; justify-content: space-between; margin: 0; color: #789ead; font: 8px ui-monospace, monospace; }
.env-legend-key { display: flex; align-items: center; gap: 6px; color: #9ebdca; font-size: 9px; }
.env-legend-key i.front { width: 26px; height: 0; border-top: 2px solid #000; box-shadow: 0 0 0 1px rgba(255,255,255,.18); }
.env-legend-key em { margin-left: auto; color: #668f9f; font: normal 8px ui-monospace, monospace; }
.env-legend-types { display: flex; align-items: center; gap: 12px; color: #8fb5c3; font-size: 9px; }
.env-legend-types span { display: inline-flex; align-items: center; gap: 5px; }
.env-legend-types i { width: 22px; height: 0; border-top: 2px dashed; }
.env-legend-types i.cold { border-color: #2495ff; }
.env-legend-types i.warm { border-color: #ff4545; }
.env-legend-types time { min-width: 0; margin-left: auto; overflow: hidden; color: #5f899a; font: 8px ui-monospace, monospace; text-overflow: ellipsis; white-space: nowrap; }
.env-error { margin: 0; color: #f1c38c; font-size: 9px; line-height: 1.5; }
</style>
