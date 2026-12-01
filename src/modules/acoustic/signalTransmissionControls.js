import { reactive } from 'vue'

export const SIGNAL_TYPES = Object.freeze(['cw', 'lfm', 'fsk', 'bpsk', 'ofdm'])
export const TRANSMIT_MODES = Object.freeze(['single', 'periodic'])
export const PULSE_ENVELOPES = Object.freeze(['tukey', 'rect', 'hann', 'hamming', 'gaussian'])
export const TIME_VARYING_CHANNEL_MODELS = Object.freeze(['waypoint', 'grid_waymark'])

export const signalTransmissionControls = reactive({
  sourceLevelDb: 190,
  frequenciesHz: [84, 126],
  frequencyHzText: '84, 126',
  // 发射信号参数：连续链路后端当前只支持 CW；脉宽默认与重复周期相同。
  signalType: 'cw',
  chirpDirection: 'up',
  transmitMode: 'periodic',
  centerFrequencyHz: 10000,
  bandwidthHz: 2000,
  pulseWidthMs: 1000,
  pulseRepetitionMs: 1000,
  pulseEnvelope: 'tukey',
  navigationDepthM: 150,
  receiverDepthM: 30,
  /** 默认航速 20 kn，可手动修改；选择 AIS 船舶时以 AIS 航速为准。 */
  vesselSpeedKn: 20,
  propagationModel: 'bellhop',
  /** 时变信道构建：保留现有 Waypoint，并可选择论文 Grid Waymark。 */
  timeVaryingChannelModel: 'waypoint',
  /** 到达结构计算间隔（海里）；后端在相邻间隔间插值。 */
  arrivalSpacingNm: 1,
  arrivalBeamCount: 1001,
  surfaceEcho: true,
  bottomEcho: true,
  noiseLevelDb: 20,
  hydrophone: 'BK-8103',
  sampleRate: 48000,
  preampGainDb: 6,
  adcBits: 24,
  adcFullScaleV: 2,
  showReceiver: false,
  /** 测量编辑开关：开启后可拖动测量点或打开其参数卡片。 */
  receiverEditMode: false,
  receiverReady: false,
  selectTrackPoints: false,
  /** 航线编辑开关：关闭时已完成的航线不可拖动/删除/继续加点。 */
  routeEditMode: false,
  showSourceTimeFrequency: false,
  showSourceWaveform: false,
  showTimeFrequency: false,
  showWaveform: false,
  sliceReceiverPlacement: false,
  spectrogramFrequencyScale: 'linear',
  simulationDurationS: 30,
})

export function parseFrequencyHz(value) {
  const parts = String(value ?? '').split(/[,，;；\s]+/)
  const frequencies = []
  for (const part of parts) {
    const number = Number(part)
    if (Number.isFinite(number) && number > 0) frequencies.push(number)
  }
  return [...new Set(frequencies)]
}

function greatestCommonDivisor(left, right) {
  let a = Math.abs(Math.round(left))
  let b = Math.abs(Math.round(right))
  while (b) [a, b] = [b, a % b]
  return a
}

/** 返回多频同相叠加波形指定重复周期数对应的预览时长。 */
export function combinedTonePreviewDurationS(frequencies, repeatCount = 2) {
  const scale = 1000
  const scaled = Array.from(frequencies || [], Number)
    .filter(value => Number.isFinite(value) && value > 0)
    .map(value => Math.max(1, Math.round(value * scale)))
  if (!scaled.length) return 0.05
  const commonFrequencyScaled = scaled.reduce(greatestCommonDivisor)
  const commonFrequencyHz = commonFrequencyScaled / scale
  return Math.max(1, Number(repeatCount) || 2) / commonFrequencyHz
}

/**
 * B&K 8106 的灵敏度曲线已经包含内置前放；切换到该型号时只保留
 * 可选的外部附加增益，并默认从 0 dB 开始，避免重复计算内置增益。
 */
export function applyHydrophonePreampDefaults(
  controls,
  previousHydrophone,
  savedExternalGainDb = 6,
) {
  const nextHydrophone = controls.hydrophone
  let savedGain = Number(savedExternalGainDb)
  if (!Number.isFinite(savedGain)) savedGain = 6
  if (nextHydrophone === 'BK-8106') {
    if (previousHydrophone !== 'BK-8106') {
      const currentGain = Number(controls.preampGainDb)
      if (Number.isFinite(currentGain)) savedGain = currentGain
    }
    controls.preampGainDb = 0
  } else if (previousHydrophone === 'BK-8106') {
    controls.preampGainDb = savedGain
  }
  normalizeSignalTransmissionControls(controls)
  return savedGain
}

