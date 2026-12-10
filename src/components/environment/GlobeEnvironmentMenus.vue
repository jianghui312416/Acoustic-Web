<template>
  <div class="globe-feature-menus" aria-label="全球视图右侧功能菜单">
    <!-- 收起态：与场景模式的量测/图层一致，仅保留紧凑入口按钮。 -->
    <button
      v-if="!motionMenuOpen"
      type="button"
      class="globe-menu-launch"
      title="动效显示"
      aria-label="打开动效显示菜单"
      @click="openMotionMenu"
    >
      <svg class="globe-menu-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h9" />
      </svg>
      <span>动效</span>
      <i class="globe-menu-dot" :class="{ enabled: windFieldState.enabled }" aria-hidden="true"></i>
    </button>
    <button
      v-if="!measureMenuOpen"
      type="button"
      class="globe-menu-launch measure-launcher"
      title="标绘与量测"
      aria-label="打开量测菜单"
      @click="openMeasureMenu"
    >
      <svg class="globe-menu-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 16L16 3l5 5L8 21zM7 12l3 3M11 8l3 3M15 4l3 3" />
      </svg>
      <span>量测</span>
    </button>
    <button
      v-if="!environmentMenuOpen"
      type="button"
      class="globe-menu-launch environment-launcher"
      title="环境特征"
      aria-label="打开环境特征菜单"
      @click="openEnvironmentMenu"
    >
      <svg class="globe-menu-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5" />
      </svg>
      <span>环境</span>
    </button>

    <aside v-if="motionMenuOpen" ref="motionPanelRef" class="globe-feature-menu motion-menu" aria-label="全球视图动效显示菜单">
      <header class="feature-menu-title">
        <span><i aria-hidden="true"></i>动效显示</span>
        <small>全球视图</small>
        <button type="button" class="feature-menu-close" aria-label="收起动效显示" @click="closeMotionMenu">×</button>
      </header>
      <div class="feature-menu-body">
        <button
          type="button"
          class="feature-button"
          :class="{ active: windFieldState.panelOpen }"
          :aria-pressed="windFieldState.panelOpen"
        title="打开风场与海流控制"
          @click="toggleMotionPanel"
        >
        <span class="feature-icon" aria-hidden="true">≋</span>
        <span class="feature-copy"><b>风场</b><small>ERA5 风 · HYCOM 海流</small></span>
          <i class="feature-status" :class="{ enabled: windFieldState.enabled }" aria-hidden="true"></i>
        </button>
      </div>
    </aside>

    <aside v-if="environmentMenuOpen" ref="environmentPanelRef" class="globe-feature-menu environment-menu" aria-label="全球视图环境特征菜单">
      <header class="feature-menu-title">
        <span><i aria-hidden="true"></i>环境特征</span>
        <button type="button" class="feature-menu-close" aria-label="收起环境特征" @click="closeEnvironmentMenu">×</button>
      </header>
      <div class="feature-menu-body">
        <div
          v-for="feature in FEATURES"
          :key="feature.id"
          class="environment-feature-group"
          :class="{ open: expandedFeatureIds.includes(feature.id) }"
        >
          <div class="environment-feature-head">
            <button
              type="button"
              class="feature-button environment-feature"
              :class="{ active: expandedFeatureIds.includes(feature.id) }"
              :aria-expanded="expandedFeatureIds.includes(feature.id)"
              @click="toggleFeaturePanel(feature.id)"
            >
              <span class="feature-icon" aria-hidden="true">{{ feature.icon }}</span>
              <span class="feature-copy">
                <b>{{ feature.label }}</b>
                <small>{{ feature.description }}</small>
                <span class="mode-badges">
                  <em v-for="mode in feature.modes" :key="mode">{{ MODE_LABELS[mode] }}</em>
                </span>
              </span>
              <span class="feature-arrow" :class="{ open: expandedFeatureIds.includes(feature.id) }" aria-hidden="true">›</span>
            </button>
            <label v-if="isLayerFeature(feature.id)" class="environment-feature-visible" title="显示/隐藏场景图层">
              <input
                v-model="environmentFeatureOverlayState.layers[feature.id === 'ocean-front' ? 'oceanFront' : 'mesoscaleEddy']"
                type="checkbox"
                :disabled="!hasLayerPayload(feature.id)"
              />
            </label>
          </div>

          <div v-if="expandedFeatureIds.includes(feature.id)" class="environment-inline-params">
            <nav v-if="feature.modes.length > 1" class="mode-tabs" aria-label="查询范围">
              <button
                v-for="mode in feature.modes"
                :key="mode"
                type="button"
                :class="{ active: featureStates[feature.id].mode === mode }"
                @click="setFeatureMode(feature.id, mode)"
              >{{ MODE_LABELS[mode] }}</button>
            </nav>

            <div v-if="featureStates[feature.id].mode === 'point' || featureStates[feature.id].mode === 'region'" class="map-pick-bar">
              <button type="button" :class="{ active: mapPickActive && activeFeatureId === feature.id }" @click="toggleFeatureMapPick(feature.id)">
                <span aria-hidden="true">{{ featureStates[feature.id].mode === 'region' ? '▱' : '⌖' }}</span>
                {{ mapPickActive && activeFeatureId === feature.id ? '取消地图选取' : featureStates[feature.id].mode === 'region' ? '鼠标框选范围' : '在地球上取点' }}
              </button>
              <small>{{ mapPickActive && activeFeatureId === feature.id ? mapPickHint : '也可以直接输入下方经纬度' }}</small>
            </div>
            <div v-else-if="featureStates[feature.id].mode === 'route'" class="map-pick-bar route-pick-bar">
              <button type="button" :class="{ active: mapPickActive && activeFeatureId === feature.id }" @click="toggleFeatureMapPick(feature.id)">
                <span aria-hidden="true">⋮</span>
                {{ mapPickActive && activeFeatureId === feature.id ? '结束地图航线取点' : '在地球上取航线点' }}
              </button>
              <small>{{ mapPickActive && activeFeatureId === feature.id ? mapPickHint : (routeMapPoints.length ? '可继续取点，或直接修改下方经纬度' : '也可以直接输入下方经纬度') }}</small>
              <div v-if="routeMapPoints.length" class="route-pick-meta">
                <span>已取 {{ routeMapPoints.length }} 点<template v-if="routeDistanceLabel"> · 总长 {{ routeDistanceLabel }}</template></span>
                <button type="button" @click="undoRouteMapPoint">撤销</button>
                <button type="button" @click="clearRouteMapPoints">清空</button>
              </div>
            </div>

            <div class="parameter-grid">
              <label><span>数据源</span><input v-model="featureStates[feature.id].form.dataSource" disabled /></label>
              <label><span>数据时间</span><input v-model="featureStates[feature.id].form.time" type="datetime-local" step="1" /></label>

              <template v-if="feature.id === 'environment'">
                <label><span>数据类型</span>
                  <select v-model="featureStates[feature.id].form.dataType">
                    <option value="DT_ENV_SOUND">声速</option>
                    <option value="DT_ENV_TEMP">温度</option>
                    <option value="DT_ENV_SALT">盐度</option>
                    <option value="DT_ENV_DENS">密度</option>
                    <option value="DT_ENV_CURRENT">海流</option>
                  </select>
                </label>
              </template>

              <template v-if="featureStates[feature.id].mode === 'point'">
                <label><span>经度 coordX</span><input v-model.number="featureStates[feature.id].form.coordX" type="number" min="-180" max="180" step="0.01" /></label>
                <label><span>纬度 coordY</span><input v-model.number="featureStates[feature.id].form.coordY" type="number" min="-90" max="90" step="0.01" /></label>
              </template>

              <template v-else-if="featureStates[feature.id].mode === 'route'">
                <label class="full"><span>航线点 points</span><textarea v-model="featureStates[feature.id].form.routeText" rows="5" placeholder="每行一个点：经度, 纬度\n116.0, 16.0\n117.0, 17.0"></textarea><small>至少两个点，按顺序生成 [{ x, y }]</small></label>
              </template>

              <template v-else>
                <label><span>左下经度</span><input v-model.number="featureStates[feature.id].form.bottomLeftX" type="number" min="-180" max="180" step="0.01" /></label>
                <label><span>左下纬度</span><input v-model.number="featureStates[feature.id].form.bottomLeftY" type="number" min="-90" max="90" step="0.01" /></label>
                <label><span>右上经度</span><input v-model.number="featureStates[feature.id].form.topRightX" type="number" min="-180" max="360" step="0.01" /></label>
                <label><span>右上纬度</span><input v-model.number="featureStates[feature.id].form.topRightY" type="number" min="-90" max="90" step="0.01" /></label>
                <label v-if="feature.id === 'environment'"><span>查询深度 z (m)</span><input v-model.number="featureStates[feature.id].form.z" type="number" min="0" step="1" /></label>
              </template>

              <template v-if="feature.id === 'mixed-layer'">
                <label><span>分析深度 (m)</span><input v-model.number="featureStates[feature.id].form.analysisDepth" type="number" min="1" step="1" /></label>
                <label><span>密度阈值</span><input v-model.number="featureStates[feature.id].form.densityThreshold" type="number" min="0.001" step="0.01" /></label>
              </template>

              <template v-if="feature.id === 'waveguide'">
                <label><span>声源深度 (m)</span><input v-model.number="featureStates[feature.id].form.srcDepth" type="number" min="1" step="1" /></label>
                <label><span>频率下限 (Hz)</span><input v-model.number="featureStates[feature.id].form.minFreq" type="number" min="1" step="1" /></label>
                <label><span>频率上限 (Hz)</span><input v-model.number="featureStates[feature.id].form.maxFreq" type="number" min="1" step="1" /></label>
                <label><span>最小发射角 (°)</span><input v-model.number="featureStates[feature.id].form.minDegree" type="number" min="-90" max="90" step="1" /></label>
                <label><span>最大发射角 (°)</span><input v-model.number="featureStates[feature.id].form.maxDegree" type="number" min="-90" max="90" step="1" /></label>
                <label><span>扫描频率下限</span><input v-model.number="featureStates[feature.id].form.minScanFreq" type="number" min="0.1" step="0.1" /></label>
                <label><span>扫描频率上限</span><input v-model.number="featureStates[feature.id].form.maxScanFreq" type="number" min="0.1" step="0.1" /></label>
              </template>

              <label v-if="feature.id === 'ocean-front'"><span>分析要素</span>
                <select v-model="featureStates[feature.id].form.frontDataType">
                  <option value="DT_ENV_TEMP">温度锋</option>
                  <option value="DT_ENV_SALT">盐度锋</option>
                  <option value="DT_ENV_DENS">密度锋</option>
                </select>
              </label>
              <label v-if="feature.id === 'eddy'"><span>连续天数</span><input v-model.number="featureStates[feature.id].form.dayCount" type="number" min="1" max="366" step="1" /></label>
            </div>

            <p v-if="featureStates[feature.id].error" class="submit-message error">{{ featureStates[feature.id].error }}</p>
            <p v-else-if="featureStates[feature.id].summary" class="submit-message success">{{ featureStates[feature.id].summary }}</p>
            <details v-if="featureStates[feature.id].json" class="result-details"><summary>查看接口响应</summary><pre>{{ featureStates[feature.id].json }}</pre></details>

            <div class="inline-actions">
              <button type="button" class="inline-submit" :disabled="featureStates[feature.id].submitting" @click="submitFeature(feature.id)">{{ featureStates[feature.id].submitting ? '查询中…' : '开始查询' }}</button>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <aside v-if="measureMenuOpen" ref="measurePanelRef" class="globe-feature-menu measure-menu" aria-label="全球视图量测菜单">
      <header class="feature-menu-title">
        <span><i aria-hidden="true"></i>地图量测</span>
        <button type="button" class="feature-menu-close" aria-label="收起量测菜单" @click="closeMeasureMenu">×</button>
      </header>
      <div class="feature-menu-body measure-menu-body">
        <section class="measure-group">
          <h4>地图标绘</h4>
          <div class="measure-grid">
            <button
              v-for="item in GLOBE_MEASURE_DRAW_TOOLS"
              :key="item.id"
              type="button"
              :class="{ active: measureTool === item.id }"
              @click="selectMeasureTool(item.id)"
            >{{ item.label }}</button>
          </div>
        </section>
        <section class="measure-group">
          <h4>空间量测</h4>
          <div class="measure-grid">
            <button
              v-for="item in GLOBE_MEASURE_SPACE_TOOLS"
              :key="item.id"
              type="button"
              :class="{ active: measureTool === item.id }"
              @click="selectMeasureTool(item.id)"
            >{{ item.label }}</button>
          </div>
        </section>
        <div class="measure-actions">
          <button type="button" @click="finishMeasure">完成</button>
          <button type="button" @click="undoMeasure">撤销节点</button>
          <button type="button" @click="cancelMeasure">取消</button>
          <button type="button" @click="clearMeasureRecords">全部清除</button>
          <button type="button" @click="exportMeasureGeoJson">导出 GeoJSON</button>
        </div>
        <p class="measure-hint">{{ measureHint }}</p>
        <p v-if="measureResult" class="measure-result">{{ measureResult }}</p>
        <div v-if="measureRecords.length" class="measure-records">
          <div v-for="record in measureRecords" :key="record.id" class="measure-record">
            <span :title="record.summary">{{ record.name }}<small>{{ record.summary }}</small></span>
            <button type="button" @click="toggleMeasureRecord(record.id)">{{ record.visible ? '隐藏' : '显示' }}</button>
            <button type="button" @click="deleteMeasureRecord(record.id)">删除</button>
          </div>
        </div>
      </div>
    </aside>
  </div>

  <!-- 屏幕空间的即时反馈可避免贴近椭球的图元被深度缓冲吞掉。 -->
  <div
    v-if="screenSelectionStyle"
    class="environment-selection-screen"
    :class="{ active: mapPickActive, complete: selectionComplete }"
    :style="screenSelectionStyle"
    aria-hidden="true"
  >
    <i v-for="corner in 4" :key="corner" :class="`corner corner-${corner}`"></i>
    <span class="selection-origin"></span>
    <template v-if="selectionComplete">
      <span class="selection-coordinate coordinate-n">{{ selectionCoordLabels.north }}</span>
      <span class="selection-coordinate coordinate-s">{{ selectionCoordLabels.south }}</span>
      <span class="selection-coordinate coordinate-w">{{ selectionCoordLabels.west }}</span>
      <span class="selection-coordinate coordinate-e">{{ selectionCoordLabels.east }}</span>
      <span v-if="selectionSpanLabels" class="selection-size selection-size-w">宽 {{ selectionSpanLabels.width }}</span>
      <span v-if="selectionSpanLabels" class="selection-size selection-size-h">高 {{ selectionSpanLabels.height }}</span>
    </template>
    <template v-if="selectionComplete && !mapPickActive && !submitting">
      <span
        class="selection-move"
        title="拖动移动框选区域"
        @pointerdown.stop.prevent="startSelectionMove"
        @wheel.prevent.stop="forwardSelectionWheel"
      ></span>
      <span
        v-for="handle in SELECTION_HANDLES"
        :key="handle.key"
        class="selection-handle"
        :class="`handle-${handle.key}`"
        :title="handle.label"
        :aria-label="handle.label"
        @pointerdown.stop.prevent="startSelectionResize(handle.key, $event)"
      ></span>
    </template>
  </div>
  <div
    v-if="mapPickActive && screenCursorStyle"
    class="environment-selection-cursor"
    :style="screenCursorStyle"
    aria-hidden="true"
  >
    <i></i>
    <span>{{ screenCursorLabel }}</span>
  </div>
  <button
    v-if="activeMode === 'region' && selectionComplete && screenSelectionStyle"
    type="button"
    class="environment-selection-load"
    :style="screenLoadStyle"
    @click.stop="loadSelectionTerrain"
  >
    <span aria-hidden="true"></span>加载
  </button>


  <aside v-if="oceanFrontLegend && environmentFeatureOverlayState.layers.oceanFront" class="ocean-front-legend" :class="{ 'with-eddy-legend': mesoscaleEddyLegend && environmentFeatureOverlayState.layers.mesoscaleEddy }" aria-label="海洋锋强度图例">
        <header><span>海洋锋强度</span><button type="button" title="移除海洋锋图层" @click="removeOceanFrontLayer">×</button></header>
    <div class="ocean-front-gradient"></div>
    <p><span>{{ oceanFrontLegend.min.toFixed(4) }}</span><span>强度 / km</span><span>{{ oceanFrontLegend.max.toFixed(4) }}</span></p>
    <div class="ocean-front-axis-key"><i></i><span>锋轴线</span><em>{{ oceanFrontLegend.axisCount }} 条</em></div>
  </aside>

  <aside v-if="mesoscaleEddyLegend && environmentFeatureOverlayState.layers.mesoscaleEddy" class="mesoscale-eddy-legend" aria-label="中尺度涡图例">
        <header><span>海面高度异常</span><button type="button" title="移除中尺度涡图层" @click="removeMesoscaleEddyLayer">×</button></header>
    <div class="mesoscale-eddy-gradient"></div>
    <p class="eddy-scale"><span>{{ (-mesoscaleEddyLegend.amplitude).toFixed(3) }}</span><span>0 m</span><span>+{{ mesoscaleEddyLegend.amplitude.toFixed(3) }}</span></p>
    <div class="eddy-types"><span><i class="cold"></i>冷涡</span><span><i class="warm"></i>暖涡</span><time v-if="mesoscaleEddyLegend.time">{{ mesoscaleEddyLegend.time }}</time></div>
  </aside>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Cesium } from '@/utils/cesium.js'
