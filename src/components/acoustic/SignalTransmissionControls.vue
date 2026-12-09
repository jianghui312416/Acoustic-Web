<template>
  <div class="signal-transmission-controls">
    <label class="st-select">
      <span>船舶选择</span>
      <select v-model="aisMonitorState.selectedMmsi" aria-label="船舶选择" @change="applySelectedVessel">
        <option :value="null">不选择AIS</option>
        <option v-for="vessel in vessels" :key="vessel.mmsi" :value="vessel.mmsi">
          {{ vesselLabel(vessel) }}
        </option>
      </select>
    </label>

    <label class="st-select">
      <span>{{ selectedVessel ? 'AIS航速' : '航速' }}</span>
      <span class="st-number">
        <input
          v-if="selectedVessel"
          :value="selectedVesselSpeed"
          type="number"
          aria-label="AIS 船舶航速"
          readonly
          :placeholder="selectedVesselSpeed === '' ? 'AIS 缺失' : ''"
        />
        <input
          v-else
          v-model.number="state.vesselSpeedKn"
          type="number"
          min="0.1"
          max="60"
          step="0.1"
          aria-label="船舶航速"
          @change="normalize"
        />
        <em>{{ selectedVessel ? 'kn · AIS' : 'kn · 可修改' }}</em>
      </span>
    </label>

    <details class="st-advanced st-signal-fold" @toggle="onSignalFoldToggle">
      <summary>目标信号参数</summary>
      <div class="st-advanced-body">
    <label class="st-select">
      <span>发射声源级</span>
      <span class="st-number">
        <input
          v-if="selectedVessel"
          :value="selectedVesselSourceLevel"
          type="number"
          aria-label="AIS 船舶声源级"
          readonly
        />
        <input v-else v-model.number="state.sourceLevelDb" type="number" step="1" aria-label="发射声源级" @change="normalize" />
        <em>{{ selectedVessel ? 'dB · AIS' : 'dB' }}</em>
      </span>
    </label>

    <!-- <label class="st-select">
      <span>中心频率设置</span>
      <span class="st-number">
        <input
          v-model="state.frequencyHzText"
          type="text"
          placeholder="84, 126"
          title="可设置多个频率，用逗号或空格分隔"
          aria-label="频率设置"
          :disabled="Boolean(selectedVessel)"
          @change="normalize"
        />
        <em>Hz</em>
      </span>
    </label> -->

    <div v-if="!selectedVessel" class="st-signal-params" aria-label="发射信号参数">
      <label class="st-select">
        <span>信号类型</span>
        <select v-model="state.signalType" aria-label="信号类型" @change="normalize">
          <option value="cw">CW</option>
          <option value="lfm">LFM</option>
          <!-- <option value="fsk">FSK</option>
          <option value="bpsk">BPSK</option>
          <option value="ofdm">OFDM</option> -->
        </select>
      </label>

      <label v-if="state.signalType === 'lfm'" class="st-select">
        <span>调频方向</span>
        <select v-model="state.chirpDirection" aria-label="调频方向" @change="normalize">
          <option value="up">上扫频</option>
          <option value="down">下扫频</option>
        </select>
      </label>

      <label class="st-select">
        <span>发射方式</span>
        <select v-model="state.transmitMode" aria-label="发射方式" @change="normalize">
          <option value="single">单次脉冲发射</option>
          <option value="periodic">周期性脉冲发射</option>
        </select>
      </label>

      <label class="st-select">
        <span>中心频率</span>
        <span class="st-number">
          <input v-model.number="state.centerFrequencyHz" type="number" min="1" step="1" aria-label="中心频率" @change="normalize" />
          <em>Hz</em>
        </span>
      </label>

      <label v-if="state.signalType === 'lfm'" class="st-select">
        <span>信号带宽</span>
        <span class="st-number">
          <input v-model.number="state.bandwidthHz" type="number" min="0" step="1" aria-label="信号带宽" @change="normalize" />
          <em>Hz</em>
        </span>
      </label>

      <label class="st-select">
        <span>脉宽</span>
        <span class="st-number">
          <input v-model.number="state.pulseWidthMs" type="number" min="0.01" step="1" aria-label="脉宽" @change="normalize" />
          <em>ms</em>
        </span>
      </label>

      <label class="st-select">
        <span>重复周期</span>
        <span class="st-number">
          <input v-model.number="state.pulseRepetitionMs" type="number" min="0.01" step="1" aria-label="重复周期" @change="normalize" />
          <em>ms</em>
        </span>
      </label>

    </div>

    <!-- 手动频率源：时域波形（包络内叠加载波）+ 时频分布。 -->
    <section v-if="!selectedVessel" class="st-signal-preview" aria-label="发射信号预览">
      <div class="st-preview-panel">
        <header class="st-preview-head">
          <span>时域波形</span>
          <label class="st-preview-window">
            <span>窗</span>
            <select v-model="state.pulseEnvelope" aria-label="脉冲包络窗" @change="normalize">
              <option v-for="option in envelopeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
        </header>
        <svg viewBox="0 0 260 92" class="st-waveform-svg" role="img" aria-label="发射信号时域波形">
          <g class="st-preview-grid">
            <line v-for="tick in waveformPreview.yTicks" :key="`wy-${tick.value}`" x1="30" x2="252" :y1="tick.y" :y2="tick.y" />
            <line v-for="tick in waveformPreview.xTicks" :key="`wx-${tick.value}`" :x1="tick.x" :x2="tick.x" y1="8" y2="72" />
          </g>
          <!-- 完整包络填充带 -->
          <path class="st-waveform-band" :d="waveformPreview.bandPath" />
          <line class="st-waveform-center" x1="30" x2="252" :y1="waveformPreview.bandMiddle" :y2="waveformPreview.bandMiddle" />
          <!-- 包络内部的示意载波波形 -->
          <path class="st-carrier-line" :d="waveformPreview.carrierPath" />
          <text v-for="tick in waveformPreview.yTicks" :key="`wyl-${tick.value}`" x="26" :y="tick.y + 3" text-anchor="end">{{ tick.label }}</text>
          <text v-for="tick in waveformPreview.xTicks" :key="`wxl-${tick.value}`" :x="tick.x" y="86" text-anchor="middle">{{ tick.label }}</text>
          <text x="141" y="90" text-anchor="middle">时间 / ms</text>
        </svg>
        <footer class="st-preview-foot">
          <span>{{ envelopePreview.modeLabel }} · {{ envelopePreview.windowLabel }}</span>
          <b>{{ waveformPreview.summary }}</b>
        </footer>
      </div>

      <div class="st-preview-panel">
        <header class="st-preview-head">
          <span>时频分布</span>
          <b>{{ spectrogramPreview.signalLabel }}</b>
        </header>
        <canvas
          ref="spectrogramCanvasEl"
          class="st-spectrogram-canvas"
          width="520"
          height="180"
          aria-label="发射信号时频分布"
        ></canvas>
        <footer class="st-preview-foot">
          <span>频率 / 时间</span>
          <b>{{ spectrogramPreview.axisLabel }}</b>
        </footer>
      </div>
    </section>

    <div v-else class="st-waveform-preview" aria-label="发射信号时域图预览">
      <header>
        <span>发射信号时域预览</span>
        <b>{{ selectedVessel ? 'AIS 船舶谱合成' : '手动频率合成' }}</b>
      </header>
      <svg viewBox="0 0 250 104" role="img" aria-label="时间与归一化声压波形">
        <g class="st-waveform-grid">
          <line v-for="tick in waveformChart.yTicks" :key="`y-${tick.value}`" x1="34" x2="242" :y1="tick.y" :y2="tick.y" />
          <line v-for="tick in waveformChart.xTicks" :key="`x-${tick.value}`" :x1="tick.x" :x2="tick.x" y1="9" y2="80" />
        </g>
        <path v-if="waveformChart.path" class="st-waveform-area" :d="waveformChart.areaPath" />
        <path v-if="waveformChart.path" class="st-waveform-line" :d="waveformChart.path" />
        <text v-for="tick in waveformChart.yTicks" :key="`yl-${tick.value}`" x="30" :y="tick.y + 3" text-anchor="end">{{ tick.label }}</text>
        <text v-for="tick in waveformChart.xTicks" :key="`xl-${tick.value}`" :x="tick.x" y="94" text-anchor="middle">{{ tick.label }}</text>
        <text x="138" y="103" text-anchor="middle">时间 / ms</text>
      </svg>
      <footer><span>归一化声压 −1～+1</span><b>{{ waveformChart.summary }}</b></footer>
    </div>
    <p v-if="selectedVessel" class="st-track-help">
      已使用该船舶的 20 Hz–20 kHz 声源谱；频率设置在选船模式下不起作用。
    </p>
      </div>
    </details>

    <!-- <label class="st-select">
      <span>航行深度</span>
      <span class="st-number">
        <input v-model.number="state.navigationDepthM" type="number" min="0" step="1" aria-label="航行深度" @change="normalize" />
        <em>m</em>
      </span>
    </label> -->

    <!-- <label class="st-select">
      <span>水听器深度</span>
      <span class="st-number">
        <input v-model.number="state.receiverDepthM" type="number" min="0.01" step="1" aria-label="水听器深度" @change="normalize" />
        <em>m</em>
      </span>
    </label> -->

    <details class="st-advanced">
      <summary>传播与多途</summary>
      <div class="st-advanced-body">
        <div class="st-fixed-model">
          <span>到达结构</span>
          <b>Bellhop arrivals</b>
        </div>
        <label class="st-select">
          <span>时变信道模型</span>
          <select v-model="state.timeVaryingChannelModel" aria-label="时变信道模型" @change="normalize">
            <option value="waypoint">Waypoint（当前）</option>
            <option value="grid_waymark">Grid Waymark</option>
          </select>
        </label>
        <label class="st-select">
          <span>计算间隔</span>
          <span class="st-number">
            <input v-model.number="state.arrivalSpacingNm" type="number" min="0.1" max="10" step="0.1" aria-label="到达结构计算间隔" @change="normalize" />
            <em>nmi</em>
          </span>
        </label>
        <p v-if="state.timeVaryingChannelModel === 'grid_waymark'" class="st-track-help">
          每 {{ spacingLabel }} 海里预计算一次距离–深度网格，50 m Waymark 汇集相邻网格到达并按射线角修正时延；三维声场仍使用“仿真配置”选择的模型。
        </p>
        <p v-else class="st-track-help">沿每条航线每 {{ spacingLabel }} 海里重算一次到达结构，相邻站位之间由后端连续插值；三维声场使用“仿真配置”选择的模型。</p>
        <label class="st-select">
          <span>到达波束数</span>
          <span class="st-number">
            <input v-model.number="state.arrivalBeamCount" type="number" min="1" max="100001" step="100" aria-label="Bellhop 到达波束数" @change="normalize" />
          </span>
        </label>
      </div>
    </details>

    <details class="st-advanced">
      <summary>接收机与数字化</summary>
      <div class="st-advanced-body">
        <label class="st-select">
          <span>水听器</span>
          <select v-model="state.hydrophone" aria-label="水听器型号" @change="applyHydrophoneChange">
            <option value="BK-8103">B&amp;K 8103</option>
            <option value="BK-8106">B&amp;K 8106（内置前放）</option>
            <option value="RESON-TC4013">Reson TC4013</option>
          </select>
        </label>
        <label class="st-select">
          <span>采样率</span>
          <select v-model.number="state.sampleRate" aria-label="采样率" @change="normalize">
            <option v-for="rate in [8000, 16000, 24000, 48000, 96000]" :key="rate" :value="rate">{{ rate / 1000 }} kHz</option>
          </select>
        </label>
        <label class="st-select">
          <span>{{ preampGainLabel }}</span>
          <span class="st-number"><input v-model.number="state.preampGainDb" type="number" step="1" :aria-label="preampGainLabel" @change="normalize" /><em>dB</em></span>
        </label>
        <p v-if="state.hydrophone === 'BK-8106'" class="st-track-help">
          8106 灵敏度曲线已包含内置前放；此处仅填写额外外置前放，未连接时保持 0 dB。
        </p>
        <label class="st-select">
          <span>ADC 位数</span>
          <select v-model.number="state.adcBits" aria-label="ADC 位数" @change="normalize">
            <option v-for="bits in [16, 24, 32]" :key="bits" :value="bits">{{ bits }} bit</option>
          </select>
        </label>
        <label class="st-select">
          <span>ADC 满量程</span>
          <span class="st-number"><input v-model.number="state.adcFullScaleV" type="number" min="0.000001" step="0.1" aria-label="ADC 满量程" @change="normalize" /><em>±V</em></span>
        </label>
      </div>
    </details>
  <label class="st-switch">
      <input
        v-model="state.selectTrackPoints"
        type="checkbox"
        :disabled="Boolean(selectedVessel)"
        @change="onTrackSelectionChange"
      />
      <span class="st-track"><i></i></span>
      <span class="st-label">发射航线设置</span>
    </label>
    <p v-if="selectedVessel" class="st-track-help">
      航迹从 AIS 当前位置出发，按原航向和原航速前进，最大航程 1 海里。
    </p>
    <p v-else-if="state.selectTrackPoints" class="st-track-help">
      <!-- 在地形区域单击添加发射航迹点，右键撤销最后一点，双击完成当前航线。完成后可点“添加航线”继续设置下一条；单个点表示固定发射位置。 -->
    </p>
    <!-- <p v-if="!selectedVessel" class="st-track-help">
      打开“航线编辑”后可编辑已完成航线：在地形上拖动航迹点调整位置，单击航迹点打开“调整参数”，右键单击航迹点删除；展开航线可“编辑航线”继续加点。关闭后已完成航线只读。
    </p> -->
    <button v-if="!selectedVessel" type="button" class="st-add-route" @click="addRoute">＋ 添加航线</button>

    <label
      v-if="!selectedVessel"
      class="st-switch"
      :title="state.routeEditMode ? '已打开：可拖动/删除/继续编辑已完成的航线' : '打开后才能编辑已完成的航线'"
    >
      <input v-model="state.routeEditMode" type="checkbox" @change="onRouteEditChange" />
      <span class="st-track"><i></i></span>
      <span class="st-label">航线编辑</span>
    </label>
        <div v-if="!selectedVessel && trackRoutes.length" class="st-track-list" aria-label="发射航线列表">
      <header class="st-track-list-head">
        <span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18 9 8l6 7 4-10M5 18h14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>
          发射航线
        </span>
        <b>{{ trackRoutes.length }} 条</b>
      </header>
      <ul class="st-route-list">
        <li
          v-for="(route, routeIndex) in trackRoutes"
          :key="route.id"
          :class="{ active: route.id === trackPointState.activeRouteId }"
        >
          <button type="button" class="st-route-head" @click="toggleRoute(route.id)">
            <span class="st-route-name">
              <i class="st-route-chevron" :class="{ open: expandedRouteId === route.id }" aria-hidden="true">▸</i>
              航线 {{ routeIndex + 1 }}
            </span>
            <span class="st-route-meta">{{ route.points.length }} 点 · {{ route.finished ? '已完成' : '录入中' }}</span>
          </button>
          <button type="button" class="st-route-visibility" :class="{ off: route.visible === false }"
            :title="route.visible === false ? '显示该航线航迹点与线' : '隐藏该航线航迹点与线'"
            :aria-label="route.visible === false ? '显示该航线航迹点与线' : '隐藏该航线航迹点与线'"
            :aria-pressed="route.visible !== false"
            @click.stop="toggleRouteVisibility(route.id)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <g v-if="route.visible === false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 3l18 18M10.6 10.6a3 3 0 004.2 4.2M9.9 5.2A10.6 10.6 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.1 4.1M6.2 6.4A16.5 16.5 0 002 12s3.5 7 10 7a10.4 10.4 0 004.1-.8" />
              </g>
              <g v-else fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
              </g>
            </svg>
          </button>
          <div v-if="expandedRouteId === route.id" class="st-route-detail">
            <label class="st-route-time">
              <span>发射时间</span>
              <input
                type="text"
                inputmode="numeric"
                placeholder="YYYY-MM-DD HH:mm:ss"
                title="可手动输入，如 2026-01-02 03:04:05"
                :value="formatDisplayTime(route.transmitTime)"
                @change="onRouteTransmitTime(route, $event)"
              />
            </label>
            <ol>
              <li
                v-for="(point, pointIndex) in route.points"
                :key="pointIndex"
                class="st-route-point"
                :class="{ selected: isRoutePointSelected(route.id, pointIndex) }"
                role="button"
                tabindex="0"
                :aria-pressed="isRoutePointSelected(route.id, pointIndex)"
                title="单击选中该航迹点，打开“调整参数”"
                @click="selectRoutePoint(route.id, pointIndex)"
                @keydown.enter.prevent="selectRoutePoint(route.id, pointIndex)"
                @keydown.space.prevent="selectRoutePoint(route.id, pointIndex)"
              >
                <span class="st-point-index">{{ String(pointIndex + 1).padStart(2, '0') }}</span>
                <span class="st-point-coordinate"><small>经度</small><b>{{ formatCoordinate(point.lon) }}°</b></span>
                <span class="st-point-coordinate"><small>纬度</small><b>{{ formatCoordinate(point.lat) }}°</b></span>
                <span class="st-point-coordinate"><small>航速</small><b>{{ formatSpeed(route.params[pointIndex]?.speedKn) }}</b></span>
              </li>
            </ol>
            <p class="st-route-tip">单击航迹点可选中它，并在地形上打开“调整参数”。</p>
            <button
              v-if="route.finished"
              type="button"
              class="st-route-edit"
              :disabled="!state.routeEditMode"
              :title="state.routeEditMode ? '' : '请先打开“航线编辑”'"
              @click="editRoute(route.id)"
            >编辑航线（继续加点）</button>
            <button
              type="button"
              class="st-route-remove"
              :disabled="!state.routeEditMode"
              :title="state.routeEditMode ? '' : '请先打开“航线编辑”'"
              @click="removeRoute(route.id)"
            >删除该航线</button>
          </div>
        </li>
      </ul>
    </div>

    <button
      v-if="state.selectTrackPoints && trackPointState.points.length >= 1"
      type="button"
      class="st-finish-track"
      @click="finishTrackSelection"
    >✓ 完成航线（{{ trackPointState.points.length }} 点）</button>

    <p v-if="session.state !== 'idle'" class="st-session-status" :class="session.state">
      <span>{{ session.error || session.message }}</span><b v-if="session.state === 'running' || session.state === 'finalizing'">{{ session.percent }}%</b>
    </p>
    <label class="st-switch">
      <input v-model="state.showReceiver" type="checkbox" @change="onShowReceiverChange" />
      <span class="st-track"><i></i></span>
      <span class="st-label">测量航迹放置</span>
    </label>
    <p v-if="state.showReceiver" class="st-track-help">
      测量端按航线布设：在地形上单击添加测量航迹点，右键撤销最后一点，双击结束当前测量航线；可继续单击开始下一条航线。
    </p>
    <button v-if="!selectedVessel" type="button" class="st-add-route" @click="addMeasurementRoute">＋ 添加测量航线</button>

    <label
      class="st-switch"
      :title="state.receiverEditMode ? '已打开：可拖动测量点或修改其参数' : '打开后可拖动测量点、调整测量深度与经纬度'"
    >
      <input v-model="state.receiverEditMode" type="checkbox" @change="onReceiverEditChange" />
      <span class="st-track"><i></i></span>
      <span class="st-label">测量编辑</span>
    </label>
    <p v-if="state.receiverEditMode" class="st-track-help">
      在地形上拖动测量点调整位置，单击测量点可修改测量深度、经度和纬度。
    </p>

    <div v-if="measurementPoints.length" class="st-measure-list" aria-label="测量航迹列表">
      <header class="st-track-list-head">
        <span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.7" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
          测量航线
        </span>
        <b>{{ measurementPoints.length }} 条</b>
      </header>
      <ul class="st-route-list">
        <li
          v-for="(point, index) in measurementPoints"
          :key="point.id"
          :class="{ active: point.id === activeMeasurementId }"
        >
          <button type="button" class="st-route-head" @click="toggleMeasurementRoute(point.id)">
            <span class="st-route-name">
              <i class="st-route-chevron" :class="{ open: expandedMeasurementRouteId === point.id }" aria-hidden="true"></i>
              测量 {{ index + 1 }}
            </span>
            <span class="st-route-meta">{{ point.pointCount }} 点 · {{ point.finished ? '已完成' : '录入中' }}</span>
          </button>
          <div v-if="expandedMeasurementRouteId === point.id" class="st-route-detail">
            <label class="st-route-time">
              <span>测量时间</span>
              <input
                type="text"
                inputmode="numeric"
                placeholder="YYYY-MM-DD HH:mm:ss"
                title="接收端 AUV 开始沿测量航线运动的时刻"
                :value="formatDisplayTime(point.transmitTime)"
                @change="onMeasurementRouteTransmitTime(point, $event)"
              />
            </label>
            <ol>
              <li
                v-for="(trackPoint, pointIndex) in point.points"
                :key="trackPoint.id || pointIndex"
                class="st-route-point"
              >
                <span class="st-point-index">{{ String(pointIndex + 1).padStart(2, '0') }}</span>
                <span class="st-point-coordinate"><small>经度</small><b>{{ formatCoordinate(trackPoint.lon) }}°</b></span>
                <span class="st-point-coordinate"><small>纬度</small><b>{{ formatCoordinate(trackPoint.lat) }}°</b></span>
                <span class="st-point-coordinate"><small>深度</small><b>{{ Number(trackPoint.depthM).toFixed(1) }} m</b></span>
              </li>
            </ol>
            <button
              type="button"
              class="st-route-remove"
              :disabled="!state.receiverEditMode"
              :title="state.receiverEditMode ? '' : '请先打开“测量编辑”'"
              @click="removeMeasurementRouteRow(point.id)"
            >删除该测量航线</button>
          </div>
        </li>
      </ul>
      <p class="st-track-help">
        测量点按编号顺序连成接收器移动航迹；每条航线独立计算，切换航线会切换接收处时频图/时域图。
      </p>
    </div>

    <button
      v-if="state.showReceiver && measurementPointState.points.length >= 1"
      type="button"
      class="st-finish-track"
      @click="finishMeasurementSelection"
    >✓ 完成测量航线（{{ measurementPointState.points.length }} 点）</button>

  


    <!-- <p v-else-if="state.selectTrackPoints" class="st-track-help">
      在地形区域单击添加发射航迹点，右键撤销最后一点，双击完成当前航线。完成后可点“添加航线”继续设置下一条；单个点表示固定发射位置。
    </p> -->

    <p class="st-section-title">显示</p>

    <label class="st-switch">
      <input v-model="state.showSourceTimeFrequency" type="checkbox" :disabled="!trackSelectionReady" />
      <span class="st-track"><i></i></span>
      <span class="st-label">声源处时频图</span>
    </label>

    <label class="st-switch">
      <input v-model="state.showSourceWaveform" type="checkbox" :disabled="!trackSelectionReady" />
      <span class="st-track"><i></i></span>
      <span class="st-label">声源处时域图</span>
    </label>

    <p v-if="!trackSelectionReady" class="st-receiver-required">请先完成发射航线设置，再打开声源处时频图或时域图</p>

    <label class="st-switch">
      <input v-model="state.showTimeFrequency" type="checkbox" :disabled="!state.receiverReady" />
      <span class="st-track"><i></i></span>
      <span class="st-label">接收处时频图</span>
    </label>

    <label class="st-switch">
      <input v-model="state.showWaveform" type="checkbox" :disabled="!state.receiverReady" />
      <span class="st-track"><i></i></span>
      <span class="st-label">接收处时域图</span>
    </label>

    <div class="st-display-mode" aria-label="声源与接收处时频图频率刻度">
      <span>时频图 <em>→</em></span>
      <div class="st-display-mode-buttons">
        <button
          type="button"
          :class="{ active: state.spectrogramFrequencyScale === 'log' }"
          :aria-pressed="state.spectrogramFrequencyScale === 'log'"
          @click="state.spectrogramFrequencyScale = 'log'"
        >对数</button>
        <button
          type="button"
          :class="{ active: state.spectrogramFrequencyScale === 'linear' }"
          :aria-pressed="state.spectrogramFrequencyScale === 'linear'"
          @click="state.spectrogramFrequencyScale = 'linear'"
        >线性</button>
      </div>
    </div>

    <label class="st-switch">
      <input
        :checked="spectrogramReadout.enabled"
        type="checkbox"
        @change="setSpectrogramReadoutEnabled($event.target.checked)"
      />
      <span class="st-track"><i></i></span>
      <span class="st-label st-readout-label"><span aria-hidden="true">🔎</span><span>光标读取</span></span>
    </label>

    <label class="st-switch" :title="staticChannelReady ? '在垂直切面点击修改水听器位置和深度' : '仅完成单点发射航线后可用'">
      <input
        v-model="state.sliceReceiverPlacement"
        type="checkbox"
        :disabled="!staticChannelReady"
      />
      <span class="st-track"><i></i></span>
      <span class="st-label st-readout-label"><span aria-hidden="true">⌖</span><span>切面接收位置</span></span>
    </label>

    <p v-if="!state.receiverReady" class="st-receiver-required">请先设置测量航迹，再打开时频图或时域图</p>

    <label class="st-select">
      <span>时频/时域展示窗长</span>
      <span class="st-number">
        <input v-model.number="state.simulationDurationS" type="number" min="0.1" :max="maximumDuration" step="1" aria-label="时频和时域窗长" @change="normalize" />
        <em>s</em>
      </span>
    </label>



    <button
      type="button"
      class="st-run"
      :class="{ 'is-running': taskRunning }"
      :disabled="!taskRunning && !state.receiverReady"
      @click="onRunButton"
    >
      <svg v-if="!taskRunning" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7Z" fill="currentColor" /></svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" /></svg>
      <span>{{ taskRunning ? '停止运行' : '运行完整传输链路' }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  applyHydrophonePreampDefaults,
  combinedTonePreviewDurationS,
  normalizeSignalTransmissionControls,
  signalTransmissionControls,
} from '@/modules/acoustic/signalTransmissionControls.js'
import {
  setSpectrogramReadoutEnabled,
  spectrogramReadout,
} from '@/modules/acoustic/spectrogramReadout.js'
import { signalTransmissionSession } from '@/modules/acoustic/signalTransmissionSession.js'
import {
  aisMonitorState,
  clearSelectedAisVessel,
  rememberSelectedAisVessel,
  selectedAisVessel,
} from '@/modules/ais/aisMonitorStore.js'
import { simulationControls } from '@/modules/acoustic/simulationControls.js'
import {
  activeTrackRoute,
  createTrackRoute,
  ensureDrawingTrackRoute,
  finishTrackPoints,
  formatTransmitTimeForDisplay,
  normalizeTransmitTimeInput,
  removeTrackRoute,
  reopenTrackRoute,
  selectTrackPoint,
  selectTrackRoute,
  trackPointState,
  toggleRouteVisibility,
  updateRouteTransmitTime,
} from '@/modules/acoustic/trackPointState.js'
import {
  activeMeasurementRoute,
  createMeasurementRoute,
  ensureDrawingMeasurementRoute,
  finishMeasurementRoute,
  measurementPointState,
  measurementRouteRepresentatives,
  removeMeasurementRoute,
  selectMeasurementRoute,
  updateMeasurementRouteTransmitTime,
} from '@/modules/acoustic/measurementPointStore.js'
import { estimateJomopansEchoSpectrum } from '@/utils/jomopansEcho.js'
import {
  PULSE_ENVELOPE_LABELS,
  buildTransmitPreview,
  spectrogramColor,
} from '@/utils/transmitSignalPreview.js'

