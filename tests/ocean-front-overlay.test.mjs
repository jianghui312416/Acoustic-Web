import test from 'node:test'
import assert from 'node:assert/strict'

import { normaliseOceanFrontGrid, oceanFrontColor } from '../src/utils/oceanFrontOverlay.js'

test('海洋锋响应整理为可贴到经纬矩形的规则网格', () => {
  const grid = normaliseOceanFrontGrid({
    rows: 2,
    cols: 3,
    longitude: [115, 116, 117],
    latitude: [15, 16],
    strengthPerKm: [0.01, 0.02, 0.03, 0.04, 0.05, 0.06],
  })
  assert.equal(grid.west, 115)
  assert.equal(grid.east, 117)
  assert.equal(grid.south, 15)
  assert.equal(grid.north, 16)
  assert.equal(grid.values.length, 6)
  assert.ok(grid.max > grid.min)
})

test('海洋锋色标由冷色连续映射到暖色', () => {
  const cold = oceanFrontColor(0, 0, 1)
  const hot = oceanFrontColor(1, 0, 1)
  assert.equal(cold.length, 4)
  assert.equal(cold[3], 220)
  assert.ok(cold[2] > cold[0])
  assert.ok(hot[0] > hot[2])
})

test('陆地 / 缺测哨兵值不参与海洋锋色标归一化', () => {
  const grid = normaliseOceanFrontGrid({
    rows: 2,
    cols: 3,
    longitude: [115, 116, 117],
    latitude: [15, 16],
    strengthPerKm: [9999, 0.01, 0.02, 9999, 0.03, 0.04],
  })
  assert.ok(Number.isNaN(grid.values[0]))
  assert.ok(Number.isNaN(grid.values[3]))
  // 色标范围只由真实海洋值决定，不能被陆地哨兵拉到 9999。
  assert.ok(grid.max < 1)
  assert.ok(grid.min < 0.02)
})

test('拒绝尺寸与强度数组不匹配的海洋锋响应', () => {
  assert.throws(() => normaliseOceanFrontGrid({
    rows: 2, cols: 2, longitude: [1, 2], latitude: [3, 4], strengthPerKm: [1],
  }), /网格尺寸不完整/)
})