import { buildOceanFrontImage } from '@/utils/oceanFrontOverlay.js'
import { buildSeaLevelAnomalyImage } from '@/utils/mesoscaleEddyOverlay.js'
import {
  environmentFeatureOverlayState,
  forgetMesoscaleEddyOverlay,
  forgetOceanFrontOverlay,
  forgetFeatureSelection,
  rememberFeatureBoundary,
  rememberFeatureSelection,
  rememberMesoscaleEddyOverlay,
  rememberOceanFrontOverlay,
} from '@/modules/environment/environmentFeatureOverlayState.js'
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
import { toggleWindFieldPanel, windFieldState } from '@/modules/wind/windFieldStore.js'
import {
  GLOBE_MEASURE_DRAW_TOOLS,
  GLOBE_MEASURE_SPACE_TOOLS,
  useGlobeMeasureTools,
} from '@/composables/useGlobeMeasureTools.js'
import { formatDistanceKm, greatCircleDistanceKm, terrainBoundsKm } from '@/utils/terrainPreview.js'

const props = defineProps({
  viewer: { type: Object, default: null },
})
const emit = defineEmits(['load-terrain'])

// 全球视图地图标绘与量测（点/折线/多边形/矩形/圆形/距离/面积/方位角/坐标）。
const {
  tool: measureTool,
  hint: measureHint,
  result: measureResult,
  records: measureRecords,
  selectTool: selectMeasureTool,
  finish: finishMeasure,
  undo: undoMeasure,
  cancel: cancelMeasure,
  clearRecords: clearMeasureRecords,
  exportGeoJson: exportMeasureGeoJson,
  toggleRecord: toggleMeasureRecord,
  deleteRecord: deleteMeasureRecord,
} = useGlobeMeasureTools(() => liveViewer())

const MODE_LABELS = Object.freeze({ point: '单点', route: '航线', region: '区域' })
const FEATURES = Object.freeze([
  { id: 'environment', label: '环境查询', icon: '⌖', description: '', modes: ['point', 'route', 'region'], endpoint: 'GetEnvDataStation / Route / Region' },
  { id: 'mixed-layer', label: '海表混合层', icon: '≋', description: '', modes: ['point', 'region'], endpoint: 'AnalyseArcticMixedLayer · SN 16' },
  { id: 'sound-layer', label: '声跃层', icon: '↯', description: '', modes: ['point', 'region'], endpoint: 'AnalyseSoundLayer · SN 16' },
  { id: 'waveguide', label: '波导特征', icon: '⌁', description: '', modes: ['point'], endpoint: 'AnalyseWaveguide · SN 16' },
  { id: 'ocean-front', label: '海洋峰', icon: '∿', description: '', modes: ['region'], endpoint: 'AnalyseOceanFront · SN 145' },
  { id: 'eddy', label: '中尺度涡', icon: '◉', description: '', modes: ['region'], endpoint: 'AnalysePetEddy · SN 145' },
])

const SELECTION_HANDLES = Object.freeze([
  { key: 'nw', label: '左上角缩放' },
  { key: 'n', label: '上边缩放' },
  { key: 'ne', label: '右上角缩放' },
  { key: 'e', label: '右边缩放' },
  { key: 'se', label: '右下角缩放' },
  { key: 's', label: '下边缩放' },
  { key: 'sw', label: '左下角缩放' },
  { key: 'w', label: '左边缩放' },
])

const motionMenuOpen = ref(false)
const environmentMenuOpen = ref(false)
const measureMenuOpen = ref(false)
const motionPanelRef = ref(null)
const environmentPanelRef = ref(null)
const measurePanelRef = ref(null)
const activeFeatureId = ref('')
/** 已展开的特征项；多个特征可同时展开，互不收起。 */
const expandedFeatureIds = ref([])
/** 当前正在取点/查询的特征，取点处理器只写入该特征的参数。 */
const pickFeatureId = ref('')

function createFeatureForm() {
  return {
    dataSource: 'HYCOM', dataType: 'DT_ENV_SOUND', time: '2025-01-02T12:00:00',
    coordX: 116, coordY: 16, routeText: '116.0, 16.0\n117.0, 17.0',
    bottomLeftX: 115, bottomLeftY: 15, topRightX: 117, topRightY: 17, z: 0,
    analysisDepth: 200, densityThreshold: 0.1,
    srcDepth: 150, minFreq: 100, maxFreq: 100, minDegree: -20, maxDegree: 20,
    minScanFreq: 5, maxScanFreq: 150, frontDataType: 'DT_ENV_TEMP', dayCount: 1,
  }
}

const featureStates = reactive(Object.fromEntries(FEATURES.map(feature => [feature.id, {
  mode: feature.modes[0],
  form: createFeatureForm(),
  submitting: false,
  error: '',
  summary: '',
  json: '',
}])))

function stateOf(id) {
  return featureStates[id] || featureStates[FEATURES[0].id]
}

const activeState = computed(() => stateOf(activeFeatureId.value))
const activeMode = computed({
  get: () => activeState.value.mode,
  set: (mode) => { activeState.value.mode = mode },
})
const submitting = computed({
  get: () => activeState.value.submitting,
  set: (value) => { activeState.value.submitting = value },
})
const errorText = computed({
  get: () => activeState.value.error,
  set: (value) => { activeState.value.error = value },
})
const resultSummary = computed({
  get: () => activeState.value.summary,
  set: (value) => { activeState.value.summary = value },
})
const resultJson = computed({
  get: () => activeState.value.json,
  set: (value) => { activeState.value.json = value },
})
/** 操作函数统一读写当前特征的表单；模板按特征各用一份。 */
const form = new Proxy({}, {
  get: (_, key) => stateOf(activeFeatureId.value).form[key],
  set: (_, key, value) => {
    stateOf(activeFeatureId.value).form[key] = value
    return true
  },
  has: (_, key) => key in stateOf(activeFeatureId.value).form,
  ownKeys: () => Reflect.ownKeys(stateOf(activeFeatureId.value).form),
  getOwnPropertyDescriptor: (_, key) => ({
    enumerable: true,
    configurable: true,
    value: stateOf(activeFeatureId.value).form[key],
  }),
})
const mapPickActive = ref(false)
const screenSelection = ref(null)
const screenCursor = ref(null)
const selectionGeoLocked = ref(false)
const selectionComplete = ref(false)
const mapPickHint = computed(() => activeMode.value === 'region'
  ? '单击起点，移动鼠标调整矩形，再单击一次确定'
  : activeMode.value === 'route'
    ? '依次单击落点，自动连线；双击完成，右键撤销上一点'
  : '在地球海面单击一个位置')
/** 地图上手工拾取的航线点，和输入框共用同一份经纬度。 */
const routeMapPoints = ref([])
/** 取点过程中鼠标所在的预览点，用于绘制最后一段虚线。 */
const routePreviewPoint = ref(null)
const routeDistanceKm = computed(() => {
  const points = routeMapPoints.value
  let total = 0
  for (let index = 1; index < points.length; index++) {
    total += greatCircleDistanceKm(points[index - 1].lon, points[index - 1].lat, points[index].lon, points[index].lat)
  }
  return total
})
const routeDistanceLabel = computed(() => (
  routeMapPoints.value.length >= 2 ? formatDistanceKm(routeDistanceKm.value) : ''
))
const oceanFrontLegend = ref(null)
const mesoscaleEddyLegend = ref(null)
const activeFeature = computed(() => FEATURES.find(item => item.id === activeFeatureId.value) || null)
const screenSelectionStyle = computed(() => {
  const selection = screenSelection.value
  if (!selection) return null
  return {
    left: `${Math.min(selection.startX, selection.endX)}px`,
    top: `${Math.min(selection.startY, selection.endY)}px`,
    width: `${Math.max(0, Math.abs(selection.endX - selection.startX))}px`,
    height: `${Math.max(0, Math.abs(selection.endY - selection.startY))}px`,
  }
})
const screenCursorStyle = computed(() => screenCursor.value ? {
  left: `${screenCursor.value.x}px`,
  top: `${screenCursor.value.y}px`,
} : null)
const screenLoadStyle = computed(() => {
  const selection = screenSelection.value
  if (!selection) return null
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 0
  const centerX = (selection.startX + selection.endX) / 2
  const bottom = Math.max(selection.startY, selection.endY)
  const topEdge = Math.min(selection.startY, selection.endY)
  const maxLeft = viewportWidth ? viewportWidth - 44 : centerX
  const left = Math.min(maxLeft, Math.max(44, centerX))
  let top = bottom + 10
  if (viewportHeight && top + 30 > viewportHeight - 8) top = Math.max(8, topEdge - 36)
  return { left: `${left}px`, top: `${top}px` }
})
const screenCursorLabel = computed(() => {
  const cursor = screenCursor.value
  return cursor ? `${cursor.lon.toFixed(3)}°, ${cursor.lat.toFixed(3)}°` : ''
})
const selectionCoordLabels = computed(() => ({
  west: `${Number(form.bottomLeftX).toFixed(3)}°`,
  south: `${Number(form.bottomLeftY).toFixed(3)}°`,
  east: `${Number(form.topRightX).toFixed(3)}°`,
  north: `${Number(form.topRightY).toFixed(3)}°`,
}))
const selectionSpanLabels = computed(() => {
  const west = Number(form.bottomLeftX)
  const east = Number(form.topRightX)
  const south = Number(form.bottomLeftY)
  const north = Number(form.topRightY)
  if (![west, east, south, north].every(Number.isFinite)) return null
  const { widthKm, heightKm } = terrainBoundsKm({ west, south, east, north })
  return {
    width: formatDistanceKm(widthKm),
    height: formatDistanceKm(heightKm),
  }
})
let mapHandler = null
let mapSelectionEntity = null
let mapSelectionSecondaryEntity = null
let mapSelectionOutlineEntity = null
let mapSelectionCornerEntities = []
let dragStart = null
let dragCurrent = null
let selectedBounds = null
let oceanFrontLayers = []
let oceanFrontLayerToken = 0
let oceanFrontAxisEntities = []
let mesoscaleEddyLayers = []
let mesoscaleEddyLayerToken = 0
let mesoscaleEddyContourEntities = []
let featureBoundaryEntities = []
let mapPointMarker = null
let routeLineEntity = null
let routeMarkerEntities = []
/** 与 routeMapPoints 一一对应的落点时间，双击完成时用于丢弃手势本身落下的点。 */
let routePointAddedAt = []
/** 上一次航线落点时间，用于把 400 ms 内的第二次单击识别为“双击完成”。 */
let routeLastClickAt = 0
/** 暂存 GeoVis 默认的双击动作，取点期间移除它，避免双击缩放/跟踪改变相机。 */
let viewerDoubleClickTargets = []
/** 完成取点后延迟恢复默认双击动作，避免同一次双击手势又被 GeoVis 处理。 */
let doubleClickRestoreTimer = 0
/** 完成航线后短暂锁定相机，兜底拦截任何由同一次双击触发的视角变化。 */
let cameraGuardRaf = 0
let cameraGuardCleanup = null
let restoringSelection = false
let selectionDrag = null