const emit = defineEmits(['run', 'stop'])

const envelopeOptions = Object.entries(PULSE_ENVELOPE_LABELS).map(([value, label]) => ({ value, label }))

const state = signalTransmissionControls
const spacingLabel = computed(() => {
  const value = Math.max(0.1, Number(state.arrivalSpacingNm) || 1)
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
})
const session = signalTransmissionSession
let previousHydrophone = state.hydrophone
let savedExternalPreampGainDb = Number(state.preampGainDb) || 6
const sessionRunning = computed(() => ['connecting', 'running', 'finalizing'].includes(session.state))
const taskRunning = computed(() => sessionRunning.value || session.playbackActive)
function onRunButton() {
  emit(taskRunning.value ? 'stop' : 'run')
}
const maximumDuration = computed(() => 300)
const preampGainLabel = computed(() => (
  state.hydrophone === 'BK-8106' ? '附加外部前放增益' : '前放增益'
))
const vessels = computed(() => {
  const items = [...aisMonitorState.vessels]
  const selected = selectedAisVessel.value
  if (selected && !items.some(item => item.mmsi === selected.mmsi)) items.unshift(selected)
  return items
})
const measurementPoints = computed(() => measurementRouteRepresentatives())
const activeMeasurementId = computed(() => measurementPointState.activeId)
const expandedMeasurementRouteId = ref('')
const trackRoutes = computed(() => trackPointState.routes)
const finishedRoutes = computed(() => trackPointState.routes.filter(
  route => route.points.length > 0 && route.finished,
))
const trackSelectionReady = computed(() => Boolean(
  selectedVessel.value || finishedRoutes.value.length > 0,
))
const expandedRouteId = ref('')
const staticChannelReady = computed(() => Boolean(
  !selectedVessel.value && trackPointState.finished && trackPointState.points.length === 1,
))
const selectedVessel = computed(() => selectedAisVessel.value)
const selectedVesselSpeed = computed(() => {
  const speed = Number(selectedVessel.value?.sog_kn)
  return Number.isFinite(speed) ? speed.toFixed(1) : ''
})
const selectedVesselSourceLevel = computed(() => {
  const level = Number(selectedVessel.value?.source_level_db)
  return Number.isFinite(level) ? level.toFixed(1) : ''
})
const sourceWaveformComponents = computed(() => {
  if (selectedVessel.value) {
    const spectrum = estimateJomopansEchoSpectrum(selectedVessel.value)
    return spectrum.frequenciesHz.map((frequency, index) => ({
      frequency: Number(frequency),
      level: Number(spectrum.bandLevelsDb[index]),
    }))
  }
  // 手工航线的实际发射频率使用中心频率，不再使用兼容字段 frequenciesHz。
  const centerFrequency = Math.max(1, Number(state.centerFrequencyHz) || 200)
  const frequencies = [centerFrequency]
  const sourceLevel = Number(state.sourceLevelDb) || 0
  const bandLevel = sourceLevel - 10 * Math.log10(Math.max(1, frequencies.length))
  return frequencies.map(frequency => ({ frequency, level: bandLevel }))
})
const waveformChart = computed(() => {
  const components = sourceWaveformComponents.value
  if (!components.length) return { path: '', areaPath: '', xTicks: [], yTicks: [], summary: '—' }
  const frequencies = components.map(point => point.frequency)
  const minimumFrequency = Math.min(...frequencies)
  const maximumFrequency = Math.max(...frequencies)
  const durationS = selectedVessel.value
    ? 2 / Math.max(1, minimumFrequency)
    : combinedTonePreviewDurationS(frequencies, 2)
  const sampleCount = Math.min(2401, Math.max(401, Math.ceil(durationS * maximumFrequency * 3) + 1))
  const maximumLevel = Math.max(...components.map(point => point.level))
  const amplitudes = components.map(point => 10 ** ((point.level - maximumLevel) / 20))
  const samples = Array.from({ length: sampleCount }, (_, index) => {
    const timeS = durationS * index / (sampleCount - 1)
    return components.reduce((sum, point, componentIndex) => (
      sum + amplitudes[componentIndex] * Math.sin(
        2 * Math.PI * point.frequency * timeS
          + (selectedVessel.value ? componentIndex * 0.37 : 0),
      )
    ), 0)
  })
  const peak = Math.max(1e-12, ...samples.map(value => Math.abs(value)))
  const left = 34
  const right = 242
  const top = 9
  const bottom = 80
  const middle = (top + bottom) / 2
  const xFor = index => left + index / (sampleCount - 1) * (right - left)
  const yFor = value => middle - value / peak * (bottom - top) * 0.46
  const points = samples.map((value, index) => ({ x: xFor(index), y: yFor(value) }))
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ')
  const areaPath = `${path} L ${points.at(-1).x.toFixed(2)} ${middle} L ${points[0].x.toFixed(2)} ${middle} Z`
  const xTicks = [0, 0.5, 1].map(ratio => ({
    value: ratio,
    x: left + ratio * (right - left),
    label: String(Number((durationS * 1000 * ratio).toFixed(1))),
  }))
  const yTicks = [1, 0, -1].map(value => ({ value, y: yFor(value * peak), label: value > 0 ? '+1' : String(value) }))
  const manualFrequencyLabel = frequencies.length === 2
    ? `${frequencies.map(value => `${Math.round(value)} Hz`).join(' + ')} 双频`
    : frequencies.length <= 3
      ? frequencies.map(value => `${Math.round(value)} Hz`).join(' + ')
    : `${Math.round(minimumFrequency)}–${Math.round(maximumFrequency)} Hz`
  return {
    path, areaPath, xTicks, yTicks,
    summary: selectedVessel.value
      ? '20 Hz–20 kHz · 2个低频周期'
      : `${manualFrequencyLabel} · 2个重复周期`,
  }
})

