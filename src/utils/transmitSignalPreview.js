/**
 * 发射信号预览（时域 + 时频）。
 *
 * 参照后端测试脚本 `tests/cw_lfm_generator.py`：
 *  - CW / LFM 载波按同一套相位模型合成（LFM 支持上下扫频、Tukey/Hann/Hamming 窗）；
 *  - 发射方式支持连续 / 单次 / 周期；
 *  - 时域用「每块 min/max」避免高采样率下的视觉混叠；
 *  - 时频分布使用真实 STFT（Hann 窗，约 75% overlap，零填充边界）。
 *
 * 仅用于界面预览，不参与实际链路计算。
 */
export const PULSE_ENVELOPE_LABELS = Object.freeze({
  tukey: 'Tukey 平滑窗',
  rect: '矩形窗',
  hann: '汉宁窗',
  hamming: '汉明窗',
  gaussian: '高斯窗',
})

export const SIGNAL_TYPE_LABELS = Object.freeze({
  cw: 'CW',
  lfm: 'LFM',
  fsk: 'FSK',
  bpsk: 'BPSK',
  ofdm: 'OFDM',
})

export const TRANSMIT_MODE_LABELS = Object.freeze({
  continuous: '连续发射',
  single: '单次脉冲',
  periodic: '周期脉冲',
  sequence: '自定义序列',
})

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const clamp01 = value => clamp(value, 0, 1)

/** 脉冲内归一化位置 u∈[0,1] 对应的窗函数幅度（0~1），与参考实现保持一致。 */
export function pulseEnvelopeAt(u, envelope = 'tukey') {
  const x = clamp01(u)
  switch (envelope) {
    case 'rect':
      return 1
    case 'hann':
      return 0.5 - 0.5 * Math.cos(2 * Math.PI * x)
    case 'hamming':
      return 0.54 - 0.46 * Math.cos(2 * Math.PI * x)
    case 'gaussian': {
      const z = (x - 0.5) / 0.16
      return Math.exp(-0.5 * z * z)
    }
    case 'tukey':
    default: {
      const edge = Math.min(x, 1 - x)
      return edge < 0.1 ? 0.5 - 0.5 * Math.cos((Math.PI * edge) / 0.1) : 1
    }
  }
}

function resolveMeta(params = {}) {
  const signalType = params.signalType || 'cw'
  const mode = params.transmitMode || 'periodic'
  const envelope = params.pulseEnvelope || 'tukey'
  const direction = params.chirpDirection === 'down' ? 'down' : 'up'
  const centerHz = Math.max(1, Number(params.centerFrequencyHz) || 10000)
  // 带宽只属于 LFM；CW 预览不再显示/使用带宽。
  const bandwidth = signalType === 'lfm'
    ? Math.min(Math.max(0, Number(params.bandwidthHz) || 0), 1.8 * centerHz)
    : 0
  const repetitionMs = Math.max(1, Number(params.pulseRepetitionMs) || 1000)
  const pulseWidthMs = clamp(Number(params.pulseWidthMs) || 100, 0.01, repetitionMs)
  const sampleRate = Math.max(8000, Number(params.sampleRate) || 48000)
  const fs = Math.min(96000, Math.max(sampleRate, Math.ceil(2.2 * (centerHz + bandwidth / 2))))
  let durationMs
  if (mode === 'single') durationMs = 2 * pulseWidthMs
  else if (mode === 'continuous') durationMs = signalType === 'lfm' ? 3 * pulseWidthMs : 300
  else durationMs = 3 * Math.max(pulseWidthMs, repetitionMs)
  durationMs = clamp(durationMs, 10, 6000)
  return { signalType, mode, envelope, direction, centerHz, bandwidth, repetitionMs, pulseWidthMs, sampleRate, fs, durationMs }
}