function liveViewer() {
  const current = props.viewer
  return current && !current.isDestroyed?.() ? current : null
}

function isLayerFeature(id) {
  return id === 'ocean-front' || id === 'eddy'
}

function hasLayerPayload(id) {
  return id === 'ocean-front'
    ? Boolean(environmentFeatureOverlayState.oceanFront?.payload)
    : Boolean(environmentFeatureOverlayState.mesoscaleEddy?.payload)
}

/**
 * 移除 GeoVis 默认的双击动作（双击实体会跟踪/缩放到该对象）。
 * 航线取点用双击表示“完成”，不应让相机因此移动；取点结束后再恢复。
 */
function doubleClickHandlers(current) {
  const list = []
  const seen = new Set()
  const add = (handler) => {
    if (!handler || typeof handler.removeInputAction !== 'function' || seen.has(handler)) return
    seen.add(handler)
    list.push(handler)
  }
  add(current?.screenSpaceEventHandler)
  add(current?.scene?.screenSpaceEventHandler)
  add(current?.cesiumWidget?.screenSpaceEventHandler)
  add(current?._cesiumWidget?.screenSpaceEventHandler)
  add(current?._scene?.screenSpaceEventHandler)
  return list
}

function cancelScheduledDoubleClickRestore() {
  if (!doubleClickRestoreTimer) return
  clearTimeout(doubleClickRestoreTimer)
  doubleClickRestoreTimer = 0
}