const transmitPreview = computed(() => buildTransmitPreview(state))
const waveformPreview = computed(() => transmitPreview.value.waveform)
const envelopePreview = computed(() => transmitPreview.value.envelope)
const spectrogramPreview = computed(() => transmitPreview.value.spectrogram)
const spectrogramCanvasEl = ref(null)

function drawSpectrogramPreview() {
  const canvas = spectrogramCanvasEl.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { timeBins, frequencyBins, values, durationMs, minHz, maxHz } = transmitPreview.value.spectrogram
  const width = canvas.width
  const height = canvas.height
  // 与时域波形共用绘图区：波形在 260×92 viewBox 内从 (30,8) 画到 (252,72)，
  // 时频画布留出同样比例的边距，保证时间轴上下对齐并留出刻度空间。
  const padLeft = Math.round((30 / 260) * width)
  const padRight = Math.round(((260 - 252) / 260) * width)
  const padTop = Math.round((8 / 92) * height)
  const padBottom = Math.round(((92 - 72) / 92) * height)
  const plotWidth = Math.max(1, width - padLeft - padRight)
  const plotHeight = Math.max(1, height - padTop - padBottom)
  const cellWidth = plotWidth / timeBins
  const cellHeight = plotHeight / frequencyBins
  ctx.clearRect(0, 0, width, height)

  // 热力图
  for (let ti = 0; ti < timeBins; ti += 1) {
    for (let fi = 0; fi < frequencyBins; fi += 1) {
      const [r, g, b] = spectrogramColor(values[ti * frequencyBins + fi])
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
      // fi=0 为最低频率，绘制在底部，频率轴向上增大。
      ctx.fillRect(
        padLeft + ti * cellWidth,
        padTop + plotHeight - (fi + 1) * cellHeight,
        Math.ceil(cellWidth),
        Math.ceil(cellHeight),
      )
    }
  }

  // 刻度与网格（与波形一致的深浅）
  ctx.save()
  ctx.strokeStyle = 'rgba(75, 136, 159, 0.35)'
  ctx.fillStyle = '#65899b'
  ctx.lineWidth = 1
  ctx.font = "9px 'Microsoft YaHei', sans-serif"
  const ratios = [0, 0.5, 1]
  // 时间轴
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  for (const ratio of ratios) {
    const x = padLeft + ratio * plotWidth
    ctx.beginPath()
    ctx.moveTo(x, padTop)
    ctx.lineTo(x, padTop + plotHeight)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x, padTop + plotHeight)
    ctx.lineTo(x, padTop + plotHeight + 4)
    ctx.stroke()
    ctx.fillText(String(Math.round(durationMs * ratio)), x, padTop + plotHeight + 6)
  }
  ctx.fillText('时间 / ms', padLeft + plotWidth / 2, height - 9)
  // 频率轴
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (const ratio of ratios) {
    const y = padTop + plotHeight - ratio * plotHeight
    const frequency = minHz + ratio * (maxHz - minHz)
    ctx.beginPath()
    ctx.moveTo(padLeft, y)
    ctx.lineTo(padLeft + plotWidth, y)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(padLeft - 4, y)
    ctx.lineTo(padLeft, y)
    ctx.stroke()
    ctx.fillText((frequency / 1000).toFixed(2), padLeft - 6, y)
  }
  ctx.textBaseline = 'bottom'
  ctx.fillText('kHz', padLeft - 6, padTop - 1)
  ctx.restore()
}

