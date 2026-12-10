<template>
  <section class="terrain-preview-mode" aria-label="区域海底地形">
    <canvas ref="terrainGlCanvasEl" class="terrain-gl-canvas" aria-hidden="true"></canvas>
    <canvas ref="canvasEl" class="terrain-canvas" style="position:absolute;inset:0 0 25px;width:100%;height:calc(100% - 25px);display:block"
      aria-label="区域海底地形，左键拖动平移，右键拖动旋转；选择航迹点时右键撤销；滚轮缩放，悬停查看深度"
      @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp"
      @pointercancel="onPointerUp" @pointerleave="onPointerLeave" @wheel.prevent="onWheel"
      @dblclick="onTrackDoubleClick" @contextmenu.prevent></canvas>
    <canvas ref="rayCanvasEl" class="ray-canvas" aria-hidden="true"></canvas>
    <canvas ref="aisCanvasEl" class="ais-canvas" aria-label="地形模式 AIS 船舶位置图层"></canvas>
    <canvas ref="aisDynamicCanvasEl" class="ais-dynamic-canvas" aria-hidden="true"></canvas>
    <canvas ref="trackCanvasEl" class="track-canvas" aria-hidden="true"></canvas>
    <canvas ref="measureCanvasEl" class="measure-canvas" aria-hidden="true"></canvas>
    <canvas ref="auvCanvasEl" class="auv-canvas" aria-hidden="true"></canvas>
    <SeafloorFeatureLabels
      v-if="active"
      :active="active"
      :grid="grid"
      :scene="labelScene"
      :camera="camera"
      :canvas-size="canvasSize"
      @station="onSeafloorFeatureStation"
    />
    <button
      v-if="exaggerationHandle && !leavingForGlobe"
      type="button"
      class="exaggeration-handle"
      :class="{ active: exaggerationDragging }"
      :style="{ left: `${exaggerationHandle.x}px`, top: `${exaggerationHandle.y}px` }"
      :title="`垂直夸张 ${Number(visualControls.terrainExaggeration).toFixed(1)}×（上下拖动调整）`"
      aria-label="垂直夸张控制柄"
      @pointerdown="startExaggerationDrag"
      @pointermove="onExaggerationPointerMove"
      @pointerup="onExaggerationPointerUp"
      @pointercancel="onExaggerationPointerUp"
    ><span aria-hidden="true">⋮</span></button>
    <div class="compass-stack">
      <button class="compass" title="切换俯视视角（R）" aria-label="切换俯视视角（R）" @click="resetCamera">
        <svg class="compass-dial" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="56" fill="#0b1d30" stroke="#2f5a78" stroke-width="2" />
          <circle cx="60" cy="60" r="47" fill="none" stroke="#1f4663" stroke-width="1" />
          <g>
            <line v-for="(tick, index) in compassTicks" :key="index"
              :x1="tick.x1" :y1="tick.y1" :x2="tick.x2" :y2="tick.y2"
              :stroke="tick.major ? '#cfe6f5' : tick.mid ? '#7fa9c4' : '#456b86'"
              :stroke-width="tick.major ? 1.8 : tick.mid ? 1.1 : 0.7" />
          </g>
          <g :transform="`rotate(${-headingDeg} 60 60)`">
            <polygon :points="compassRoseLong" fill="#4a7ba6" />
            <polygon :points="compassRoseShort" fill="#2c5474" />
            <polygon points="60,58 55,68 60,101 65,68" fill="#e0897a" />
            <text x="60" y="19" text-anchor="middle" font-size="10" font-weight="700" fill="#f19e9e">N</text>
          </g>
        </svg>
      </button>
      <div class="compass-heading">{{ headingLabel }}</div>
      <div v-if="scaleBar" class="scale-bar" :style="{ width: `${Math.round(scaleBar.widthPx)}px` }">
        <span>{{ scaleBar.label }}</span>
      </div>
    </div>
    <div v-if="error && !grid" class="terrain-error" role="alert">
      {{ error }}<button @click="loadTerrain(bounds)">重试</button>
    </div>
    <div v-else-if="status === 'loading' && !grid" class="terrain-loading"><i></i>正在加载区域海底地形</div>
    <div v-if="hover" class="depth-tooltip" :style="{ left: `${hover.x + 14}px`, top: `${hover.y - 42}px` }">
      {{ hover.lon.toFixed(4) }}° / {{ hover.lat.toFixed(4) }}°<br />
      <b>{{ hover.elevation < 0 ? '水深' : '高程' }} {{ Math.abs(hover.elevation).toFixed(0) }} m</b>
    </div>
    <TerrainStationCard v-if="station" :point="station" :dataset="dataset" :time="time" :running="running"
      @close="station = null" @run="runStation" @parameters="openStationParameters" @noise="$emit('noise', $event)" />
    <TrackPointCard
      v-if="trackPointCardPoint"
      :point="trackPointCardPoint"
      @close="trackPointState.selectedIndex = -1"
      @update-params="updateTrackPointParams($event.index, $event.patch)"
      @update-transmit-time="updateRouteTransmitTime($event.routeId, $event.value)"
      @update-route-signal="updateRouteSignal($event.routeId, $event.patch)"
    />
    <TrackBathymetryProfile
      v-if="bathymetryProfileOpen && bathymetryProfileRoutes.length"
      :routes="bathymetryProfileRoutes"
      :focus-id="bathymetryProfileFocusId"
      :dataset="dataset"
      :time="time"
      @close="bathymetryProfileOpen = false"
    />
    <ReceiverPositionCard
      v-if="receiverEditing && selectedReceiverPoint"
      :receiver="selectedReceiverPoint"
      :position="receiverCardStyle"
      :show-speed="receiverSelectedIndex === 0"
      @close="receiverEditing = false"
      @update="onReceiverUpdate"
    />
    <button v-if="active && !measurePanelOpen" type="button" class="measure-launch"
      title="标绘与量测" aria-label="标绘与量测" @click="measurePanelOpen = true">
      <svg class="measure-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16L16 3l5 5L8 21zM7 12l3 3M11 8l3 3M15 4l3 3" /></svg>
      <span>量测</span>
    </button>

    <aside v-if="active && measurePanelOpen" class="measure-panel" aria-label="标绘与量测工具"
      @pointerdown.stop @wheel.stop @mousedown.stop>
      <div class="measure-head">
        <h3>{{ MEASURE_TITLES[measureTab] || '标绘与量测' }}</h3>
        <button type="button" class="measure-close" title="收起面板" aria-label="收起面板" @click="measurePanelOpen = false">×</button>
      </div>
      <nav class="measure-tabs" aria-label="量测页面">
        <button v-for="tab in MEASURE_TABS" :key="tab.id" type="button" :title="tab.label" :aria-label="tab.label"
          :aria-pressed="measureTab === tab.id" @click="measureTab = tab.id">
          <svg class="measure-ico" viewBox="0 0 24 24" aria-hidden="true"><path :d="tab.icon" /></svg>
        </button>
      </nav>
      <div class="measure-body">
        <details v-if="measureTab === 'draw'" open>
          <summary>基础标绘</summary>
          <div class="measure-tool-grid">
            <button v-for="item in MEASURE_DRAW_TOOLS" :key="item.id" type="button"
              :class="{ active: measureTool === item.id }" :title="item.label" @click="toggleMeasureTool(item.id)">
              <svg class="measure-ico" viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
              <span>{{ item.label }}</span>
            </button>
          </div>
        </details>

        <details v-if="measureTab === 'measure'" open>
          <summary>量测工具</summary>
          <div class="measure-tool-grid">
            <button v-for="item in MEASURE_SPACE_TOOLS" :key="item.id" type="button"
              :class="{ active: measureTool === item.id }" :title="item.label" @click="toggleMeasureTool(item.id)">
              <svg class="measure-ico" viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
              <span>{{ item.label }}</span>
            </button>
          </div>
        </details>

        <details v-if="measureTab === 'draw' || measureTab === 'measure'" open>
          <summary>拾取基准</summary>
          <select v-model="measureMode" class="measure-select" aria-label="拾取基准">
            <option value="surface">海面（0 m）</option>
            <option value="bottom">海底地形</option>
            <option value="depth">指定深度平面</option>
            <option value="space">海面定位 + 节点深度</option>
          </select>
          <template v-if="measureMode === 'depth' || measureMode === 'space'">
            <label class="measure-depth-label">目标深度（m）
              <input v-model.number="measureDepth" type="number" min="0" step="10" />
            </label>
            <input v-model.number="measureDepth" type="range" min="0" :max="measureMaxDepth" step="10" class="measure-range" />
          </template>
        </details>

        <details v-if="measureTab === 'draw' || measureTab === 'measure'" open>
          <summary>绘制操作</summary>
          <div class="measure-grid3">
            <button type="button" @click="finishMeasure">完成</button>
            <button type="button" @click="undoMeasure">撤销节点</button>
            <button type="button" @click="cancelMeasure">取消</button>
          </div>
        </details>

        <details v-if="measureTab === 'objects'" open>
          <summary>标绘对象 <span class="measure-count">{{ measureObjects.length }}</span></summary>
          <div class="measure-objects">
            <div v-for="obj in measureObjects" :key="obj.id" class="measure-object">
              <span>{{ obj.label }}</span>
              <button type="button" :aria-label="`删除 ${obj.label}`" @click="removeMeasureObject(obj.id)">×</button>
            </div>
            <p v-if="!measureObjects.length" class="measure-hint">暂无标绘对象</p>
          </div>
        </details>

        <details v-if="measureTab === 'profile'" open>
          <summary>地形剖面</summary>
          <svg v-if="measureProfile.length > 1" class="measure-profile" viewBox="0 0 280 100" preserveAspectRatio="none">
            <polyline :points="measureProfilePolyline" fill="none" stroke="#6ef4c8" stroke-width="1.4" />
          </svg>
          <p v-else class="measure-hint">使用“地形剖面”工具绘制后查看。</p>
        </details>

        <details v-if="measureTab === 'view'" open>
          <summary>显示设置</summary>
          <label class="measure-switch"><input v-model="measureShowProjection" type="checkbox" /> 显示垂直投影线</label>
          <label class="measure-depth-label">垂向夸张
            <b>{{ Number(visualControls.terrainExaggeration).toFixed(1) }}×</b>
            <input v-model.number="visualControls.terrainExaggeration" type="range" min="1" max="35" step="1" class="measure-range" />
          </label>
        </details>
        <details v-if="measureTab === 'view'" open>
          <summary>视角</summary>
          <button type="button" class="measure-wide" @click="resetCamera">视角复位</button>
        </details>

        <details v-if="measureTab === 'files'" open>
          <summary>导出与清除</summary>
          <div class="measure-grid3">
            <button type="button" @click="exportMeasureJson">导出 JSON</button>
            <button type="button" @click="exportMeasureGeoJson">GeoJSON</button>
            <button type="button" @click="clearMeasure">全部清除</button>
          </div>
        </details>

        <p class="measure-hint">选择工具后在地形上左键落点；右键拖动旋转、滚轮缩放。</p>
      </div>
      <div class="measure-feedback">
        <details open>
          <summary>实时落点</summary>
          <div class="measure-readout">{{ measureLiveText }}</div>
        </details>
      </div>
    </aside>

    <TerrainEnvironmentLayers
      v-if="active"
      :top="envLayerMenuTop"
      :max-height="envLayerMenuMaxHeight"
      :bounds="grid?.bounds"
      :source="{ lon: simulationControls.coordX, lat: simulationControls.coordY }"
    />
    <slot :anchor="anchor" />
    <TerrainPreviewDock v-model:bounds="bounds" :collapsed="thumbnailCollapsed" :loading="status === 'loading'" :active="active"
      @update:collapsed="$emit('update:thumbnailCollapsed', $event)" @load="loadTerrainFromDock" />
    <footer class="terrain-status">
      <i></i>
      <span v-if="hover">经度 {{ hover.lon.toFixed(4) }}°　纬度 {{ hover.lat.toFixed(4) }}°　{{ hover.elevation < 0 ? '水深' : '高程' }} {{ Math.abs(hover.elevation).toFixed(0) }} m</span>
      <span v-else-if="error" class="terrain-warn">{{ error }}</span>
      <span v-else>{{ status === 'loading' ? '正在加载地形' : grid ? '地形已就绪' : '等待加载地形' }}</span>
      <span class="terrain-fps" :title="`帧间隔 ${Number(frameMs).toFixed(1)} ms`">
        <b>{{ fps }}</b> FPS
      </span>
      <div class="terrain-source" role="group" aria-label="海底高程数据源">
        <button v-for="option in BATHYMETRY_SOURCE_OPTIONS" :key="option.value" type="button"
          :class="{ active: bathymetrySourceState.source === option.value }" :title="option.title"
          :aria-pressed="bathymetrySourceState.source === option.value"
          @click="switchBathymetrySource(option.value)">{{ option.label }}</button>
      </div>
      <UserMenu inline />
    </footer>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { greatCircleDistanceKm, normalizeTerrainBounds } from '@/utils/terrainPreview.js'
import { loadBathymetry, acousticTerrainBounds } from '@/utils/bathymetry.js'
import { BATHYMETRY_SOURCE_OPTIONS, bathymetrySourceState, setBathymetrySource } from '@/modules/terrain/bathymetrySource.js'
import { drawTerrainScene, terrainMetersPerPixel } from '@/utils/terrainScene.js'
import { createTerrainWebGLRenderer } from '@/utils/terrainWebGL.js'
import { planTerrainVolumeEntries, resolveTerrainVolumeSkips } from '@/utils/terrainVolumeEntries.js'
import { loadModelSprite } from '@/utils/glbModelSprite.js'
import { createAuvModel3D } from '@/utils/auvModel3d.js'
import { moonLightDirection } from '@/utils/moonLight.js'
import {
  bearingDeg,
  destination,
  drapedLengthM,
  formatArea,
  formatDistance,
  haversineM,
  polygonAreaM2,
  polylineLengthM,
  polylineSpatialLengthM,
  sampleGridElevation,
  sampleProfile,
} from '@/utils/terrainMeasure.js'
import { TERRAIN_MAX_MESH_SEGMENTS } from '@/utils/terrainRendering.js'
import UserMenu from '@/components/layout/UserMenu.vue'
import TerrainPreviewDock from './TerrainPreviewDock.vue'
import TerrainEnvironmentLayers from './TerrainEnvironmentLayers.vue'
import TerrainStationCard from './TerrainStationCard.vue'
import TrackPointCard from './TrackPointCard.vue'
import TrackBathymetryProfile from './TrackBathymetryProfile.vue'
import ReceiverPositionCard from './ReceiverPositionCard.vue'
import SeafloorFeatureLabels from './SeafloorFeatureLabels.vue'
import { pickTerrainPoint } from '@/utils/terrainPicking.js'
import {
  activeVolumeColorStops,
  opacityControlToAlphaScale,
  volumeRenderingControls,
} from '@/modules/acoustic/volumeRenderingControls.js'
import { parseAnalyse2DRtrd } from '@/sdk'
import { resolveRayFlow, sampleRayMotion } from '@/utils/rayFlow.js'
import { rayFlowTimelinePositionMs } from '@/utils/rayFlowClock.js'
import { verticalSliceControls } from '@/modules/acoustic/verticalSliceControls.js'
import {
  loadRegionalNoiseForecast, loadRegionalOceanCurrent, loadRegionalWeatherForecast,
  noiseProbeState, setNoiseProbePicking,
  setTerrainBounds, setTerrainCenter, setWeatherNoisePoint, weatherNoiseState,
} from '@/modules/weather/weatherNoiseStore.js'
import {
  currentOverlayField, drawRegionalNoiseOverlay, drawWeatherOverlay,
  oceanCurrentOverlayActive, oceanCurrentRegional, OCEAN_CURRENT_OVERLAY_FIELD,
  regionalNoiseOverlayActive, weatherOverlayActive,
} from '@/utils/weatherOverlay.js'
import { environmentFeatureOverlayState } from '@/modules/environment/environmentFeatureOverlayState.js'
import {
  addEnvironmentPickPoint,
  environmentPickState,
  finishEnvironmentPick,
  undoEnvironmentPickPoint,
} from '@/modules/environment/environmentPickState.js'
import { drawEnvironmentFeatureOverlays } from '@/utils/environmentFeatureScene.js'
import { SIGNAL_EXCESS_COLOR_STOPS, resolveSignalExcessDepthRange, resolveSignalExcessOffset } from '@/utils/signalExcess.js'
import { signalExcessState } from '@/modules/acoustic/signalExcessState.js'
import {
  TRACK_ROUTE_COLORS,
  activeTrackRoute,
  addTrackPoint,
  finishTrackPointsFromDoubleClick,
  removeTrackPointAt,
  selectTrackRoute,
  trackPointDrawing,
  trackPointState,
  undoLastTrackPoint,
  updateRouteSignal,
  updateRouteTransmitTime,
  updateTrackPointParams,
  updateTrackPointPosition,
} from '@/modules/acoustic/trackPointState.js'
import {
  finishMeasurementRouteFromDoubleClick,
  undoLastMeasurementPoint,
} from '@/modules/acoustic/measurementPointStore.js'
import { signalTransmissionControls } from '@/modules/acoustic/signalTransmissionControls.js'
import { simulationControls } from '@/modules/acoustic/simulationControls.js'
import {
  aisMonitorState,
  selectAisVessel,
  selectedAisMotionPosition,
  selectedAisTrackOpacity,
  selectedAisTrackState,
  selectedAisVessel,
  setAisTrackRequestsEnabled,
  startSelectedAisTracking,
  stopSelectedAisTracking,
} from '@/modules/ais/aisMonitorStore.js'
import { aisHeadingDegrees, screenHeadingAngle } from '@/utils/aisTrackMotion.js'

