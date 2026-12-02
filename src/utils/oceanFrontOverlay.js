const TURBO_STOPS = Object.freeze([
  [0.00, [48, 18, 59]],
  [0.13, [67, 62, 167]],
  [0.25, [40, 125, 220]],
  [0.38, [26, 188, 180]],
  [0.50, [92, 222, 97]],
  [0.63, [202, 221, 53]],
  [0.75, [250, 161, 44]],
  [0.88, [226, 73, 35]],
  [1.00, [122, 4, 3]],
])

/** 海洋锋强度（通常为 ℃/km 量级）不可能达到该量级；更大的值视为陆地/缺测哨兵。 */
const OCEAN_FRONT_INVALID_ABS = 999

function isValidFrontValue(value) {
  return Number.isFinite(value) && Math.abs(value) < OCEAN_FRONT_INVALID_ABS
}

function finiteNumbers(values) {
  return Array.from(values || [], Number).filter(Number.isFinite)
}

function quantile(sorted, fraction) {
  if (!sorted.length) return 0
  const index = Math.max(0, Math.min(sorted.length - 1, (sorted.length - 1) * fraction))
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  const weight = index - lower
  return sorted[lower] * (1 - weight) + sorted[upper] * weight
}

export function oceanFrontColor(value, min, max, alpha = 220) {
  const t = Math.max(0, Math.min(1, (Number(value) - min) / Math.max(1e-12, max - min)))
  let right = TURBO_STOPS.findIndex(stop => stop[0] >= t)
  if (right <= 0) right = 1
  const [t0, c0] = TURBO_STOPS[right - 1]
  const [t1, c1] = TURBO_STOPS[right]
  const mix = (t - t0) / Math.max(1e-12, t1 - t0)
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * mix),
    Math.round(c0[1] + (c1[1] - c0[1]) * mix),
    Math.round(c0[2] + (c1[2] - c0[2]) * mix),
    alpha,
  ]
}

export function normaliseOceanFrontGrid(payload) {
  const rows = Math.max(0, Math.trunc(Number(payload?.rows)))
  const cols = Math.max(0, Math.trunc(Number(payload?.cols)))
  const longitude = finiteNumbers(payload?.longitude)
  const latitude = finiteNumbers(payload?.latitude)
  // 陆地/缺测单元格可能是 null、NaN 或 9999 一类哨兵值。必须先把它们转成 NaN，
  // 否则会参与 2%/98% 分位统计，把真实的海洋锋数值整体压到色标最低端。
  const values = Array.from(payload?.strengthPerKm || [], raw => {
    if (raw == null || raw === '') return Number.NaN
    const value = Number(raw)
    return isValidFrontValue(value) ? value : Number.NaN
  })
  if (rows < 2 || cols < 2 || longitude.length !== cols || latitude.length !== rows || values.length !== rows * cols) {
    throw new Error('海洋锋响应网格尺寸不完整，无法生成球面贴图。')
  }
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!finite.length) throw new Error('海洋锋强度数组没有有效数值。')
  let min = quantile(finite, 0.02)
  let max = quantile(finite, 0.98)
  if (!(max > min)) {
    min = finite[0]
    max = finite.at(-1)
  }
  if (!(max > min)) max = min + 1
  return {
    rows, cols, longitude, latitude, values, min, max,
    west: Math.min(...longitude), east: Math.max(...longitude),
    south: Math.min(...latitude), north: Math.max(...latitude),
  }
}

export function buildOceanFrontImage(payload, documentRef = globalThis.document) {
  const grid = normaliseOceanFrontGrid(payload)
  if (!documentRef?.createElement) throw new Error('当前环境无法创建海洋锋贴图画布。')
  const canvas = documentRef.createElement('canvas')
  canvas.width = grid.cols
  canvas.height = grid.rows
  const context = canvas.getContext('2d')
  const image = context.createImageData(grid.cols, grid.rows)
  for (let row = 0; row < grid.rows; row++) {
    const canvasRow = grid.rows - 1 - row
    for (let col = 0; col < grid.cols; col++) {
      const value = grid.values[row * grid.cols + col]
      const offset = (canvasRow * grid.cols + col) * 4
      const rgba = Number.isFinite(value)
        ? oceanFrontColor(value, grid.min, grid.max)
        : [0, 0, 0, 0]
      image.data.set(rgba, offset)
    }
  }
  context.putImageData(image, 0, 0)
  return { ...grid, canvas, url: canvas.toDataURL('image/png') }
}