watch(transmitPreview, () => nextTick(drawSpectrogramPreview))
watch(() => Boolean(selectedVessel.value), () => nextTick(drawSpectrogramPreview))
onMounted(() => drawSpectrogramPreview())

/** 折叠菜单展开后再画一次，避免隐藏状态下 canvas 尺寸为 0 导致空白。 */
function onSignalFoldToggle(event) {
  if (event?.target?.open) nextTick(drawSpectrogramPreview)
}

function onShowReceiverChange() {
  if (state.showReceiver) {
    state.receiverEditMode = false
    ensureDrawingMeasurementRoute()
  } else {
    // 关闭开关等同结束当前测量航线的录入。
    finishMeasurementRoute()
  }
}

function onReceiverEditChange() {
  if (state.receiverEditMode) {
    state.showReceiver = false
    finishMeasurementRoute()
  }
}

/** 新增一条测量航线：先结束正在录入的当前航线，再新建一条空航线。 */
function addMeasurementRoute() {
  if (selectedVessel.value) return
  const active = activeMeasurementRoute()
  if (active && !active.finished) {
    if (!active.points.length) {
      state.receiverEditMode = false
      state.showReceiver = true
      return
    }
    finishMeasurementRoute()
  }
  createMeasurementRoute()
  expandedMeasurementRouteId.value = measurementPointState.activeRouteId
  state.receiverEditMode = false
  state.showReceiver = true
}

