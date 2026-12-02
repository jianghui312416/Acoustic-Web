const DIVERGING_STOPS = Object.freeze([
  [0.00, [20, 52, 156]],
  [0.18, [34, 111, 210]],
  [0.36, [111, 177, 232]],
  [0.50, [235, 244, 247]],
  [0.64, [244, 169, 139]],
  [0.82, [211, 76, 62]],
  [1.00, [128, 0, 38]],
])

function quantile(sorted, fraction) {
  if (!sorted.length) return 0
  const position = Math.max(0, Math.min(sorted.length - 1, (sorted.length - 1) * fraction))
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  const weight = position - lower
  return sorted[lower] * (1 - weight) + sorted[upper] * weight
}

export function seaLevelAnomalyColor(value, amplitude, alpha = 218) {
  const t = Math.max(0, Math.min(1, 0.5 + Number(value) / Math.max(1e-12, 2 * amplitude)))
  let right = DIVERGING_STOPS.findIndex(stop => stop[0] >= t)
  if (right <= 0) right = 1
  const [t0, c0] = DIVERGING_STOPS[right - 1]
  const [t1, c1] = DIVERGING_STOPS[right]
  const mix = (t - t0) / Math.max(1e-12, t1 - t0)
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * mix),
    Math.round(c0[1] + (c1[1] - c0[1]) * mix),
    Math.round(c0[2] + (c1[2] - c0[2]) * mix),
    alpha,
  ]
}

export function normaliseSeaLevelAnomaly(payload) {
  const grid = payload?.seaLevelAnomaly
  const rows = Math.max(0, Math.trunc(Number(grid?.rows)))
  const cols = Math.max(0, Math.trunc(Number(grid?.cols)))
  const longitude = Array.from(grid?.longitude || [], Number).filter(Number.isFinite)
  const latitude = Array.from(grid?.latitude || [], Number).filter(Number.isFinite)
  const values = Array.from(grid?.valuesM || [], value => value == null ? Number.NaN : Number(value))
  if (rows < 2 || cols < 2 || longitude.length !== cols || latitude.length !== rows || values.length !== rows * cols) {
    throw new Error('中尺度涡响应缺少完整的海面高度异常网格。')
  }
  const absolute = values.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b)
  if (!absolute.length) throw new Error('海面高度异常网格没有有效数值。')
  const amplitude = Math.max(1e-6, quantile(absolute, 0.98))
  return {
    rows, cols, longitude, latitude, values, amplitude,
    west: Math.min(...longitude), east: Math.max(...longitude),
    south: Math.min(...latitude), north: Math.max(...latitude),
    time: String(grid?.time || ''),
  }
}

export function buildSeaLevelAnomalyImage(payload, documentRef = globalThis.document) {
  const grid = normaliseSeaLevelAnomaly(payload)
  if (!documentRef?.createElement) throw new Error('当前环境无法创建海面高度异常贴图。')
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
      image.data.set(
        Number.isFinite(value) ? seaLevelAnomalyColor(value, grid.amplitude) : [0, 0, 0, 0],
        offset,
      )
    }
  }
  context.putImageData(image, 0, 0)
  return { ...grid, canvas, url: canvas.toDataURL('image/png') }
}