export function normalizeSignalTransmissionControls(controls = signalTransmissionControls) {
  const sourceLevel = Number(controls.sourceLevelDb)
  const navigationDepth = Number(controls.navigationDepthM)
  const receiverDepth = Number(controls.receiverDepthM)
  const vesselSpeed = Number(controls.vesselSpeedKn)
  const duration = Number(controls.simulationDurationS)
  const sampleRate = Number(controls.sampleRate)
  const arrivalBeamCount = Number(controls.arrivalBeamCount)
  const arrivalSpacingNm = Number(controls.arrivalSpacingNm)
  const noiseLevel = Number(controls.noiseLevelDb)
  const preampGain = Number(controls.preampGainDb)
  const adcFullScale = Number(controls.adcFullScaleV)
  const centerFrequency = Number(controls.centerFrequencyHz)
  const bandwidth = Number(controls.bandwidthHz)
  const pulseWidth = Number(controls.pulseWidthMs)
  const pulseRepetition = Number(controls.pulseRepetitionMs)
  const frequencies = parseFrequencyHz(controls.frequencyHzText)
  controls.sourceLevelDb = Number.isFinite(sourceLevel) ? sourceLevel : 105
  controls.navigationDepthM = Number.isFinite(navigationDepth) ? Math.max(0, navigationDepth) : 150
  controls.receiverDepthM = Number.isFinite(receiverDepth) ? Math.max(0.01, receiverDepth) : 30
  controls.frequenciesHz = frequencies.length ? frequencies : [84, 126]
  controls.frequencyHzText = controls.frequenciesHz.join(', ')
  controls.signalType = SIGNAL_TYPES.includes(controls.signalType) ? controls.signalType : 'cw'
  controls.chirpDirection = controls.chirpDirection === 'down' ? 'down' : 'up'
  controls.transmitMode = TRANSMIT_MODES.includes(controls.transmitMode) ? controls.transmitMode : 'periodic'
  controls.centerFrequencyHz = Number.isFinite(centerFrequency) ? Math.max(1, centerFrequency) : 10000
  controls.bandwidthHz = Number.isFinite(bandwidth) ? Math.max(0, bandwidth) : 2000
  controls.pulseWidthMs = Number.isFinite(pulseWidth) ? Math.max(0.01, pulseWidth) : 1000
  const safePulseWidth = controls.pulseWidthMs
  controls.pulseRepetitionMs = Number.isFinite(pulseRepetition)
    ? Math.max(safePulseWidth, pulseRepetition)
    : Math.max(safePulseWidth, 1000)
  controls.pulseEnvelope = PULSE_ENVELOPES.includes(controls.pulseEnvelope) ? controls.pulseEnvelope : 'tukey'
  controls.vesselSpeedKn = Number.isFinite(vesselSpeed) ? Math.min(60, Math.max(0.1, vesselSpeed)) : 20
  controls.sampleRate = [8000, 16000, 24000, 48000, 96000].includes(sampleRate) ? sampleRate : 48000
  // 这里只控制滚动展示窗，不再用后端一次性波形采样预算截断整条实时航迹。
  controls.simulationDurationS = Number.isFinite(duration) ? Math.min(300, Math.max(0.1, duration)) : 30
  // 信号到达结构固定采用 Bellhop arrivals；声场模型由“仿真配置”独立决定。
  controls.propagationModel = 'bellhop'
  controls.timeVaryingChannelModel = TIME_VARYING_CHANNEL_MODELS.includes(
    controls.timeVaryingChannelModel,
  ) ? controls.timeVaryingChannelModel : 'waypoint'
  controls.arrivalBeamCount = Number.isFinite(arrivalBeamCount) ? Math.round(Math.min(100001, Math.max(1, arrivalBeamCount))) : 2001
  // 后端 continuous_transmission 限制 1–18520 m；0.1–10 海里对应这个范围。
  controls.arrivalSpacingNm = Number.isFinite(arrivalSpacingNm)
    ? Math.min(10, Math.max(0.1, arrivalSpacingNm))
    : 1
  controls.surfaceEcho = Boolean(controls.surfaceEcho)
  controls.bottomEcho = Boolean(controls.bottomEcho)
  controls.noiseLevelDb = Number.isFinite(noiseLevel) ? noiseLevel : 20
  controls.hydrophone = ['BK-8103', 'BK-8106', 'RESON-TC4013'].includes(controls.hydrophone) ? controls.hydrophone : 'BK-8103'
  controls.preampGainDb = Number.isFinite(preampGain) ? preampGain : 6
  controls.adcBits = [16, 24, 32].includes(Number(controls.adcBits)) ? Number(controls.adcBits) : 24
  controls.adcFullScaleV = Number.isFinite(adcFullScale) ? Math.max(1e-6, adcFullScale) : 2
  controls.showReceiver = Boolean(controls.showReceiver)
  controls.receiverEditMode = Boolean(controls.receiverEditMode)
  controls.receiverReady = Boolean(controls.receiverReady)
  controls.selectTrackPoints = Boolean(controls.selectTrackPoints)
  controls.routeEditMode = Boolean(controls.routeEditMode)
  // 布设新航线与编辑已完成航线互斥；两者同时为真时（如旧快照）以航线编辑优先。
  if (controls.routeEditMode && controls.selectTrackPoints) controls.selectTrackPoints = false
  controls.showSourceTimeFrequency = Boolean(controls.showSourceTimeFrequency)
  controls.showSourceWaveform = Boolean(controls.showSourceWaveform)
  controls.showTimeFrequency = Boolean(controls.showTimeFrequency)
  controls.showWaveform = Boolean(controls.showWaveform)
  controls.sliceReceiverPlacement = Boolean(controls.sliceReceiverPlacement)
  controls.spectrogramFrequencyScale = controls.spectrogramFrequencyScale === 'log' ? 'log' : 'linear'
  return controls
}