function toggleMeasurementRoute(routeId) {
  expandedMeasurementRouteId.value = expandedMeasurementRouteId.value === routeId ? '' : routeId
  selectMeasurementRoute(routeId)
}

function finishMeasurementSelection() {
  if (!finishMeasurementRoute()) return
  expandedMeasurementRouteId.value = measurementPointState.activeRouteId
  state.showReceiver = false
}

function removeMeasurementRouteRow(routeId) {
  if (!state.receiverEditMode) return
  if (removeMeasurementRoute(routeId) && expandedMeasurementRouteId.value === routeId) {
    expandedMeasurementRouteId.value = ''
  }
}

function onMeasurementRouteTransmitTime(route, event) {
  const normalized = normalizeTransmitTimeInput(event.target.value)
  if (!normalized) {
    event.target.value = formatTransmitTimeForDisplay(route.transmitTime)
    return
  }
  event.target.value = formatTransmitTimeForDisplay(normalized)
  updateMeasurementRouteTransmitTime(route.id, normalized)
}

function normalize() {
  normalizeSignalTransmissionControls(state)
}

function applyHydrophoneChange() {
  savedExternalPreampGainDb = applyHydrophonePreampDefaults(
    state,
    previousHydrophone,
    savedExternalPreampGainDb,
  )
  previousHydrophone = state.hydrophone
}

