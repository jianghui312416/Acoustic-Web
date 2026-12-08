import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import {
  fieldOuterBoundarySamples,
  splitSweptBoundarySamples,
  sweptPd50BoundarySamples,
} from '../src/utils/terrainScene.js'

const terrainSceneSource = await readFile(new URL('../src/utils/terrainScene.js', import.meta.url), 'utf8')

function fieldFrom(values, { pd = true } = {}) {
  return {
    signalExcess: true,
    signalExcessPd: pd,
    grid: {
      sector: values.length,
      row: values[0].length,
      col: values[0][0].length,
      distance: [0, 100, 200, 300],
    },
    at(sector, depth, radial) {
      return values[sector][depth][radial]
    },
  }
}

test('单个三色声场按每个方位提取 Pd50 最外边界', () => {
  const field = fieldFrom([
    [[90, 80, 55, 40], [85, 70, 45, 30]],
    [[90, 45, 30, 20], [80, 60, 40, 10]],
  ])

  const samples = fieldOuterBoundarySamples(field, { pdThreshold: 50 })

  assert.deepEqual(samples.map(sample => sample.radiusM), [200, 100])
})

test('航迹切面指定一个方位时只产生一个 Pd50 外边界点', () => {
  const field = fieldFrom([
    [[90, 80, 55, 40], [85, 70, 45, 30]],
    [[90, 45, 30, 20], [80, 60, 40, 10]],
  ])

  const samples = fieldOuterBoundarySamples(field, {
    sectorIndices: [1],
    pdThreshold: 50,
  })

  assert.deepEqual(samples, [{ sectorIndex: 1, distanceIndex: 1, radiusM: 100 }])
})

test('SE 数据以 Pd50 等价的 SE=0 提取外边界', () => {
  const field = fieldFrom([
    [[8, 3, 0, -2], [6, 2, -1, -4]],
  ], { pd: false })

  const samples = fieldOuterBoundarySamples(field, { pdThreshold: 50, sigma: 6 })

  assert.equal(samples[0].radiusM, 200)
})

test('四个计算方位之间密集扫掠为 Pd50 闭合曲线而不是菱形', () => {
  const values = Array.from({ length: 4 }, (_, sector) => [
    [60, 70, 80 + sector * 2, 100],
    [62, 72, 82 + sector * 2, 102],
  ])
  const field = {
    grid: {
      sector: 4,
      row: 2,
      col: 4,
      distance: [0, 100, 200, 300],
      depth: [0, 50],
      compassBearings: [0, 90, 180, 270],
    },
    at(sector, depth, radial) { return values[sector][depth][radial] },
    isBelowSeabed() { return false },
  }

  const samples = sweptPd50BoundarySamples(field, {
    offset: 85,
    low: 0,
    high: 50,
    angularStepDeg: 2.5,
  })

  assert.ok(samples.length >= 140, `expected a dense swept ring, got ${samples.length}`)
  assert.equal(new Set(samples.map(sample => sample.sectorIndex)).size, 4)
  assert.ok(samples.some(sample => sample.fraction > 0 && sample.fraction < 1))
  assert.deepEqual(splitSweptBoundarySamples(samples).map(segment => segment.closed), [true])
})

test('缺少 Pd50 的角度会断开外边界且不强制闭合', () => {
  const samples = [
    { sampleIndex: 0, totalSampleCount: 8 },
    { sampleIndex: 1, totalSampleCount: 8 },
    { sampleIndex: 4, totalSampleCount: 8 },
    { sampleIndex: 5, totalSampleCount: 8 },
  ]

  const segments = splitSweptBoundarySamples(samples)

  assert.equal(segments.length, 2)
  assert.ok(segments.every(segment => segment.closed === false))
})

test('开启或关闭信号余量时从同一 TL 得到完全相同的 Pd50 外边界', () => {
  const tlField = {
    grid: {
      sector: 4,
      row: 1,
      col: 4,
      distance: [0, 100, 200, 300],
      depth: [20],
      compassBearings: [0, 90, 180, 270],
    },
    at(sector, depth, radial) { return [60, 70, 82 + sector, 100][radial] },
    isBelowSeabed() { return false },
  }
  const pdField = Object.create(tlField)
  pdField.signalExcess = true
  pdField.signalExcessPd = true
  pdField.at = (sector, depth, radial) => (
    tlField.at(sector, depth, radial) <= 85 ? 75 : 25
  )

  const options = { offset: 85, low: 20, high: 20 }
  const normalSamples = sweptPd50BoundarySamples(tlField, options)
  const signalExcessSamples = sweptPd50BoundarySamples(pdField, options)

  assert.deepEqual(signalExcessSamples, normalSamples)
})

test('距离环不再按声源绘制四个同心圆', () => {
  assert.doesNotMatch(terrainSceneSource, /for \(const fraction of \[\.25, \.5, \.75, 1\]\)/)
  assert.match(terrainSceneSource, /const ringPd = controls\.rangeRingPd/)
  assert.match(terrainSceneSource, /sweptPd50BoundarySamples/)
  assert.match(terrainSceneSource, /每个 1 海里\/0\.1 海里切面只贡献一个 Pd50 最外点/)
  assert.match(terrainSceneSource, /'Pd 50% 外边界'/)
})
