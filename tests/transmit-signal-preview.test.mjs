import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildEnvelopePreview,
  buildSpectrogramPreview,
  buildWaveformPreview,
  pulseEnvelopeAt,
  spectrogramColor,
} from '../src/utils/transmitSignalPreview.js'

const base = {
  signalType: 'lfm',
  transmitMode: 'periodic',
  centerFrequencyHz: 10000,
  bandwidthHz: 2000,
  pulseWidthMs: 100,
  pulseRepetitionMs: 1000,
  pulseEnvelope: 'tukey',
}

test('pulse envelopes shape the pulse differently', () => {
  assert.equal(pulseEnvelopeAt(0, 'rect'), 1)
  assert.equal(pulseEnvelopeAt(0.5, 'rect'), 1)
  assert.ok(pulseEnvelopeAt(0, 'hann') < 0.01)
  assert.ok(Math.abs(pulseEnvelopeAt(0.5, 'hann') - 1) < 1e-9)
  assert.ok(pulseEnvelopeAt(0, 'tukey') < 0.01)
  assert.ok(Math.abs(pulseEnvelopeAt(0.5, 'tukey') - 1) < 1e-9)
  assert.ok(pulseEnvelopeAt(0, 'gaussian') < 0.01)
})

test('time-domain preview follows pulse width, repetition and window', () => {
  const narrow = buildEnvelopePreview({ ...base, pulseWidthMs: 100, pulseRepetitionMs: 1000 })
  const long = buildEnvelopePreview({ ...base, pulseWidthMs: 500, pulseRepetitionMs: 1000 })
  assert.ok(narrow.path.startsWith('M '))
  assert.ok(narrow.areaPath.length > narrow.path.length)
  assert.notEqual(narrow.path, long.path)
  assert.equal(narrow.summary.includes('100'), true)

  const hann = buildEnvelopePreview({ ...base, pulseEnvelope: 'hann' })
  assert.notEqual(narrow.path, hann.path)
  assert.equal(hann.windowLabel, '汉宁窗')
})

test('continuous mode has no gaps while periodic mode repeats pulses', () => {
  const periodic = buildEnvelopePreview({ ...base, transmitMode: 'periodic' }).path
  const continuous = buildEnvelopePreview({ ...base, transmitMode: 'continuous' }).path
  assert.notEqual(periodic, continuous)
})

test('time-domain waveform shares the same time axis as envelope and spectrogram', () => {
  const waveform = buildWaveformPreview({ ...base, signalType: 'cw' })
  const envelope = buildEnvelopePreview(base)
  const spectrogram = buildSpectrogramPreview(base, { timeBins: 24, frequencyBins: 16 })

  assert.ok(waveform.bandPath.startsWith('M '))
  assert.deepEqual(waveform.yTicks.map(tick => tick.label), ['+1', '0', '-1'])
  assert.match(waveform.summary, /kHz/)

  // 三张图使用同一显示时长与相同的横轴刻度。
  assert.equal(waveform.durationMs, envelope.durationMs)
  assert.equal(waveform.durationMs, spectrogram.durationMs)
  assert.deepEqual(
    waveform.xTicks.map(tick => tick.label),
    envelope.xTicks.map(tick => tick.label),
  )

  // 包络带跨越中心线上下，而不是恒为 +1。
  const tokens = waveform.bandPath.split(' ')
  const ys = []
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] === 'M' || tokens[index] === 'L') ys.push(Number(tokens[index + 2]))
  }
  assert.ok(ys.length > 100)
  assert.ok(Math.min(...ys) < 40)
  assert.ok(Math.max(...ys) > 40)
})

test('time-domain waveform band follows pulse width and window', () => {
  const shortPulse = buildWaveformPreview({ ...base, pulseWidthMs: 100 }).bandPath
  const longPulse = buildWaveformPreview({ ...base, pulseWidthMs: 400 }).bandPath
  const hann = buildWaveformPreview({ ...base, pulseEnvelope: 'hann' }).bandPath
  const rect = buildWaveformPreview({ ...base, pulseEnvelope: 'rect' }).bandPath
  assert.notEqual(shortPulse, longPulse)
  assert.notEqual(hann, rect)
})

test('rectangular window renders a flat filled band as one closed polygon', () => {
  const preview = buildWaveformPreview({
    ...base,
    signalType: 'cw',
    transmitMode: 'single',
    pulseEnvelope: 'rect',
    pulseWidthMs: 100,
    pulseRepetitionMs: 1000,
  })
  // 只允许一个 M 起点，否则上下两边会分成两个子路径、填充成楔形。
  const moveCount = (preview.bandPath.match(/(?:^|\s)M\s/g) || []).length
  assert.equal(moveCount, 1)
  assert.ok(preview.bandPath.trim().endsWith('Z'))

  const tokens = preview.bandPath.split(' ').filter(Boolean)
  const points = []
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] === 'M' || tokens[index] === 'L') {
      points.push({ x: Number(tokens[index + 1]), y: Number(tokens[index + 2]) })
    }
  }
  // 脉冲前半段（矩形窗）上下沿应保持满幅，而不是逐渐收敛到中心。
  const early = points.filter(point => point.x < 30 + (252 - 30) * 0.2)
  assert.ok(early.length > 20)
  assert.ok(Math.min(...early.map(point => point.y)) < 14)
  assert.ok(Math.max(...early.map(point => point.y)) > 66)
})

test('time-domain waveform overlays a carrier inside the envelope', () => {
  const single = buildWaveformPreview({ ...base, signalType: 'cw', transmitMode: 'single', pulseEnvelope: 'rect' })
  assert.ok(single.carrierPath.startsWith('M '))
  // 单次脉冲：载波只有一个子路径。
  assert.equal((single.carrierPath.match(/(?:^|\s)M\s/g) || []).length, 1)

  const periodic = buildWaveformPreview({ ...base, signalType: 'cw', transmitMode: 'periodic' })
  // 周期脉冲：每个脉冲一个子路径。
  assert.ok((periodic.carrierPath.match(/(?:^|\s)M\s/g) || []).length >= 2)

  // 叠加载波应落在包络范围内。
  const ys = single.carrierPath.split(' ').filter(Boolean)
    .reduce((list, token, index, all) => {
      if (token === 'M' || token === 'L') list.push(Number(all[index + 2]))
      return list
    }, [])
  assert.ok(Math.min(...ys) >= 8 - 0.01)
  assert.ok(Math.max(...ys) <= 72 + 0.01)
})

test('spectrogram preview returns a normalized energy grid', () => {
  const grid = buildSpectrogramPreview(base)
  assert.equal(grid.values.length, grid.timeBins * grid.frequencyBins)
  for (const value of grid.values) {
    assert.ok(value >= 0 && value <= 1)
  }
  assert.ok(grid.maxHz > grid.minHz)
  assert.ok(grid.durationMs > 0)
  assert.match(grid.axisLabel, /kHz/)
})

test('spectrogram colors are valid rgb triples', () => {
  for (const value of [0, 0.25, 0.5, 0.75, 1]) {
    const color = spectrogramColor(value)
    assert.equal(color.length, 3)
    assert.ok(color.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255))
  }
})