function vesselLabel(vessel) {
  const name = vessel.vessel_name || `MMSI ${vessel.mmsi}`
  return vessel.source_level_db == null ? name : `${name} · ${vessel.source_level_db} dB`
}

function formatCoordinate(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toFixed(4) : '—'
}

function formatSpeed(value) {
  const number = Number(value)
  return Number.isFinite(number) ? `${number.toFixed(1)} kn` : '—'
}

function applySelectedVessel() {
  const vessel = vessels.value.find((item) => item.mmsi === aisMonitorState.selectedMmsi)
  if (!vessel) {
    clearSelectedAisVessel()
    state.selectTrackPoints = false
    normalizeSignalTransmissionControls(state)
    return
  }
  rememberSelectedAisVessel(vessel)
  const lon = Number(vessel.longitude)
  const lat = Number(vessel.latitude)
  if (Number.isFinite(lon) && Number.isFinite(lat)) {
    simulationControls.coordX = Number(lon.toFixed(6))
    simulationControls.coordY = Number(lat.toFixed(6))
  }
  state.selectTrackPoints = false
  normalizeSignalTransmissionControls(state)
}

function finishTrackSelection() {
  if (!finishTrackPoints()) return
  expandedRouteId.value = trackPointState.activeRouteId
  state.selectTrackPoints = false
}

function onTrackSelectionChange() {
  if (!state.selectTrackPoints) return
  // 布设新航线与编辑已完成后航线互斥。
  state.routeEditMode = false
  if (!selectedVessel.value) ensureDrawingTrackRoute()
}

function onRouteEditChange() {
  if (!state.routeEditMode) return
  // 编辑已完成航线时关闭新增航线布设。
  state.selectTrackPoints = false
}

/** 添加一条新的发射航线：先结束仍在录入的当前航线，再新建一条空航线。 */
function addRoute() {
  if (selectedVessel.value) return
  const active = activeTrackRoute()
  if (active && !active.finished) {
    if (!active.points.length) {
      state.routeEditMode = false
      state.selectTrackPoints = true
      return
    }
    finishTrackPoints()
  }
  createTrackRoute()
  expandedRouteId.value = trackPointState.activeRouteId
  state.routeEditMode = false
  state.selectTrackPoints = true
}

function toggleRoute(routeId) {
  expandedRouteId.value = expandedRouteId.value === routeId ? '' : routeId
  selectTrackRoute(routeId)
}

/**
 * 展开航线后单击其中的航迹点：切换当前航线并选中该点，让地形上的
 * “调整参数”卡片定位到它。已完成航线默认只读，这里顺带打开“航线编辑”，
 * 否则卡片虽会出现，输入却仍然改不了，看起来就是“航迹参数调不了”。
 */
function selectRoutePoint(routeId, index) {
  if (!selectTrackRoute(routeId)) return
  const route = activeTrackRoute()
  if (route?.finished && !state.routeEditMode) {
    state.routeEditMode = true
    state.selectTrackPoints = false
  }
  selectTrackPoint(index)
}

function isRoutePointSelected(routeId, index) {
  return routeId === trackPointState.activeRouteId && trackPointState.selectedIndex === index
}

function formatDisplayTime(value) {
  return formatTransmitTimeForDisplay(value)
}

function editRoute(routeId) {
  if (!state.routeEditMode) return
  if (!reopenTrackRoute(routeId)) return
  expandedRouteId.value = routeId
  state.routeEditMode = false
  state.selectTrackPoints = true
}

function onRouteTransmitTime(route, event) {
  const normalized = normalizeTransmitTimeInput(event.target.value)
  if (!normalized) {
    // 输入无法解析时恢复原值，避免写入非法时间。
    event.target.value = formatTransmitTimeForDisplay(route.transmitTime)
    return
  }
  event.target.value = formatTransmitTimeForDisplay(normalized)
  updateRouteTransmitTime(route.id, normalized)
}

function removeRoute(routeId) {
  if (!state.routeEditMode) return
  if (removeTrackRoute(routeId) && expandedRouteId.value === routeId) expandedRouteId.value = ''
}
</script>

<style scoped>
.signal-transmission-controls {
  display: grid;
  gap: 8px;
  min-width: 0;
  color: #a9c1cf;
  font-size: 11px;
}