const props = defineProps({
  active: Boolean,
  /** 底部居中的帧率读数，复用全球视图的采样结果。 */
  fps: { type: Number, default: 0 },
  frameMs: { type: Number, default: 0 },
  dataset: { type: String, default: 'HYCOM' },
  time: { type: String, default: '' },
  running: Boolean,
  viewer: Object,
  initialCenter: Object,
  field: Object,
  fields: { type: Array, default: () => [] },
  texture: { type: Object, default: null },
  /** 当前体纹理的实时声源位置；用于航段之间平移声场而不重传纹理。 */
  textureSource: Object,
  source: Object,
  receiver: Object,
  /** 全部测量点：[{ id, lon, lat, depthM }]；为空时退回单个 receiver。 */
  receivers: { type: Array, default: () => [] },
  /** 全部测量航线：[{ id, points: [{ lon, lat, depthM }] }]。 */
  receiverRoutes: { type: Array, default: () => [] },
  activeReceiverId: { type: String, default: '' },
  receiverPlaced: { type: Boolean, default: false },
  /** 信号传输的声场中心 AUV 模型标记：[{ id, lon, lat, depth, headingDeg }]。 */
  auvMarkers: { type: Array, default: () => [] },
  radiusKm: { type: Number, default: 100 / 6 },
  rayData: { type: Object, default: null },
  /** 每个声场体自己的动态声线：[{ id, data, source, azimuthDeg, accent }]。 */
  rayLayers: { type: Array, default: () => [] },
  /** 动态声线对应的声源；为空时沿用主声场的声源。 */
  raySource: { type: Object, default: null },
  rayAzimuthDeg: { type: Number, default: 0 },
  raysVisible: { type: Boolean, default: true },
  /** 静态声线：绘制完整声线路径（可与动态动画同时显示） */
  raysStatic: { type: Boolean, default: false },
  /** 动态声线：沿路径播放行进动画 */
  raysAnimated: { type: Boolean, default: true },
  directionLineVisible: { type: Boolean, default: false },
  /** 方向方位线所属声场体 id；为空时画在首个（当前）声场体上。 */
  directionLineLayerId: { type: String, default: '' },
  /** 多航线信号传输的方向方位线；每条航线独立显示。 */
  directionLines: { type: Array, default: () => [] },
  /** 裁剪体：隐藏方位方向线箭头所指方向的半个体，露出切面。 */
  clipBody: { type: Boolean, default: false },
  /** 信号余量渲染参数（含 NL、SE/Pd 与目标深度区间）；为空表示按普通 TL 渲染。 */
  signalExcessParams: { type: Object, default: null },
  /** 距离环专用 Pd 参数；不受信号余量显示开关影响。 */
  rangeRingPdParams: { type: Object, default: null },
  /** 全球视图红框选中的区域；token 变化时才重新加载，避免覆盖运行后的声源取景。 */
  initialBounds: { type: Object, default: null },
  initialBoundsToken: { type: Number, default: 0 },
  thumbnailCollapsed: { type: Boolean, default: false },
  /** 参数卡片打开期间暂时隐藏站点卡片，关闭后恢复。 */
  stationParametersOpen: { type: Boolean, default: false },
})
const emit = defineEmits(['anchor', 'layer-anchors', 'bounds-change', 'scene-bounds-change', 'load-terrain', 'request-globe', 'station-run', 'station-parameters', 'station-pick', 'noise', 'receiver-pick', 'receiver-select', 'receiver-move', 'receiver-update', 'receiver-delete', 'update:thumbnailCollapsed', 'arrow-azimuth'])
const station = ref(null)
const trackPointAnchor = ref(null)
/** 选完航迹线后自动弹出的海深地形剖面窗口。 */
const bathymetryProfileOpen = ref(false)
const bathymetryProfileFocusId = ref('')
const finishedRouteState = new Map()
const bathymetryProfileRoutes = computed(() => (
  trackPointState.routes
    .map((route, index) => ({ route, index }))
    .filter(({ route }) => route.points.length && route.finished)
    .map(({ route, index }) => ({
      id: route.id,
      label: `航迹 ${index + 1}`,
      signature: route.points
        .map(point => `${Number(point.lon).toFixed(5)},${Number(point.lat).toFixed(5)},${Number(point.elevation).toFixed(1)}`)
        .join(';'),
      points: route.points.map(point => ({
        lon: Number(point.lon),
        lat: Number(point.lat),
        elevation: Number(point.elevation),
      })),
    }))
))

function openBathymetryProfile(route) {
  if (!route?.points?.length) return
  bathymetryProfileOpen.value = true
  bathymetryProfileFocusId.value = route.id
}