function generateSamples(params, meta) {
  const { signalType, mode, envelope, direction, centerHz, bandwidth, repetitionMs, pulseWidthMs, fs, durationMs } = meta
  const n = Math.max(2, Math.round((durationMs / 1000) * fs))
  const t = new Float64Array(n)
  const x = new Float32Array(n)
  const env = new Float32Array(n)
  const phaseRad = (Number(params.phaseDeg) || 0) * Math.PI / 180
  const pw = pulseWidthMs / 1000
  const pri = Math.max(pw, repetitionMs / 1000)
  const B = signalType === 'lfm' ? bandwidth : 0
  const K = (direction === 'down' ? -1 : 1) * B / pw
  const f0 = direction === 'down' ? centerHz + B / 2 : centerHz - B / 2
  const symbolRate = Math.max(20, bandwidth > 0 ? bandwidth / 2 : centerHz * 0.02)
  const subFrequencies = signalType === 'ofdm'
    ? Array.from({ length: 5 }, (_, index) => (
        centerHz - bandwidth / 2 + (bandwidth * index) / 4
      ))
    : null

  for (let index = 0; index < n; index += 1) {
    const time = index / fs
    t[index] = time
    if (mode === 'continuous' && signalType === 'cw') {
      x[index] = Math.cos(2 * Math.PI * centerHz * time + phaseRad)
      env[index] = 1
      continue
    }
    let q
    if (mode === 'periodic' || mode === 'sequence') q = time % pri
    else if (mode === 'continuous') q = time % pw
    else q = time
    const active = mode === 'continuous' ? true : q < pw
    const u = clamp(q / pw, 0, 1)
    let w = 1
    if (mode !== 'continuous') {
      if (envelope === 'hann') w = 0.5 - 0.5 * Math.cos(2 * Math.PI * u)
      else if (envelope === 'hamming') w = 0.54 - 0.46 * Math.cos(2 * Math.PI * u)
      else if (envelope === 'tukey') {
        const edge = Math.min(u, 1 - u)
        w = edge < 0.1 ? 0.5 - 0.5 * Math.cos((Math.PI * edge) / 0.1) : 1
      } else if (envelope === 'gaussian') {
        const z = (u - 0.5) / 0.16
        w = Math.exp(-0.5 * z * z)
      }
    }
    const envelopeValue = active ? w : 0
    env[index] = envelopeValue
    let value = 0
    if (signalType === 'cw' || signalType === 'lfm') {
      let cycles = f0 * q + 0.5 * K * q * q
      if (mode === 'continuous') cycles += Math.floor(time / pw) * centerHz * pw
      value = Math.cos(2 * Math.PI * cycles + phaseRad)
    } else if (signalType === 'fsk') {
      const bit = Math.floor(q * symbolRate) % 2
      const frequency = bit ? centerHz + bandwidth / 4 : centerHz - bandwidth / 4
      value = Math.cos(2 * Math.PI * frequency * q + phaseRad)
    } else if (signalType === 'bpsk') {
      const bit = Math.floor(q * symbolRate) % 2
      value = Math.cos(2 * Math.PI * centerHz * q + Math.PI * bit + phaseRad)
    } else if (signalType === 'ofdm') {
      value = subFrequencies.reduce((sum, frequency) => sum + Math.cos(2 * Math.PI * frequency * q), 0)
        / Math.max(1, subFrequencies.length)
    }
    x[index] = envelopeValue * value
  }
  return { t, x, env, fs, durationMs, phaseRad }
}

/** 原地基-2 FFT。 */
function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let tr = re[i]; re[i] = re[j]; re[j] = tr
      let ti = im[i]; im[i] = im[j]; im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len
    const rootR = Math.cos(angle)
    const rootI = Math.sin(angle)
    const half = len >> 1
    for (let start = 0; start < n; start += len) {
      let curR = 1
      let curI = 0
      for (let k = 0; k < half; k += 1) {
        const aR = re[start + k]
        const aI = im[start + k]
        const bR = re[start + k + half] * curR - im[start + k + half] * curI
        const bI = re[start + k + half] * curI + im[start + k + half] * curR
        re[start + k] = aR + bR
        im[start + k] = aI + bI
        re[start + k + half] = aR - bR
        im[start + k + half] = aI - bI
        const nextR = curR * rootR - curI * rootI
        curI = curR * rootI + curI * rootR
        curR = nextR
      }
    }
  }
}

/** 短时傅里叶变换（Hann 窗，约 75% overlap，零边界）。 */
function computeStft(signal, fs, { nperseg = 1024 } = {}) {
  const n = signal.length
  let size = 1
  while (size * 2 <= Math.min(nperseg, n)) size *= 2
  size = Math.max(64, size)
  const hop = Math.max(1, Math.floor(size / 4))
  const pad = Math.floor(size / 2)
  const hann = new Float64Array(size)
  for (let i = 0; i < size; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)
  const paddedLength = n + pad * 2
  const frames = Math.max(1, Math.floor((paddedLength - size) / hop) + 1)
  const bins = size / 2 + 1
  const mags = new Float32Array(frames * bins)
  const times = new Float64Array(frames)
  for (let frame = 0; frame < frames; frame += 1) {
    const start = frame * hop - pad
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    for (let i = 0; i < size; i += 1) {
      const source = start + i
      re[i] = (source >= 0 && source < n ? signal[source] : 0) * hann[i]
    }
    fft(re, im)
    const center = clamp(start + size / 2, 0, n)
    times[frame] = center / fs
    for (let k = 0; k < bins; k += 1) mags[frame * bins + k] = Math.hypot(re[k], im[k])
  }
  return { mags, times, frames, bins, size }
}

/**
 * 在包络带内部叠加示意载波：每个脉冲内绘制约 14 个周期。
 * 截图级预览无法按真实 10kHz 绘制（会混叠），这里保留窗函数形状与信号类型的示意，
 * 真实频谱以时频分布为准。
 */