.st-signal-params {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.st-signal-params .st-select {
  grid-template-columns: 1fr minmax(0, 150px);
}

.st-select {
  display: grid;
  grid-template-columns: 1fr minmax(0, 104px);
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.st-fixed-model {
  display: grid;
  grid-template-columns: 1fr minmax(0, 104px);
  align-items: center;
  gap: 8px;
  color: #b5cfdb;
}

.st-fixed-model b {
  color: #65e6d1;
  font: 10px ui-monospace, monospace;
  text-align: right;
}

.st-select > span {
  min-width: 0;
  overflow: hidden;
  color: #b5cfdb;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.st-select select {
  width: 100%;
  min-width: 0;
  height: 27px;
  padding: 0 8px;
  color: #dceff6;
  border: 1px solid rgba(95, 158, 184, 0.4);
  border-radius: 4px;
  outline: none;
  background: rgba(24, 58, 79, 0.92);
  font: inherit;
  cursor: pointer;/* 鼠标移上去变小手*/
}

.st-select select:focus {
  border-color: #2fc4f1;
  box-shadow: 0 0 0 2px rgba(47, 196, 241, 0.12);
}

.st-select select option {
  color: #dceff6;
  background: #0f172a;
}

.st-display-mode { display:flex; align-items:center; gap:8px; margin:0 1px 2px; color:#9db8c7; }
.st-display-mode > span { flex:none; white-space:nowrap; }.st-display-mode em { color:#59dff5; font-style:normal; }
.st-display-mode-buttons { display:flex; flex:1; gap:4px; }
.st-display-mode-buttons button { flex:1; height:25px; padding:0 8px; color:#a9cad9; border:1px solid #2e6078; border-radius:5px; background:#132c40; cursor:pointer; font:10px 'Microsoft YaHei',sans-serif; }
.st-display-mode-buttons button.active { color:#eafaff; border-color:#5fb6dd; background:#1b587a; }

.st-number {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: visible;
}

.st-number input {
  width: 100%;
  min-width: 0;
  height: 27px;
  padding: 0 7px;
  color: #dceff6;
  border: 1px solid rgba(95, 158, 184, 0.4);
  border-radius: 4px;
  outline: none;
  background: rgba(24, 58, 79, 0.92);
  font: inherit;
  appearance: textfield;
}

.st-number input::-webkit-inner-spin-button {
  appearance: none;
}

.st-number input:focus {
  border-color: #2fc4f1;
  box-shadow: 0 0 0 2px rgba(47, 196, 241, 0.12);
}

.st-number input[readonly] {
  color: #8fd8ef;
  border-color: rgba(72, 174, 206, 0.46);
  background: rgba(18, 65, 84, 0.78);
  cursor: default;
}

.st-number input:disabled {
  color: #688797;
  border-color: rgba(82, 118, 132, 0.34);
  background: rgba(17, 43, 56, 0.7);
  cursor: not-allowed;
}

.st-number em {
  flex: none;
  color: #7d9bae;
  font-style: normal;
  font-size: 9px;
}

.st-measure-list {
  overflow: hidden;
  margin: 4px 0 8px;
  border: 1px solid rgba(95, 158, 184, 0.32);
  border-radius: 7px;
  background: linear-gradient(180deg, rgba(15, 42, 61, 0.9), rgba(9, 29, 45, 0.84));
}
.st-measure-list table { width: 100%; border-collapse: collapse; }
.st-measure-list th,
.st-measure-list td { padding: 5px 6px; text-align: left; white-space: nowrap; }
.st-measure-list th { color: #6f9fb4; font-size: 8px; font-weight: 500; border-bottom: 1px solid rgba(95, 158, 184, 0.2); }
.st-measure-list td { color: #a9d3e2; font: 9px ui-monospace, monospace; border-bottom: 1px solid rgba(95, 158, 184, 0.1); }
.st-measure-list tbody tr:last-child td { border-bottom: 0; }
.st-measure-list tbody tr.active { background: rgba(30, 82, 104, 0.42); }
.st-measure-index { display: inline-block; width: 5px; height: 5px; margin-right: 4px; border-radius: 50%; background: #41e6c0; vertical-align: middle; }

.st-track-list {
  overflow: hidden;
  border: 1px solid rgba(95, 158, 184, 0.32);
  border-radius: 7px;
  background: linear-gradient(180deg, rgba(15, 42, 61, 0.9), rgba(9, 29, 45, 0.84));
}

.st-track-help {
  margin: -3px 2px 4px;
  color: rgba(179, 215, 228, 0.78);
  font-size: 10px;
  line-height: 1.55;
}

.st-waveform-preview {
  overflow: hidden;
  border: 1px solid rgba(72, 158, 188, 0.34);
  border-radius: 6px;
  background: linear-gradient(180deg, rgba(8, 34, 50, 0.9), rgba(5, 24, 38, 0.82));
}

.st-waveform-preview header,
.st-waveform-preview footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 7px;
  color: #8eb7c8;
  font-size: 9px;
}

.st-waveform-preview header { border-bottom: 1px solid rgba(72, 158, 188, 0.18); }
.st-waveform-preview footer { border-top: 1px solid rgba(72, 158, 188, 0.16); }
.st-waveform-preview header b { color: #5ce1c6; font-weight: 500; }
.st-waveform-preview footer b { color: #76cfe6; font: 500 8px ui-monospace, monospace; }
.st-waveform-preview svg { width: 100%; height: 104px; display: block; }
.st-waveform-preview svg text { fill: #65899b; font: 7px ui-monospace, monospace; }
.st-waveform-grid line { stroke: rgba(75, 136, 159, 0.2); stroke-width: 0.7; }
.st-waveform-area { fill: rgba(52, 202, 224, 0.1); }
.st-waveform-line { fill: none; stroke: #45d9f2; stroke-width: 1.15; stroke-linejoin: round; stroke-linecap: round; filter: drop-shadow(0 0 2px rgba(69, 217, 242, 0.45)); }

.st-signal-preview { display: grid; gap: 8px; }
.st-preview-panel { overflow: hidden; border: 1px solid rgba(72, 158, 188, 0.34); border-radius: 6px; background: linear-gradient(180deg, rgba(8, 34, 50, 0.9), rgba(5, 24, 38, 0.82)); }
.st-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; color: #8eb7c8; font-size: 9px; border-bottom: 1px solid rgba(72, 158, 188, 0.18); }
.st-preview-head > span { color: #9fd8ea; font-weight: 600; }
.st-preview-head > b { color: #5ce1c6; font: 500 8px ui-monospace, monospace; }
.st-preview-window { display: flex; align-items: center; gap: 5px; color: #8eb7c8; }
.st-preview-window select { height: 22px; padding: 0 6px; color: #dceff6; border: 1px solid rgba(95, 158, 184, 0.45); border-radius: 4px; background: rgba(24, 58, 79, 0.92); font: inherit; }
.st-preview-panel svg { width: 100%; height: 92px; display: block; }
.st-preview-panel svg text { fill: #65899b; font: 7px ui-monospace, monospace; }
.st-preview-grid line { stroke: rgba(75, 136, 159, 0.2); stroke-width: 0.7; }
.st-preview-panel svg.st-waveform-svg { height: auto; }
.st-waveform-band { fill: rgba(52, 202, 224, 0.22); stroke: rgba(69, 217, 242, 0.8); stroke-width: 0.5; stroke-linejoin: round; }
.st-waveform-center { stroke: rgba(126, 247, 255, 0.28); stroke-width: 0.7; }
.st-carrier-line { fill: none; stroke: #9df7ff; stroke-width: 0.8; stroke-linejoin: round; stroke-linecap: round; filter: drop-shadow(0 0 1.5px rgba(69, 217, 242, 0.5)); }
.st-row-label { fill: #668ea1; font: 8px 'Microsoft YaHei', sans-serif; }
.st-envelope-area { fill: rgba(52, 202, 224, 0.14); }
.st-envelope-line { fill: none; stroke: #45d9f2; stroke-width: 1.3; stroke-linejoin: round; stroke-linecap: round; filter: drop-shadow(0 0 2px rgba(69, 217, 242, 0.45)); }
.st-spectrogram-canvas { display: block; width: 100%; height: auto; aspect-ratio: 520 / 180; background: #04101f; }
.st-preview-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; color: #8eb7c8; font-size: 8px; border-top: 1px solid rgba(72, 158, 188, 0.16); }
.st-preview-foot b { color: #76cfe6; font: 500 8px ui-monospace, monospace; }

.st-advanced {
  overflow: hidden;
  border: 1px solid rgba(95, 158, 184, 0.3);
  border-radius: 6px;
  background: rgba(7, 31, 46, 0.55);
}

.st-advanced summary {
  padding: 7px 8px;
  color: #79b8cc;
  background: rgba(18, 57, 77, 0.55);
  cursor: pointer;/* 鼠标移上去变小手*/
  user-select: none;
}

.st-advanced-body {
  display: grid;
  gap: 7px;
  padding: 8px;
}

.st-track-list-head {
  height: 29px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px;
  color: #8ccce1;
  border-bottom: 1px solid rgba(95, 158, 184, 0.22);
  background: rgba(17, 53, 73, 0.68);
}

.st-track-list-head span {
  display: flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
}

.st-track-list-head svg {
  width: 14px;
  height: 14px;
  color: #55dcf4;
}

.st-track-list-head b {
  color: #6de5c4;
  font: 500 9px ui-monospace, monospace;
}

.st-track-list ol {
  max-height: 146px;
  margin: 0;
  padding: 5px;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: rgba(95, 158, 184, 0.55) transparent;
}

.st-track-list li {
  min-height: 36px;
  display: grid;
  grid-template-columns: 25px 1fr 1fr;
  align-items: center;
  gap: 7px;
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: 5px;
}

.st-track-list li + li {
  margin-top: 3px;
}

.st-track-list li:hover {
  border-color: rgba(69, 183, 219, 0.32);
  background: rgba(30, 82, 104, 0.38);
}

.st-point-index {
  width: 23px;
  height: 23px;
  display: grid;
  place-items: center;
  color: #62e3f4;
  border: 1px solid rgba(74, 190, 220, 0.5);
  border-radius: 50%;
  background: rgba(13, 72, 93, 0.72);
  font: 600 8px ui-monospace, monospace;
}

.st-point-coordinate {
  min-width: 0;
  display: grid;
  gap: 1px;
}

.st-point-coordinate small {
  color: #668ea1;
  font-size: 8px;
}

.st-point-coordinate b {
  overflow: hidden;
  color: #d5eaf2;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 500 9px ui-monospace, monospace;
}

.st-track-list ol::-webkit-scrollbar {
  width: 5px;
}

.st-track-list ol::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: rgba(95, 158, 184, 0.55);
}

.st-section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 10px 0 7px;
  color: #5f849c;
  font-size: 10px;
  letter-spacing: 0.5px;
}

.st-section-title::after {
  content: '';
  flex: 1;
  height: 1px;
  background: #274257;
}

.st-readout-label {
  display: flex;
  align-items: center;
  gap: 4px;
}

.st-readout-label > span:first-child {
  flex: none;
  font-size: 11px;
}

.st-switch {
  position: relative;
  width: 100%;
  min-height: 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: #a9c1cf;
  cursor: pointer;/* 鼠标移上去变小手*/
}

.st-switch input {
  position: absolute;
  z-index: 2;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;/* 透明度0，完全看不见*/
  cursor: pointer;/* 鼠标移上去变小手*/
}

.st-switch:has(input:disabled) {
  opacity: 0.45;
  cursor: not-allowed;
}

.st-switch input:disabled {
  cursor: not-allowed;
}

.st-receiver-required {
  margin: -3px 0 1px;
  color: #d5a26d;
  font-size: 9px;
  line-height: 1.35;
}

.st-label {
  order: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.st-track {
  position: relative;
  order: 2;
  flex: 0 0 auto;
  width: 38px;
  height: 20px;
  box-sizing: border-box;
  border-radius: 999px;
  border: 1px solid #365875;
  background: #223a55;
  transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.st-track i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #819fbe;
  box-shadow: 0 1px 3px rgba(0, 7, 17, 0.48);
  transition: transform 0.18s ease, background 0.18s ease;
}

.st-switch input:focus-visible + .st-track { /* :focus-visible读作 当它通过键盘（而不是鼠标）获得焦点时 */
  outline: 2px solid rgba(83, 207, 242, 0.72);
  outline-offset: 2px;
}

/* input:checked 读作"处于勾选状态的 input"*/
.st-switch input:checked + .st-track {     
  border-color: #3f9fe2;/* 边框变亮蓝 */
  background: #12649a;/* 背景变深蓝 */
  box-shadow: inset 0 0 8px rgba(59, 174, 255, 0.2);/* 内发光 */
}

.st-switch input:checked + .st-track i {
  transform: translateX(18px);/* ★ i往右平移 18 像素  i 是滑槽内的小圆点*/
  background: #55b5ff;
}

.st-run {
  width: 100%;
  height: 29px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 2px;
  color: #00e9aa;
  border: 1px solid #00a987;
  border-radius: 5px;
  background: #10433d;
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
  font-size: 11px;
}

.st-finish-track {
  width: 100%;
  height: 27px;
  color: #77def5;
  border: 1px solid rgba(63, 174, 211, 0.62);
  border-radius: 5px;
  background: rgba(11, 64, 83, 0.74);
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
}

.st-finish-track:hover {
  border-color: #65d8f5;
  background: rgba(16, 83, 105, 0.88);
}

.st-run svg {
  width: 14px;
  height: 14px;
}

.st-run:hover {
  border-color: #00e6a5;
  background: #145a50;
}

.st-run.is-running {
  color: #ff9daa;
  border-color: #b8566a;
  background: #4e1f2b;
}

.st-run.is-running:hover {
  border-color: #ff8ba0;
  background: #652838;
}

.st-run:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.st-session-status {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  margin: 0;
  padding: 6px 7px;
  color: #7edcf1;
  border: 1px solid rgba(53, 159, 188, 0.42);
  border-radius: 5px;
  background: rgba(10, 57, 74, 0.54);
  line-height: 1.35;
}

.st-session-status span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.st-session-status b { flex: none; font: 500 9px ui-monospace, monospace; }
.st-session-status.complete { color: #6ce3bd; border-color: rgba(48, 151, 119, .5); }
.st-session-status.error { color: #ff9daa; border-color: rgba(174, 69, 87, .55); background: rgba(67, 24, 34, .65); }

.st-add-route {
  width: 100%;
  height: 26px;
  color: #7fe0f5;
  border: 1px dashed rgba(74, 190, 220, 0.6);
  border-radius: 5px;
  background: rgba(11, 64, 83, 0.4);
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
}

.st-add-route:hover {
  border-color: #65d8f5;
  background: rgba(16, 83, 105, 0.7);
}

.st-route-list {
  max-height: 230px;
  margin: 0;
  padding: 5px;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: rgba(95, 158, 184, 0.55) transparent;
}

.st-route-list > li {
  display: block;
  position: relative;
  border: 1px solid transparent;
  border-radius: 6px;
}

.st-route-list > li + li {
  margin-top: 4px;
}

.st-route-list > li.active {
  border-color: rgba(69, 183, 219, 0.5);
  background: rgba(30, 82, 104, 0.32);
}

.st-route-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 30px 5px 7px;
  color: #cfeef6;
  border: 0;
  background: transparent;
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
  text-align: left;
}

.st-route-head:hover {
  color: #eafaff;
}

.st-route-name {
  display: flex;
  align-items: center;
  gap: 5px;
  color: #8fd8ef;
}

.st-route-chevron {
  display: inline-block;
  color: #59dff5;
  font-style: normal;
  transition: transform 0.15s ease;
}

.st-route-chevron.open {
  transform: rotate(90deg);
}

.st-route-meta {
  flex: none;
  color: #6de5c4;
  font: 500 9px ui-monospace, monospace;
}

.st-route-visibility {
  position: absolute;
  right: 4px;
  top: 4px;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  color: #8fd8ef;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
}

.st-route-visibility svg {
  width: 16px;
  height: 16px;
}

.st-route-visibility:hover {
  color: #eafaff;
  background: rgba(30, 82, 104, 0.45);
}

.st-route-visibility.off {
  color: #748b98;
}

.st-route-detail {
  padding: 0 7px 7px;
}

.st-route-time {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  color: #8aa9bc;
  font-size: 9px;
}

.st-route-time > span {
  flex: none;
}

.st-route-time input {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  color: #dceff6;
  border: 1px solid rgba(95, 158, 184, 0.4);
  border-radius: 4px;
  background: rgba(24, 58, 79, 0.92);
  font: inherit;
}

.st-route-detail ol {
  max-height: 160px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.st-route-detail ol > li {
  min-height: 30px;
  display: grid;
  grid-template-columns: 22px 1fr 1fr 0.9fr;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-radius: 5px;
}

.st-route-detail ol > li:hover {
  background: rgba(30, 82, 104, 0.38);
}

.st-route-detail ol > li.st-route-point {
  cursor: pointer;
}

.st-route-detail ol > li.st-route-point:focus-visible {
  outline: 1px solid #5ed8f4;
  outline-offset: 1px;
}

.st-route-detail ol > li.st-route-point.selected {
  border-color: rgba(94, 216, 244, 0.6);
  background: rgba(23, 81, 104, 0.62);
}

.st-route-tip {
  margin: 5px 0 0;
  color: #6f95a8;
  font-size: 9px;
  line-height: 1.5;
}

.st-route-edit {
  width: 100%;
  height: 24px;
  margin-top: 6px;
  color: #7fe0f5;
  border: 1px solid rgba(63, 174, 211, 0.5);
  border-radius: 5px;
  background: rgba(11, 64, 83, 0.45);
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
}

.st-route-edit:hover:not(:disabled) {
  border-color: #65d8f5;
  background: rgba(16, 83, 105, 0.7);
}

.st-route-edit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.st-route-remove {
  width: 100%;
  height: 24px;
  margin-top: 6px;
  color: #ff9daa;
  border: 1px solid rgba(174, 69, 87, 0.5);
  border-radius: 5px;
  background: rgba(67, 24, 34, 0.4);
  cursor: pointer;/* 鼠标移上去变小手*/
  font: inherit;
}

.st-route-remove:hover:not(:disabled) {
  background: rgba(103, 35, 50, 0.6);
}

.st-route-remove:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