function watchFinishedRoutes() {
  const activeId = trackPointState.activeRouteId
  const newlyFinished = []
  const seen = new Set()
  for (const route of trackPointState.routes) {
    seen.add(route.id)
    const wasFinished = finishedRouteState.get(route.id)
    const isFinished = Boolean(route.finished)
    finishedRouteState.set(route.id, isFinished)
    // 第一次观察到的航线（例如工作区恢复）不自动弹窗，只记录状态。
    if (wasFinished === undefined) continue
    if (!wasFinished && isFinished && route.points.length) newlyFinished.push(route)
  }
  for (const routeId of [...finishedRouteState.keys()]) {
    if (!seen.has(routeId)) finishedRouteState.delete(routeId)
  }
  if (!newlyFinished.length) return
  const target = newlyFinished.find(route => route.id === activeId) || newlyFinished[newlyFinished.length - 1]
  openBathymetryProfile(target)
}
const trackPointCardPoint = computed(() => {
  const index = trackPointState.selectedIndex
  const point = trackPointState.points[index]
  const anchor = trackPointAnchor.value
  if (!point || !anchor) return null
  const route = activeTrackRoute()
  // 卡片 Teleport 到 body 后使用视口坐标定位。
  const canvasRect = canvasEl.value?.getBoundingClientRect()
  const offsetX = canvasRect ? canvasRect.left : 0
  const offsetY = canvasRect ? canvasRect.top : 0
  return {
    ...point,
    index,
    pointIndex: index,
    routeIndex: trackPointState.routes.findIndex(item => item.id === trackPointState.activeRouteId),
    routeId: route?.id || '',
    isRouteStart: index === 0,
    transmitTime: route?.transmitTime || '',
    // 直接传响应式对象（不复制），卡片内的修改可原地生效。
    routeSignal: index === 0 ? (route?.signal || null) : null,
    params: trackPointState.params[index] || {},
    // 显式依赖 revision：任何点位/参数/信号更新都会让卡片重新渲染。
    revision: trackPointState.revision,
    x: anchor.x,
    y: anchor.y,
    clientX: offsetX + Number(anchor.x),
    clientY: offsetY + Number(anchor.y),
  }
})
const receiverEditing = ref(false)
const receiverAnchor = ref(null)
const receiverSelectedRouteId = ref('')
const receiverSelectedIndex = ref(-1)
/** 当前参数卡对应的测量点：优先使用点选的航线/索引。 */
const selectedReceiverPoint = computed(() => {
  const routes = Array.isArray(props.receiverRoutes) ? props.receiverRoutes : []
  if (routes.length && receiverSelectedRouteId.value) {
    const route = routes.find(item => String(item.id) === String(receiverSelectedRouteId.value))
    const point = route?.points?.[receiverSelectedIndex.value]
    if (point) {
      return {
        ...point,
        routeId: route.id,
        index: receiverSelectedIndex.value,
        speedKn: Number(route.speedKn) > 0 ? Number(route.speedKn) : 20,
      }
    }
  }
  if (props.receiver) {
    return { ...props.receiver, routeId: '', index: -1 }
  }
  return null
})
const receiverCardStyle = computed(() => {
  const anchor = receiverAnchor.value
  if (!anchor) return { display: 'none' }
  return {
    left: `clamp(8px, ${Number(anchor.x) + 16}px, calc(100% - 240px))`,
    top: `clamp(8px, ${Number(anchor.y) - 48}px, calc(100% - 190px))`,
  }
})
let suspendedStation = null
function runStation(point) { emit('station-run', point) }
function onSeafloorFeatureStation(point) {
  const lon = Number(point?.lon)
  const lat = Number(point?.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return
  const next = {
    lon,
    lat,
    elevation: Number(point?.elevation) || 0,
    x: Number(point?.x) || 0,
    y: Number(point?.y) || 0,
  }
  station.value = next
  emit('station-pick', next)
}
function openStationParameters(point) {
  suspendedStation = station.value ? { ...station.value } : { ...point }
  emit('station-parameters', point)
  station.value = null
}
watch(() => props.stationParametersOpen, (open, previous) => {
  if (open || !previous || !suspendedStation) return
  if (!station.value) station.value = suspendedStation
  suspendedStation = null
})

const terrainGlCanvasEl = ref(null)
const canvasEl = ref(null)
const auvCanvasEl = ref(null)
const auvSprite = shallowRef(null)
const auvModel3D = shallowRef(null)
let auvSpriteLoading = false
let auv3dRenderFailed = false
const rayCanvasEl = ref(null)
const aisCanvasEl = ref(null)
const aisDynamicCanvasEl = ref(null)
const trackCanvasEl = ref(null)
const bounds = ref(normalizeTerrainBounds({ west: 115.4, east: 116.6, south: 15.4, north: 16.6 }))
const loadedBounds = ref(null)
const grid = shallowRef(null)
const labelScene = shallowRef(null)
const status = ref('idle')
const error = ref('')
const hover = ref(null)
const anchor = ref(null)
const camera = ref({ yaw: 0, pitch: 0.68, zoom: 1, panX: 0, panY: 0 })
const exaggerationHandle = ref(null)
const exaggerationDragging = ref(false)
let exaggerationDrag = null
const visualControls = volumeRenderingControls
const terrainReceiver = computed(() => (
  signalTransmissionControls.showReceiver && props.receiverPlaced ? null : props.receiver
))

const headingDeg = computed(() => ((camera.value.yaw * 180 / Math.PI) % 360 + 360) % 360)
const headingLabel = computed(() => `${Math.round(headingDeg.value).toString().padStart(3, '0')}°`)
const canvasSize = ref({ width: 0, height: 0 })

/* ── 标绘与量测 ── */
const measureCanvasEl = ref(null)
const measureTool = ref('')
const measureMode = ref('surface')
const measureDepth = ref(1000)
const measureNodes = ref([])
const measureObjects = ref([])
const measureShowProjection = ref(true)
const measureProfile = ref([])
const measurePanelOpen = ref(false)
const measureTab = ref('draw')
const envLayerMenuTop = computed(() => (measurePanelOpen.value ? 'calc(60% + 158px)' : '210px'))
const envLayerMenuMaxHeight = computed(() => (measurePanelOpen.value ? 'calc(40% - 174px)' : 'calc(100% - 230px)'))
let measureSerial = 0
const MEASURE_TABS = Object.freeze([
  { id: 'draw', label: '地图标绘', icon: 'M4 20l4-1L20 7l-4-4L4 15zM13 6l4 4' },
  { id: 'measure', label: '空间量测', icon: 'M3 16L16 3l5 5L8 21zM7 12l3 3M11 8l3 3M15 4l3 3' },
  { id: 'objects', label: '对象管理', icon: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4' },
  { id: 'profile', label: '地形剖面', icon: 'M3 3v18h18M5 15l4-5 4 4 3-8 5 4' },
  { id: 'view', label: '场景设置', icon: 'M4 7h16M4 17h16M9 3v8M15 13v8' },
  { id: 'files', label: '文件与操作', icon: 'M5 3h10l4 4v14H5zM14 3v5h5M8 15h8M12 11v8' },
])
const MEASURE_TITLES = Object.freeze({
  draw: '地图标绘',
  measure: '空间量测',
  objects: '对象管理',
  profile: '地形剖面',
  view: '场景设置',
  files: '文件与操作',
})
const MEASURE_DRAW_TOOLS = Object.freeze([
  { id: 'point', label: '点', icon: 'M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zM12 9h.01' },
  { id: 'line', label: '折线', icon: 'M4 19L10 5l10 8M2 19h4M8 5h4M18 13h4' },
  { id: 'polygon', label: '多边形', icon: 'M4 17L7 4l11 2 3 12-11 3z' },
  { id: 'rect', label: '矩形', icon: 'M4 5h16v14H4z' },
  { id: 'circle', label: '圆形', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18z' },
])
const MEASURE_SPACE_TOOLS = Object.freeze([
  { id: 'distance', label: '水平距离', icon: 'M3 12h18M3 12l4-4M3 12l4 4M21 12l-4-4M21 12l-4 4' },
  { id: 'space', label: '空间距离', icon: 'M4 20L20 4M4 14v6h6M14 4h6v6' },
  { id: 'bottom', label: '贴底距离', icon: 'M3 17l5-7 5 4 7-8M3 20h18' },
  { id: 'area', label: '水平面积', icon: 'M4 5h16v14H4zM8 9h8v6H8z' },
  { id: 'depth', label: '水深', icon: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4' },
  { id: 'bearing', label: '方位角', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM15 8l-2 5-5 3 2-5z' },
  { id: 'profile', label: '地形剖面', icon: 'M3 3v18h18M5 15l4-5 4 4 3-8 5 4' },
  { id: 'coord', label: '坐标', icon: 'M12 3v18M3 12h18M12 7a5 5 0 100 10 5 5 0 000-10z' },
])
const MEASURE_TOOL_LABELS = Object.freeze(Object.fromEntries(
  [...MEASURE_DRAW_TOOLS, ...MEASURE_SPACE_TOOLS].map(item => [item.id, item.label])
))
// 固定节点数的工具在落够点后自动完成；其余工具由“完成”按钮提交。
const MEASURE_FIXED_COUNT = Object.freeze({
  point: 1, coord: 1, depth: 1, rect: 2, circle: 2,
  bearing: 2, distance: 2, space: 2, bottom: 2,
})
const MEASURE_MIN_COUNT = Object.freeze({ line: 2, polygon: 3, area: 3, profile: 2 })
const measureMaxDepth = computed(() => Math.max(100, Math.round(Math.abs(Number(grid.value?.min) || 5000))))
const measureLiveText = computed(() => computeMeasureReadout(measureTool.value, measureNodes.value))
const measureProfilePolyline = computed(() => {
  const points = measureProfile.value
  if (points.length < 2) return ''
  const maxDistance = Math.max(1, Number(points[points.length - 1].distanceM) || 1)
  const elevations = points.map(point => Number(point.elevation) || 0)
  const minElevation = Math.min(...elevations)
  const span = Math.max(1, Math.max(...elevations) - minElevation)
  return points.map((point) => {
    const x = (Number(point.distanceM) || 0) / maxDistance * 280
    const y = 96 - ((Number(point.elevation) || 0) - minElevation) / span * 88
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
})

const SCALE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000]
function formatScaleDistance(meters) {
  return meters >= 1000 ? `${meters / 1000} km` : `${meters} m`
}
const scaleBar = computed(() => {
  const bounds = grid.value?.bounds
  const { width, height } = canvasSize.value
  if (!bounds || !width || !height) return null
  const metersPerPixel = terrainMetersPerPixel(bounds, { width, height }, camera.value)
  if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0) return null
  const targetMeters = metersPerPixel * 90
  let meters = SCALE_STEPS[SCALE_STEPS.length - 1]
  for (const step of SCALE_STEPS) {
    meters = step
    if (step >= targetMeters) break
  }
  return { widthPx: meters / metersPerPixel, label: formatScaleDistance(meters) }
})

function sparklePoints(cx, cy, outer, inner, offsetDeg) {
  const points = []
  for (let i = 0; i < 8; i++) {
    const angle = (i * 45 + offsetDeg) * Math.PI / 180
    const radius = i % 2 === 0 ? outer : inner
    points.push(`${(cx + Math.sin(angle) * radius).toFixed(2)},${(cy - Math.cos(angle) * radius).toFixed(2)}`)
  }
  return points.join(' ')
}
const compassRoseLong = sparklePoints(60, 60, 40, 6, 0)
const compassRoseShort = sparklePoints(60, 60, 26, 6, 45)
const compassTicks = computed(() => {
  const ticks = []
  for (let i = 0; i < 72; i++) {
    const angle = i * 5 * Math.PI / 180
    const major = i % 18 === 0
    const mid = i % 9 === 0
    const outer = 54
    const inner = major ? 45 : mid ? 48 : 51
    ticks.push({
      x1: +(60 + Math.sin(angle) * outer).toFixed(2),
      y1: +(60 - Math.cos(angle) * outer).toFixed(2),
      x2: +(60 + Math.sin(angle) * inner).toFixed(2),
      y2: +(60 - Math.cos(angle) * inner).toFixed(2),
      major,
      mid,
    })
  }
  return ticks
})

let resizeObserver = null
let drawRaf = 0
let interactionActive = false
let interactionTimer = 0
let rayAnimationRaf = 0
let aisMotionRaf = 0
let rayAnimationLastAt = 0
/** 声线动画只重绘声线图层，可保持 ~60 fps。 */
const RAY_ANIMATION_FRAME_MS = 16
/**
 * 接收点水波纹/天气/海流动画会触发整幅地形场景（含全部 GPU 体）重绘。
 * 慢速水波纹 10 fps 已足够平滑；动态覆盖层限制在 20 fps，避免每帧重复光线步进。
 */
const RECEIVER_ANIMATION_FRAME_MS = 100
const DYNAMIC_OVERLAY_FRAME_MS = 50
let receiverAnimationLastAt = 0
let dynamicOverlayLastAt = 0
let hoverRaf = 0
let token = 0
let disposed = false
let dragState = null
/** 上一次环境查询落点时间，用于把 400 ms 内的第二次单击识别为“双击完成”。 */
let envPickLastClickAt = 0
let lastScene = null
let terrainGl = null
let aisMarkerHits = []
let aisSelectedMarkerHit = null
let aisStaticCache = null
let aisTrackProjectionCache = { project: null, points: null, projected: [] }
let aisMotionLastAt = 0
/** AIS 选船动画只需 30 fps；静态船位缓存在离屏画布，避免每帧重绘全部船舶。 */
const AIS_MOTION_FRAME_MS = 33
/** 方位方向线箭头拖拽状态 */
let arrowDrag = null
let arrowEmitRaf = 0
let pendingArrow = null
const ARROW_HIT_RADIUS = 18
let globeTransitionRaf = 0
let savedTerrainCamera = null
const MIN_CAMERA_ZOOM = 0.1
// 允许贴近声场体与海底表面观察细节；仅改变投影视图比例，不重载地形或声场。
// 上限受 DEM/网格分辨率约束，继续放大会只放大插值块，而不是增加细节。
const MAX_CAMERA_ZOOM = 30
/** 拖动/滚轮缩放期间先降细分保证跟手，停手后再补一帧高精度地形。 */
const INTERACTIVE_MESH_SEGMENTS = 128
const MIN_CAMERA_PITCH = 0.05
/** 俯视时 pitch = 90°，高程不再影响屏幕位置，避免点选标记与地形落点产生视角偏移。 */
const TOP_DOWN_PITCH = Math.PI / 2
const MAX_CAMERA_PITCH = TOP_DOWN_PITCH
const EXAGGERATION_HANDLE_OFFSET = 64
/** AIS 船位始终贴在海面基准，不跟随海底地形、吃水或船体高度。 */
const AIS_SEA_SURFACE_ELEVATION_M = 0
const leavingForGlobe = ref(false)
const terrainRayLayers = shallowRef([])
const overlayClockStart = performance.now()
const weatherOverlayOn = computed(() => weatherOverlayActive(weatherNoiseState))
const regionalNoiseOverlayOn = computed(() => regionalNoiseOverlayActive(weatherNoiseState))
const oceanCurrentOverlayOn = computed(() => oceanCurrentOverlayActive(weatherNoiseState))
const oceanCurrentLayer = computed(() => oceanCurrentRegional(
  weatherNoiseState.regionalOceanCurrent, weatherNoiseState.oceanCurrentDepth
))
/** 地形方向光跟随仿真时刻与声源位置处的月球方位。 */
const moonLight = computed(() => {
  const center = props.source || props.initialCenter || { lon: 116, lat: 16 }
  return moonLightDirection(props.time, Number(center.lat), Number(center.lon))
})
let regionalWeatherLoadTimer = 0
let regionalNoiseLoadTimer = 0
let oceanCurrentLoadTimer = 0

function queueRegionalWeatherLoad() {
  if (regionalWeatherLoadTimer) clearTimeout(regionalWeatherLoadTimer)
  regionalWeatherLoadTimer = 0
  if (!weatherNoiseState.terrainOverlay) return
  regionalWeatherLoadTimer = window.setTimeout(() => {
    regionalWeatherLoadTimer = 0
    loadRegionalWeatherForecast().then(() => scheduleDraw())
  }, 120)
}

function queueRegionalNoiseLoad() {
  if (regionalNoiseLoadTimer) clearTimeout(regionalNoiseLoadTimer)
  regionalNoiseLoadTimer = 0
  if (!weatherNoiseState.regionalNoiseOverlay) return
  regionalNoiseLoadTimer = window.setTimeout(() => {
    regionalNoiseLoadTimer = 0
    ;(async () => {
      // 两层同时开启时先完成区域天气；噪声接口随后可直接复用后端的同网格缓存。
      if (weatherNoiseState.terrainOverlay) await loadRegionalWeatherForecast()
      await loadRegionalNoiseForecast()
      scheduleDraw()
    })()
  }, 120)
}

function queueOceanCurrentLoad() {
  if (oceanCurrentLoadTimer) clearTimeout(oceanCurrentLoadTimer)
  oceanCurrentLoadTimer = 0
  if (!weatherNoiseState.oceanCurrentOverlay) return
  oceanCurrentLoadTimer = window.setTimeout(() => {
    oceanCurrentLoadTimer = 0
    loadRegionalOceanCurrent().then(() => scheduleDraw())
  // HYCOM 全深度原生网格体积较大；等滑杆停稳后再请求，避免拖动时堆积多个时次。
  }, 600)
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
/** 右键短按撤销；超过该时长或发生拖动时保留原有视角旋转。 */
const TRACK_RIGHT_CLICK_MAX_MS = 350

/** 首次加载地形时固定使用 100 km × 100 km，避免直接运行时被传播距离提前改写。 */
const DEFAULT_TERRAIN_SPAN_KM = 100
/** 地形高程采样分辨率；提高后可减轻放大时的块状插值，但会增加加载与缓存开销。 */
const TERRAIN_GRID_RESOLUTION = 512

function sourceBounds() {
  const center = props.source || props.initialCenter || { lon: 116, lat: 16 }
  const radiusKm = grid.value ? props.radiusKm : DEFAULT_TERRAIN_SPAN_KM / 6
  return acousticTerrainBounds(center, radiusKm)
}

function sceneControls() {
  const controls = {
    ...visualControls,
    alphaScale: opacityControlToAlphaScale(visualControls.opacity),
    colorStops: activeVolumeColorStops(visualControls.colormap),
    clipBody: props.clipBody === true,
    // 裁剪体是全局开关：当前声场与所有历史声场都沿各自方向线裁掉半个体。
    clipGpuVolume: props.clipBody === true,
    clipAzimuthDeg: props.rayAzimuthDeg,
    // 交互（拖动方向线 / 切面）期间降低体渲染采样步数，多声场时显著减轻 GPU 压力。
    volumeInteraction: interactionActive,
    lightAzimuthDeg: moonLight.value.azimuthDeg,
    lightAltitudeDeg: moonLight.value.altitudeDeg,
  }
  const seParams = props.signalExcessParams
  const ringParams = props.rangeRingPdParams || seParams
  if (ringParams) {
    const depths = props.field?.grid?.depth
      || (props.fields || []).find(layer => layer?.field)?.field?.grid?.depth
      || []
    const { low, high } = resolveSignalExcessDepthRange(ringParams, depths)
    controls.rangeRingPd = {
      offset: resolveSignalExcessOffset(ringParams),
      low,
      high,
      sigma: Math.max(1e-6, Number(ringParams.sigma) || 6),
    }
  }
  const seActive = Boolean(seParams)
    || Boolean(props.field?.signalExcess)
    || (props.fields || []).some(layer => layer?.field?.signalExcess)
  if (seActive) {
    const pdMode = signalExcessState.displayMode === 'pd'
    const dbMin = pdMode ? Number(signalExcessState.pdMin) : Number(signalExcessState.dbMin)
    const dbMax = pdMode ? Number(signalExcessState.pdMax) : Number(signalExcessState.dbMax)
    if (Number.isFinite(dbMin) && Number.isFinite(dbMax) && dbMax > dbMin) {
      controls.dbMin = dbMin
      controls.dbMax = dbMax
    }
    controls.colorStops = SIGNAL_EXCESS_COLOR_STOPS
    if (seParams) {
      const depths = props.field?.grid?.depth
        || (props.fields || []).find(layer => layer?.field)?.field?.grid?.depth
        || []
      const { low, high } = resolveSignalExcessDepthRange(seParams, depths)
      controls.signalExcess = {
        enabled: true,
        offset: resolveSignalExcessOffset(seParams),
        low,
        high,
        pd: pdMode,
        sigma: Math.max(1e-6, Number(seParams.sigma) || 6),
        threeColor: signalExcessState.threeColor === true,
      }
    }
  }
  return controls
}

function updateExaggerationHandle() {
  if (exaggerationDragging.value) return
  const b = grid.value?.bounds
  const depthMin = Number(grid.value?.min)
  if (!b || !lastScene?.project || !(depthMin < 0)) {
    exaggerationHandle.value = null
    return
  }
  // 锚点只跟随海面原点，不使用随垂直夸张变化的深度投影，
  // 这样调整倍率时拉杆不会在 Z 轴上滑动，拖动过程中始终固定。
  const origin = lastScene.project(b.west, b.south, 0)
  if (![origin?.x, origin?.y].every(Number.isFinite)) {
    exaggerationHandle.value = null
    return
  }
  exaggerationHandle.value = {
    x: origin.x,
    y: origin.y + EXAGGERATION_HANDLE_OFFSET,
  }
}

function draw() {
  drawRaf = 0
  if (!props.active || !canvasEl.value || !grid.value) return
  const controls = sceneControls()
  // 当前声场（含信号余量派生模式）都使用与 Cesium 相同的 terrainTexture 做 GPU 体渲染；
  // 信号余量在着色器里由 TL 体按 SE/Pd 变换得到，不再回退到 Canvas/Cesium。
  const volume = props.field && props.texture?.data ? props.texture : null
  // 声源标记跟随实时声源位置；完整链路播放时 textureSource 会在相邻航迹点之间平移。
  const volumeSource = props.textureSource || volume?.wedgeMeta
  const sceneSource = Number.isFinite(Number(volumeSource?.sourceLon ?? volumeSource?.lon))
    && Number.isFinite(Number(volumeSource?.sourceLat ?? volumeSource?.lat))
    ? {
        lon: Number(volumeSource.sourceLon ?? volumeSource.lon),
        lat: Number(volumeSource.sourceLat ?? volumeSource.lat),
        depth: Number(props.source?.depth ?? props.textureSource?.depth) || 0,
      }
    : props.source
  let paintTerrain = true
  // GPU 体渲染现在同时覆盖当前声场与所有可见历史声场，避免历史结果回退到
  // Canvas 面片后出现块状/硬边，并与当前声场保持一致的透明度与海底贴合。
  const activeLayerId = props.directionLineLayerId || 'current'
  const clipBody = props.clipBody === true
  // 每个声场体的方向线方位（内部角）：裁剪时各自沿自己的方位裁掉半个体。
  const clipAzimuthById = new Map()
  for (const line of (Array.isArray(props.directionLines) ? props.directionLines : [])) {
    const id = String(line?.layerId || line?.routeId || line?.id || '')
    const azimuth = Number(line?.azimuthDeg)
    if (id && Number.isFinite(azimuth)) clipAzimuthById.set(id, azimuth)
  }
  // 当前声场与历史层可能共用同一次解码出的纹理（完整传输链路复用航迹点声场）。
  // 规划函数保证同一体纹理只进入 GPU 队列一次，并给出 Canvas 必须跳过的历史层；
  // 否则重复纹理会被 Canvas 面片再画一遍，表现为航迹点声场退回 Canvas 渲染。
  const {
    entries: gpuVolumes,
    dedupedLayerIds,
    primaryOwnerId,
    sharedLayerId,
  } = planTerrainVolumeEntries({
    currentVolume: volume,
    currentSource: props.textureSource || null,
    layers: props.fields,
    activeLayerId,
    clipBody,
    clipAzimuthDeg: props.rayAzimuthDeg,
    clipAzimuthById,
  })
  if (terrainGl) {
    try {
      paintTerrain = !terrainGl.render(grid.value, camera.value, controls, gpuVolumes)
    } catch (error) {
      console.warn('[terrain] WebGL 地形渲染失败，回退到 Canvas 渲染：', error)
      terrainGl.dispose()
      terrainGl = null
    }
  }
  // 主声场可能由 current 条目绘制，也可能由共用同一纹理的历史层条目绘制；
  // 共用纹理的历史层与主声场都不能再交给 Canvas 面片重复绘制。
  const { primaryRendered, skipLayerIds } = resolveTerrainVolumeSkips({
    gpuLayerIds: terrainGl?.renderedVolumeIds,
    dedupedLayerIds,
    primaryOwnerId,
    sharedLayerId,
  })
  lastScene = drawTerrainScene(canvasEl.value, grid.value, {
    field: props.field,
    fields: props.fields,
    source: sceneSource,
    receiver: terrainReceiver.value,
    receivers: props.receivers,
    receiverRoutes: props.receiverRoutes,
    activeReceiverId: props.activeReceiverId,
    camera: camera.value,
    controls,
    paintTerrain,
    skipPrimaryVolume: primaryRendered,
    skipLayerIds,
    // AUV 模型精灵加载成功后，信号声场中心由模型代替原来的绿点；
    // 接收端 AUV 不是声源，不应因此隐藏声源标记。
    showSourceMarkers: !(
      props.auvMarkers?.some(marker => marker?.role !== 'receiver')
      && (auvModel3D.value || auvSprite.value)
    ),
    // GPU 失效、需要回退到 Canvas 声场时，交互期间同样使用抽稀面片；
    // 停止滚轮/拖动后 settleInteraction 会补画一帧完整分辨率。
    fullResolution: !interactionActive,
    meshMax: interactionActive ? INTERACTIVE_MESH_SEGMENTS : TERRAIN_MAX_MESH_SEGMENTS,
    rayScene: null,
    raySource: props.raySource,
    directionLine: {
      visible: props.directionLineVisible,
      azimuthDeg: props.rayAzimuthDeg,
      layerId: props.directionLineLayerId,
    },
    // 所有声场体各自的方向线；用于按声场体裁剪并提供多体方位线。
    directionLines: props.directionLines,
  })
  updateExaggerationHandle()
  labelScene.value = lastScene
  if (trackPointState.selectedIndex >= 0 && lastScene?.project) {
    const trackPoint = trackPointState.points[trackPointState.selectedIndex]
    if (trackPoint) {
      const depth = Math.max(0, Number(trackPointState.params[trackPointState.selectedIndex]?.sourceDepthM) || 0)
      const projected = lastScene.project(trackPoint.lon, trackPoint.lat, -depth)
      if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
        trackPointAnchor.value = { x: projected.x, y: projected.y }
      }
    }
  }
  const nextAnchor = lastScene?.anchor ? { x: lastScene.anchor.x, y: lastScene.anchor.y } : null
  emit('layer-anchors', lastScene?.anchors || {})
  if (station.value && lastScene?.project) {
    const p = station.value
    station.value = { ...p, ...lastScene.project(p.lon, p.lat, p.elevation) }
  }
  if ((!anchor.value && nextAnchor) || (anchor.value && !nextAnchor) ||
      (anchor.value && nextAnchor && (Math.abs(anchor.value.x - nextAnchor.x) > 1 || Math.abs(anchor.value.y - nextAnchor.y) > 1))) {
    anchor.value = nextAnchor
    emit('anchor', nextAnchor)
  }
  drawEnvironmentFeatureOverlays(canvasEl.value, lastScene, environmentFeatureOverlayState)
  if (weatherOverlayOn.value && lastScene?.project) {
    const field = currentOverlayField(weatherNoiseState)
    if (field && weatherNoiseState.regionalWeather) {
      drawWeatherOverlay(
        canvasEl.value, lastScene, grid.value, field,
        weatherNoiseState.regionalWeather, weatherNoiseState.overlayDynamic,
        performance.now() - overlayClockStart,
      )
    }
  }
  if (oceanCurrentOverlayOn.value && lastScene?.project && oceanCurrentLayer.value) {
    drawWeatherOverlay(
      canvasEl.value, lastScene, grid.value, OCEAN_CURRENT_OVERLAY_FIELD,
      oceanCurrentLayer.value, weatherNoiseState.oceanCurrentDynamic,
      performance.now() - overlayClockStart,
    )
  }
  if (regionalNoiseOverlayOn.value && lastScene?.project && weatherNoiseState.regionalNoise) {
    drawRegionalNoiseOverlay(canvasEl.value, lastScene, grid.value, weatherNoiseState.regionalNoise)
  }
  drawAisVessels()
  drawRays()
  drawTrack()
  drawAuvMarkers()
  drawMeasureOverlay()
}

function drawTrack() {
  if (!trackCanvasEl.value || !props.active) return
  const canvas = trackCanvasEl.value
  const rect = canvas.getBoundingClientRect()
  const width = rect.width
  const height = rect.height
  if (!width || !height) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr)
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const project = lastScene?.project
  if (typeof project !== 'function') return
  const routes = trackPointState.routes.filter(route => route.points.length && route.visible !== false)
  if (!routes.length) return

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  routes.forEach((route, routeIndex) => {
    const isActive = route.id === trackPointState.activeRouteId
    // 同一航线所有航迹点共用该颜色；不同航线按顺序取不同颜色。
    const color = TRACK_ROUTE_COLORS[routeIndex % TRACK_ROUTE_COLORS.length]
    const baseAlpha = isActive ? 1 : 0.62
    const points = route.points
    const projected = points
      .map((point, index) => {
        const depth = Math.max(0, Number(route.params[index]?.sourceDepthM) || 0)
        const source = project(point.lon, point.lat, -depth)
        if (!source || !Number.isFinite(source.x) || !Number.isFinite(source.y)) return null
        const seabed = project(point.lon, point.lat, Number(point.elevation) || 0)
        return { source, seabed, depth, point, index }
      })
      .filter(Boolean)
    if (!projected.length) return
    ctx.globalAlpha = baseAlpha

    for (const { source, seabed } of projected) {
      if (!seabed || !Number.isFinite(seabed.x) || !Number.isFinite(seabed.y)) continue
      if (Math.abs(seabed.x - source.x) < 0.5 && Math.abs(seabed.y - source.y) < 0.5) continue
      ctx.beginPath()
      ctx.moveTo(seabed.x, seabed.y)
      ctx.lineTo(source.x, source.y)
      ctx.strokeStyle = 'rgba(126, 247, 255, 0.45)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    if (projected.length >= 2) {
      ctx.beginPath()
      projected.forEach(({ source }, index) => (index ? ctx.lineTo(source.x, source.y) : ctx.moveTo(source.x, source.y)))
      // 发射航线与测量航线统一为带方向箭头的虚线。
      ctx.save()
      ctx.globalAlpha = baseAlpha
      ctx.strokeStyle = color
      ctx.lineWidth = 2.2
      ctx.setLineDash([8, 5])
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = color
      for (let index = 1; index < projected.length; index += 1) {
        const start = projected[index - 1].source
        const end = projected[index].source
        const dx = end.x - start.x
        const dy = end.y - start.y
        const length = Math.hypot(dx, dy)
        if (length < 14) continue
        const ux = dx / length
        const uy = dy / length
        const nx = -uy
        const ny = ux
        const x = start.x + dx * 0.58
        const y = start.y + dy * 0.58
        ctx.beginPath()
        ctx.moveTo(x + ux * 7, y + uy * 7)
        ctx.lineTo(x - ux * 5 + nx * 4, y - uy * 5 + ny * 4)
        ctx.lineTo(x - ux * 5 - nx * 4, y - uy * 5 - ny * 4)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()

      // 距离标注与撤销操作相互独立：只要存在相邻航迹点就常驻显示大圆距离。
      ctx.font = "600 10px 'Microsoft YaHei', sans-serif"
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (let index = 1; index < projected.length; index += 1) {
        const previous = projected[index - 1]
        const current = projected[index]
        if (current.index !== previous.index + 1) continue
        const distanceKm = greatCircleDistanceKm(
          previous.point.lon, previous.point.lat,
          current.point.lon, current.point.lat,
        )
        const label = distanceKm < 1
          ? `${Math.round(distanceKm * 1000)} m`
          : distanceKm < 10 ? `${distanceKm.toFixed(2)} km`
            : distanceKm < 100 ? `${distanceKm.toFixed(1)} km` : `${Math.round(distanceKm)} km`
        const middleX = (previous.source.x + current.source.x) / 2
        const middleY = (previous.source.y + current.source.y) / 2
        const segmentX = current.source.x - previous.source.x
        const segmentY = current.source.y - previous.source.y
        const segmentLength = Math.hypot(segmentX, segmentY)
        // 标签沿线段法向移到线外。默认优先放在线段下方（垂直线则放右侧），
        // 与航迹点上方的 Waypoint 标签错开；靠近画布边缘时自动换到另一侧。
        let normalX = segmentLength > 1e-6 ? -segmentY / segmentLength : 0
        let normalY = segmentLength > 1e-6 ? segmentX / segmentLength : 1
        if (normalY < -0.15 || (Math.abs(normalY) <= 0.15 && normalX < 0)) {
          normalX *= -1
          normalY *= -1
        }
        const labelWidth = ctx.measureText(label).width + 10
        const labelHeight = 18
        const labelOffset = 18
        const labelMargin = 4
        const fitsCanvas = (candidateX, candidateY) => (
          candidateX - labelWidth / 2 >= labelMargin &&
          candidateX + labelWidth / 2 <= width - labelMargin &&
          candidateY - labelHeight / 2 >= labelMargin &&
          candidateY + labelHeight / 2 <= height - labelMargin
        )
        let x = middleX + normalX * labelOffset
        let y = middleY + normalY * labelOffset
        const oppositeX = middleX - normalX * labelOffset
        const oppositeY = middleY - normalY * labelOffset
        if (!fitsCanvas(x, y) && fitsCanvas(oppositeX, oppositeY)) {
          x = oppositeX
          y = oppositeY
        }
        x = clamp(x, labelWidth / 2 + labelMargin, width - labelWidth / 2 - labelMargin)
        y = clamp(y, labelHeight / 2 + labelMargin, height - labelHeight / 2 - labelMargin)
        ctx.fillStyle = 'rgba(5, 24, 38, 0.82)'
        ctx.fillRect(x - labelWidth / 2, y - labelHeight / 2, labelWidth, labelHeight)
        ctx.strokeStyle = 'rgba(126, 247, 255, 0.72)'
        ctx.lineWidth = 1
        ctx.strokeRect(x - labelWidth / 2, y - labelHeight / 2, labelWidth, labelHeight)
        ctx.fillStyle = '#e8fbff'
        ctx.fillText(label, x, y)
      }
    }
    projected.forEach(({ source, index }) => {
      ctx.beginPath()
      // 航迹点只作为位置锚点，缩小到 3.6px，避免遮挡声场和航线。
      ctx.arc(source.x, source.y, 3.6, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
      ctx.lineWidth = 1.2
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()

      const label = `Waypoint ${index + 1}`
      ctx.font = "600 11px 'Microsoft YaHei', sans-serif"
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const labelWidth = ctx.measureText(label).width + 12
      const labelHeight = 19
      const labelX = Math.max(
        labelWidth / 2 + 4,
        Math.min(width - labelWidth / 2 - 4, source.x),
      )
      const preferredY = source.y - 18
      const labelY = preferredY - labelHeight / 2 < 4
        ? source.y + 18
        : preferredY
      ctx.fillStyle = 'rgba(5, 24, 38, 0.88)'
      ctx.fillRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight)
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.strokeRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight)
      ctx.fillStyle = '#f2fdff'
      ctx.fillText(label, labelX, labelY)
    })
  })
  ctx.globalAlpha = 1
  ctx.restore()
}

function aisSourceColor(level) {
  return level >= 185 ? '#ff4e55' : level >= 175 ? '#ffb72e' : level >= 160 ? '#f3da25' : '#24d99b'
}

function drawSelectedAisTrack(ctx, project, currentPosition, opacity = 1) {
  if (opacity <= 0) return
  if (selectedAisTrackState.mmsi !== aisMonitorState.selectedMmsi) return
  const points = selectedAisTrackState.points
  let measured
  if (aisTrackProjectionCache.project === project && aisTrackProjectionCache.points === points) {
    measured = aisTrackProjectionCache.projected
  } else {
    measured = points
      .map(point => project(point.longitude, point.latitude, AIS_SEA_SURFACE_ELEVATION_M))
      .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
    aisTrackProjectionCache = { project, points, projected: measured }
  }
  if (!measured.length) return
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (measured.length > 1) {
    ctx.beginPath()
    measured.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
    ctx.strokeStyle = 'rgba(70, 229, 255, .92)'
    ctx.lineWidth = 2.2
    ctx.shadowColor = '#20bdda'
    ctx.shadowBlur = 5
    ctx.stroke()
  }
  const latestMeasured = measured.at(-1)
  const projected = currentPosition
    ? project(currentPosition.longitude, currentPosition.latitude, AIS_SEA_SURFACE_ELEVATION_M)
    : null
  if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
    ctx.beginPath()
    ctx.moveTo(latestMeasured.x, latestMeasured.y)
    ctx.lineTo(projected.x, projected.y)
    ctx.setLineDash([4, 4])
    ctx.strokeStyle = 'rgba(255, 255, 255, .72)'
    ctx.lineWidth = 1.4
    ctx.shadowBlur = 0
    ctx.stroke()
  }
  ctx.restore()
}

function drawAisMarker(ctx, project, point, vessel, color, selected, movingPosition, opacity = 1) {
  if (opacity <= 0) return null
  const displayVessel = selected && movingPosition ? { ...vessel, ...movingPosition } : vessel
  const heading = screenHeadingAngle(
    project,
    Number(displayVessel.longitude),
    Number(displayVessel.latitude),
    aisHeadingDegrees(displayVessel),
    AIS_SEA_SURFACE_ELEVATION_M
  )
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.translate(point.x, point.y)
  ctx.rotate(heading)
  if (!selected) {
    // 非选中船舶用半透明外圈代替 shadowBlur，绘制量小很多。
    ctx.beginPath()
    ctx.arc(0, 0, 9, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.globalAlpha = opacity * 0.18
    ctx.fill()
    ctx.globalAlpha = opacity
  }
  ctx.shadowColor = color
  ctx.shadowBlur = selected ? 12 : 0
  ctx.fillStyle = color
  ctx.strokeStyle = selected ? '#ffffff' : '#062033'
  ctx.lineWidth = selected ? 2 : 1.2
  ctx.beginPath()
  ctx.moveTo(0, -10)
  ctx.lineTo(6, 7)
  ctx.lineTo(0, 4)
  ctx.lineTo(-6, 7)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  if (selected) {
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(point.x, point.y, 15, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = '#e9f8ff'
    ctx.font = "600 9px 'Microsoft YaHei', sans-serif"
    ctx.fillText(displayVessel.vessel_name || `MMSI ${displayVessel.mmsi}`, point.x + 18, point.y - 7)
    ctx.restore()
  }
  return displayVessel
}

function rebuildAisStaticVessels(ctx, project, activeBounds, width, height, dpr) {
  ctx.clearRect(0, 0, width, height)
  const hits = []
  for (const vessel of aisMonitorState.vessels) {
    if (vessel.mmsi === aisMonitorState.selectedMmsi) continue
    const lon = Number(vessel.longitude)
    const lat = Number(vessel.latitude)
    if (lon < activeBounds.west || lon > activeBounds.east || lat < activeBounds.south || lat > activeBounds.north) continue
    const point = project(lon, lat, AIS_SEA_SURFACE_ELEVATION_M)
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    if (point.x < -18 || point.x > width + 18 || point.y < -18 || point.y > height + 18) continue
    drawAisMarker(ctx, project, point, vessel, aisSourceColor(vessel.source_level_db), false, null)
    hits.push({ x: point.x, y: point.y, vessel })
  }
  aisStaticCache = {
    grid: grid.value,
    vessels: aisMonitorState.vessels,
    selectedMmsi: aisMonitorState.selectedMmsi,
    camera: camera.value,
    exaggeration: visualControls.terrainExaggeration,
    width,
    height,
    dpr,
    hits,
  }
  return hits
}

function drawAisVessels() {
  if (!aisCanvasEl.value || !aisDynamicCanvasEl.value || !props.active) return
  const staticCanvas = aisCanvasEl.value
  const dynamicCanvas = aisDynamicCanvasEl.value
  const rect = staticCanvas.getBoundingClientRect()
  const width = rect.width
  const height = rect.height
  if (!width || !height) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  const pixelWidth = Math.round(width * dpr)
  const pixelHeight = Math.round(height * dpr)
  if (staticCanvas.width !== pixelWidth) staticCanvas.width = pixelWidth
  if (staticCanvas.height !== pixelHeight) staticCanvas.height = pixelHeight
  if (dynamicCanvas.width !== pixelWidth) dynamicCanvas.width = pixelWidth
  if (dynamicCanvas.height !== pixelHeight) dynamicCanvas.height = pixelHeight
  const staticCtx = staticCanvas.getContext('2d')
  const dynamicCtx = dynamicCanvas.getContext('2d')
  staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  dynamicCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  dynamicCtx.clearRect(0, 0, width, height)
  aisMarkerHits = []
  aisSelectedMarkerHit = null
  if (!aisMonitorState.displayEnabled) return
  const project = lastScene?.project
  const activeBounds = grid.value?.bounds || loadedBounds.value || bounds.value
  if (typeof project !== 'function' || !activeBounds) return

  const cache = aisStaticCache
  const reuseStatic = cache
    && cache.grid === grid.value
    && cache.vessels === aisMonitorState.vessels
    && cache.selectedMmsi === aisMonitorState.selectedMmsi
    && cache.camera === camera.value
    && cache.exaggeration === visualControls.terrainExaggeration
    && cache.width === width
    && cache.height === height
    && cache.dpr === dpr
  if (!reuseStatic) {
    rebuildAisStaticVessels(staticCtx, project, activeBounds, width, height, dpr)
  }
  aisMarkerHits = aisStaticCache?.hits || []

  const movingPosition = selectedAisMotionPosition()
  const opacity = selectedAisTrackOpacity()
  drawSelectedAisTrack(dynamicCtx, project, movingPosition, opacity)

  const selected = selectedAisVessel.value
  if (opacity > 0 && selected && selected.mmsi === aisMonitorState.selectedMmsi) {
    const displayVessel = movingPosition ? { ...selected, ...movingPosition } : selected
    const lon = Number(displayVessel.longitude)
    const lat = Number(displayVessel.latitude)
    if (lon >= activeBounds.west && lon <= activeBounds.east &&
        lat >= activeBounds.south && lat <= activeBounds.north) {
      const point = project(lon, lat, AIS_SEA_SURFACE_ELEVATION_M)
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
          point.x >= -18 && point.x <= width + 18 &&
          point.y >= -18 && point.y <= height + 18) {
        const color = aisSourceColor(selected.source_level_db)
        const rendered = drawAisMarker(dynamicCtx, project, point, selected, color, true, movingPosition, opacity)
        if (rendered) aisSelectedMarkerHit = { x: point.x, y: point.y, vessel: rendered }
      }
    }
  }
}

function stopAisMotionAnimation() {
  if (aisMotionRaf) cancelAnimationFrame(aisMotionRaf)
  aisMotionRaf = 0
}

function syncAisMotionAnimation() {
  stopAisMotionAnimation()
  aisMotionLastAt = 0
  if (!props.active || !selectedAisTrackState.mmsi || document.hidden) return
  const tick = (now) => {
    if (!props.active || !selectedAisTrackState.mmsi || disposed) {
      aisMotionRaf = 0
      return
    }
    if (!aisMotionLastAt || now - aisMotionLastAt >= AIS_MOTION_FRAME_MS) {
      aisMotionLastAt = now
      drawAisVessels()
    }
    aisMotionRaf = requestAnimationFrame(tick)
  }
  aisMotionRaf = requestAnimationFrame(tick)
}

function drawRays() {
  if (!rayCanvasEl.value || !props.active) return
  const canvas = rayCanvasEl.value
  const rect = canvas.getBoundingClientRect()
  const width = rect.width
  const height = rect.height
  if (!width || !height) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr)
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  if (!props.raysVisible || !terrainRayLayers.value.length) return

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const stroke = (pts) => {
    ctx.beginPath()
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))
    ctx.stroke()
  }
  const elapsed = rayFlowTimelinePositionMs(verticalSliceControls.rayTimelineMs)
  for (const rayLayer of terrainRayLayers.value) {
    const sourceLon = Number(rayLayer.source?.lon)
    const sourceLat = Number(rayLayer.source?.lat)
    const azimuthDeg = Number(rayLayer.azimuthDeg) || 0
    const project = (point) => {
      const distanceM = Number(point?.[0]) || 0
      const depthM = Number(point?.[1]) || 0
      let p = null
      if (Number.isFinite(sourceLon) && Number.isFinite(sourceLat) && typeof lastScene?.project === 'function') {
        const bearingDeg = ((90 - azimuthDeg) % 360 + 360) % 360
        const target = pointAtBearing(sourceLon, sourceLat, bearingDeg, distanceM)
        p = lastScene.project(target.lon, target.lat, -depthM)
      } else if (typeof lastScene?.projectPolar === 'function') {
        p = lastScene.projectPolar(azimuthDeg * Math.PI / 180, distanceM, depthM)
      }
      return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null
    }
    const projectList = (points) => points.map(project).filter(Boolean)

    if (props.raysStatic) {
      const alpha = props.raysAnimated ? 0.42 : 0.72
      for (const track of rayLayer.flow.tracks ?? []) {
        const pts = projectList(track.points)
        if (pts.length < 2) continue
        ctx.strokeStyle = `rgba(235,248,255,${alpha})`
        ctx.lineWidth = props.raysAnimated ? 1.1 : 1.3
        stroke(pts)
      }
      if (!props.raysAnimated) continue
    }

    for (const motion of sampleRayMotion(rayLayer.flow, elapsed)) {
      if (Array.isArray(motion.path) && motion.path.length > 1) {
        const pts = projectList(motion.path)
        if (pts.length > 1) {
          ctx.strokeStyle = 'rgba(255,255,255,0.22)'
          ctx.lineWidth = 1.2
          stroke(pts)
        }
      }
      const tail = motion.tail
      if (Array.isArray(tail) && tail.length > 1) {
        const tailPoints = tail.map(n => n.point)
        const layers = [
          { width: 2, alpha: 0.12, frac: 1.0 },
          { width: 1, alpha: 0.42, frac: 0.55 },
          { width: 1.65, alpha: 0.96, frac: 0.23 },
        ]
        for (const layer of layers) {
          const startIdx = Math.max(0, tailPoints.length - 1 - Math.round((tailPoints.length - 1) * layer.frac))
          const pts = projectList(tailPoints.slice(startIdx))
          if (pts.length < 2) continue
          const tailP = pts[0]
          const headP = pts[pts.length - 1]
          const gradient = ctx.createLinearGradient(tailP.x, tailP.y, headP.x, headP.y)
          gradient.addColorStop(0, 'rgba(255,255,255,0)')
          gradient.addColorStop(1, `rgba(255,255,255,${layer.alpha.toFixed(3)})`)
          ctx.strokeStyle = gradient
          ctx.lineWidth = layer.width
          stroke(pts)
        }
      }
      if (motion.head) {
        const hp = project(motion.head)
        if (hp) {
          const radius = 3
          const radial = ctx.createRadialGradient(hp.x, hp.y, 0, hp.x, hp.y, radius * 5)
          radial.addColorStop(0, 'rgba(255,255,255,0.9)')
          radial.addColorStop(0.28, 'rgba(200,240,255,0.5)')
          radial.addColorStop(1, 'rgba(200,240,255,0)')
          ctx.fillStyle = radial
          ctx.beginPath()
          ctx.arc(hp.x, hp.y, radius * 5, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = 'rgba(255,255,255,0.96)'
          ctx.beginPath()
          ctx.arc(hp.x, hp.y, Math.max(1.3, radius * 0.4), 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  }
  ctx.restore()
}

function pointAtBearing(lon, lat, bearingDeg, distanceM) {
  const radius = 6371008.8
  const angular = Number(distanceM) / radius
  const bearing = Number(bearingDeg) * Math.PI / 180
  const lat1 = Number(lat) * Math.PI / 180
  const lon1 = Number(lon) * Math.PI / 180
  const sinLat2 = Math.sin(lat1) * Math.cos(angular)
    + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing)
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)))
  const lon2 = lon1 + Math.atan2(
    Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
    Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
  )
  return {
    lon: ((lon2 * 180 / Math.PI + 540) % 360) - 180,
    lat: lat2 * 180 / Math.PI,
  }
}

/** 把 AUV 模型精灵按航向贴到各信号声场中心。 */
function drawAuvMarkers() {
  const canvas = auvCanvasEl.value
  if (!canvas) return
  const rect = canvasEl.value?.getBoundingClientRect()
  if (!rect?.width || !rect.height) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(rect.width * dpr)) canvas.width = Math.round(rect.width * dpr)
  if (canvas.height !== Math.round(rect.height * dpr)) canvas.height = Math.round(rect.height * dpr)
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, rect.width, rect.height)
  drawSignalDirectionLines(context)
  const sprite = auvSprite.value
  const model3d = auvModel3D.value
  const markers = props.auvMarkers || []
  const project = lastScene?.project
  if ((!sprite && !model3d) || !markers.length || typeof project !== 'function') return
  const items = []
  for (const marker of markers) {
    const lon = Number(marker?.lon)
    const lat = Number(marker?.lat)
    const depth = Math.max(0, Number(marker?.depth) || 0)
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const center = project(lon, lat, -depth)
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) continue
    const headingDeg = Number(marker.headingDeg)
    const forward = pointAtBearing(lon, lat, Number.isFinite(headingDeg) ? headingDeg : 0, 500)
    const tip = project(forward.lon, forward.lat, -depth)
    const angle = tip && Number.isFinite(tip.x) && Number.isFinite(tip.y)
      ? Math.atan2(tip.y - center.y, tip.x - center.x)
      : 0
    // 屏幕像素/米：模型实际约 4.5 m 长，缩放到可见标记尺寸。
    // 只用正东方向估算时，侧视若视线接近东西向会把正东投影压成 0，
    // 导致 AUV 尺寸被钉在最小值、不随滚轮缩放；这里取正东/正北较大值。
    const east = pointAtBearing(lon, lat, 90, 500)
    const eastProjected = project(east.lon, east.lat, -depth)
    const north = pointAtBearing(lon, lat, 0, 500)
    const northProjected = project(north.lon, north.lat, -depth)
    const eastPpm = eastProjected && Number.isFinite(eastProjected.x)
      ? Math.hypot(eastProjected.x - center.x, eastProjected.y - center.y) / 500
      : 0
    const northPpm = northProjected && Number.isFinite(northProjected.x)
      ? Math.hypot(northProjected.x - center.x, northProjected.y - center.y) / 500
      : 0
    const ppm = Math.max(eastPpm, northPpm)
    const lengthPx = clamp(40 * ppm * 8, 20, 4000)
    items.push({
      center,
      angle,
      size: lengthPx / 0.9,
      headingDeg: Number.isFinite(headingDeg) ? headingDeg : 0,
      role: marker?.role === 'receiver' ? 'receiver' : 'source',
      order: center.order,
    })
  }
  items.sort((left, right) => left.order - right.order)
  for (const item of items) {
    context.save()
    context.translate(item.center.x, item.center.y)
    if (model3d) {
      // Three.js 输出真实透视/光照的透明帧；相机方位与俯仰跟随地形视图。
      let frame = null
      try {
        frame = model3d.render({
          headingDeg: item.headingDeg,
          yawDeg: (Number(camera.value.yaw) || 0) * 180 / Math.PI,
          pitchDeg: (Number(camera.value.pitch) || 0) * 180 / Math.PI,
        })
      } catch (error) {
        if (!auv3dRenderFailed) {
          auv3dRenderFailed = true
          console.warn('[AUV 三维模型] 渲染失败，回退二维精灵：', error?.message ?? error)
        }
      }
      if (frame) {
        context.drawImage(frame, -item.size / 2, -item.size / 2, item.size, item.size)
      } else if (sprite) {
        context.rotate(item.angle)
        context.drawImage(sprite, -item.size / 2, -item.size / 2, item.size, item.size)
      }
    } else {
      context.rotate(item.angle)
      context.drawImage(sprite, -item.size / 2, -item.size / 2, item.size, item.size)
    }
    // 接收端 AUV 加一圈绿色识别环，区别于发射端声源 AUV。
    if (item.role === 'receiver') {
      context.strokeStyle = '#41e6c0'
      context.lineWidth = 1.6
      context.beginPath()
      context.arc(0, 0, Math.max(9, item.size * 0.42), 0, Math.PI * 2)
      context.stroke()
    }
    context.restore()
  }
}

