import test from 'node:test'
import assert from 'node:assert/strict'

import { normaliseSeaLevelAnomaly, seaLevelAnomalyColor } from '../src/utils/mesoscaleEddyOverlay.js'

test('中尺度涡响应整理为对称海面高度异常色标', () => {
  const grid = normaliseSeaLevelAnomaly({ seaLevelAnomaly: {
    rows: 2, cols: 3,
    longitude: [115, 116, 117], latitude: [15, 16],
    valuesM: [-0.2, -0.1, 0, 0.1, 0.2, null],
    time: '2025-01-02 12:00:00',
  } })
  assert.equal(grid.values.length, 6)
  assert.ok(Number.isNaN(grid.values[5]))
  assert.ok(grid.amplitude > 0)
  assert.equal(grid.time, '2025-01-02 12:00:00')
})

test('负异常映射为蓝色，正异常映射为红色', () => {
  const cold = seaLevelAnomalyColor(-1, 1)
  const warm = seaLevelAnomalyColor(1, 1)
  assert.ok(cold[2] > cold[0])
  assert.ok(warm[0] > warm[2])
})