function buildCarrierOverlay(meta, { left, right, middle, amplitude, durationMs }) {
  const pulseWidth = Math.max(0.01, meta.pulseWidthMs)
  const repetition = Math.max(pulseWidth, meta.repetitionMs)
  const cycles = 14
  const detail = 130
  const pulsePath = (startMs, lengthMs) => {
    const end = Math.min(durationMs, startMs + lengthMs)
    if (end <= startMs) return ''
    let d = ''
    for (let index = 0; index <= detail; index += 1) {
      const u = index / detail
      const time = startMs + (end - startMs) * u
      const x = left + (time / durationMs) * (right - left)
      let carrier
      if (meta.signalType === 'lfm') {
        // 示意扫频：频率随脉冲内位置增大/减小。
        const sweep = meta.direction === 'down' ? 1 - u : u
        carrier = Math.sin(2 * Math.PI * cycles * u * (0.4 + 0.6 * sweep))
      } else {
        carrier = Math.sin(2 * Math.PI * cycles * u)
      }
      const envelope = pulseEnvelopeAt(u, meta.envelope)
      const y = middle - envelope * carrier * amplitude
      d += `${index ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)} `
    }
    return d
  }
  if (meta.mode === 'continuous') {
    return pulsePath(0, durationMs)
  }
  if (meta.mode === 'single') {
    return pulsePath(0, pulseWidth)
  }
  let d = ''
  for (let start = 0; start < durationMs; start += repetition) {
    const part = pulsePath(start, pulseWidth)
    if (part) d += `${part} `
  }
  return d.trim()
}