/** 在 AUV 覆盖层绘制每条活动发射航线各自的“声源 → 接收端”方向方位线。 */
function drawSignalDirectionLines(context) {
  const project = lastScene?.project
  const lines = Array.isArray(props.directionLines) ? props.directionLines : []
  if (lastScene) lastScene.directionArrows = []
  if (!props.directionLineVisible) return
  if (typeof project !== 'function' || !lines.length) return
  const arrows = []
  const makeProjector = (sourceLon, sourceLat) => (angleRad, distanceM) => {
    const bearing = ((90 - (angleRad * 180 / Math.PI)) % 360 + 360) % 360
    const target = pointAtBearing(sourceLon, sourceLat, bearing, distanceM)
    return project(target.lon, target.lat, 0)
  }
  for (const line of lines) {
    const sourceLon = Number(line?.source?.lon)
    const sourceLat = Number(line?.source?.lat)
    const bearingDeg = Number(line?.bearingDeg)
    const radiusM = Math.max(1, Number(line?.radiusM) || 0)
    if (![sourceLon, sourceLat, bearingDeg, radiusM].every(Number.isFinite)) continue
    const start = project(sourceLon, sourceLat, 0)
    const target = pointAtBearing(sourceLon, sourceLat, bearingDeg, radiusM)
    const end = project(target.lon, target.lat, 0)
    if (![start?.x, start?.y, end?.x, end?.y].every(Number.isFinite)) continue
    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = Math.hypot(dx, dy)
    if (!(length > 1)) continue
    // 记录每条声场体自己的箭头几何，供命中判定与拖动时只更新对应声场。
    arrows.push({
      layerId: String(line.layerId || line.routeId || line.id || ''),
      start,
      tip: end,
      bearingDeg,
      radiusM,
      sourceLon,
      sourceLat,
      projector: makeProjector(sourceLon, sourceLat),
    })
    const ux = dx / length
    const uy = dy / length
    const nx = -uy
    const ny = ux
    const color = String(line.accent || '#ff2d95')
    context.save()
    context.strokeStyle = color
    context.fillStyle = color
    context.shadowColor = color
    context.shadowBlur = line.active ? 8 : 4
    context.globalAlpha = line.active ? 1 : 0.82
    context.lineWidth = line.active ? 2.7 : 1.8
    context.beginPath()
    context.moveTo(start.x, start.y)
    context.lineTo(end.x, end.y)
    context.stroke()
    context.beginPath()
    context.moveTo(end.x, end.y)
    context.lineTo(end.x - ux * 12 + nx * 5, end.y - uy * 12 + ny * 5)
    context.lineTo(end.x - ux * 12 - nx * 5, end.y - uy * 12 - ny * 5)
    context.closePath()
    context.fill()
    const label = String(line.label || '')
    if (label) {
      context.shadowBlur = 0
      context.font = '600 9px "Microsoft YaHei", sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'bottom'
      context.fillText(label, start.x + dx * 0.72, start.y + dy * 0.72 - 4)
    }
    context.restore()
  }
  if (lastScene) lastScene.directionArrows = arrows
}