function suppressViewerDoubleClick(current) {
  cancelScheduledDoubleClickRestore()
  stopCameraGuard()
  if (viewerDoubleClickTargets.length) return
  // GeoVis/Viewer 可能把默认双击动作挂在不同的 handler 上，这里全部移除。
  for (const handler of doubleClickHandlers(current)) {
    let action = null
    try {
      action = handler.getInputAction?.(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK) ?? null
    } catch {
      action = null
    }
    if (!action) continue
    try {
      handler.removeInputAction?.(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
    } catch {
      continue
    }
    viewerDoubleClickTargets.push({ handler, action })
  }
}

function restoreViewerDoubleClick() {
  const targets = viewerDoubleClickTargets
  viewerDoubleClickTargets = []
  for (const { handler, action } of targets) {
    try {
      handler.setInputAction(action, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
    } catch {
      /* 地球可能已销毁，忽略恢复失败。 */
    }
  }
}

function scheduleRestoreViewerDoubleClick() {
  cancelScheduledDoubleClickRestore()
  // 延迟到双击手势完全结束再恢复，避免同一次双击被 GeoVis 再次识别为缩放/跟踪。
  doubleClickRestoreTimer = window.setTimeout(() => {
    doubleClickRestoreTimer = 0
    restoreViewerDoubleClick()
  }, 700)
}

function stopCameraGuard() {
  if (cameraGuardRaf) cancelAnimationFrame(cameraGuardRaf)
  cameraGuardRaf = 0
  if (cameraGuardCleanup) {
    cameraGuardCleanup()
    cameraGuardCleanup = null
  }
}

/**
 * 完成航线后短暂锁定相机：若同一次双击仍触发了 GeoVis 的 zoomTo/flight，
 * 立即取消飞行动画并恢复到完成瞬间的视角。用户一操作就解除锁定。
 */
function startCameraGuard() {
  const current = liveViewer()
  const camera = current?.camera
  if (!camera?.position) return
  stopCameraGuard()
  const startedAt = performance.now()
  const position = Cesium.Cartesian3.clone(camera.positionWC || camera.position)
  const heading = camera.heading
  const pitch = camera.pitch
  const roll = camera.roll
  const canvas = current.canvas
  const cancel = () => stopCameraGuard()
  canvas?.addEventListener('pointerdown', cancel, true)
  canvas?.addEventListener('wheel', cancel, true)
  cameraGuardCleanup = () => {
    canvas?.removeEventListener('pointerdown', cancel, true)
    canvas?.removeEventListener('wheel', cancel, true)
  }
  const tick = () => {
    cameraGuardRaf = 0
    if (!liveViewer() || performance.now() - startedAt > 900) {
      stopCameraGuard()
      return
    }
    const currentPosition = camera.positionWC || camera.position
    if (Cesium.Cartesian3.distance(currentPosition, position) > 5) {
      try { camera.cancelFlight?.() } catch { /* ignore */ }
      camera.setView({
        destination: position,
        orientation: { heading, pitch, roll },
      })
      stopCameraGuard()
      return
    }
    cameraGuardRaf = requestAnimationFrame(tick)
  }
  cameraGuardRaf = requestAnimationFrame(tick)
}

function pickGlobe(position) {
  const current = liveViewer()
  if (!current || !position) return null
  const ellipsoid = current.scene?.globe?.ellipsoid || Cesium.Ellipsoid.WGS84
  const cartesian = current.camera?.pickEllipsoid?.(position, ellipsoid)
  if (!cartesian) return null
  const cartographic = ellipsoid.cartesianToCartographic(cartesian)
  return {
    lon: Cesium.Math.toDegrees(cartographic.longitude),
    lat: Cesium.Math.toDegrees(cartographic.latitude),
  }
}

function screenPoint(position, point) {
  if (!position || !point) return null
  return {
    x: Number(position.x),
    y: Number(position.y),
    lon: Number(point.lon),
    lat: Number(point.lat),
  }
}

function beginScreenSelection(position, point) {
  const cursor = screenPoint(position, point)
  if (!cursor) return
  screenCursor.value = cursor
  selectionComplete.value = false
  screenSelection.value = {
    startX: cursor.x,
    startY: cursor.y,
    endX: cursor.x,
    endY: cursor.y,
  }
}

function updateScreenSelection(position, point) {
  const cursor = screenPoint(position, point)
  if (!cursor) return
  screenCursor.value = cursor
  if (!screenSelection.value) return
  screenSelection.value = {
    ...screenSelection.value,
    endX: cursor.x,
    endY: cursor.y,
  }
}

function removeMapSelection() {
  stopSelectionAdjust()
  const current = liveViewer()
  if (current && mapSelectionEntity) current.entities?.remove?.(mapSelectionEntity)
  if (current && mapSelectionSecondaryEntity) current.entities?.remove?.(mapSelectionSecondaryEntity)
  if (current && mapSelectionOutlineEntity) current.entities?.remove?.(mapSelectionOutlineEntity)
  if (current) mapSelectionCornerEntities.forEach(entity => current.entities?.remove?.(entity))
  mapSelectionEntity = null
  mapSelectionSecondaryEntity = null
  mapSelectionOutlineEntity = null
  mapSelectionCornerEntities = []
  selectedBounds = null
  screenSelection.value = null
  screenCursor.value = null
  selectionGeoLocked.value = false
  selectionComplete.value = false
}

function removeMapPointMarker() {
  const current = liveViewer()
  if (current && mapPointMarker) current.entities?.remove?.(mapPointMarker)
  mapPointMarker = null
}

function showMapPointMarker(point) {
  const current = liveViewer()
  if (!current || !point) return
  const lon = Number(point.lon)
  const lat = Number(point.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  removeMapPointMarker()
  const color = Cesium.Color.fromCssColorString('#ffd166')
  const lonLabel = `${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`
  const latLabel = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}`
  mapPointMarker = current.entities.add({
    name: '环境特征选点',
    position: Cesium.Cartesian3.fromDegrees(lon, lat, 35),
    point: {
      pixelSize: 11,
      color,
      outlineColor: Cesium.Color.fromCssColorString('#062533'),
      outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
    label: {
      text: `${lonLabel}, ${latLabel}`,
      font: '12px "Microsoft YaHei",sans-serif',
      fillColor: Cesium.Color.WHITE,
      outlineColor: Cesium.Color.fromCssColorString('#062533'),
      outlineWidth: 3,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString('#062533').withAlpha(0.78),
      backgroundPadding: new Cesium.Cartesian2(6, 4),
      pixelOffset: new Cesium.Cartesian2(0, -22),
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  })
  current.scene.requestRender?.()
}

function parseRouteTextPoints(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [x, y] = line.split(/[,，\s]+/).filter(Boolean).map(Number)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null
      return { lon: Number(x.toFixed(4)), lat: Number(y.toFixed(4)) }
    })
    .filter(Boolean)
}

function syncRouteText() {
  form.routeText = routeMapPoints.value
    .map(point => `${point.lon}, ${point.lat}`)
    .join('\n')
}

function routePolylinePositions() {
  const points = [...routeMapPoints.value]
  if (mapPickActive.value && activeMode.value === 'route' && routePreviewPoint.value) {
    points.push(routePreviewPoint.value)
  }
  if (points.length < 2) return undefined
  const coordinates = []
  for (const point of points) {
    coordinates.push(Number(point.lon), Number(point.lat), 1600)
  }
  return Cesium.Cartesian3.fromDegreesArrayHeights(coordinates)
}

function ensureRouteLineEntity() {
  const current = liveViewer()
  if (!current || routeLineEntity) return
  routeLineEntity = current.entities.add({
    name: '环境查询航线',
    polyline: {
      positions: new Cesium.CallbackProperty(routePolylinePositions, false),
      width: 3,
      material: new Cesium.PolylineDashMaterialProperty({
        color: Cesium.Color.fromCssColorString('#ffd166'),
        dashLength: 16,
      }),
      clampToGround: false,
      arcType: Cesium.ArcType.RHUMB,
    },
  })
}

function addRoutePointMarker(point, index) {
  const current = liveViewer()
  if (!current) return
  const color = Cesium.Color.fromCssColorString('#ffd166')
  routeMarkerEntities.push(current.entities.add({
    name: `环境查询航线点 ${index + 1}`,
    position: Cesium.Cartesian3.fromDegrees(Number(point.lon), Number(point.lat), 1850),
    point: {
      pixelSize: 10,
      color,
      outlineColor: Cesium.Color.fromCssColorString('#062533'),
      outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
    label: {
      text: String(index + 1),
      font: '600 11px "Microsoft YaHei",sans-serif',
      fillColor: Cesium.Color.fromCssColorString('#062533'),
      showBackground: true,
      backgroundColor: color,
      backgroundPadding: new Cesium.Cartesian2(4, 2),
      pixelOffset: new Cesium.Cartesian2(0, -20),
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  }))
}

function rebuildRouteTrack() {
  const current = liveViewer()
  if (!current) return
  routeMarkerEntities.forEach(entity => current.entities?.remove?.(entity))
  routeMarkerEntities = []
  ensureRouteLineEntity()
  routeMapPoints.value.forEach((point, index) => addRoutePointMarker(point, index))
  current.scene.requestRender?.()
}

function addRouteMapPoint(point) {
  const lon = Number(point?.lon)
  const lat = Number(point?.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  const next = { lon: Number(lon.toFixed(4)), lat: Number(lat.toFixed(4)) }
  const last = routeMapPoints.value[routeMapPoints.value.length - 1]
  if (last && last.lon === next.lon && last.lat === next.lat) return
  routeMapPoints.value = [...routeMapPoints.value, next]
  routePointAddedAt.push(Date.now())
  routePreviewPoint.value = null
  syncRouteText()
  ensureRouteLineEntity()
  addRoutePointMarker(next, routeMapPoints.value.length - 1)
  liveViewer()?.scene?.requestRender?.()
}

function undoRouteMapPoint() {
  if (!routeMapPoints.value.length) return
  // 航线状态只属于环境查询项，写回前先切到该特征。
  activeFeatureId.value = 'environment'
  routeMapPoints.value = routeMapPoints.value.slice(0, -1)
  routePointAddedAt.pop()
  routePreviewPoint.value = null
  syncRouteText()
  rebuildRouteTrack()
}

function clearRouteMapPoints() {
  activeFeatureId.value = 'environment'
  routeMapPoints.value = []
  routePointAddedAt = []
  routePreviewPoint.value = null
  syncRouteText()
  rebuildRouteTrack()
}

/**
 * 双击完成航线：丢弃最近 1~2 个由双击手势落下的点（与场景模式航迹选点一致），
 * 然后停止取点；不移动相机。
 */
function finishRoutePick({ dropDoubleClick = false } = {}) {
  // 同一次双击可能先后触发 LEFT_CLICK 与 LEFT_DOUBLE_CLICK，只允许完成一次。
  if (!mapPickActive.value) return
  if (dropDoubleClick && routeMapPoints.value.length) {
    const now = Date.now()
    let removed = 0
    while (removed < 2 && routeMapPoints.value.length) {
      const addedAt = routePointAddedAt[routePointAddedAt.length - 1] || 0
      if (now - addedAt > 600) break
      routeMapPoints.value = routeMapPoints.value.slice(0, -1)
      routePointAddedAt.pop()
      removed += 1
    }
    if (removed) {
      syncRouteText()
      rebuildRouteTrack()
    }
  }
  stopMapPick({ keepSelection: true })
  startCameraGuard()
  liveViewer()?.scene?.requestRender?.()
}

function clearRouteTrack() {
  const current = liveViewer()
  if (current) {
    if (routeLineEntity) current.entities?.remove?.(routeLineEntity)
    routeMarkerEntities.forEach(entity => current.entities?.remove?.(entity))
  }
  routeLineEntity = null
  routeMarkerEntities = []
  routePreviewPoint.value = null
  current?.scene?.requestRender?.()
}

function stopMapPick({ keepSelection = true } = {}) {
  mapHandler?.destroy?.()
  mapHandler = null
  const current = liveViewer()
  if (current?.canvas?.style) current.canvas.style.cursor = ''
  dragStart = null
  dragCurrent = null
  mapPickActive.value = false
  screenCursor.value = null
  routePreviewPoint.value = null
  routeLastClickAt = 0
  scheduleRestoreViewerDoubleClick()
  current?.scene?.requestRender?.()
  if (!keepSelection) removeMapSelection()
}

function continuousLongitudeSpan(startLon, endLon) {
  let start = Number(startLon)
  let end = Number(endLon)
  const delta = end - start
  if (delta > 180) end -= 360
  else if (delta < -180) end += 360
  let west = Math.min(start, end)
  let east = Math.max(start, end)
  if (west < -180) {
    west += 360
    east += 360
  }
  return { west, east }
}

function normalizeLongitude(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return number
  return ((number + 180) % 360 + 360) % 360 - 180
}

/**
 * 把连续经度区间拆成不跨 180° 的显示矩形。
 * 跨日界线时拆成 [west, 180] 与 [-180, east] 两块，避免把越界矩形交给 Cesium。
 */
function displayLongitudeRanges(bounds) {
  if (!bounds) return []
  const west = normalizeLongitude(bounds.west)
  const east = normalizeLongitude(bounds.east)
  if (east === west) return []
  if (east > west) return [{ west, east }]
  return [
    { west, east: 180 },
    { west: -180, east },
  ].filter(range => range.east > range.west)
}

function selectionDegrees() {
  if (!dragStart || !dragCurrent) return selectedBounds
  const { west, east } = continuousLongitudeSpan(dragStart.lon, dragCurrent.lon)
  return {
    west,
    south: Math.min(dragStart.lat, dragCurrent.lat),
    east,
    north: Math.max(dragStart.lat, dragCurrent.lat),
  }
}

function ensureSelectionEntity() {
  const current = liveViewer()
  if (!current || mapSelectionEntity) return
  const cyan = Cesium.Color.fromCssColorString('#63ecff')
  const cornerPosition = (index) => new Cesium.CallbackProperty(() => {
    const bounds = selectionDegrees()
    if (!bounds) return undefined
    const corners = [
      [bounds.west, bounds.south],
      [bounds.east, bounds.south],
      [bounds.east, bounds.north],
      [bounds.west, bounds.north],
    ]
    return Cesium.Cartesian3.fromDegrees(normalizeLongitude(corners[index][0]), corners[index][1], 1600)
  }, false)
  mapSelectionEntity = current.entities.add({
    name: '环境特征手动框选',
    rectangle: {
      coordinates: new Cesium.CallbackProperty(() => {
        const bounds = selectionDegrees()
        const range = displayLongitudeRanges(bounds)[0]
        return range ? Cesium.Rectangle.fromDegrees(range.west, bounds.south, range.east, bounds.north) : undefined
      }, false),
      material: Cesium.Color.fromCssColorString('#20d8f4').withAlpha(0.22),
      // RectangleGraphics 的 outline 在部分 Windows/ANGLE 显卡上可能不显示，
      // 边框由下方独立的宽折线绘制。
      outline: false,
      height: 1200,
    },
  })
  mapSelectionSecondaryEntity = current.entities.add({
    name: '环境特征手动框选（跨经线）',
    rectangle: {
      coordinates: new Cesium.CallbackProperty(() => {
        const bounds = selectionDegrees()
        const range = displayLongitudeRanges(bounds)[1]
        return range ? Cesium.Rectangle.fromDegrees(range.west, bounds.south, range.east, bounds.north) : undefined
      }, false),
      material: Cesium.Color.fromCssColorString('#20d8f4').withAlpha(0.22),
      outline: false,
      height: 1200,
    },
  })
  mapSelectionOutlineEntity = current.entities.add({
    name: '环境特征框选边界',
    polyline: {
      positions: new Cesium.CallbackProperty(() => {
        const bounds = selectionDegrees()
        if (!bounds) return undefined
        const west = normalizeLongitude(bounds.west)
        const east = normalizeLongitude(bounds.east)
        return Cesium.Cartesian3.fromDegreesArrayHeights([
          west, bounds.south, 1500,
          east, bounds.south, 1500,
          east, bounds.north, 1500,
          west, bounds.north, 1500,
          west, bounds.south, 1500,
        ])
      }, false),
      width: 3,
      material: cyan,
      depthFailMaterial: cyan.withAlpha(0.95),
      clampToGround: false,
      arcType: Cesium.ArcType.RHUMB,
    },
  })
  mapSelectionCornerEntities = [0, 1, 2, 3].map(index => current.entities.add({
    name: '环境特征框选角点',
    position: cornerPosition(index),
    point: {
      pixelSize: 7,
      color: cyan,
      outlineColor: Cesium.Color.fromCssColorString('#062533'),
      outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  }))
}

/** 海洋锋/中尺度涡渲染后只去掉规则矩形填充；屏幕坐标标签、尺寸与“加载”按钮保留。 */
function hideSelectionRectangleFill() {
  const current = liveViewer()
  if (current) {
    if (mapSelectionEntity) current.entities?.remove?.(mapSelectionEntity)
    if (mapSelectionSecondaryEntity) current.entities?.remove?.(mapSelectionSecondaryEntity)
    if (mapSelectionOutlineEntity) current.entities?.remove?.(mapSelectionOutlineEntity)
    mapSelectionCornerEntities.forEach(entity => current.entities?.remove?.(entity))
  }
  mapSelectionEntity = null
  mapSelectionSecondaryEntity = null
  mapSelectionOutlineEntity = null
  mapSelectionCornerEntities = []
}

function applySelectedBounds() {
  const bounds = selectionDegrees()
  if (!bounds) return
  setSelectedBounds(bounds)
}

function setSelectedBounds(bounds) {
  // 选框、表单和请求必须共用同一份精度；否则原始鼠标坐标与四位小数请求边界
  // 会相差数米，在高缩放级别下表现为影像与边框之间的一条细缝。
  const next = {
    west: Number(bounds.west.toFixed(4)),
    south: Number(bounds.south.toFixed(4)),
    east: Number(bounds.east.toFixed(4)),
    north: Number(bounds.north.toFixed(4)),
  }
  if (selectedBounds
    && next.west === selectedBounds.west && next.south === selectedBounds.south
    && next.east === selectedBounds.east && next.north === selectedBounds.north) return
  selectedBounds = next
  selectionComplete.value = true
  form.bottomLeftX = selectedBounds.west
  form.bottomLeftY = selectedBounds.south
  form.topRightX = selectedBounds.east
  form.topRightY = selectedBounds.north
  rememberFeatureSelection({
    featureId: activeFeatureId.value,
    mode: activeMode.value,
    bounds: selectedBounds,
    form,
  })
  if (activeFeatureId.value === 'ocean-front'
    && (selectedBounds.east - selectedBounds.west < 0.5 || selectedBounds.north - selectedBounds.south < 0.5)) {
    errorText.value = '海洋锋查询区域的经纬跨度均须不小于 0.5°，请重新框选。'
  } else {
    errorText.value = ''
  }
}

function screenSelectionBounds() {
  const selection = screenSelection.value
  if (!selection) return null
  const start = pickGlobe(new Cesium.Cartesian2(selection.startX, selection.startY))
  const end = pickGlobe(new Cesium.Cartesian2(selection.endX, selection.endY))
  if (!start || !end) return null
  const { west, east } = continuousLongitudeSpan(start.lon, end.lon)
  return {
    west,
    south: Math.min(start.lat, end.lat),
    east,
    north: Math.max(start.lat, end.lat),
  }
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function selectionViewportSize() {
  const canvas = liveViewer()?.canvas
  return {
    width: canvas?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0),
    height: canvas?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 0),
  }
}

function currentScreenRect() {
  const selection = screenSelection.value
  if (!selection) return null
  return {
    left: Math.min(selection.startX, selection.endX),
    top: Math.min(selection.startY, selection.endY),
    width: Math.abs(selection.endX - selection.startX),
    height: Math.abs(selection.endY - selection.startY),
  }
}

function applyScreenRectToSelection(rect) {
  screenSelection.value = {
    startX: rect.left,
    startY: rect.top,
    endX: rect.left + rect.width,
    endY: rect.top + rect.height,
  }
  const bounds = screenSelectionBounds()
  if (bounds) setSelectedBounds(bounds)
  liveViewer()?.scene?.requestRender?.()
}

function resizeSelectionRect(rect, handle, dx, dy, viewportWidth, viewportHeight) {
  const key = String(handle || '').toLowerCase()
  const min = 12
  const margin = 4
  let left = rect.left
  let top = rect.top
  let right = rect.left + rect.width
  let bottom = rect.top + rect.height
  if (key.includes('w')) left = clampNumber(left + dx, margin, right - min)
  if (key.includes('e')) right = clampNumber(right + dx, left + min, viewportWidth - margin)
  if (key.includes('n')) top = clampNumber(top + dy, margin, bottom - min)
  if (key.includes('s')) bottom = clampNumber(bottom + dy, top + min, viewportHeight - margin)
  return {
    left,
    top,
    width: Math.max(min, right - left),
    height: Math.max(min, bottom - top),
  }
}

function stopSelectionAdjust() {
  selectionDrag = null
  window.removeEventListener('pointermove', onSelectionAdjustMove)
  window.removeEventListener('pointerup', onSelectionAdjustEnd)
  window.removeEventListener('pointercancel', onSelectionAdjustEnd)
}

function onSelectionAdjustMove(event) {
  if (!selectionDrag || event.pointerId !== selectionDrag.pointerId) return
  const { width, height } = selectionViewportSize()
  if (!width || !height) return
  const dx = event.clientX - selectionDrag.startX
  const dy = event.clientY - selectionDrag.startY
  let next
  if (selectionDrag.type === 'move') {
    const margin = 4
    next = {
      left: clampNumber(selectionDrag.startRect.left + dx, margin, Math.max(margin, width - margin - selectionDrag.startRect.width)),
      top: clampNumber(selectionDrag.startRect.top + dy, margin, Math.max(margin, height - margin - selectionDrag.startRect.height)),
      width: selectionDrag.startRect.width,
      height: selectionDrag.startRect.height,
    }
  } else {
    next = resizeSelectionRect(selectionDrag.startRect, selectionDrag.handle, dx, dy, width, height)
  }
  applyScreenRectToSelection(next)
}

function onSelectionAdjustEnd(event) {
  if (selectionDrag && event && event.pointerId !== selectionDrag.pointerId) return
  stopSelectionAdjust()
  selectionGeoLocked.value = true
  const bounds = screenSelectionBounds()
  if (bounds) setSelectedBounds(bounds)
  liveViewer()?.scene?.requestRender?.()
}

function startSelectionAdjust(type, handle, event) {
  if (event.button !== 0) return
  const rect = currentScreenRect()
  if (!rect) return
  stopSelectionAdjust()
  ensureSelectionEntity()
  selectionGeoLocked.value = false
  selectionDrag = {
    type,
    handle: type === 'resize' ? handle : '',
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startRect: rect,
  }
  window.addEventListener('pointermove', onSelectionAdjustMove)
  window.addEventListener('pointerup', onSelectionAdjustEnd)
  window.addEventListener('pointercancel', onSelectionAdjustEnd)
}

function startSelectionMove(event) {
  startSelectionAdjust('move', '', event)
}

function startSelectionResize(handle, event) {
  startSelectionAdjust('resize', handle, event)
}

function forwardSelectionWheel(event) {
  const canvas = liveViewer()?.canvas
  if (!canvas || typeof WheelEvent === 'undefined') return
  canvas.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaMode: event.deltaMode,
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    clientX: event.clientX,
    clientY: event.clientY,
  }))
}

function projectSelectionToScreen() {
  const current = liveViewer()
  if (!current || !selectedBounds) return
  const project = Cesium.SceneTransforms?.worldToWindowCoordinates
    || Cesium.SceneTransforms?.wgs84ToWindowCoordinates
  if (typeof project !== 'function') return
  const corners = [
    [selectedBounds.west, selectedBounds.south],
    [selectedBounds.east, selectedBounds.south],
    [selectedBounds.east, selectedBounds.north],
    [selectedBounds.west, selectedBounds.north],
  ].map(([lon, lat]) => project(
    current.scene,
    Cesium.Cartesian3.fromDegrees(normalizeLongitude(lon), lat, 1500),
  )).filter(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))
  if (corners.length !== 4) return
  const next = {
    startX: Math.min(...corners.map(point => point.x)),
    startY: Math.min(...corners.map(point => point.y)),
    endX: Math.max(...corners.map(point => point.x)),
    endY: Math.max(...corners.map(point => point.y)),
  }
  const previous = screenSelection.value
  if (previous && Object.keys(next).every(key => Math.abs(next[key] - previous[key]) < 0.5)) return
  screenSelection.value = next
}

function onViewerPostRender() {
  if (activeMode.value !== 'region' || !selectedBounds) return
  if (selectionGeoLocked.value) {
    projectSelectionToScreen()
    return
  }
  if (!screenSelection.value) return
  if (!mapPickActive.value) {
    const bounds = screenSelectionBounds()
    if (bounds) setSelectedBounds(bounds)
  }
}

function loadSelectionTerrain() {
  if (!selectedBounds) return
  selectionGeoLocked.value = true
  rememberFeatureBoundary(selectedBounds)
  emit('load-terrain', { ...selectedBounds })
}

function startMapPick() {
  const current = liveViewer()
  if (!current || !Cesium.ScreenSpaceEventHandler) {
    errorText.value = '数字地球尚未准备好，暂时无法地图选取。'
    return
  }
  stopMapPick({ keepSelection: false })
  removeMapPointMarker()
  forgetFeatureSelection()
  // 取点期间禁用地球默认的双击缩放/跟踪，双击只用于完成航线。
  suppressViewerDoubleClick(current)
  mapPickActive.value = true
  current.canvas.style.cursor = 'crosshair'
  mapHandler = new Cesium.ScreenSpaceEventHandler(current.canvas)
  mapHandler.setInputAction((event) => {
    const point = pickGlobe(event.endPosition)
    if (!point) {
      screenCursor.value = null
      return
    }
    if (activeMode.value === 'route') {
      // 取航线点期间，鼠标位置作为最后一段预览虚线，形成与量测工具一致的反馈。
      routePreviewPoint.value = { lon: point.lon, lat: point.lat }
      screenCursor.value = screenPoint(event.endPosition, point)
      current.scene.requestRender?.()
      return
    }
    updateScreenSelection(event.endPosition, point)
    if (dragStart) dragCurrent = point
    current.scene.requestRender?.()
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE)
  if (activeMode.value === 'point') {
    mapHandler.setInputAction((event) => {
      const point = pickGlobe(event.position)
      if (!point) return
      form.coordX = Number(point.lon.toFixed(4))
      form.coordY = Number(point.lat.toFixed(4))
      showMapPointMarker(point)
      stopMapPick({ keepSelection: false })
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
    return
  }
  if (activeMode.value === 'route') {
    mapHandler.setInputAction((event) => {
      const point = pickGlobe(event.position)
      if (!point) return
      // 双击完成：400 ms 内的第二次单击不再新增点，而是结束航线取点。
      const now = performance.now()
      if (routeLastClickAt && now - routeLastClickAt <= 400) {
        routeLastClickAt = 0
        finishRoutePick({ dropDoubleClick: true })
        return
      }
      routeLastClickAt = now
      addRouteMapPoint(point)
      liveViewer()?.scene?.requestRender?.()
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
    mapHandler.setInputAction(() => {
      if (routeMapPoints.value.length) undoRouteMapPoint()
    }, Cesium.ScreenSpaceEventType.RIGHT_CLICK)
    // 兼容识别较慢的系统双击：结束取点，并丢弃双击手势落下的点。
    mapHandler.setInputAction(() => {
      finishRoutePick({ dropDoubleClick: true })
    }, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
    return
  }
  mapHandler.setInputAction((event) => {
    const point = pickGlobe(event.position)
    if (!point) return
    if (!dragStart) {
      dragStart = point
      dragCurrent = point
      selectedBounds = null
      beginScreenSelection(event.position, point)
      ensureSelectionEntity()
      current.scene.requestRender?.()
      return
    }
    dragCurrent = point
    updateScreenSelection(event.position, point)
    applySelectedBounds()
    stopMapPick({ keepSelection: true })
    current.scene.requestRender?.()
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK)
}

function toggleMapPick() {
  if (mapPickActive.value) stopMapPick({ keepSelection: true })
  else startMapPick()
}

function taggedLayers(current, flag) {
  const list = []
  const layers = current?.imageryLayers
  if (!layers) return list
  for (let index = 0; index < layers.length; index += 1) {
    const layer = layers.get(index)
    if (layer?.[flag]) list.push(layer)
  }
  return list
}

function taggedEntities(current, flag) {
  return Array.from(current?.entities?.values || []).filter(entity => entity?.[flag])
}

function uniqueItems(items) {
  return Array.from(new Set(items))
}

function clearFeatureBoundary() {
  const current = liveViewer()
  if (current) {
    uniqueItems([...featureBoundaryEntities, ...taggedEntities(current, '_envFeatureBoundary')])
      .forEach(entity => current.entities?.remove?.(entity))
  }
  featureBoundaryEntities = []
  current?.scene?.requestRender?.()
}

function drawFeatureBoundary(bounds) {
  clearFeatureBoundary()
  const current = liveViewer()
  if (!current || !bounds) return
  const material = new Cesium.PolylineDashMaterialProperty({
    color: Cesium.Color.fromCssColorString('#63ecff').withAlpha(0.96),
    dashLength: 14,
  })
  for (const range of displayLongitudeRanges(bounds)) {
    const positions = Cesium.Cartesian3.fromDegreesArrayHeights([
      range.west, bounds.south, 1500,
      range.east, bounds.south, 1500,
      range.east, bounds.north, 1500,
      range.west, bounds.north, 1500,
      range.west, bounds.south, 1500,
    ])
    const entity = current.entities.add({
      name: '环境特征区域边界',
      polyline: {
        positions,
        width: 2.5,
        material,
        clampToGround: false,
        arcType: Cesium.ArcType.RHUMB,
      },
    })
    entity._envFeatureBoundary = true
    featureBoundaryEntities.push(entity)
  }
  rememberFeatureBoundary(bounds)
  current.scene.requestRender?.()
}

function clearOceanFrontLayer() {
  oceanFrontLayerToken += 1
  const current = liveViewer()
  if (current) {
    uniqueItems([...oceanFrontLayers, ...taggedLayers(current, '_envOceanFront')])
      .forEach(layer => current.imageryLayers?.remove?.(layer, true))
    uniqueItems([...oceanFrontAxisEntities, ...taggedEntities(current, '_envOceanFrontAxis')])
      .forEach(entity => current.entities?.remove?.(entity))
  }
  oceanFrontLayers = []
  oceanFrontAxisEntities = []
  oceanFrontLegend.value = null
  current?.scene?.requestRender?.()
}

function removeOceanFrontLayer() {
  clearOceanFrontLayer()
  forgetOceanFrontOverlay()
  environmentFeatureOverlayState.layers.oceanFront = false
  const remaining = environmentFeatureOverlayState.mesoscaleEddy?.bounds
  if (remaining) drawFeatureBoundary(remaining)
  else clearFeatureBoundary()
}

function restoreStoredFeatureOverlays() {
  const stored = environmentFeatureOverlayState
  const current = liveViewer()
  if (!current) return
  // 场景/全球来回切换时共享同一个 Cesium viewer：保留已有影像层并接管引用，
  // 只有确实不存在时才按缓存 payload 重新绘制，避免叠加或“返回后消失”。
  const existingOceanLayers = taggedLayers(current, '_envOceanFront')
  if (existingOceanLayers.length) {
    oceanFrontLayers = existingOceanLayers
    oceanFrontAxisEntities = taggedEntities(current, '_envOceanFrontAxis')
    if (stored.oceanFront?.payload) {
      try {
        const image = buildOceanFrontImage(stored.oceanFront.payload)
        oceanFrontLegend.value = {
          min: image.min,
          max: image.max,
          axisCount: Array.isArray(stored.oceanFront.payload.frontAxes)
            ? stored.oceanFront.payload.frontAxes.length
            : 0,
        }
      } catch { /* ignore */ }
    }
  } else if (stored.oceanFront?.payload) {
    try {
      renderOceanFrontLayer(stored.oceanFront.payload, stored.oceanFront.bounds)
    } catch (error) {
      console.warn('[环境特征] 恢复海洋锋贴图失败：', error?.message ?? error)
    }
  }
  const existingEddyLayers = taggedLayers(current, '_envMesoscaleEddy')
  if (existingEddyLayers.length) {
    mesoscaleEddyLayers = existingEddyLayers
    mesoscaleEddyContourEntities = taggedEntities(current, '_envEddyContour')
    if (stored.mesoscaleEddy?.payload) {
      try {
        const image = buildSeaLevelAnomalyImage(stored.mesoscaleEddy.payload)
        mesoscaleEddyLegend.value = { amplitude: image.amplitude, time: image.time }
      } catch { /* ignore */ }
    }
  } else if (stored.mesoscaleEddy?.payload) {
    try {
      renderMesoscaleEddyLayer(stored.mesoscaleEddy.payload, stored.mesoscaleEddy.bounds)
    } catch (error) {
      console.warn('[环境特征] 恢复中尺度涡贴图失败：', error?.message ?? error)
    }
  }
  featureBoundaryEntities = taggedEntities(current, '_envFeatureBoundary')
  if (!featureBoundaryEntities.length && stored.boundary && !stored.oceanFront && !stored.mesoscaleEddy) {
    drawFeatureBoundary(stored.boundary)
  }
  applyOverlayVisibility()
}

/** 从地形视图返回全球视图后，恢复上次的框选范围、经纬度标签与“加载”按钮。 */
function restoreStoredFeatureSelection() {
  const stored = environmentFeatureOverlayState.selection
  const bounds = stored?.bounds
  if (!bounds) return
  const feature = FEATURES.find(item => item.id === stored.featureId)
  if (!feature || !feature.modes.includes('region')) return
  restoringSelection = true
  environmentMenuOpen.value = true
  if (!expandedFeatureIds.value.includes(feature.id)) {
    expandedFeatureIds.value = [...expandedFeatureIds.value, feature.id]
  }
  activeFeatureId.value = feature.id
  activeMode.value = 'region'
  if (stored.form) Object.assign(form, stored.form)
  form.bottomLeftX = Number(bounds.west)
  form.bottomLeftY = Number(bounds.south)
  form.topRightX = Number(bounds.east)
  form.topRightY = Number(bounds.north)
  selectedBounds = {
    west: Number(bounds.west),
    south: Number(bounds.south),
    east: Number(bounds.east),
    north: Number(bounds.north),
  }
  selectionComplete.value = true
  selectionGeoLocked.value = true
  ensureSelectionEntity()
  projectSelectionToScreen()
  nextTick(() => { restoringSelection = false })
}

function drawOceanFrontAxes(current, axes) {
  for (const [index, axis] of Array.from(axes || []).entries()) {
    const longitude = Array.from(axis?.longitude || [], Number)
    const latitude = Array.from(axis?.latitude || [], Number)
    const coordinates = []
    for (let point = 0; point < Math.min(longitude.length, latitude.length); point++) {
      if (Number.isFinite(longitude[point]) && Number.isFinite(latitude[point])) {
        coordinates.push(longitude[point], latitude[point], 1500)
      }
    }
    if (coordinates.length < 6) continue
    oceanFrontAxisEntities.push(current.entities.add({
      name: `海洋锋轴线 ${axis?.lineId || index + 1}`,
      description: `长度 ${Number(axis?.lengthKm || 0).toFixed(1)} km`,
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArrayHeights(coordinates),
        width: 2.5,
        clampToGround: false,
        arcType: Cesium.ArcType.RHUMB,
        material: Cesium.Color.fromCssColorString('#000000').withAlpha(0.98),
      },
    }))
  }
}

function continuousQueryBounds(image, queryBounds) {
  const bounds = queryBounds || {
    bottomLeftX: image.west,
    bottomLeftY: image.south,
    topRightX: image.east,
    topRightY: image.north,
  }
  return {
    west: Number(bounds.bottomLeftX),
    south: Number(bounds.bottomLeftY),
    east: Number(bounds.topRightX),
    north: Number(bounds.topRightY),
  }
}

/**
 * 影像纹理按连续经度生成，但 Cesium 影像层无法显示跨 180° 的矩形。
 * 这里把请求区间拆成不跨 180° 的显示段，并给出各段对应的纹理列范围。
 */
function imageDisplaySegments(image, queryBounds) {
  const bounds = continuousQueryBounds(image, queryBounds)
  const west = bounds.west
  const east = bounds.east
  if (!Number.isFinite(west) || !Number.isFinite(east) || !(east > west)) return []
  const width = east - west
  const columnAt = lon => Math.max(0, Math.min(image.cols, Math.round(((Number(lon) - west) / width) * image.cols)))
  if (east <= 180.0) {
    return [{
      west, south: bounds.south, east, north: bounds.north,
      colStart: 0, colEnd: image.cols,
    }]
  }
  const split = Math.max(1, Math.min(image.cols - 1, columnAt(180.0)))
  return [
    { west, south: bounds.south, east: 180, north: bounds.north, colStart: 0, colEnd: split },
    { west: -180, south: bounds.south, east: east - 360, north: bounds.north, colStart: split, colEnd: image.cols },
  ].filter(segment => segment.east > segment.west && segment.colEnd > segment.colStart)
}

function cropImageCanvas(image, colStart, colEnd) {
  const width = Math.max(1, colEnd - colStart)
  const documentRef = image.canvas?.ownerDocument || globalThis.document
  const canvas = documentRef?.createElement?.('canvas')
  if (!canvas) throw new Error('当前环境无法裁剪海洋特征贴图。')
  canvas.width = width
  canvas.height = image.rows
  const context = canvas.getContext('2d')
  context.drawImage(image.canvas, colStart, 0, width, image.rows, 0, 0, width, image.rows)
  return canvas
}

function buildWrappedImageProviders(image, queryBounds, credit) {
  return imageDisplaySegments(image, queryBounds).map(segment => new Cesium.SingleTileImageryProvider({
    url: cropImageCanvas(image, segment.colStart, segment.colEnd).toDataURL('image/png'),
    tileWidth: segment.colEnd - segment.colStart,
    tileHeight: image.rows,
    rectangle: Cesium.Rectangle.fromDegrees(segment.west, segment.south, segment.east, segment.north),
    credit,
  }))
}

function renderOceanFrontLayer(payload, queryBounds) {
  const current = liveViewer()
  if (!current) throw new Error('数字地球尚未准备好，无法绘制海洋锋。')
  const image = buildOceanFrontImage(payload)
  const bounds = continuousQueryBounds(image, queryBounds)
  clearOceanFrontLayer()
  const token = oceanFrontLayerToken
  const providers = buildWrappedImageProviders(image, queryBounds, '海洋锋强度伪彩图')
  if (!providers.length) return
  rememberOceanFrontOverlay(payload, bounds)
  environmentFeatureOverlayState.layers.oceanFront = true
  const attach = () => {
    if (token !== oceanFrontLayerToken || !liveViewer()) return
    oceanFrontLayers = providers.map(provider => {
      const layer = current.imageryLayers.addImageryProvider(provider)
      layer.alpha = 0.82
      layer._envOceanFront = true
      return layer
    })
    drawOceanFrontAxes(current, payload?.frontAxes)
    oceanFrontAxisEntities.forEach(entity => { entity._envOceanFrontAxis = true })
    oceanFrontLegend.value = {
      min: image.min,
      max: image.max,
      axisCount: oceanFrontAxisEntities.length,
    }
    drawFeatureBoundary(bounds)
    restoreGlobeInteraction(current)
    applyOverlayVisibility()
    current.scene.requestRender?.()
  }
  if (providers.every(provider => provider.ready === true)) attach()
  else Promise.all(providers.map(provider => (
    provider.ready === true || !provider.readyPromise ? Promise.resolve() : provider.readyPromise
  ))).then(attach, error => {
    errorText.value = `海洋锋贴图加载失败：${error?.message || error}`
  })
}

function clearMesoscaleEddyLayer() {
  mesoscaleEddyLayerToken += 1
  const current = liveViewer()
  if (current) {
    uniqueItems([...mesoscaleEddyLayers, ...taggedLayers(current, '_envMesoscaleEddy')])
      .forEach(layer => current.imageryLayers?.remove?.(layer, true))
    uniqueItems([...mesoscaleEddyContourEntities, ...taggedEntities(current, '_envEddyContour')])
      .forEach(entity => current.entities?.remove?.(entity))
  }
  mesoscaleEddyLayers = []
  mesoscaleEddyContourEntities = []
  mesoscaleEddyLegend.value = null
  current?.scene?.requestRender?.()
}

function removeMesoscaleEddyLayer() {
  clearMesoscaleEddyLayer()
  forgetMesoscaleEddyOverlay()
  environmentFeatureOverlayState.layers.mesoscaleEddy = false
  const remaining = environmentFeatureOverlayState.oceanFront?.bounds
  if (remaining) drawFeatureBoundary(remaining)
  else clearFeatureBoundary()
}

function restoreGlobeInteraction(current) {
  const controller = current?.scene?.screenSpaceCameraController
  if (!controller) return
  controller.enableInputs = true
  controller.enableZoom = true
  controller.enableRotate = true
  controller.enableTilt = true
  controller.enableLook = true
  controller.enableTranslate = true
}

/** 按环境特征图层开关同步地球影像/锋线/涡线的显隐。 */
function applyOverlayVisibility() {
  const current = liveViewer()
  const oceanVisible = environmentFeatureOverlayState.layers.oceanFront !== false
  const eddyVisible = environmentFeatureOverlayState.layers.mesoscaleEddy !== false
  const oceanLayers = uniqueItems([...oceanFrontLayers, ...taggedLayers(current, '_envOceanFront')])
  for (const layer of oceanLayers) layer.show = oceanVisible
  const oceanAxes = uniqueItems([...oceanFrontAxisEntities, ...taggedEntities(current, '_envOceanFrontAxis')])
  for (const entity of oceanAxes) entity.show = oceanVisible
  const eddyLayers = uniqueItems([...mesoscaleEddyLayers, ...taggedLayers(current, '_envMesoscaleEddy')])
  for (const layer of eddyLayers) layer.show = eddyVisible
  const eddyContours = uniqueItems([...mesoscaleEddyContourEntities, ...taggedEntities(current, '_envEddyContour')])
  for (const entity of eddyContours) entity.show = eddyVisible
  const boundaryVisible = oceanVisible || eddyVisible
  const boundaries = uniqueItems([...featureBoundaryEntities, ...taggedEntities(current, '_envFeatureBoundary')])
  for (const entity of boundaries) entity.show = boundaryVisible
  current?.scene?.requestRender?.()
}

function drawEddyContours(current, product, color, name) {
  const material = new Cesium.PolylineDashMaterialProperty({
    color: Cesium.Color.fromCssColorString(color).withAlpha(0.96),
    dashLength: 14,
  })
  for (const [index, contour] of Array.from(product?.contour || []).entries()) {
    const longitude = Array.from(contour?.longitude || [], Number)
    const latitude = Array.from(contour?.latitude || [], Number)
    const coordinates = []
    for (let point = 0; point < Math.min(longitude.length, latitude.length); point++) {
      if (Number.isFinite(longitude[point]) && Number.isFinite(latitude[point])) {
        // 稍微抬离椭球表面，避免使用昂贵的 GroundPolyline 贴地重建。
        coordinates.push(longitude[point], latitude[point], 1200)
      }
    }
    if (coordinates.length < 9) continue
    const entity = current.entities.add({
      name: `${name} ${index + 1}`,
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArrayHeights(coordinates),
        width: 3,
        clampToGround: false,
        arcType: Cesium.ArcType.RHUMB,
        material,
      },
    })
    entity._envEddyContour = true
    mesoscaleEddyContourEntities.push(entity)
  }
}

function renderMesoscaleEddyLayer(payload, queryBounds) {
  const current = liveViewer()
  if (!current) throw new Error('数字地球尚未准备好，无法绘制中尺度涡。')
  const image = buildSeaLevelAnomalyImage(payload)
  const bounds = continuousQueryBounds(image, queryBounds)
  clearMesoscaleEddyLayer()
  const token = mesoscaleEddyLayerToken
  const providers = buildWrappedImageProviders(image, queryBounds, '海面高度异常伪彩图')
  if (!providers.length) return
  rememberMesoscaleEddyOverlay(payload, bounds)
  environmentFeatureOverlayState.layers.mesoscaleEddy = true
  const attach = () => {
    if (token !== mesoscaleEddyLayerToken || !liveViewer()) return
    mesoscaleEddyLayers = providers.map(provider => {
      const layer = current.imageryLayers.addImageryProvider(provider)
      layer.alpha = 0.78
      layer._envMesoscaleEddy = true
      return layer
    })
    drawEddyContours(current, payload?.eddies?.cyclonic, '#2495ff', '冷涡')
    drawEddyContours(current, payload?.eddies?.anticyclonic, '#ff4545', '暖涡')
    mesoscaleEddyLegend.value = { amplitude: image.amplitude, time: image.time }
    drawFeatureBoundary(bounds)
    restoreGlobeInteraction(current)
    applyOverlayVisibility()
    current.scene.requestRender?.()
  }
  if (providers.every(provider => provider.ready === true)) attach()
  else Promise.all(providers.map(provider => (
    provider.ready === true || !provider.readyPromise ? Promise.resolve() : provider.readyPromise
  ))).then(attach, error => {
    errorText.value = `中尺度涡贴图加载失败：${error?.message || error}`
  })
}

// 切换到另一个特征时，清掉上一个特征的临时取点/框选，但保留其面板与参数。
/**
 * 新特征继承上一个特征的公共查询位置：点/区域/数据源与时间，
 * 区域优先使用当前仍在地球上显示、可按“加载”的选框。
 */
function copySharedCoords(targetId) {
  const sourceId = activeFeatureId.value
  if (!sourceId || sourceId === targetId) return
  const source = stateOf(sourceId)
  const target = stateOf(targetId)
  target.form.dataSource = source.form.dataSource
  target.form.time = source.form.time
  target.form.coordX = source.form.coordX
  target.form.coordY = source.form.coordY
  target.form.z = source.form.z
  if (selectionComplete.value && selectedBounds) {
    target.form.bottomLeftX = selectedBounds.west
    target.form.bottomLeftY = selectedBounds.south
    target.form.topRightX = selectedBounds.east
    target.form.topRightY = selectedBounds.north
  } else {
    target.form.bottomLeftX = source.form.bottomLeftX
    target.form.bottomLeftY = source.form.bottomLeftY
    target.form.topRightX = source.form.topRightX
    target.form.topRightY = source.form.topRightY
  }
}
function leaveActiveFeature(id) {
  if (!activeFeatureId.value || activeFeatureId.value === id) return
  // 结束上一个特征的临时取点，但保留选框/点标记，方便直接沿用“加载”。
  if (mapPickActive.value) stopMapPick({ keepSelection: true })
  copySharedCoords(id)
}
function openFeature(id) {
  const feature = FEATURES.find(item => item.id === id)
  if (!feature) return
  const switching = activeFeatureId.value && activeFeatureId.value !== id
  if (switching) {
    leaveActiveFeature(id)
    // 查询范围跟随上一个特征：有区域选框则进入区域，有点则进入点。
    const sourceMode = (selectionComplete.value && selectedBounds) ? 'region' : stateOf(activeFeatureId.value).mode
    stateOf(id).mode = feature.modes.includes(sourceMode) ? sourceMode : feature.modes[0]
  }
  if (!expandedFeatureIds.value.includes(id)) {
    expandedFeatureIds.value = [...expandedFeatureIds.value, id]
  }
  activeFeatureId.value = id
}
// 菜单内点击特征：已展开则只收起该项，其它展开项不受影响。
function toggleFeaturePanel(id) {
  if (expandedFeatureIds.value.includes(id)) {
    closeFeature(id)
    return
  }
  openFeature(id)
}
function closeFeature(id) {
  expandedFeatureIds.value = expandedFeatureIds.value.filter(item => item !== id)
  const state = stateOf(id)
  state.error = ''
  state.summary = ''
  state.json = ''
  if (id === 'environment') {
    if (mapPickActive.value && pickFeatureId.value === id) stopMapPick({ keepSelection: false })
    clearRouteTrack()
    routeMapPoints.value = []
    routePointAddedAt = []
    forgetFeatureSelection()
  } else if (mapPickActive.value && pickFeatureId.value === id) {
    stopMapPick({ keepSelection: false })
  }
  if (activeFeatureId.value === id) {
    activeFeatureId.value = expandedFeatureIds.value[expandedFeatureIds.value.length - 1] || ''
  }
}
function setFeatureMode(id, mode) {
  leaveActiveFeature(id)
  const state = stateOf(id)
  if (state.mode === mode) {
    activeFeatureId.value = id
    return
  }
  // 切到区域且已有选框时沿用同一区域，保留边框和“加载”按钮。
  const keepRegion = mode === 'region' && selectionComplete.value && Boolean(selectedBounds)
  if (!keepRegion) {
    // 同一特征切换范围时也要结束旧的地图取点，避免旧处理器继续写入新表单。
    stopMapPick({ keepSelection: false })
    removeMapPointMarker()
  }
  activeFeatureId.value = id
  state.mode = mode
  state.error = ''
  state.summary = ''
  state.json = ''
  if (id === 'environment' && mode !== 'route') {
    clearRouteTrack()
    routeMapPoints.value = []
    routePointAddedAt = []
  }
  if (keepRegion) {
    state.form.bottomLeftX = selectedBounds.west
    state.form.bottomLeftY = selectedBounds.south
    state.form.topRightX = selectedBounds.east
    state.form.topRightY = selectedBounds.north
    selectionGeoLocked.value = true
    ensureSelectionEntity()
    projectSelectionToScreen()
    liveViewer()?.scene?.requestRender?.()
  } else {
    forgetFeatureSelection()
  }
}
function toggleFeatureMapPick(id) {
  const pickingThis = mapPickActive.value && pickFeatureId.value === id
  if (pickingThis) {
    toggleMapPick()
    return
  }
  if (mapPickActive.value) stopMapPick({ keepSelection: false })
  activeFeatureId.value = id
  pickFeatureId.value = id
  toggleMapPick()
}
function revealMenuPanel(panelRef) {
  nextTick(() => {
    const panel = panelRef.value
    if (!panel) return
    panel.scrollIntoView?.({ block: 'nearest' })
  })
}
// 三个菜单相互独立：打开一个不收起另一个。
function openMeasureMenu() {
  measureMenuOpen.value = true
  revealMenuPanel(measurePanelRef)
}
function closeMeasureMenu() {
  measureMenuOpen.value = false
  cancelMeasure()
}
function openMotionMenu() {
  motionMenuOpen.value = true
  revealMenuPanel(motionPanelRef)
}
function closeMotionMenu() {
  motionMenuOpen.value = false
}
function openEnvironmentMenu() {
  environmentMenuOpen.value = true
  revealMenuPanel(environmentPanelRef)
}
function closeEnvironmentMenu() {
  environmentMenuOpen.value = false
  closePanel()
}
function toggleMotionPanel() {
  motionMenuOpen.value = false
  toggleWindFieldPanel()
}
function closePanel() {
  // 关闭环境菜单：收起所有展开项并清理临时取点。
  stopMapPick({ keepSelection: false })
  removeMapPointMarker()
  for (const id of expandedFeatureIds.value) {
    const state = stateOf(id)
    state.error = ''
    state.summary = ''
    state.json = ''
  }
  expandedFeatureIds.value = []
  activeFeatureId.value = ''
  pickFeatureId.value = ''
  clearRouteTrack()
  routeMapPoints.value = []
  routePointAddedAt = []
  forgetFeatureSelection()
}
// 手工编辑环境航线经纬度时同步地球上的连线与落点，保持“输入即所见”。
watch(() => featureStates.environment.form.routeText, (text) => {
  if (!expandedFeatureIds.value.includes('environment')) return
  if (stateOf('environment').mode !== 'route') return
  if (!liveViewer()) return
  const parsed = parseRouteTextPoints(text)
  if (JSON.stringify(parsed) === JSON.stringify(routeMapPoints.value)) return
  routeMapPoints.value = parsed
  routePointAddedAt = parsed.map(() => 0)
  rebuildRouteTrack()
})
watch(() => props.viewer, (viewer, previous) => {
  previous?.scene?.postRender?.removeEventListener?.(onViewerPostRender)
  viewer?.scene?.postRender?.addEventListener?.(onViewerPostRender)
  stopMapPick({ keepSelection: false })
  removeMapPointMarker()
  clearRouteTrack()
  if (routeMapPoints.value.length) rebuildRouteTrack()
  restoreStoredFeatureOverlays()
  restoreStoredFeatureSelection()
}, { immediate: true })

// 环境特征图层开关：与场景模式的显隐复选框共用同一状态。
watch(() => [
  environmentFeatureOverlayState.layers.oceanFront,
  environmentFeatureOverlayState.layers.mesoscaleEddy,
], () => {
  applyOverlayVisibility()
})

function apiTime() { return String(form.time || '').replace('T', ' ') }
function boundsPayload() {
  const payload = {
    bottomLeftX: Number(form.bottomLeftX), bottomLeftY: Number(form.bottomLeftY),
    topRightX: Number(form.topRightX), topRightY: Number(form.topRightY),
  }
  // 手工输入 175° → -175° 时按跨 180° 经线理解，展开成 175° → 185°。
  if (payload.topRightX < payload.bottomLeftX) payload.topRightX += 360
  if (!(payload.bottomLeftX < payload.topRightX) || !(payload.bottomLeftY < payload.topRightY)) {
    throw new Error('区域范围必须满足左下角经纬度小于右上角（跨 180° 时右上经度可填大于 180°）。')
  }
  return payload
}
function pointPayload() { return { coordX: Number(form.coordX), coordY: Number(form.coordY) } }
function basePayload() { return { dataSource: form.dataSource, time: apiTime() } }
function routePoints() {
  const points = form.routeText.split(/\r?\n/).filter(Boolean).map((line, index) => {
    const [x, y] = line.split(/[,，\s]+/).filter(Boolean).map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`航线第 ${index + 1} 行格式不正确。`)
    return { x, y }
  })
  if (points.length < 2) throw new Error('航线至少需要两个有效点。')
  return points
}
function unwrap(response) { return response?.Data?.Units?.[0]?.Response ?? response }
function responseJsonForDisplay(data) {
  if (!data?.seaLevelAnomaly) return JSON.stringify(data, null, 2)
  const grid = data.seaLevelAnomaly
  const validCount = Array.from(grid.valuesM || []).reduce(
    (count, value) => count + (value != null && Number.isFinite(Number(value)) ? 1 : 0), 0,
  )
  return JSON.stringify({
    ...data,
    seaLevelAnomaly: {
      ...grid,
      valuesM: `[已省略 ${Array.from(grid.valuesM || []).length} 个网格值；有效值 ${validCount} 个，绘图仍使用完整数组]`,
    },
  }, null, 2)
}

async function submitEnvironment() {
  const common = { ...basePayload(), dataType: form.dataType, timeRes: 0 }
  if (activeMode.value === 'point') {
    return getEnvDataStation({ ...common, ...pointPayload(), isReconstruct: false, rdataSource: form.dataSource, rtime: apiTime(), rtimeRes: 0 })
  }
  if (activeMode.value === 'route') return getEnvDataRoute({ ...common, points: routePoints() })
  return getEnvDataRegion({ ...common, ...boundsPayload(), z: Number(form.z) })
}
function regionGrid(maxAxis = 5) {
  const bounds = boundsPayload()
  const points = []
  for (let row = 0; row < maxAxis; row++) for (let col = 0; col < maxAxis; col++) {
    points.push({
      coordX: bounds.bottomLeftX + (bounds.topRightX - bounds.bottomLeftX) * col / (maxAxis - 1),
      coordY: bounds.bottomLeftY + (bounds.topRightY - bounds.bottomLeftY) * row / (maxAxis - 1),
    })
  }
  return points
}
async function submitSoundLayer() {
  const common = basePayload()
  if (activeMode.value === 'point') return analyseSoundLayer({ ...common, ...pointPayload() })
  const samples = []
  const points = regionGrid()
  for (let index = 0; index < points.length; index += 5) {
    const batch = await Promise.all(points.slice(index, index + 5).map(point => (
      analyseSoundLayer({ ...common, ...point })
    )))
    samples.push(...batch)
  }
  return { mode: 'region', rows: 5, cols: 5, samples: samples.map(unwrap) }
}
async function dispatchFeature() {
  const common = basePayload()
  if (activeFeatureId.value === 'environment') return submitEnvironment()
  if (activeFeatureId.value === 'mixed-layer') return analyseArcticMixedLayer({
    ...common, ...(activeMode.value === 'point' ? pointPayload() : boundsPayload()),
    analysisDepth: Number(form.analysisDepth), densityThreshold: Number(form.densityThreshold),
  })
  if (activeFeatureId.value === 'sound-layer') return submitSoundLayer()
  if (activeFeatureId.value === 'waveguide') return analyseWaveguide({
    ...common, ...pointPayload(), srcDepth: Number(form.srcDepth), minFreq: Number(form.minFreq), maxFreq: Number(form.maxFreq),
    minDegree: Number(form.minDegree), maxDegree: Number(form.maxDegree), minScanFreq: Number(form.minScanFreq), maxScanFreq: Number(form.maxScanFreq),
  })
  if (activeFeatureId.value === 'ocean-front') return analyseOceanFront({ ...common, ...boundsPayload(), dataType: form.frontDataType })
  if (activeFeatureId.value === 'eddy') return analyseMesoscaleEddy({ ...common, ...boundsPayload(), dayCount: Number(form.dayCount) })
  throw new Error('未选择环境特征。')
}
function submitFeature(id) {
  if (id) {
    activeFeatureId.value = id
    pickFeatureId.value = id
  }
  return submitCurrentFeature()
}
async function submitCurrentFeature() {
  const targetId = activeFeatureId.value
  const targetState = stateOf(targetId)
  const targetMode = targetState.mode
  // 无论参数来自框选还是手工输入，查询开始后都释放临时鼠标处理器。
  if (selectedBounds && targetMode === 'region') selectionGeoLocked.value = true
  stopMapPick({ keepSelection: true })
  targetState.submitting = true
  targetState.error = ''
  targetState.summary = ''
  targetState.json = ''
  try {
    const submittedFeatureId = targetId
    const submittedFeature = FEATURES.find(item => item.id === targetId) || null
    // 在异步请求前冻结本次查询边界，避免等待期间表单变化导致结果与框选范围错位。
    const submittedBounds = activeMode.value === 'region' ? boundsPayload() : null
    // 航线可能被手工修改过，提交前用输入框内容刷新一次地球上的连线。
    if (submittedFeatureId === 'environment' && targetMode === 'route') {
      const parsed = parseRouteTextPoints(targetState.form.routeText)
      if (parsed.length >= 2) {
        routeMapPoints.value = parsed
        routePointAddedAt = parsed.map(() => 0)
        rebuildRouteTrack()
      }
    }
    const response = await dispatchFeature()
    const data = unwrap(response)
    if (submittedFeatureId === 'ocean-front') {
      renderOceanFrontLayer(data, submittedBounds)
      hideSelectionRectangleFill()
    }
    if (submittedFeatureId === 'eddy') {
      renderMesoscaleEddyLayer(data, submittedBounds)
      hideSelectionRectangleFill()
    }
    targetState.summary = `${submittedFeature?.label || '环境特征'}查询完成。`
    targetState.json = responseJsonForDisplay(data)
  } catch (error) {
    targetState.error = error?.message || '环境特征查询失败。'
  } finally {
    targetState.submitting = false
  }
}

onBeforeUnmount(() => {
  props.viewer?.scene?.postRender?.removeEventListener?.(onViewerPostRender)
  stopMapPick({ keepSelection: false })
  stopCameraGuard()
  cancelScheduledDoubleClickRestore()
  restoreViewerDoubleClick()
  removeMapPointMarker()
  clearRouteTrack()
  // 海洋锋/中尺度涡图层保留在共享的 Cesium viewer 上，返回全球视图时继续显示。
})
</script>

<style scoped>
.environment-selection-screen { position: absolute; z-index: 22; box-sizing: border-box; min-width: 1px; min-height: 1px; pointer-events: none; border: 0; background: transparent; box-shadow: none; }
.environment-selection-screen.active,
.environment-selection-screen:not(.active),
.environment-selection-screen.complete { border: 0; background: transparent; box-shadow: none; }
/* 屏幕空间只保留坐标标签、尺寸与加载按钮；规则矩形完全交给地球上的不规则投影框。 */
.environment-selection-screen .corner,
.environment-selection-screen .selection-origin { display: none; }
.environment-selection-screen .corner { position: absolute; width: 7px; height: 7px; border: 1px solid #052330; background: #63ecff; box-shadow: 0 0 7px rgba(99,236,255,.9); transform: translate(-50%,-50%); }
.environment-selection-screen .corner-1 { left: 0; top: 0; }
.environment-selection-screen .corner-2 { left: 100%; top: 0; }
.environment-selection-screen .corner-3 { left: 100%; top: 100%; }
.environment-selection-screen .corner-4 { left: 0; top: 100%; }
.environment-selection-screen .selection-origin { position: absolute; left: 0; top: 0; width: 15px; height: 15px; border: 1px solid rgba(255,209,102,.95); border-radius: 50%; box-shadow: 0 0 9px rgba(255,209,102,.72); transform: translate(-50%,-50%); }
.environment-selection-screen .selection-coordinate { position: absolute; padding: 2px 4px; color: #dffaff; border: 1px solid rgba(66,166,194,.46); border-radius: 3px; background: rgba(3,27,40,.86); font: 8px ui-monospace,monospace; white-space: nowrap; }
.environment-selection-screen .coordinate-n { left: 50%; bottom: 100%; top: auto; transform: translate(-50%,-6px); }
.environment-selection-screen .coordinate-s { right: 8px; left: auto; top: 100%; bottom: auto; transform: translateY(6px); }
.environment-selection-screen .coordinate-w { right: 100%; left: auto; top: 50%; transform: translate(-6px,-50%); }
.environment-selection-screen .coordinate-e { left: 100%; right: auto; top: 50%; transform: translate(6px,-50%); }
.environment-selection-screen .selection-size { position: absolute; z-index: 1; padding: 1px 4px; color: #ffe0dd; border: 1px solid rgba(255,105,94,.42); border-radius: 3px; background: rgba(64,10,10,.78); font-family: 'Microsoft YaHei', ui-monospace, monospace; font-size: 9px; line-height: 1.4; white-space: nowrap; text-shadow: 0 1px 2px rgba(0,0,0,.8); }
.environment-selection-screen .selection-size-w { right: 8px; bottom: 100%; top: auto; transform: translateY(-6px); }
.environment-selection-screen .selection-size-h { left: 100%; top: calc(50% - 18px); transform: translate(6px,-50%); }
.environment-selection-screen .selection-move { position: absolute; inset: 0; z-index: 0; pointer-events: auto; cursor: move; background: transparent; }
.environment-selection-screen .selection-handle { position: absolute; z-index: 2; width: 8px; height: 8px; box-sizing: border-box; border: 1px solid rgba(99,236,255,.9); border-radius: 2px; background: #fff; box-shadow: 0 0 6px rgba(99,236,255,.55); pointer-events: auto; }
.environment-selection-screen .handle-nw { top: 0; left: 0; transform: translate(-50%,-50%); cursor: nwse-resize; }
.environment-selection-screen .handle-n { top: 0; left: 50%; transform: translate(-50%,-50%); cursor: ns-resize; }
.environment-selection-screen .handle-ne { top: 0; right: 0; transform: translate(50%,-50%); cursor: nesw-resize; }
.environment-selection-screen .handle-e { top: 50%; right: 0; transform: translate(50%,-50%); cursor: ew-resize; }
.environment-selection-screen .handle-se { right: 0; bottom: 0; transform: translate(50%,50%); cursor: nwse-resize; }
.environment-selection-screen .handle-s { bottom: 0; left: 50%; transform: translate(-50%,50%); cursor: ns-resize; }
.environment-selection-screen .handle-sw { bottom: 0; left: 0; transform: translate(-50%,50%); cursor: nesw-resize; }
.environment-selection-screen .handle-w { top: 50%; left: 0; transform: translate(-50%,-50%); cursor: ew-resize; }
.environment-selection-cursor { position: absolute; z-index: 26; pointer-events: none; color: #e9fbff; font: 9px ui-monospace,monospace; transform: translate(-50%,-50%); }
.environment-selection-cursor > i,.environment-selection-cursor::before,.environment-selection-cursor::after { content: ''; position: absolute; left: 50%; top: 50%; display: block; background: #ffd166; box-shadow: 0 0 5px rgba(255,209,102,.72); transform: translate(-50%,-50%); }
.environment-selection-cursor > i { width: 5px; height: 5px; border-radius: 50%; }
.environment-selection-cursor::before { width: 25px; height: 1px; }
.environment-selection-cursor::after { width: 1px; height: 25px; }
.environment-selection-cursor > span { position: absolute; left: 13px; top: 13px; padding: 3px 5px; white-space: nowrap; border: 1px solid rgba(89,192,218,.55); border-radius: 3px; background: rgba(4,28,41,.88); text-shadow: 0 1px 2px #00101d; }
.environment-selection-load { position: absolute; z-index: 27; min-width: 64px; height: 26px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 0 12px; color: #ffe4df; border: 1px solid rgba(255,105,94,.84); border-radius: 4px; background: rgba(62,18,21,.92); box-shadow: 0 6px 18px rgba(0,8,18,.5), 0 0 12px rgba(255,90,82,.18); cursor: pointer; font: 650 11px 'Microsoft YaHei',sans-serif; letter-spacing: 1px; transform: translateX(-50%); }
.environment-selection-load:hover { color: #fff; border-color: #ff8178; background: rgba(91,25,29,.96); }
.environment-selection-load > span { width: 8px; height: 8px; border: 1.5px solid #ff6b62; background: rgba(255,90,82,.16); }
.globe-feature-menus { position: absolute; right: 16px; top: 82px; bottom: 40px; z-index: 23; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; color: #c9eefc; font-family: 'Microsoft YaHei', sans-serif; }
.globe-menu-launch { position: relative; width: 52px; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 0; color: #65f0d2; border: 1px solid #218b84; border-radius: 8px; background: #0b1d2ef2; box-shadow: 0 8px 22px #00101d88; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.globe-menu-launch:hover { background: #153b40; }
.globe-menu-ico { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.globe-menu-dot { position: absolute; right: 7px; top: 7px; width: 6px; height: 6px; border-radius: 50%; background: #496776; }
.globe-menu-dot.enabled { background: #4ff0b7; box-shadow: 0 0 8px rgba(79,240,183,.8); }
.globe-feature-menu { width: 286px; max-height: calc(100% - 120px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid #2b5570; border-radius: 8px; background: #0b1d2ef5; box-shadow: 0 8px 22px #00101d88; backdrop-filter: blur(6px); }
/* 量测与环境交换位置后，面板堆叠顺序也与入口按钮一致。 */
.motion-menu { order: 1; }
.measure-menu { order: 2; }
.environment-menu { order: 3; }
.feature-menu-title { flex: none; height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 12px; border-bottom: 1px solid #244052; }
.feature-menu-title span { display: flex; align-items: center; gap: 7px; color: #7bd9f3; font-size: 12px; font-weight: 600; letter-spacing: .8px; }
.feature-menu-title span i { width: 7px; height: 7px; border-radius: 50%; background: #55e4ff; box-shadow: 0 0 8px rgba(85,228,255,.85); }
.feature-menu-title small { margin-left: 2px; color: #638fa4; font: 8px ui-monospace,monospace; letter-spacing: .5px; }
.feature-menu-title .feature-menu-close { width: 26px; height: 26px; display: grid; place-items: center; margin-left: auto; padding: 0; color: #dc7181; border: 1px solid transparent; border-radius: 4px; background: transparent; cursor: pointer; font-size: 16px; line-height: 1; }
.feature-menu-title .feature-menu-close:hover { background: #2a1a23; }
.feature-menu-body { min-height: 0; overflow-y: auto; padding: 4px 8px 8px; scrollbar-width: thin; scrollbar-color: #245f73 #061a28; }
.feature-button { width: 100%; min-height: 48px; display: flex; align-items: center; gap: 8px; margin: 0; padding: 8px 6px; color: #9ccbdd; border: 0; border-bottom: 1px solid #1d3446; border-radius: 0; background: transparent; text-align: left; cursor: pointer; transition: background .16s,color .16s; }
.feature-button:last-child { border-bottom: 0; }
.feature-button:hover,.feature-button.active { color: #e7fbff; background: #14313f; }
.environment-feature { min-height: 52px; }
.feature-icon { display: grid; place-items: center; width: 26px; height: 26px; flex: none; color: #55e4ff; border: 1px solid rgba(85,228,255,.35); border-radius: 6px; background: rgba(9,58,77,.7); font: 16px/1 serif; }
.feature-copy { min-width: 0; flex: 1; display: grid; gap: 2px; }
.feature-copy b { color: inherit; font-size: 11px; font-weight: 600; letter-spacing: .4px; }
.feature-copy small { overflow: hidden; color: #678fa2; font-size: 8px; text-overflow: ellipsis; white-space: nowrap; }
.mode-badges { display: flex; gap: 3px; margin-top: 2px; }
.mode-badges em { padding: 1px 4px; color: #72b9ce; border: 1px solid rgba(74,154,181,.3); border-radius: 3px; font: normal 7px sans-serif; }
.feature-arrow { color: #4f8ba2; font-size: 18px; transition: transform .16s; }
.feature-arrow.open { transform: rotate(90deg); }
.feature-status { width: 7px; height: 7px; flex: none; border-radius: 50%; background: #496776; }
.feature-status.enabled { background: #4ff0b7; box-shadow: 0 0 8px rgba(79,240,183,.8); }
.environment-feature-group { border-bottom: 1px solid #1d3446; }
.environment-feature-head { display: flex; align-items: center; gap: 4px; }
.environment-feature-head .feature-button { flex: 1; min-width: 0; }
.environment-feature-visible { flex: none; display: flex; align-items: center; padding: 0 4px; }
.environment-feature-visible input { width: 13px; height: 13px; accent-color: #55d6df; }
.environment-feature-visible input:disabled { opacity: .35; }
.environment-feature-group:last-child { border-bottom: 0; }
.environment-feature-group.open { background: #081d2b; }
.environment-feature-group .feature-button { border-bottom: 0; }
.environment-inline-params { display: grid; gap: 8px; padding: 0 8px 10px 10px; background: #081d2b; }
.inline-actions { display: flex; justify-content: flex-end; gap: 7px; padding-top: 2px; }
.inline-cancel,.inline-submit { height: 27px; padding: 0 12px; border-radius: 4px; cursor: pointer; font-size: 10px; }
.inline-cancel { color: #82a9b8; border: 1px solid #31586a; background: transparent; }
.inline-actions .inline-submit { flex: 1; }
.inline-submit { color: #e9fcff; border: 1px solid #35b9d2; background: #12647e; }
.inline-submit:disabled { cursor: wait; opacity: .55; }
.measure-menu-body { display: grid; gap: 10px; padding: 10px; }
.measure-group h4 { margin: 0 0 6px; color: #96b1c6; font-size: 10px; font-weight: 600; }
.measure-grid { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 5px; }
.measure-grid button { height: 28px; color: #a9d3df; border: 1px solid rgba(95,158,184,.42); border-radius: 4px; background: rgba(104,144,165,.18); cursor: pointer; font-size: 10px; }
.measure-grid button:hover,.measure-grid button.active { color: #e6fbff; border-color: #2fc4f1; background: rgba(28,112,139,.46); }
.measure-actions { display: flex; flex-wrap: wrap; gap: 5px; }
.measure-actions button { flex: 1 1 30%; height: 26px; color: #a9d3df; border: 1px solid rgba(95,158,184,.42); border-radius: 4px; background: rgba(104,144,165,.18); cursor: pointer; font-size: 9px; }
.measure-actions button:hover { color: #e6fbff; border-color: #2fc4f1; background: rgba(28,112,139,.46); }
.measure-hint { margin: 0; color: #6f9bac; font-size: 9px; line-height: 1.5; }
.measure-result { margin: 0; color: #f5d77e; font-size: 10px; line-height: 1.5; white-space: pre-line; }
.measure-records { display: grid; gap: 4px; max-height: 150px; overflow-y: auto; }
.measure-record { display: flex; align-items: center; gap: 4px; padding: 4px 0; border-bottom: 1px solid #1d3446; }
.measure-record > span { min-width: 0; flex: 1; display: grid; gap: 1px; color: #9ccbdd; font-size: 9px; }
.measure-record small { overflow: hidden; color: #678fa2; font-size: 8px; text-overflow: ellipsis; white-space: nowrap; }
.measure-record button { height: 20px; padding: 0 6px; color: #9bbdd3; border: 1px solid #315267; border-radius: 3px; background: #12293a; cursor: pointer; font-size: 8px; }
.measure-record button:hover { color: #dff6ff; border-color: #3b7289; }
.feature-panel-body { min-height: 0; padding: 12px 14px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #245f73 #061a28; }
.mode-tabs { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; margin-bottom: 12px; padding: 3px; border-radius: 5px; background: #071d2c; }
.mode-tabs button { height: 25px; color: #6f9bac; border: 0; border-radius: 4px; background: transparent; cursor: pointer; font-size: 10px; }
.mode-tabs button.active { color: #e3faff; background: #155873; box-shadow: inset 0 0 0 1px #2b86a5; }
.map-pick-bar { display: grid; gap: 5px; margin-bottom: 11px; padding: 8px; border: 1px solid rgba(67,154,183,.25); border-radius: 4px; background: rgba(5,25,37,.58); }
.map-pick-bar button { height: 29px; color: #a9d3df; border: 1px solid rgba(95,158,184,.42); border-radius: 3px; background: rgba(104,144,165,.18); cursor: pointer; font-size: 11px; }
.map-pick-bar button:hover,.map-pick-bar button.active { color: #e6fbff; border-color: #2fc4f1; background: rgba(28,112,139,.46); box-shadow: 0 0 0 2px rgba(47,196,241,.1); }
.map-pick-bar small { color: #668d9d; font-size: 9px; text-align: center; }
.route-pick-meta { display: flex; align-items: center; gap: 6px; padding-top: 6px; border-top: 1px solid rgba(67,154,183,.22); }
.route-pick-meta span { min-width: 0; flex: 1; color: #d9d18a; font: 9px ui-monospace,monospace; }
.route-pick-meta button { height: 22px; padding: 0 7px; font-size: 9px; }
.parameter-grid { display: grid; grid-template-columns: 1fr; gap: 7px; }
.parameter-grid label { min-width: 0; display: grid; grid-template-columns: 106px minmax(0,1fr); align-items: center; gap: 8px; min-height: 31px; color: #b5cfdb; font-size: 11px; }
.parameter-grid label.full { grid-column: auto; grid-template-columns: 1fr; }
.parameter-grid input,.parameter-grid select,.parameter-grid textarea { box-sizing: border-box; width: 100%; min-height: 28px; padding: 4px 7px; color: #dceff6; border: 1px solid rgba(95,158,184,.32); border-radius: 3px; outline: none; background: rgba(104,144,165,.22); font: 11px ui-monospace,monospace; }
.parameter-grid textarea { resize: vertical; line-height: 1.55; }
.parameter-grid input:focus,.parameter-grid select:focus,.parameter-grid textarea:focus { border-color: #45cbe4; box-shadow: 0 0 0 2px rgba(69,203,228,.12); }
.parameter-grid select option { color: #dceff6; background: #0b2635; }
.parameter-grid select option:checked { color: #e6fbff; background: #155873; }
.parameter-grid input:disabled { color: #6d91a0; background: #0b2635; }
.parameter-grid label small { grid-column: 2; color: #527889; font-size: 8px; }
.submit-message { margin: 11px 0 0; padding: 7px 9px; border-radius: 4px; font-size: 9px; }
.submit-message.error { color: #ff9ca9; border: 1px solid #8e4050; background: rgba(91,25,38,.42); }
.submit-message.success { color: #78efc1; border: 1px solid #257b65; background: rgba(17,76,62,.35); }
.result-details { margin-top: 8px; color: #72a9bc; font-size: 9px; }
.result-details pre { max-height: 190px; overflow: auto; padding: 8px; color: #a6d7e6; border: 1px solid #214b5e; border-radius: 4px; background: #041722; font: 8px/1.45 ui-monospace,monospace; white-space: pre-wrap; }

.ocean-front-legend { position: absolute; right: 304px; bottom: 42px; z-index: 24; box-sizing: border-box; width: 300px; padding: 8px 10px; color: #b9dce8; border: 1px solid rgba(56,133,158,.72); border-radius: 6px; background: rgba(5,24,38,.93); box-shadow: 0 8px 24px rgba(0,8,18,.5); font-family: 'Microsoft YaHei',sans-serif; }
.ocean-front-legend header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; font-size: 10px; }
.ocean-front-legend header button { width: 20px; height: 20px; color: #779eae; border: 0; background: transparent; cursor: pointer; font-size: 16px; }
.ocean-front-gradient { height: 9px; border: 1px solid rgba(255,255,255,.2); border-radius: 2px; background: linear-gradient(90deg,#30123b,#433ea7,#287ddc,#1abcb4,#5cde61,#cadd35,#faa12c,#e24923,#7a0403); }
.ocean-front-legend p { display: flex; justify-content: space-between; margin: 4px 0 0; color: #789ead; font: 8px ui-monospace,monospace; }
.ocean-front-axis-key { display: flex; align-items: center; gap: 6px; margin-top: 7px; color: #9ebdca; font-size: 9px; }
.ocean-front-axis-key i { width: 28px; height: 0; border-top: 2px solid #000; box-shadow: 0 0 0 1px rgba(255,255,255,.18); }
.ocean-front-axis-key em { margin-left: auto; color: #668f9f; font: normal 8px ui-monospace,monospace; }
.ocean-front-legend.with-eddy-legend { bottom: 132px; }
.mesoscale-eddy-legend { position: absolute; right: 304px; bottom: 42px; z-index: 24; box-sizing: border-box; width: 300px; padding: 8px 10px; color: #b9dce8; border: 1px solid rgba(56,133,158,.72); border-radius: 6px; background: rgba(5,24,38,.93); box-shadow: 0 8px 24px rgba(0,8,18,.5); font-family: 'Microsoft YaHei',sans-serif; }
.mesoscale-eddy-legend header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; font-size: 10px; }
.mesoscale-eddy-legend header button { width: 20px; height: 20px; color: #779eae; border: 0; background: transparent; cursor: pointer; font-size: 16px; }
.mesoscale-eddy-gradient { height: 9px; border: 1px solid rgba(255,255,255,.2); border-radius: 2px; background: linear-gradient(90deg,#14349c,#226fd2,#6fb1e8,#ebf4f7,#f4a98b,#d34c3e,#800026); }
.mesoscale-eddy-legend .eddy-scale { display: flex; justify-content: space-between; margin: 4px 0 7px; color: #789ead; font: 8px ui-monospace,monospace; }
.eddy-types { display: flex; align-items: center; gap: 14px; color: #8fb5c3; font-size: 9px; }
.eddy-types span { display: inline-flex; align-items: center; gap: 5px; }
.eddy-types i { width: 25px; height: 0; border-top: 2px dashed; }
.eddy-types i.cold { border-color: #2495ff; }
.eddy-types i.warm { border-color: #ff4545; }
.eddy-types time { min-width: 0; margin-left: auto; overflow: hidden; color: #5f899a; font: 8px ui-monospace,monospace; text-overflow: ellipsis; white-space: nowrap; }
@media(max-height: 760px) { .environment-feature { min-height: 46px; padding-block: 5px; }.feature-copy small { display: none; }.globe-feature-menus { gap: 5px; } }
@media(max-width: 850px) { .globe-feature-menus { right: 8px; top: 70px; }.globe-feature-menu { width: 260px; }.ocean-front-legend,.mesoscale-eddy-legend { right: 270px; width: min(300px, calc(100% - 278px)); } }
@media(max-width: 600px) { .globe-feature-menu { width: calc(100% - 80px); }.ocean-front-legend,.mesoscale-eddy-legend { right: 8px; width: calc(100% - 16px); }.parameter-grid { grid-template-columns: 1fr; }.parameter-grid label.full { grid-column: auto; } }
</style>