function buildWaveformFromSamples(samples, meta) {
  const { x, durationMs } = samples
  const count = x.length
  const blocks = 360
  const left = 30
  const right = 252
  const top = 8
  const bottom = 72
  const middle = (top + bottom) / 2
  const amplitude = (bottom - top) * 0.46
  const upper = []
  const lower = []
  for (let block = 0; block < blocks; block += 1) {
    const start = Math.floor((count * block) / blocks)
    const end = Math.max(start + 1, Math.floor((count * (block + 1)) / blocks))
    let minimum = Infinity
    let maximum = -Infinity
    for (let index = start; index < end; index += 1) {
      const value = x[index]
      if (value < minimum) minimum = value
      if (value > maximum) maximum = value
    }
    const px = left + (block / (blocks - 1)) * (right - left)
    upper.push({ x: px, y: middle - maximum * amplitude })
    lower.push({ x: px, y: middle - minimum * amplitude })
  }
  const upperPath = upper
    .map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ')
  // 下半边必须用 L 接在上半边末端，形成同一个闭合多边形；用 M 会变成两条独立子路径，
  // 填充后看起来像三角形/楔形（矩形窗会显示错误）。
  const lowerPath = lower
    .slice()
    .reverse()
    .map(point => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ')

  const carrierPath = buildCarrierOverlay(meta, { left, right, middle, amplitude, durationMs })

  const xTicks = [0, 0.5, 1].map(ratio => ({
    value: ratio,
    x: left + ratio * (right - left),
    label: String(Math.round(durationMs * ratio)),
  }))
  const yTicks = [1, 0, -1].map(value => ({
    value,
    y: middle - value * amplitude,
    label: value > 0 ? '+1' : String(value),
  }))
  return {
    bandPath: `${upperPath} ${lowerPath} Z`,
    carrierPath,
    xTicks,
    yTicks,
    bandMiddle: middle,
    durationMs,
    signalLabel: SIGNAL_TYPE_LABELS[meta.signalType] || 'CW',
    summary: meta.signalType === 'lfm'
      ? `中心 ${(meta.centerHz / 1000).toFixed(2)} kHz · 带宽 ${(meta.bandwidth / 1000).toFixed(2)} kHz · ${Math.round(durationMs)} ms`
      : `中心 ${(meta.centerHz / 1000).toFixed(2)} kHz · CW · ${Math.round(durationMs)} ms`,
  }
}

function buildEnvelopeFromSamples(samples, meta) {
  const { env, durationMs } = samples
  const count = env.length
  const blocks = 360
  const left = 30
  const right = 252
  const top = 8
  const bottom = 72
  const samplesPoints = []
  for (let block = 0; block < blocks; block += 1) {
    const start = Math.floor((count * block) / blocks)
    const end = Math.max(start + 1, Math.floor((count * (block + 1)) / blocks))
    let maximum = 0
    for (let index = start; index < end; index += 1) {
      if (env[index] > maximum) maximum = env[index]
    }
    const px = left + (block / (blocks - 1)) * (right - left)
    samplesPoints.push({ x: px, y: bottom - clamp01(maximum) * (bottom - top) })
  }
  const path = samplesPoints
    .map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ')
  const areaPath = `${path} L ${right} ${bottom} L ${left} ${bottom} Z`
  const xTicks = [0, 0.5, 1].map(ratio => ({
    value: ratio,
    x: left + ratio * (right - left),
    label: String(Math.round(durationMs * ratio)),
  }))
  const yTicks = [0, 0.5, 1].map(value => ({
    value,
    y: bottom - value * (bottom - top),
    label: value.toFixed(1),
  }))
  return {
    durationMs,
    path,
    areaPath,
    left,
    right,
    top,
    bottom,
    xTicks,
    yTicks,
    windowLabel: PULSE_ENVELOPE_LABELS[meta.envelope] || PULSE_ENVELOPE_LABELS.tukey,
    modeLabel: TRANSMIT_MODE_LABELS[meta.mode] || TRANSMIT_MODE_LABELS.periodic,
    summary: `脉宽 ${Number(meta.pulseWidthMs.toFixed(1))} ms · 重复周期 ${Number(meta.repetitionMs.toFixed(1))} ms`,
  }
}

function buildSpectrogramFromSamples(samples, meta) {
  const { x, fs, durationMs } = samples
  const { centerHz, bandwidth, signalType } = meta
  const { mags, times, frames, bins, size } = computeStft(x, fs, { nperseg: 1024 })
  const span = Math.max(2000, signalType === 'lfm' ? bandwidth * 0.8 : centerHz * 0.3)
  const minHz = Math.max(0, centerHz - span)
  const maxHz = Math.min(fs / 2, centerHz + span)
  const frequencyPerBin = fs / size
  const binLow = Math.max(0, Math.floor(minHz / frequencyPerBin))
  const binHigh = Math.min(bins - 1, Math.ceil(maxHz / frequencyPerBin))
  let globalMax = 1e-9
  for (let frame = 0; frame < frames; frame += 1) {
    for (let bin = binLow; bin <= binHigh; bin += 1) {
      const magnitude = mags[frame * bins + bin]
      if (magnitude > globalMax) globalMax = magnitude
    }
  }
  const timeBins = 72
  const frequencyBins = 40
  const values = new Float32Array(timeBins * frequencyBins)
  for (let ti = 0; ti < timeBins; ti += 1) {
    const targetTime = ((durationMs / 1000) * (ti + 0.5)) / timeBins
    let frame = 0
    let best = Infinity
    for (let f = 0; f < frames; f += 1) {
      const distance = Math.abs(times[f] - targetTime)
      if (distance < best) {
        best = distance
        frame = f
      }
    }
    for (let fi = 0; fi < frequencyBins; fi += 1) {
      const frequency = minHz + ((maxHz - minHz) * (fi + 0.5)) / frequencyBins
      const bin = clamp(Math.round(frequency / frequencyPerBin), 0, bins - 1)
      const magnitude = mags[frame * bins + bin] / globalMax
      const db = 20 * Math.log10(Math.max(magnitude, 1e-3))
      values[ti * frequencyBins + fi] = Math.max(clamp01((db + 60) / 60), 0.02)
    }
  }
  return {
    timeBins,
    frequencyBins,
    values,
    durationMs,
    minHz,
    maxHz,
    centerHz,
    bandwidth,
    signalLabel: SIGNAL_TYPE_LABELS[signalType] || 'CW',
    axisLabel: `${(minHz / 1000).toFixed(2)}–${(maxHz / 1000).toFixed(2)} kHz · 0–${Math.round(durationMs)} ms`,
  }
}

/** 一次生成三张预览，避免重复采样与 STFT。 */
export function buildTransmitPreview(params = {}) {
  const meta = resolveMeta(params)
  const samples = generateSamples(params, meta)
  return {
    meta,
    waveform: buildWaveformFromSamples(samples, meta),
    envelope: buildEnvelopeFromSamples(samples, meta),
    spectrogram: buildSpectrogramFromSamples(samples, meta),
  }
}

export function buildWaveformPreview(params = {}) {
  return buildTransmitPreview(params).waveform
}

export function buildEnvelopePreview(params = {}) {
  return buildTransmitPreview(params).envelope
}

export function buildSpectrogramPreview(params = {}) {
  return buildTransmitPreview(params).spectrogram
}

/** 0~1 强度映射到深蓝→青绿→亮黄的热力图颜色。 */
export function spectrogramColor(value) {
  const t = clamp01(value)
  if (t < 0.5) {
    const k = t / 0.5
    return [Math.round(6 + k * 10), Math.round(20 + k * 120), Math.round(38 + k * 70)]
  }
  const k = (t - 0.5) / 0.5
  return [Math.round(16 + k * 190), Math.round(140 + k * 100), Math.round(108 - k * 20)]
}