function loadAuvModelSprite() {
  if (auvSpriteLoading || auvModel3D.value || auvSprite.value) return
  auvSpriteLoading = true
  Promise.allSettled([
    createAuvModel3D('/AUV_Survey.glb', { size: 320 }),
    loadModelSprite('/AUV_Survey.glb', { size: 320, yawDeg: 68, pitchDeg: 16 }),
  ]).then(([modelResult, spriteResult]) => {
    if (modelResult.status === 'fulfilled') {
      auvModel3D.value = modelResult.value
    } else {
      console.warn('[AUV 三维模型] 加载失败，尝试二维精灵：', modelResult.reason?.message ?? modelResult.reason)
    }
    if (spriteResult.status === 'fulfilled') {
      auvSprite.value = spriteResult.value
    } else if (!auvModel3D.value) {
      console.warn('[AUV 模型] 加载失败，保留声源点标记：', spriteResult.reason?.message ?? spriteResult.reason)
    }
    scheduleDraw()
  }).finally(() => {
    auvSpriteLoading = false
  })
}

function scheduleDraw() {
  if (drawRaf || !props.active) return
  drawRaf = requestAnimationFrame(draw)
}

function beginInteraction() {
  interactionActive = true
  if (interactionTimer) {
    clearTimeout(interactionTimer)
    interactionTimer = 0
  }
}

function settleInteraction() {
  if (interactionTimer) clearTimeout(interactionTimer)
  interactionTimer = window.setTimeout(() => {
    interactionTimer = 0
    if (!interactionActive) return
    interactionActive = false
    scheduleDraw()
  }, 180)
}

function stopRayAnimation() {
  if (rayAnimationRaf) cancelAnimationFrame(rayAnimationRaf)
  rayAnimationRaf = 0
  rayAnimationLastAt = 0
  receiverAnimationLastAt = 0
  dynamicOverlayLastAt = 0
}

function raysAnimating() {
  return props.raysVisible && terrainRayLayers.value.length > 0 && props.raysAnimated
}
function weatherDynamic() {
  return weatherOverlayOn.value && weatherNoiseState.overlayDynamic
}
function oceanCurrentDynamic() {
  return oceanCurrentOverlayOn.value && weatherNoiseState.oceanCurrentDynamic
}
function receiverAnimating() {
  return !!terrainReceiver.value
}
function terrainAnimating() {
  return raysAnimating() || weatherDynamic() || oceanCurrentDynamic() || receiverAnimating()
}

function syncRayAnimation() {
  stopRayAnimation()
  if (!props.active || !terrainAnimating() || document.hidden) {
    scheduleDraw()
    return
  }
  const tick = (now) => {
    if (!props.active || disposed) {
      stopRayAnimation()
      return
    }
    const rayOn = raysAnimating()
    const weatherOn = weatherDynamic()
    const currentOn = oceanCurrentDynamic()
    const receiverOn = receiverAnimating()
    if (!rayOn && !weatherOn && !currentOn && !receiverOn) {
      stopRayAnimation()
      return
    }
    if (rayOn && (!rayAnimationLastAt || now - rayAnimationLastAt >= RAY_ANIMATION_FRAME_MS)) {
      rayAnimationLastAt = now
      drawRays()
    }
    // 天气/海流覆盖层与接收点水波纹都需要整幅场景重绘（含全部 GPU 体），
    // 不能用 60 fps 驱动；按各自可见节奏降频，避免持续占满 GPU/主线程。
    if (
      (weatherOn || currentOn)
      && (!dynamicOverlayLastAt || now - dynamicOverlayLastAt >= DYNAMIC_OVERLAY_FRAME_MS)
    ) {
      dynamicOverlayLastAt = now
      scheduleDraw()
    } else if (
      receiverOn
      && (!receiverAnimationLastAt || now - receiverAnimationLastAt >= RECEIVER_ANIMATION_FRAME_MS)
    ) {
      receiverAnimationLastAt = now
      scheduleDraw()
    }
    rayAnimationRaf = requestAnimationFrame(tick)
  }
  rayAnimationRaf = requestAnimationFrame(tick)
}

function rebuildRayFlow() {
  const inputs = Array.isArray(props.rayLayers) && props.rayLayers.length
    ? props.rayLayers
    : (props.rayData ? [{ id: 'current', data: props.rayData, source: props.raySource, azimuthDeg: props.rayAzimuthDeg }] : [])
  terrainRayLayers.value = inputs.map((layer) => {
    const parsed = layer?.data ? parseAnalyse2DRtrd(layer.data) : null
    const flow = layer?.data ? resolveRayFlow(layer.data, parsed?.rays ?? []) : null
    return flow ? { ...layer, flow } : null
  }).filter(Boolean)
  syncRayAnimation()
}

function resetCamera() {
  const { width, height } = canvasSize.value
  const b = grid.value?.bounds || bounds.value
  if (!b || !(width > 0) || !(height > 0)) {
    camera.value = { yaw: 0, pitch: TOP_DOWN_PITCH, zoom: 0.7, panX: 0, panY: 0 }
    scheduleDraw()
    return
  }
  // 俯视时让整块地形完整落在画布内：按南北边缘的透视缩放分别计算宽高上限，
  // 再同时确定缩放与垂直平移，避免只改 pitch 后地形被上下裁掉。
  const cosLat = Math.max(.1, Math.cos((Number(b.north) + Number(b.south)) / 2 * Math.PI / 180))
  const spanX = Math.max(1e-9, (Number(b.east) - Number(b.west)) * cosLat)
  const spanY = Math.max(1e-9, Number(b.north) - Number(b.south))
  const span = Math.max(spanX, spanY)
  const fullX = spanX / span
  const fullY = spanY / span
  const baseScale = Math.min(width * .72, height * 1.2)
  // 正俯视不应再有远小近大的透视缩放；保持与 CPU/GPU 投影公式一致。
  const perspectiveStrength = .35 * Math.abs(Math.cos(TOP_DOWN_PITCH))
  const southPerspective = 1 / (1 - fullY / 2 * perspectiveStrength)
  const northPerspective = 1 / (1 + fullY / 2 * perspectiveStrength)
  const usableWidth = Math.max(1, width * .84)
  const usableHeight = Math.max(1, height * .82)
  const maxWidth = fullX * Math.max(southPerspective, northPerspective) * baseScale
  const maxHeight = fullY / 2 * (southPerspective + northPerspective) * baseScale
  const zoom = Math.min(1, usableWidth / Math.max(1e-9, maxWidth), usableHeight / Math.max(1e-9, maxHeight))
  const centerOffset = fullY / 2 * (southPerspective - northPerspective) / 2 * baseScale * zoom
  const targetY = height * .06 + usableHeight / 2
  camera.value = {
    yaw: 0,
    pitch: TOP_DOWN_PITCH,
    zoom,
    panX: 0,
    panY: targetY - height * .40 - centerOffset,
  }
  scheduleDraw()
}

function isEditableTarget(target) {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function onKeyDown(event) {
  if (!props.active || event.defaultPrevented || event.repeat) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (isEditableTarget(event.target)) return
  if (event.key.toLowerCase() !== 'r') return
  event.preventDefault()
  resetCamera()
}

function locateSource() {
  bounds.value = sourceBounds()
  loadTerrain(bounds.value)
}

function sameTerrainBounds(a, b) {
  if (!a || !b) return false
  return Math.abs(Number(a.west) - Number(b.west)) < 1e-7
    && Math.abs(Number(a.east) - Number(b.east)) < 1e-7
    && Math.abs(Number(a.south) - Number(b.south)) < 1e-7
    && Math.abs(Number(a.north) - Number(b.north)) < 1e-7
}

/** 全球视图点“加载”后带入的选区；每次 token 变化只应用一次。 */
let appliedInitialBoundsToken = 0
function applyInitialBounds() {
  const requestToken = Number(props.initialBoundsToken) || 0
  if (!props.initialBounds || requestToken <= appliedInitialBoundsToken) return false
  appliedInitialBoundsToken = requestToken
  const target = normalizeTerrainBounds(props.initialBounds)
  if (sameTerrainBounds(target, bounds.value) && status.value !== 'idle') return false
  bounds.value = target
  // 每次切换到新的目标区域都从默认视角开始，保证声源位于地形视图中心。
  camera.value = { yaw: 0, pitch: 0.68, zoom: 1, panX: 0, panY: 0 }
  loadTerrain(target)
  return true
}

/** 直接加载指定区域；供工作区记录定位使用，绕开视图切换时的 token 时序。 */
function focusBounds(next) {
  appliedInitialBoundsToken = Math.max(
    appliedInitialBoundsToken,
    Number(props.initialBoundsToken) || 0
  )
  const target = normalizeTerrainBounds(next)
  bounds.value = target
  camera.value = { yaw: 0, pitch: 0.68, zoom: 1, panX: 0, panY: 0 }
  loadTerrain(target)
}
/**
 * 打开测量航线某个航迹点的参数卡；放置新点后由父组件调用，
 * 与发射航迹“落点即出现参数窗口”的交互保持一致。
 */
function openReceiverParam(routeId, index = -1) {
  const routes = Array.isArray(props.receiverRoutes) ? props.receiverRoutes : []
  const route = routes.find(item => String(item.id) === String(routeId))
  const points = route?.points || []
  if (!points.length) return false
  const targetIndex = Number.isInteger(Number(index)) && Number(index) >= 0
    ? Math.min(points.length - 1, Number(index))
    : points.length - 1
  const point = points[targetIndex]
  receiverSelectedRouteId.value = String(route.id)
  receiverSelectedIndex.value = targetIndex
  const project = lastScene?.project
  if (typeof project === 'function') {
    const projected = project(Number(point?.lon), Number(point?.lat), -Math.max(0, Number(point?.depthM) || 0))
    if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
      receiverAnchor.value = { x: projected.x, y: projected.y - 12 }
    }
  }
  receiverEditing.value = true
  scheduleDraw()
  return true
}
defineExpose({ focusBounds, openReceiverParam })

function syncSelectedAisTracking() {
  if (!props.active) return
  const mmsi = aisMonitorState.selectedMmsi
  if (!mmsi) {
    stopSelectedAisTracking()
    return
  }
  if (selectedAisTrackState.mmsi === mmsi) return
  const vessel = aisMonitorState.vessels.find(item => item.mmsi === mmsi)
    || aisMonitorState.selectedVesselSnapshot
  if (vessel?.mmsi !== mmsi) return
  startSelectedAisTracking(vessel)
  syncAisMotionAnimation()
}

function focusAisRequest() {
  const request = aisMonitorState.focusRequest
  if (!props.active || request?.viewMode !== 'terrain') return
  const lat = Number(request.latitude)
  const lon = Number(request.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
  syncSelectedAisTracking()
  const latSpan = 0.6
  const lonSpan = Math.min(2.4, latSpan / Math.max(0.25, Math.cos(lat * Math.PI / 180)))
  focusBounds({ west: lon - lonSpan / 2, east: lon + lonSpan / 2, south: lat - latSpan / 2, north: lat + latSpan / 2 })
}

function loadTerrainFromDock(next) {
  const target = normalizeTerrainBounds(next)
  emit('load-terrain', target)
  loadTerrain(target)
}

async function loadTerrain(next) {
  station.value = null
  const request = ++token
  const target = normalizeTerrainBounds(next || bounds.value)
  bounds.value = target
  status.value = 'loading'
  error.value = ''
  hover.value = null
  try {
    // Read a finer grid from the same cached tiles once; camera/scale never fetch data.
    const data = await loadBathymetry(target, TERRAIN_GRID_RESOLUTION, { source: bathymetrySourceState.source })
    if (request !== token || disposed) return
    grid.value = data
    loadedBounds.value = target
    emit('scene-bounds-change', { ...target })
    status.value = 'ready'
    await nextTick()
    scheduleDraw()
  } catch (err) {
    if (request !== token || disposed) return
    status.value = 'error'
    error.value = `${err?.message ?? err}${grid.value ? '。保留上次加载区域。' : ''}`
    scheduleDraw()
  }
}

function switchBathymetrySource(source) {
  if (bathymetrySourceState.source === source) return
  setBathymetrySource(source)
  grid.value = null
  loadedBounds.value = null
  emit('scene-bounds-change', null)
  loadTerrain(bounds.value)
}

function startExaggerationDrag(event) {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  exaggerationDrag = {
    pointerId: event.pointerId,
    startY: event.clientY,
    value: Number(visualControls.terrainExaggeration) || 1,
  }
  exaggerationDragging.value = true
  beginInteraction()
  event.currentTarget?.setPointerCapture?.(event.pointerId)
}

function onExaggerationPointerMove(event) {
  if (!exaggerationDrag || event.pointerId !== exaggerationDrag.pointerId) return
  event.preventDefault()
  const dy = event.clientY - exaggerationDrag.startY
  const next = clamp(exaggerationDrag.value * Math.exp(-dy * 0.008), 0.5, 50)
  visualControls.terrainExaggeration = Math.round(next * 10) / 10
}

function onExaggerationPointerUp(event) {
  if (!exaggerationDrag || event.pointerId !== exaggerationDrag.pointerId) return
  try { event.currentTarget?.releasePointerCapture?.(event.pointerId) } catch {}
  exaggerationDrag = null
  exaggerationDragging.value = false
  scheduleDraw()
  settleInteraction()
}

/** 方向方位线所属声场体（与 terrainScene 的 layerId 规则一致）。 */
function directionField() {
  const id = props.directionLineLayerId
  if (id && id !== 'current') {
    const layer = (props.fields || []).find(item => item?.id === id)
    if (layer?.field) return layer.field
  }
  return props.field
}

function directionMaxRadius() {
  const distances = directionField()?.grid?.distance
  if (!Array.isArray(distances) || !distances.length) return 0
  let max = 0
  for (const value of distances) {
    const n = Number(value)
    if (Number.isFinite(n) && n > max) max = n
  }
  return max
}

function canvasPoint(event) {
  const rect = canvasEl.value?.getBoundingClientRect()
  if (!rect) return null
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function arrowTipPoint(azimuthDeg) {
  // 优先使用绘制时记录的箭头端点，保证命中判定与画面上看到的箭头一致。
  if (lastScene?.directionArrow?.tip) return lastScene.directionArrow.tip
  const projector = lastScene?.directionProjector || lastScene?.projectPolar
  const maxRadius = lastScene?.directionArrow?.maxRadius || directionMaxRadius()
  if (typeof projector !== 'function' || !(maxRadius > 0)) return null
  const point = projector(((Number(azimuthDeg) || 0) * Math.PI) / 180, maxRadius, 0)
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null
}

/** 点到某条方向线的距离（端点或线段），返回命中的箭头几何。 */
function hitDirectionArrow(point) {
  const arrows = Array.isArray(lastScene?.directionArrows) && lastScene.directionArrows.length
    ? lastScene.directionArrows
    : (lastScene?.directionArrow
      ? [{
          layerId: String(props.directionLineLayerId || 'current'),
          ...lastScene.directionArrow,
          projector: lastScene.directionProjector || lastScene.projectPolar,
        }]
      : [])
  let best = null
  let bestDistance = Infinity
  for (const arrow of arrows) {
    const tip = arrow?.tip
    const start = arrow?.start
    if (!tip || !start) continue
    let distance = Math.hypot(point.x - tip.x, point.y - tip.y)
    const dx = tip.x - start.x
    const dy = tip.y - start.y
    const lengthSq = dx * dx + dy * dy
    if (lengthSq > 1e-6) {
      const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq, 0, 1)
      distance = Math.min(distance, Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t)))
    }
    if (distance <= ARROW_HIT_RADIUS && distance < bestDistance) {
      bestDistance = distance
      best = arrow
    }
  }
  return best
}

function isNearArrow(event) {
  if (!props.directionLineVisible) return null
  const point = canvasPoint(event)
  if (!point) return null
  return hitDirectionArrow(point)
}

function emitArrowAzimuth(deg, layerId = '') {
  pendingArrow = {
    deg: ((Number(deg) % 360) + 360) % 360,
    layerId: String(layerId || ''),
  }
  if (arrowEmitRaf) return
  arrowEmitRaf = requestAnimationFrame(() => {
    arrowEmitRaf = 0
    const value = pendingArrow
    pendingArrow = null
    if (value) emit('arrow-azimuth', value.deg, value.layerId)
  })
}

function updateArrowFromPointer(event, layerId = '') {
  const arrows = Array.isArray(lastScene?.directionArrows) ? lastScene.directionArrows : []
  const arrow = arrows.find(item => String(item.layerId) === String(layerId)) || null
  const projector = arrow?.projector || lastScene?.directionProjector || lastScene?.projectPolar
  const maxRadius = Number(arrow?.radiusM) || lastScene?.directionArrow?.maxRadius || directionMaxRadius()
  const point = canvasPoint(event)
  if (typeof projector !== 'function' || !(maxRadius > 0) || !point) return
  let bestDeg = (((Number(arrow?.bearingDeg ?? props.rayAzimuthDeg) || 0) % 360) + 360) % 360
  let bestDistance = Infinity
  // 数值反解：沿箭头圆周采样投影点，取离鼠标最近的角度（透视/旋转下仍准确）。
  for (let deg = 0; deg < 360; deg += 1) {
    const p = projector((deg * Math.PI) / 180, maxRadius, 0)
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    const distance = (p.x - point.x) ** 2 + (p.y - point.y) ** 2
    if (distance < bestDistance) {
      bestDistance = distance
      bestDeg = deg
    }
  }
  emitArrowAzimuth(bestDeg, layerId)
}

function pickAisMarker(event) {
  const point = canvasPoint(event)
  if (!point) return null
  let nearest = null
  let bestDistance = 14 ** 2
  const consider = (marker) => {
    const distance = (marker.x - point.x) ** 2 + (marker.y - point.y) ** 2
    if (distance > bestDistance) return
    nearest = marker.vessel
    bestDistance = distance
  }
  for (const marker of aisMarkerHits) consider(marker)
  if (aisSelectedMarkerHit) consider(aisSelectedMarkerHit)
  return nearest
}

/** 命中已绘制航迹点：返回航线与点索引，用于完成后拖动/编辑。 */
function pickTrackPointMarker(event) {
  const project = lastScene?.project
  const point = canvasPoint(event)
  if (typeof project !== 'function' || !point) return null
  let best = null
  let bestDistance = 14 ** 2
  trackPointState.routes.forEach((route, routeIndex) => {
    if (route.visible === false) return
    route.points.forEach((trackPoint, index) => {
      const depth = Math.max(0, Number(route.params[index]?.sourceDepthM) || 0)
      const projected = project(trackPoint.lon, trackPoint.lat, -depth)
      if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return
      const distance = (projected.x - point.x) ** 2 + (projected.y - point.y) ** 2
      if (distance > bestDistance) return
      bestDistance = distance
      best = { routeId: route.id, routeIndex, index, x: projected.x, y: projected.y }
    })
  })
  return best
}

/** 命中测量点标记（定位针），用于测量编辑模式下的拖动/参数卡片。 */
function pickReceiverMarker(event) {
  const project = lastScene?.project
  const point = canvasPoint(event)
  if (typeof project !== 'function' || !point) return null
  const routes = Array.isArray(props.receiverRoutes) ? props.receiverRoutes : []
  const candidates = []
  if (routes.length) {
    routes.forEach(route => {
      (route?.points || []).forEach((receiver, index) => {
        candidates.push({ receiver, routeId: String(route.id || ''), index })
      })
    })
  }
  if (!candidates.length) {
    const list = props.receivers?.length ? props.receivers : (props.receiver ? [props.receiver] : [])
    list.forEach(receiver => candidates.push({ receiver, routeId: '', index: -1 }))
  }
  let best = null
  let bestDistance = Infinity
  // 定位针尖端在 projected，针体在其上方约 20px、宽约 14px。
  // 只命中针体本身，避免在附近空白处拖动屏幕时误抓测量点。
  const halfWidth = 8
  for (const { receiver, routeId, index } of candidates) {
    const lon = Number(receiver?.lon)
    const lat = Number(receiver?.lat)
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const depth = Math.max(0, Number(receiver.depthM) || 0)
    const projected = project(lon, lat, -depth)
    if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) continue
    if (Math.abs(point.x - projected.x) > halfWidth) continue
    if (point.y < projected.y - 20 || point.y > projected.y + 2) continue
    const distance = Math.hypot(point.x - projected.x, point.y - (projected.y - 10))
    if (distance > bestDistance) continue
    bestDistance = distance
    best = {
      id: routeId || receiver.id,
      routeId,
      index,
      x: projected.x,
      y: projected.y,
    }
  }
  return best
}

function onReceiverUpdate(patch) {
  if (!patch || typeof patch !== 'object') return
  emit('receiver-update', {
    ...patch,
    routeId: receiverSelectedRouteId.value,
    index: receiverSelectedIndex.value,
  })
}

function toggleMeasurePanel() {
  measurePanelOpen.value = !measurePanelOpen.value
}

function openMeasureTab(id) {
  measureTab.value = id
  measurePanelOpen.value = true
}

function toggleMeasureTool(id) {
  measureTool.value = measureTool.value === id ? '' : id
  measureNodes.value = []
  if (measureTool.value !== 'profile') measureProfile.value = []
  if (canvasEl.value) canvasEl.value.style.cursor = measureTool.value ? 'crosshair' : ''
  scheduleDraw()
}

function measureRectCorners(nodes) {
  if (!Array.isArray(nodes) || nodes.length < 2) return Array.isArray(nodes) ? nodes.slice() : []
  const [a, b] = nodes
  const elev = Number(a.elev) || 0
  return [
    { lon: a.lon, lat: a.lat, elev, terrainElev: a.terrainElev },
    { lon: b.lon, lat: a.lat, elev, terrainElev: a.terrainElev },
    { lon: b.lon, lat: b.lat, elev, terrainElev: b.terrainElev },
    { lon: a.lon, lat: b.lat, elev, terrainElev: b.terrainElev },
  ]
}

function measureCirclePoints(nodes) {
  if (!Array.isArray(nodes) || nodes.length < 2) return Array.isArray(nodes) ? nodes.slice() : []
  const [center, edge] = nodes
  const radius = haversineM(center, edge)
  const startBearing = bearingDeg(center, edge)
  const elev = Number(center.elev) || 0
  const out = []
  for (let i = 0; i < 96; i += 1) {
    const p = destination(center.lon, center.lat, (startBearing + (i * 360) / 96) % 360, radius)
    out.push({ lon: p.lon, lat: p.lat, elev, terrainElev: center.terrainElev })
  }
  return out
}

function measureOutlineNodes(tool, nodes) {
  if (tool === 'rect') return measureRectCorners(nodes)
  if (tool === 'circle') return measureCirclePoints(nodes)
  return Array.isArray(nodes) ? nodes : []
}

function computeMeasureReadout(tool, nodes) {
  if (!tool) return '请选择工具'
  const list = Array.isArray(nodes) ? nodes : []
  if (!list.length) return '在地形上左键落点'
  const last = list[list.length - 1]
  const waterDepth = Math.max(0, -(Number(last.terrainElev ?? last.elev) || 0))
  if (tool === 'coord') {
    return `经度 ${Number(last.lon).toFixed(5)}°\n纬度 ${Number(last.lat).toFixed(5)}°\n水深 ${waterDepth.toFixed(0)} m`
  }
  if (tool === 'depth') return `水深 ${waterDepth.toFixed(0)} m`
  if (tool === 'point') return `经度 ${Number(last.lon).toFixed(5)}°\n纬度 ${Number(last.lat).toFixed(5)}°`
  if (tool === 'distance') return list.length < 2 ? '继续落点…' : `水平距离 ${formatDistance(polylineLengthM(list))}`
  if (tool === 'space') return list.length < 2 ? '继续落点…' : `空间距离 ${formatDistance(polylineSpatialLengthM(list))}`
  if (tool === 'bottom') return list.length < 2 ? '继续落点…' : `贴底距离 ${formatDistance(drapedLengthM(list, grid.value))}`
  if (tool === 'line') return list.length < 2 ? '继续落点…' : `长度 ${formatDistance(polylineLengthM(list))}`
  if (tool === 'bearing') {
    if (list.length < 2) return '继续落点…'
    return `方位 ${bearingDeg(list[0], list[1]).toFixed(1)}°\n距离 ${formatDistance(haversineM(list[0], list[1]))}`
  }
  if (tool === 'area' || tool === 'polygon') {
    if (list.length < 3) return '继续落点…'
    return `面积 ${formatArea(polygonAreaM2(list))}\n周长 ${formatDistance(polylineLengthM([...list, list[0]]))}`
  }
  if (tool === 'rect') {
    if (list.length < 2) return '继续落点…'
    const corners = measureRectCorners(list)
    return `面积 ${formatArea(polygonAreaM2(corners))}\n周长 ${formatDistance(polylineLengthM([...corners, corners[0]]))}`
  }
  if (tool === 'circle') {
    if (list.length < 2) return '继续落点…'
    const radius = haversineM(list[0], list[1])
    return `半径 ${formatDistance(radius)}\n面积 ${formatArea(Math.PI * radius * radius)}`
  }
  if (tool === 'profile') {
    const samples = measureProfile.value
    if (!samples.length) return '继续落点…'
    let minElevation = Infinity
    let maxElevation = -Infinity
    for (const sample of samples) {
      minElevation = Math.min(minElevation, sample.elevation)
      maxElevation = Math.max(maxElevation, sample.elevation)
    }
    return `剖面长 ${formatDistance(samples[samples.length - 1].distanceM)}\n高程 ${maxElevation.toFixed(0)} ~ ${minElevation.toFixed(0)} m`
  }
  return ''
}

function updateMeasureProfile(nodes) {
  if (nodes.length < 2) { measureProfile.value = []; return }
  measureProfile.value = sampleProfile(grid.value, nodes[0], nodes[nodes.length - 1], 180)
}

function addMeasureNodeAt(screenX, screenY) {
  if (!measureTool.value || !lastScene) return
  const picked = pickTerrainPoint(lastScene, screenX, screenY)
  if (!picked) return
  let elev = Number(picked.elevation) || 0
  if (measureMode.value === 'surface') elev = 0
  else if (measureMode.value === 'depth' || measureMode.value === 'space') {
    elev = -Math.abs(Number(measureDepth.value) || 0)
  }
  const node = {
    lon: Number(picked.lon),
    lat: Number(picked.lat),
    elev,
    terrainElev: Number(picked.elevation),
  }
  const next = [...measureNodes.value, node]
  measureNodes.value = next
  if (measureTool.value === 'profile' && next.length >= 2) updateMeasureProfile(next)
  const fixed = MEASURE_FIXED_COUNT[measureTool.value]
  if (fixed && next.length >= fixed) finishMeasure()
  else scheduleDraw()
}

function finishMeasure() {
  const tool = measureTool.value
  if (!tool) return
  const nodes = measureNodes.value
  const fixed = MEASURE_FIXED_COUNT[tool]
  const minimum = MEASURE_MIN_COUNT[tool] || fixed || 1
  const required = fixed || minimum
  if (nodes.length < required) return
  if (tool === 'profile') updateMeasureProfile(nodes)
  const result = computeMeasureReadout(tool, nodes)
  measureSerial += 1
  const label = `${MEASURE_TOOL_LABELS[tool] || tool} · ${String(result).split('\n')[0]}`
  measureObjects.value = [...measureObjects.value, {
    id: measureSerial,
    tool,
    mode: measureMode.value,
    nodes: nodes.map(node => ({ ...node })),
    result,
    label,
  }]
  measureNodes.value = []
  scheduleDraw()
}

function undoMeasure() {
  if (measureNodes.value.length) {
    measureNodes.value = measureNodes.value.slice(0, -1)
    if (measureTool.value === 'profile') updateMeasureProfile(measureNodes.value)
  } else if (measureObjects.value.length) {
    measureObjects.value = measureObjects.value.slice(0, -1)
  }
  scheduleDraw()
}

function cancelMeasure() {
  measureNodes.value = []
  if (measureTool.value === 'profile') measureProfile.value = []
  scheduleDraw()
}

function clearMeasure() {
  measureNodes.value = []
  measureObjects.value = []
  measureProfile.value = []
  scheduleDraw()
}

function removeMeasureObject(id) {
  measureObjects.value = measureObjects.value.filter(item => item.id !== id)
  scheduleDraw()
}

function measureProjectedGeometry(tool, nodes, project) {
  const list = measureOutlineNodes(tool, nodes)
    .filter(node => node && Number.isFinite(Number(node.lon)) && Number.isFinite(Number(node.lat)))
  if (!list.length) return null
  const projected = list
    .map(node => project(Number(node.lon), Number(node.lat), Number(node.elev) || 0))
    .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
  if (!projected.length) return null
  const closed = ['polygon', 'area', 'rect', 'circle'].includes(tool)
  const lines = []
  if (projected.length >= 2) {
    lines.push(projected)
    if (closed) lines.push([projected[projected.length - 1], projected[0]])
  }
  const cx = projected.reduce((sum, point) => sum + point.x, 0) / projected.length
  const cy = projected.reduce((sum, point) => sum + point.y, 0) / projected.length
  return { markers: projected, lines, labelPos: { x: cx, y: cy } }
}

function drawMeasureOverlay() {
  const canvas = measureCanvasEl.value
  if (!canvas || !props.active) return
  const width = Number(canvasSize.value.width) || 0
  const height = Number(canvasSize.value.height) || 0
  if (!width || !height) return
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr)
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const project = lastScene?.project
  if (typeof project !== 'function') return

  const drawSet = (tool, nodes, done, label) => {
    if (!Array.isArray(nodes) || !nodes.length) return
    const geometry = measureProjectedGeometry(tool, nodes, project)
    if (!geometry) return
    if (measureShowProjection.value && measureMode.value !== 'bottom') {
      ctx.save()
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = 'rgba(110,244,200,0.32)'
      ctx.lineWidth = 1
      for (const node of nodes) {
        const top = project(Number(node.lon), Number(node.lat), 0)
        let bottomElevation = sampleGridElevation(grid.value, node.lon, node.lat)
        if (!Number.isFinite(bottomElevation)) {
          bottomElevation = Number(node.terrainElev ?? node.elev) || 0
        }
        const bottom = project(Number(node.lon), Number(node.lat), bottomElevation)
        if (top && bottom && Number.isFinite(top.x) && Number.isFinite(bottom.x)) {
          ctx.beginPath()
          ctx.moveTo(top.x, top.y)
          ctx.lineTo(bottom.x, bottom.y)
          ctx.stroke()
        }
      }
      ctx.restore()
    }
    const stroke = done ? '#ffd46b' : '#6ef4c8'
    for (const segment of geometry.lines) {
      ctx.beginPath()
      ctx.strokeStyle = stroke
      ctx.lineWidth = 1.6
      ctx.lineJoin = 'round'
      segment.forEach((point, index) => {
        if (index) ctx.lineTo(point.x, point.y)
        else ctx.moveTo(point.x, point.y)
      })
      ctx.stroke()
    }
    for (const point of geometry.markers) {
      ctx.beginPath()
      ctx.arc(point.x, point.y, 3.2, 0, Math.PI * 2)
      ctx.fillStyle = done ? '#ffd46b' : '#0c1c2e'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = stroke
      ctx.stroke()
    }
    const text = String(label || '').split('\n')[0]
    if (text) {
      ctx.font = '11px Microsoft YaHei, sans-serif'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(2,10,20,0.85)'
      ctx.strokeText(text, geometry.labelPos.x, geometry.labelPos.y - 10)
      ctx.fillStyle = done ? '#ffe9b0' : '#c9fff0'
      ctx.fillText(text, geometry.labelPos.x, geometry.labelPos.y - 10)
      ctx.textAlign = 'left'
    }
  }

  for (const object of measureObjects.value) drawSet(object.tool, object.nodes, true, object.result)
  drawSet(measureTool.value, measureNodes.value, false, computeMeasureReadout(measureTool.value, measureNodes.value))
  drawEnvironmentPickOverlay(ctx, project)
}

/** 环境查询在地形场景中的落点/航线反馈，风格与量测工具一致。 */
function drawEnvironmentPickOverlay(ctx, project) {
  const state = environmentPickState
  // 双击完成后 active 会变 false，但保留 points 以便继续显示航线反馈。
  if (!state.points.length) return
  const projected = state.points
    .map(point => ({ point, screen: project(Number(point.lon), Number(point.lat), 0) }))
    .filter(item => item.screen && Number.isFinite(item.screen.x) && Number.isFinite(item.screen.y))
  if (!projected.length) return
  const isRoute = state.mode === 'route'
  const accent = '#ffd166'
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (isRoute && projected.length >= 2) {
    ctx.beginPath()
    projected.forEach((item, index) => {
      if (index) ctx.lineTo(item.screen.x, item.screen.y)
      else ctx.moveTo(item.screen.x, item.screen.y)
    })
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.setLineDash([8, 5])
    ctx.stroke()
    ctx.setLineDash([])
    ctx.font = "600 10px 'Microsoft YaHei', sans-serif"
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    let totalKm = 0
    for (let index = 1; index < projected.length; index += 1) {
      const previous = projected[index - 1]
      const current = projected[index]
      const segmentKm = greatCircleDistanceKm(
        previous.point.lon, previous.point.lat,
        current.point.lon, current.point.lat,
      )
      totalKm += segmentKm
      const x = (previous.screen.x + current.screen.x) / 2
      const y = (previous.screen.y + current.screen.y) / 2
      const text = formatDistance(segmentKm * 1000)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(2,10,20,0.85)'
      ctx.strokeText(text, x, y - 6)
      ctx.fillStyle = '#ffe9b0'
      ctx.fillText(text, x, y - 6)
    }
    const last = projected[projected.length - 1].screen
    const total = `总长 ${formatDistance(totalKm * 1000)}`
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(2,10,20,0.85)'
    ctx.strokeText(total, last.x, last.y - 18)
    ctx.fillStyle = accent
    ctx.fillText(total, last.x, last.y - 18)
  }
  projected.forEach((item, index) => {
    ctx.beginPath()
    ctx.arc(item.screen.x, item.screen.y, 3.6, 0, Math.PI * 2)
    ctx.fillStyle = '#0c1c2e'
    ctx.fill()
    ctx.lineWidth = 1.7
    ctx.strokeStyle = accent
    ctx.stroke()
    if (isRoute) {
      ctx.font = "600 9px 'Microsoft YaHei', sans-serif"
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillStyle = accent
      ctx.fillText(String(index + 1), item.screen.x, item.screen.y - 6)
    }
  })
  ctx.restore()
}

function measureExportFeatures() {
  return measureObjects.value.map((object) => {
    const outline = measureOutlineNodes(object.tool, object.nodes)
    const coords = outline.map(node => [Number(Number(node.lon).toFixed(6)), Number(Number(node.lat).toFixed(6))])
    let geometry
    if (['point', 'coord', 'depth'].includes(object.tool)) {
      geometry = { type: 'Point', coordinates: coords[0] }
    } else if (['polygon', 'area', 'rect', 'circle'].includes(object.tool)) {
      geometry = { type: 'Polygon', coordinates: [[...coords, coords[0]]] }
    } else {
      geometry = { type: 'LineString', coordinates: coords }
    }
    return {
      type: 'Feature',
      properties: { tool: object.tool, mode: object.mode, result: object.result },
      geometry,
    }
  })
}

function downloadMeasureFile(filename, text) {
  try {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
  } catch (err) {
    console.warn('[量测导出]', err)
  }
}

function exportMeasureJson() {
  const payload = {
    objects: measureObjects.value.map(object => ({
      tool: object.tool,
      mode: object.mode,
      result: object.result,
      nodes: object.nodes.map(node => ({ lon: node.lon, lat: node.lat, elev: node.elev })),
    })),
  }
  downloadMeasureFile('terrain-measure.json', JSON.stringify(payload, null, 2))
}

function exportMeasureGeoJson() {
  const payload = { type: 'FeatureCollection', features: measureExportFeatures() }
  downloadMeasureFile('terrain-measure.geojson', JSON.stringify(payload, null, 2))
}

function onPointerDown(event) {
  if (!grid.value || (event.button !== 0 && event.button !== 2)) return
  // 环境查询拾取：左键落点，不触发平移/取点等既有交互。
  if (environmentPickState.active && event.button === 0) {
    event.preventDefault()
    canvasEl.value?.setPointerCapture?.(event.pointerId)
    dragState = {
      pointerId: event.pointerId,
      mode: 'envpick',
      x: event.clientX,
      y: event.clientY,
      startedAt: performance.now(),
      moved: false,
    }
    if (canvasEl.value) canvasEl.value.style.cursor = 'crosshair'
    return
  }
  // 量测工具激活时：左键落点，不触发平移/取点等既有交互。
  if (measureTool.value && event.button === 0) {
    event.preventDefault()
    canvasEl.value?.setPointerCapture?.(event.pointerId)
    dragState = {
      pointerId: event.pointerId,
      mode: 'measure',
      x: event.clientX,
      y: event.clientY,
      startedAt: performance.now(),
      moved: false,
    }
    return
  }
  const aisVessel = event.button === 0 ? pickAisMarker(event) : null
  if (aisVessel) {
    event.preventDefault()
    // 布设航迹点时，船舶图标不应截获点击，也不能结束当前航迹点选取。
    if (trackPointDrawing.value) return
    canvasEl.value?.setPointerCapture?.(event.pointerId)
    dragState = { pointerId: event.pointerId, mode: 'ais', vessel: aisVessel, x: event.clientX, y: event.clientY, moved: false }
    return
  }
  // 命中方向方位线箭头时优先进入旋转，而不是平移/旋转相机。
  const arrowHit = event.button === 0 ? isNearArrow(event) : null
  if (arrowHit) {
    event.preventDefault()
    canvasEl.value?.setPointerCapture?.(event.pointerId)
    arrowDrag = { pointerId: event.pointerId, layerId: arrowHit.layerId }
    // 拖动方位线时降低网格 / 体渲染采样，松手后再恢复全分辨率。
    beginInteraction()
    if (canvasEl.value) canvasEl.value.style.cursor = 'grabbing'
    return
  }
  // 点击测量点：打开参数卡；测量编辑打开时同时进入拖动。录入/发射加点时不拦截。
  if (event.button === 0
    && !signalTransmissionControls.showReceiver
    && !trackPointDrawing.value
    && (props.receiverRoutes?.length || props.receivers?.length || props.receiver)) {
    const hit = pickReceiverMarker(event)
    if (hit) {
      event.preventDefault()
      receiverSelectedRouteId.value = hit.routeId || ''
      receiverSelectedIndex.value = Number.isInteger(hit.index) ? hit.index : -1
      if (hit.id) emit('receiver-select', hit.id)
      receiverEditing.value = true
      receiverAnchor.value = { x: hit.x, y: hit.y - 12 }
      station.value = null
      if (signalTransmissionControls.receiverEditMode) {
        canvasEl.value?.setPointerCapture?.(event.pointerId)
        beginInteraction()
        dragState = {
          pointerId: event.pointerId,
          mode: 'receiver',
          id: hit.id,
          routeId: hit.routeId,
          index: hit.index,
          x: event.clientX,
          y: event.clientY,
          startedAt: performance.now(),
          moved: false,
        }
        if (canvasEl.value) canvasEl.value.style.cursor = 'grabbing'
      }
      return
    }
  }
  // 打开“航线编辑”时，点击已有航迹点始终优先进入选择/拖动，即使旧状态里还残留加点模式。
  if (event.button === 0 && signalTransmissionControls.routeEditMode) {
    const hit = pickTrackPointMarker(event)
    if (hit) {
      event.preventDefault()
      canvasEl.value?.setPointerCapture?.(event.pointerId)
      selectTrackRoute(hit.routeId)
      trackPointState.selectedIndex = hit.index
      trackPointAnchor.value = { x: hit.x, y: hit.y }
      station.value = null
      beginInteraction()
      dragState = {
        pointerId: event.pointerId,
        mode: 'trackPoint',
        routeId: hit.routeId,
        index: hit.index,
        x: event.clientX,
        y: event.clientY,
        startedAt: performance.now(),
        moved: false,
      }
      if (canvasEl.value) canvasEl.value.style.cursor = 'grabbing'
      return
    }
  }
  const mode = event.button === 2 ? 'rotate' : 'pan'
  beginInteraction()
  canvasEl.value?.setPointerCapture?.(event.pointerId)
  dragState = {
    pointerId: event.pointerId,
    mode,
    x: event.clientX,
    y: event.clientY,
    yaw: camera.value.yaw,
    pitch: camera.value.pitch,
    panX: camera.value.panX,
    panY: camera.value.panY,
    startedAt: performance.now(),
    moved: false,
  }
}

function pickHover(event) {
  if (!lastScene?.points?.length || !canvasEl.value) { hover.value = null; return }
  const rect = canvasEl.value.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const nearest = pickTerrainPoint(lastScene, x, y)
  hover.value = nearest
    ? { lon: nearest.lon, lat: nearest.lat, elevation: nearest.elevation,
        x: Math.min(x, rect.width - 190), y }
    : null
}

function onPointerMove(event) {
  if (arrowDrag?.pointerId === event.pointerId) {
    event.preventDefault()
    updateArrowFromPointer(event, arrowDrag.layerId)
    return
  }
  if (dragState?.pointerId === event.pointerId) {
    const dx = event.clientX - dragState.x
    const dy = event.clientY - dragState.y
    if (Math.abs(dx) + Math.abs(dy) > 2) dragState.moved = true
    if (dragState.mode === 'ais') {
      hover.value = null
      return
    } else if (dragState.mode === 'rotate') {
      camera.value = {
        ...camera.value,
        yaw: dragState.yaw + dx * 0.009,
        pitch: clamp(dragState.pitch + dy * 0.006, MIN_CAMERA_PITCH, MAX_CAMERA_PITCH),
      }
    } else if (dragState.mode === 'trackPoint') {
      // 把指针位置重新投影到地形，实时移动选中的航迹点。
      const rect = canvasEl.value.getBoundingClientRect()
      const picked = pickTerrainPoint(lastScene, event.clientX - rect.left, event.clientY - rect.top)
      if (picked && picked.elevation < 0) {
        updateTrackPointPosition(dragState.routeId, dragState.index, picked)
        trackPointAnchor.value = { x: picked.x, y: picked.y }
      }
    } else if (dragState.mode === 'receiver') {
      // 拖动测量点：保持测量深度不变，只更新经纬度。
      const rect = canvasEl.value.getBoundingClientRect()
      const picked = pickTerrainPoint(lastScene, event.clientX - rect.left, event.clientY - rect.top)
      if (picked && picked.elevation < 0) {
        emit('receiver-move', {
          lon: picked.lon,
          lat: picked.lat,
          routeId: dragState.routeId,
          index: dragState.index,
        })
        const depth = Math.max(0, Number(props.receiver?.depthM) || 0)
        const projected = lastScene?.project?.(picked.lon, picked.lat, -depth)
        if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
          receiverAnchor.value = { x: projected.x, y: projected.y - 12 }
        }
      }
    } else if (dragState.mode === 'measure') {
      // 落点工具：按住拖动不做平移，仅记录是否发生过拖动。
      hover.value = null
      scheduleDraw()
      return
    } else {
      camera.value = {
        ...camera.value,
        panX: dragState.panX + dx,
        panY: dragState.panY + dy,
      }
    }
    hover.value = null
    scheduleDraw()
    return
  }
  if (hoverRaf) return
  hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; pickHover(event) })
}

function onPointerUp(event) {
  if (arrowDrag?.pointerId === event.pointerId) {
    arrowDrag = null
    settleInteraction()
    try { canvasEl.value?.releasePointerCapture?.(event.pointerId) } catch {}
    if (canvasEl.value) canvasEl.value.style.cursor = ''
    return
  }
  if (!dragState || dragState.pointerId !== event.pointerId) return
  const moved = dragState.moved
  const mode = dragState.mode
  const aisVessel = dragState.vessel
  const heldMs = performance.now() - (Number(dragState.startedAt) || performance.now())
  dragState = null
  settleInteraction()
  try { canvasEl.value?.releasePointerCapture?.(event.pointerId) } catch {}
  if (mode === 'envpick') {
    if (canvasEl.value) canvasEl.value.style.cursor = environmentPickState.active ? 'crosshair' : ''
    if (!moved && event.type !== 'pointercancel') {
      const now = performance.now()
      if (environmentPickState.mode === 'route' && envPickLastClickAt && now - envPickLastClickAt <= 400) {
        // 双击完成：第二次单击不新增点，并丢弃双击手势刚落下的点。
        envPickLastClickAt = 0
        finishEnvironmentPick({ dropDoubleClick: true })
      } else {
        envPickLastClickAt = now
        const rect = canvasEl.value.getBoundingClientRect()
        const picked = pickTerrainPoint(lastScene, event.clientX - rect.left, event.clientY - rect.top)
        if (picked) addEnvironmentPickPoint(picked)
      }
    }
    scheduleDraw()
    return
  }
  if (mode === 'measure') {
    if (canvasEl.value) canvasEl.value.style.cursor = measureTool.value ? 'crosshair' : ''
    if (!moved && event.type !== 'pointercancel') {
      const rect = canvasEl.value.getBoundingClientRect()
      addMeasureNodeAt(event.clientX - rect.left, event.clientY - rect.top)
    }
    return
  }
  if (mode === 'trackPoint') {
    // 单击（未移动）即选中该点并打开“调整参数”；拖动结束保持新位置。
    if (canvasEl.value) canvasEl.value.style.cursor = ''
    scheduleDraw()
    return
  }
  if (mode === 'receiver') {
    // 单击即打开测量点参数卡片；拖动结束保留新位置。
    if (canvasEl.value) canvasEl.value.style.cursor = ''
    receiverEditing.value = true
    scheduleDraw()
    return
  }
  if (!moved && mode === 'ais' && event.type !== 'pointercancel') {
    selectAisVessel(aisVessel, '')
    startSelectedAisTracking(aisVessel)
    syncAisMotionAnimation()
    return
  }
  if (!moved && mode === 'rotate' && event.type !== 'pointercancel' && heldMs <= TRACK_RIGHT_CLICK_MAX_MS) {
    // 环境查询拾取中：右键撤销最后一个落点。
    if (environmentPickState.active) {
      if (undoEnvironmentPickPoint()) scheduleDraw()
      return
    }
    if (trackPointDrawing.value) {
      if (undoLastTrackPoint()) {
        trackPointAnchor.value = null
        station.value = null
        scheduleDraw()
      }
      return
    }
    // 测量航线录入中：右键撤销最后一个测量航迹点。
    if (signalTransmissionControls.showReceiver) {
      if (undoLastMeasurementPoint()) {
        receiverEditing.value = false
        receiverAnchor.value = null
        scheduleDraw()
      }
      return
    }
    // “测量编辑”打开时，右键单击（无论是否点在标记上）删除当前测量航线的最后一个点。
    if (signalTransmissionControls.receiverEditMode) {
      const activeRouteId = props.activeReceiverId
        || (Array.isArray(props.receiverRoutes) && props.receiverRoutes.at(-1)?.id)
        || (props.receivers.at(-1)?.id)
        || ''
      if (activeRouteId) {
        emit('receiver-delete', activeRouteId)
        receiverEditing.value = false
        receiverAnchor.value = null
        scheduleDraw()
      }
      return
    }
    // 仅在“航线编辑”打开时，右键删除航迹点：命中则删该点，否则删除当前航线最后一个点。
    if (signalTransmissionControls.routeEditMode) {
      const hit = pickTrackPointMarker(event)
      if (hit) {
        removeTrackPointAt(hit.routeId, hit.index)
        trackPointAnchor.value = null
        station.value = null
        scheduleDraw()
      } else {
        const route = activeTrackRoute()
        if (route?.points?.length) {
          removeTrackPointAt(route.id, route.points.length - 1)
          trackPointAnchor.value = null
          station.value = null
          scheduleDraw()
        }
      }
    }
    return
  }
  if (!moved && mode === 'pan' && event.type !== 'pointercancel') {
    const rect = canvasEl.value.getBoundingClientRect()
    const picked = pickTerrainPoint(lastScene, event.clientX - rect.left, event.clientY - rect.top)
    if (trackPointDrawing.value) {
      if (picked && picked.elevation < 0 && addTrackPoint(picked, Date.now(), {
        sourceDepthM: Number(simulationControls.srcDepth) || 0,
        frequencyHz: Number(simulationControls.frequency) || 100,
        rangeNm: Number(simulationControls.range) || 10,
        grazingAngleMin: Number(simulationControls.grazingAngleMin),
        grazingAngleMax: Number(simulationControls.grazingAngleMax),
        lineCount: Number(simulationControls.lineCount),
        sector: Number(simulationControls.sector),
        model: simulationControls.model === 'ram' ? 'ram' : 'bellhop',
      })) {
        trackPointState.selectedIndex = trackPointState.points.length - 1
        trackPointAnchor.value = { x: picked.x, y: picked.y }
        station.value = null
        scheduleDraw()
      }
      hover.value = null
      return
    }
    if (signalTransmissionControls.showReceiver) {
      if (picked && picked.elevation < 0) emit('receiver-pick', picked)
      hover.value = null
      return
    }
    if (noiseProbeState.picking) {
      if (picked) {
        setWeatherNoisePoint(picked)
        setNoiseProbePicking(false)
      }
      hover.value = null
      return
    }
    // 「点选位置采样」关闭时，普通点击不弹出站点信息窗，也不会触发天气/噪声请求。
    if (!weatherNoiseState.hoverSampling) {
      hover.value = null
      return
    }
    station.value = picked
    if (picked) emit('station-pick', picked)
    hover.value = null
  }
}

function onPointerLeave() { if (!dragState) hover.value = null }

function onTrackDoubleClick(event) {
  event.preventDefault?.()
  // 环境查询航线：双击完成，并丢弃双击手势本身落下的点。
  if (environmentPickState.active && environmentPickState.mode === 'route') {
    envPickLastClickAt = 0
    finishEnvironmentPick({ dropDoubleClick: true })
    scheduleDraw()
    return
  }
  if (trackPointDrawing.value) {
    if (finishTrackPointsFromDoubleClick()) {
      signalTransmissionControls.selectTrackPoints = false
    }
    scheduleDraw()
    return
  }
  // 测量航线与发射航线一致：双击结束当前接收航迹的落点。
  if (signalTransmissionControls.showReceiver) {
    if (finishMeasurementRouteFromDoubleClick()) {
      signalTransmissionControls.showReceiver = false
    }
    scheduleDraw()
  }
}

function startGlobeTransition() {
  if (leavingForGlobe.value || disposed) return
  leavingForGlobe.value = true
  // 缩出动画期间改用较低网格精度，避免与全球视图初始化同时占用 CPU。
  if (interactionTimer) {
    clearTimeout(interactionTimer)
    interactionTimer = 0
  }
  interactionActive = true
  // 记住缩回前的视角，点击红框返回时恢复到“刚才的地形视图”。
  savedTerrainCamera = { ...camera.value }
  const target = normalizeTerrainBounds(loadedBounds.value || bounds.value)
  emit('request-globe', {
    bounds: { ...target },
    yaw: camera.value.yaw,
    pitch: camera.value.pitch,
  })

  const startZoom = camera.value.zoom
  const startedAt = performance.now()
  const duration = 320
  const tick = (now) => {
    const t = Math.min(1, (now - startedAt) / duration)
    const eased = 1 - Math.pow(1 - t, 3)
    camera.value = { ...camera.value, zoom: startZoom + (0.3 - startZoom) * eased }
    scheduleDraw()
    if (t < 1 && !disposed) {
      globeTransitionRaf = requestAnimationFrame(tick)
    } else {
      globeTransitionRaf = 0
    }
  }
  globeTransitionRaf = requestAnimationFrame(tick)
}

function onWheel(event) {
  if (leavingForGlobe.value) return
  const deltaY = Number(event.deltaY) || 0
  const currentZoom = Math.max(MIN_CAMERA_ZOOM, Number(camera.value.zoom) || 1)
  const rawZoom = currentZoom * Math.exp(-deltaY * 0.0012)
  // 缩放到最小时继续向外滚：进入“区域地形 → 全球视图”的连续缩放过渡。
  if (deltaY > 0 && rawZoom < MIN_CAMERA_ZOOM) {
    startGlobeTransition()
    return
  }
  const nextZoom = clamp(rawZoom, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM)
  beginInteraction()
  // 以鼠标位置为缩放锚点：放大后光标下的地形仍在原处，不会因为
  // 只在画面中心缩放而“轻轻一拖就找不到刚才的位置”。
  const rect = canvasEl.value?.getBoundingClientRect()
  const ratio = nextZoom / currentZoom
  const anchorX = rect
    ? (Number(event.clientX) || 0) - rect.left - rect.width / 2
    : 0
  const anchorY = rect
    ? (Number(event.clientY) || 0) - rect.top - rect.height * 0.40
    : 0
  camera.value = {
    ...camera.value,
    zoom: nextZoom,
    panX: anchorX - (anchorX - (Number(camera.value.panX) || 0)) * ratio,
    panY: anchorY - (anchorY - (Number(camera.value.panY) || 0)) * ratio,
  }
  scheduleDraw()
  settleInteraction()
}

onMounted(() => {
  if (terrainGlCanvasEl.value) {
    terrainGl = createTerrainWebGLRenderer(terrainGlCanvasEl.value)
  }
  const updateCanvasSize = () => {
    const rect = canvasEl.value?.getBoundingClientRect()
    if (rect) canvasSize.value = { width: rect.width, height: rect.height }
  }
  resizeObserver = new ResizeObserver(() => { updateCanvasSize(); scheduleDraw() })
  if (canvasEl.value) { updateCanvasSize(); resizeObserver.observe(canvasEl.value) }
  setAisTrackRequestsEnabled(props.active)
  if (props.active && !applyInitialBounds()) locateSource()
  if (props.active) {
    nextTick(() => {
      syncSelectedAisTracking()
      syncAisMotionAnimation()
    })
  }
  document.addEventListener('visibilitychange', syncRayAnimation)
  document.addEventListener('visibilitychange', syncAisMotionAnimation)
  window.addEventListener('keydown', onKeyDown)
  rebuildRayFlow()
})

watch(() => props.active, (active) => {
  if (!active) {
    hover.value = null
    if (globeTransitionRaf) cancelAnimationFrame(globeTransitionRaf)
    globeTransitionRaf = 0
    if (interactionTimer) {
      clearTimeout(interactionTimer)
      interactionTimer = 0
    }
    interactionActive = false
    if (leavingForGlobe.value) {
      leavingForGlobe.value = false
      camera.value = savedTerrainCamera ? { ...savedTerrainCamera } : { ...camera.value, zoom: 1 }
    }
    stopRayAnimation()
    stopAisMotionAnimation()
    setAisTrackRequestsEnabled(false)
    stopSelectedAisTracking()
    return
  }
  savedTerrainCamera = null
  setAisTrackRequestsEnabled(true)
  nextTick(() => {
    if (aisMonitorState.focusRequest?.viewMode === 'terrain') {
      focusAisRequest()
      syncRayAnimation()
      return
    }
    if (applyInitialBounds()) return
    if (status.value === 'idle') locateSource()
    else scheduleDraw()
    const selected = aisMonitorState.vessels.find(item => item.mmsi === aisMonitorState.selectedMmsi)
      || aisMonitorState.selectedVesselSnapshot
    if (selected) startSelectedAisTracking(selected)
    syncAisMotionAnimation()
    syncRayAnimation()
  })
})
watch(() => aisMonitorState.focusToken, focusAisRequest)
watch(() => aisMonitorState.vessels, () => scheduleDraw())
watch(() => aisMonitorState.selectedMmsi, () => {
  syncSelectedAisTracking()
  scheduleDraw()
})
watch(() => selectedAisTrackState.points, () => drawAisVessels())
watch(() => aisMonitorState.displayEnabled, (enabled) => {
  aisStaticCache = null
  if (!enabled) {
    for (const canvas of [aisCanvasEl.value, aisDynamicCanvasEl.value]) {
      if (!canvas) continue
      const ctx = canvas.getContext('2d')
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
  }
  scheduleDraw()
})
watch(() => trackPointState.revision, () => {
  scheduleDraw()
  watchFinishedRoutes()
})
watch(() => trackPointState.selectedIndex, (index) => {
  if (index >= 0) station.value = null
  scheduleDraw()
})
// 环境查询拾取开关/落点变化：刷新光标与落点反馈。
watch(() => [environmentPickState.active, environmentPickState.revision], () => {
  if (canvasEl.value) {
    canvasEl.value.style.cursor = environmentPickState.active
      ? 'crosshair'
      : (measureTool.value ? 'crosshair' : '')
  }
  scheduleDraw()
})
// 每次重新进入取点状态时清空上次双击计时，避免刚结束又立刻点击被误判成双击。
watch(() => environmentPickState.active, (active) => {
  if (active) envPickLastClickAt = 0
})
// 关闭“航线编辑”时，收起已完成航线上的参数卡片，避免继续修改。
watch(() => signalTransmissionControls.routeEditMode, (enabled) => {
  if (enabled) return
  if (activeTrackRoute()?.finished) {
    trackPointState.selectedIndex = -1
    trackPointAnchor.value = null
  }
})
// 关闭“测量编辑”或测量点被移除时，收起测量点参数卡片。
watch(() => signalTransmissionControls.receiverEditMode, (enabled) => {
  if (!enabled) {
    receiverEditing.value = false
    receiverAnchor.value = null
  }
})
watch(() => props.receiver, (value) => {
  if (!value) {
    receiverEditing.value = false
    receiverAnchor.value = null
  }
})
watch(() => signalTransmissionControls.showReceiver, () => scheduleDraw())
watch(() => props.initialBoundsToken, () => {
  if (!props.active) return
  applyInitialBounds()
})
// token 之外再监听选区值：任何入口（包括工作区定位）只要写入新的 initialBounds
// 都会立即加载，避免视图切换时 token 监听被跳过。
watch(() => props.initialBounds, (next) => {
  if (!next) return
  const target = normalizeTerrainBounds(next)
  if (sameTerrainBounds(target, bounds.value) && status.value !== 'idle') return
  focusBounds(target)
})
watch(bounds, (value) => {
  const next = { ...value }
  setTerrainCenter({ lon: (next.west + next.east) / 2, lat: (next.south + next.north) / 2 })
  setTerrainBounds(next)
  queueRegionalWeatherLoad()
  queueRegionalNoiseLoad()
  queueOceanCurrentLoad()
  emit('bounds-change', next)
}, { immediate: true })
watch(() => props.field, () => scheduleDraw())
watch(() => props.rangeRingPdParams, () => scheduleDraw(), { deep: true })
watch(terrainReceiver, () => {
  scheduleDraw()
  syncRayAnimation()
}, { deep: true })
watch(() => props.receivers, () => scheduleDraw(), { deep: true })
// 测量航线几何/深度变化（包括非首个航迹点）也需要重绘到实际深度。
watch(() => props.receiverRoutes, () => scheduleDraw(), { deep: true })
watch(() => props.activeReceiverId, () => scheduleDraw())
// 只需要响应图层数组的变化；完整链路每 0.1 s 会生成新的活动声场数组。
// 不能用 deep，否则会递归遍历每个声场的 TL 体数据，播放时反而造成卡顿。
watch(() => props.fields, () => scheduleDraw())
// 只有信号传输出现模型标记时才加载 GLB，避免普通声场页面承担解析开销。
watch(() => props.auvMarkers?.length || 0, (count) => {
  if (count) loadAuvModelSprite()
  scheduleDraw()
})
// 当前声场在航段之间平移时不重新加载地形/纹理，只重绘一帧。
watch(() => [props.textureSource?.lon, props.textureSource?.lat], () => scheduleDraw())
watch(() => props.rayData, rebuildRayFlow)
watch(() => props.rayLayers, rebuildRayFlow)
watch(
  () => [props.time, props.initialCenter?.lon, props.initialCenter?.lat, props.source?.lon, props.source?.lat],
  () => scheduleDraw()
)
watch(() => [props.raysVisible, props.raysStatic, props.raysAnimated], () => {
  scheduleDraw()
  syncRayAnimation()
})
// 拖动方向方位线 / 垂直切面方位时，只有裁剪体需要重新做 GPU 光线步进；
// 未裁剪时整幅场景（以及每个声场体的体渲染）都不变，只需重绘方向线叠加层。
watch(() => [props.rayAzimuthDeg, props.directionLineVisible, props.directionLineLayerId, props.directionLines, props.clipBody], () => {
  if (!props.clipBody && lastScene?.project) {
    drawAuvMarkers()
    return
  }
  scheduleDraw()
  syncRayAnimation()
})
watch(() => [props.source?.lon, props.source?.lat, props.source?.depth, props.radiusKm], (next, previous) => {
  if (!props.active) return
  const locationChanged = !previous || next[0] !== previous[0] || next[1] !== previous[1] || next[3] !== previous[3]
  if (!locationChanged || !props.source) { scheduleDraw(); return }
  // 地形一旦加载即锁定范围。后续绘制多个声场时只重绘图层，不因声源位置或传播半径
  // 主动扩大、平移或重新加载地形；范围只由用户重新框选/定位等明确操作改变。
  const viewBounds = normalizeTerrainBounds(loadedBounds.value || bounds.value)
  const lon = Number(props.source.lon)
  const lat = Number(props.source.lat)
  const inside = Number.isFinite(lon) && Number.isFinite(lat) &&
    lon >= Number(viewBounds.west) && lon <= Number(viewBounds.east) &&
    lat >= Number(viewBounds.south) && lat <= Number(viewBounds.north)
  if (inside || grid.value) scheduleDraw()
  else locateSource()
})
watch(visualControls, () => scheduleDraw(), { deep: true })
watch(() => [
  weatherNoiseState.terrainOverlay,
  weatherNoiseState.frameIndex,
], () => {
  queueRegionalWeatherLoad()
  scheduleDraw()
  syncRayAnimation()
})
watch(() => [weatherNoiseState.overlayField, weatherNoiseState.overlayDynamic], () => {
  scheduleDraw()
  syncRayAnimation()
})
watch(() => [
  weatherNoiseState.regionalNoiseOverlay,
  weatherNoiseState.frameIndex,
  weatherNoiseState.selectedBandId,
], () => {
  queueRegionalNoiseLoad()
  scheduleDraw()
})
watch(() => [
  weatherNoiseState.oceanCurrentOverlay,
  weatherNoiseState.frameIndex,
], () => {
  queueOceanCurrentLoad()
  scheduleDraw()
  syncRayAnimation()
})
watch(() => [weatherNoiseState.oceanCurrentDepth, weatherNoiseState.oceanCurrentDynamic], () => {
  scheduleDraw()
  syncRayAnimation()
})
watch(() => [
  environmentFeatureOverlayState.oceanFront,
  environmentFeatureOverlayState.mesoscaleEddy,
  environmentFeatureOverlayState.layers.oceanFront,
  environmentFeatureOverlayState.layers.mesoscaleEddy,
], () => {
  scheduleDraw()
})

onBeforeUnmount(() => {
  disposed = true
  token += 1
  if (drawRaf) cancelAnimationFrame(drawRaf)
  stopRayAnimation()
  stopAisMotionAnimation()
  setAisTrackRequestsEnabled(false)
  stopSelectedAisTracking()
  if (hoverRaf) cancelAnimationFrame(hoverRaf)
  if (globeTransitionRaf) cancelAnimationFrame(globeTransitionRaf)
  if (regionalWeatherLoadTimer) clearTimeout(regionalWeatherLoadTimer)
  if (regionalNoiseLoadTimer) clearTimeout(regionalNoiseLoadTimer)
  if (oceanCurrentLoadTimer) clearTimeout(oceanCurrentLoadTimer)
  globeTransitionRaf = 0
  terrainGl?.dispose()
  terrainGl = null
  auvModel3D.value?.dispose?.()
  auvModel3D.value = null
  resizeObserver?.disconnect()
  document.removeEventListener('visibilitychange', syncRayAnimation)
  document.removeEventListener('visibilitychange', syncAisMotionAnimation)
  window.removeEventListener('keydown', onKeyDown)
  emit('anchor', null)
  emit('layer-anchors', {})
})
</script>

<style scoped>
.terrain-preview-mode { position: absolute; inset: 0; z-index: 8; overflow: hidden; color: #b8d6ec; background: radial-gradient(ellipse at 50% -8%, #123553 0%, #081a2b 46%, #03080f 100%); font: 12px 'Microsoft YaHei', sans-serif; }
.terrain-gl-canvas { position: absolute; inset: 0 0 25px; z-index: 0; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.terrain-canvas { position: absolute; inset: 0 0 25px; z-index: 1; width: 100%; height: calc(100% - 25px); display: block; cursor: grab; touch-action: none; }
.terrain-canvas:active { cursor: grabbing; }
.ray-canvas { position: absolute; inset: 0 0 25px; z-index: 2; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.ais-canvas { position: absolute; inset: 0 0 25px; z-index: 3; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.ais-dynamic-canvas { position: absolute; inset: 0 0 25px; z-index: 3; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.track-canvas { position: absolute; inset: 0 0 25px; z-index: 4; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.measure-canvas { position: absolute; inset: 0 0 25px; z-index: 5; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.auv-canvas { position: absolute; inset: 0 0 25px; z-index: 5; width: 100%; height: calc(100% - 25px); display: block; pointer-events: none; }
.exaggeration-handle { position: absolute; z-index: 5; width: 18px; height: 96px; display: grid; place-items: center; padding: 0; color: #8fb8cc; border: 1px solid #345b72; border-radius: 9px; background: linear-gradient(#17364a, #0d2434); box-shadow: 0 2px 8px #00101d88; transform: translate(-50%, -50%); cursor: ns-resize; touch-action: none; }
.exaggeration-handle span { font-size: 15px; line-height: 1; text-shadow: 0 1px 2px #00101d; }
.exaggeration-handle:hover, .exaggeration-handle.active { color: #eaffff; border-color: #38c8f0; background: linear-gradient(#1d4c63, #123244); box-shadow: 0 0 10px #38c8f088, 0 2px 8px #00101d88; }
.compass-stack { position: absolute; right: 22px; top: 14px; z-index: 6; display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.compass { width: 84px; height: 84px; padding: 0; border: 0; background: none; cursor: pointer; pointer-events: auto; }
.compass-dial { display: block; width: 100%; height: 100%; filter: drop-shadow(0 3px 7px #00101d99); }
.compass-heading { margin-top: -3px; padding: 2px 9px; border-radius: 5px; background: #102435dd; color: #d6ecf8; font: 600 11px ui-monospace, monospace; letter-spacing: .5px; }
.scale-bar { margin-top: 12px; height: 7px; border-left: 1px solid #4f95d6; border-right: 1px solid #4f95d6; border-bottom: 1px solid #4f95d6; position: relative; pointer-events: none; }
.scale-bar span { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); color: #8fbfe0; font: 9px ui-monospace, monospace; text-shadow: 0 1px 3px #00101d; white-space: nowrap; }
.terrain-loading,.terrain-error { position: absolute; top: 40%; left: 50%; z-index: 7; transform: translate(-50%,-50%); padding: 18px; background: #0c1b2ceb; border: 1px solid #42627e; border-radius: 8px; }
.terrain-loading i { display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; background: #00d5bd; animation: pulse .8s infinite alternate; }
.terrain-error { color: #f1c38c; max-width: 400px; line-height: 1.8; }.terrain-error button { margin-left: 10px; background: #22435b; border: 1px solid #5c90b3; color: #dff6ff; cursor: pointer; }
.depth-tooltip { position: absolute; z-index: 7; pointer-events: none; background: #071b2ee8; border: 1px solid #42748e; border-radius: 4px; padding: 7px 10px; font: 11px/1.7 monospace; }.depth-tooltip b { color: #66ebda; }
.terrain-status { position: absolute; bottom: 0; left: 0; right: 0; z-index: 6; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 12px 0 14px; box-sizing: border-box; background: #101e30; border-top: 1px solid #304256; font-size: 10px; }
.terrain-status i { width: 6px; height: 6px; border-radius: 50%; background: #00c8b0; }.terrain-status a { margin-left: 8px; color: #83a9c0; text-decoration: none; }.terrain-warn { color: #f1c38c; }
.terrain-fps { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: inline-flex; align-items: center; gap: 4px; color: #8fb3c6; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none; }
.terrain-fps b { color: #65f0d2; font-weight: 600; }
.terrain-source { display: flex; gap: 2px; margin-left: auto; }
.terrain-source button { padding: 1px 7px; border: 1px solid #35516a; border-radius: 3px; background: #14283c; color: #9bbdd3; font: inherit; font-size: 10px; line-height: 16px; cursor: pointer; }
.terrain-source button:hover { border-color: #5c90b3; color: #dff6ff; }
.terrain-source button.active { border-color: #00b7a4; background: #0d3a3c; color: #66ebda; }
@keyframes pulse { to { opacity: .3; } }
.measure-launch { position: absolute; right: 16px; top: 150px; z-index: 11; width: 52px; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 0; color: #65f0d2; border: 1px solid #218b84; border-radius: 8px; background: #0b1d2ef2; cursor: pointer; box-shadow: 0 8px 22px #00101d88; font-size: 9px; }
.measure-launch:hover { background: #153b40; }
.measure-panel { position: absolute; right: 16px; top: 150px; z-index: 11; width: 286px; max-width: calc(100% - 80px); height: 60%; min-height: 220px; max-height: calc(100% - 170px); display: flex; flex-direction: column; background: #0b1d2ef5; border: 1px solid #2b5570; border-radius: 8px; color: #b9d0e4; font: 11px/1.5 'Microsoft YaHei', sans-serif; box-shadow: 0 8px 22px #00101d88; overflow: hidden; }
.measure-head { flex: none; height: 36px; display: flex; align-items: center; padding: 0 8px 0 12px; border-bottom: 1px solid #244052; }
.measure-head h3 { margin: 0; flex: 1; font-size: 12px; font-weight: 600; color: #7bd9f3; }
.measure-close { width: 26px; height: 26px; display: grid; place-items: center; padding: 0; color: #dc7181; border: 1px solid transparent; border-radius: 4px; background: transparent; cursor: pointer; font-size: 16px; line-height: 1; }
.measure-close:hover { background: #2a1a23; }
.measure-tabs { flex: none; display: flex; align-items: center; gap: 3px; padding: 4px 8px; border-bottom: 1px solid #244052; overflow-x: auto; }
.measure-tabs button { width: 30px; height: 30px; flex: none; display: grid; place-items: center; padding: 0; color: #9bbdd3; border: 1px solid transparent; border-radius: 5px; background: transparent; cursor: pointer; }
.measure-tabs button:hover { background: #173247; }
.measure-tabs button[aria-pressed="true"] { background: #153b40; border-color: #218b84; color: #65f0d2; }
.measure-ico { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.measure-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 10px 10px; }
.measure-body details { padding: 0 0 8px; border-bottom: 1px solid #1d3446; }
.measure-body details:last-of-type { border-bottom: 0; }
.measure-body summary { display: flex; align-items: center; gap: 6px; padding: 9px 0 6px; color: #a9c6d2; font-size: 10px; font-weight: 600; cursor: pointer; list-style: none; }
.measure-body summary::-webkit-details-marker { display: none; }
.measure-body summary::before { content: ''; width: 5px; height: 5px; border-right: 1.5px solid #8fb3c6; border-bottom: 1.5px solid #8fb3c6; transform: rotate(-45deg); }
.measure-body details[open] > summary::before { transform: rotate(45deg); }
.measure-tool-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
.measure-tool-grid button { min-height: 54px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 4px 2px; color: #a9c6d2; border: 1px solid #26465c; border-radius: 5px; background: #12293a; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.measure-tool-grid button:hover { border-color: #3b7289; background: #173247; }
.measure-tool-grid button.active { color: #65f0d2; border-color: #218b84; background: #153b40; }
.measure-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
.measure-grid3 button, .measure-wide { min-height: 28px; padding: 4px 3px; color: #a9c6d2; border: 1px solid #315267; border-radius: 4px; background: #12293a; font: 9px 'Microsoft YaHei', sans-serif; cursor: pointer; }
.measure-grid3 button:hover, .measure-wide:hover { border-color: #3b7289; background: #173247; }
.measure-wide { width: 100%; }
.measure-select, .measure-depth-label input { width: 100%; height: 26px; padding: 0 6px; color: #d9edf6; border: 1px solid #2b5570; border-radius: 4px; background: #102b3d; outline: none; font: 9px ui-monospace, monospace; }
.measure-depth-label { display: grid; gap: 4px; margin: 6px 0; color: #8da9bc; font-size: 9px; }
.measure-range { width: 100%; margin: 2px 0; accent-color: #55d6df; }
.measure-switch { display: flex; align-items: center; gap: 6px; margin: 7px 0; color: #9bbdd3; }
.measure-feedback { flex: none; border-top: 1px solid #244052; padding: 0 10px 8px; }
.measure-feedback details { border: 0; padding: 0; }
.measure-feedback summary { padding: 8px 0 5px; }
.measure-readout { padding: 6px 8px; border: 1px solid #294657; border-radius: 5px; background: #081c29; color: #d9edf6; white-space: pre-line; max-height: 120px; overflow: auto; }
.measure-profile { width: 100%; height: 92px; margin: 4px 0; background: #081c29; border: 1px solid #294657; border-radius: 4px; }
.measure-objects { display: grid; gap: 4px; }
.measure-object { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 5px; border: 1px solid #244052; border-radius: 4px; background: #0e2333; }
.measure-object span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.measure-object button { width: 16px; height: 16px; flex: none; padding: 0; color: #dc7181; border: 0; background: none; cursor: pointer; }
.measure-count { color: #65f0d2; }
.measure-hint { margin: 6px 0 0; color: #6f8da0; font-size: 9px; line-height: 1.45; }
</style>
