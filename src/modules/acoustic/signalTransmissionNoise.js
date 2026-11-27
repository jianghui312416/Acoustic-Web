function finiteNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 已经是数组或 TypedArray 时保持引用，避免大缓冲被反复复制。 */
function numericSequence(value) {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return value
  return Array.from(value || [], Number)
}

export function forecastNoiseSpectrum(result, frameIndex, point = {}) {
  const frequencies = Array.from(result?.frequency_hz || [], Number)
  const frames = Array.isArray(result?.frames) ? result.frames : []
  if (frequencies.length < 2 || !frames.length) throw new Error('环境噪声响应缺少有效频谱。')
  const index = Math.max(0, Math.min(frames.length - 1, Math.round(Number(frameIndex) || 0)))
  const frame = frames[index]
  const psd = Array.from(frame?.varying_components_db?.total || [], Number)
  if (psd.length !== frequencies.length || !psd.every(Number.isFinite)) {
    throw new Error('环境噪声响应中的总噪声谱无效。')
  }
  const lon = finiteNumber(point.lon ?? point.longitude)
  const lat = finiteNumber(point.lat ?? point.latitude)
  return {
    frequency_hz: frequencies,
    psd_db: psd,
    model: String(result?.model || 'Wenz/天气环境噪声'),
    query_time: String(frame?.time || ''),
    lon,
    lat,
  }
}

export async function loadPositionNoiseSpectra(points, options = {}) {
  const analyse = options.analyse
  if (typeof analyse !== 'function') throw new Error('缺少环境噪声计算函数。')
  const ais = options.ais
  const frameIndex = Number(options.frameIndex) || 0
  const maximumFrequency = Math.max(20, Math.min(100000, Number(options.maximumFrequency) || 24000))
  const concurrency = Math.max(1, Math.min(6, Math.round(Number(options.concurrency) || 4)))
  const normalized = Array.from(points || [], point => ({
    lon: finiteNumber(point?.lon ?? point?.longitude),
    lat: finiteNumber(point?.lat ?? point?.latitude),
  }))
  if (normalized.some(point => point.lon === null || point.lat === null)) {
    throw new Error('环境噪声位置包含无效经纬度。')
  }
  const cache = new Map()
  const unique = []
  normalized.forEach(point => {
    const key = `${point.lon.toFixed(6)},${point.lat.toFixed(6)}`
    if (!cache.has(key)) {
      cache.set(key, null)
      unique.push({ ...point, key })
    }
  })
  let cursor = 0
  async function worker() {
    while (cursor < unique.length) {
      const item = unique[cursor]
      cursor += 1
      const result = await analyse({
        coordX: item.lon,
        coordY: item.lat,
        forecastHours: 48,
        minFreq: 10,
        maxFreq: maximumFrequency,
        numPoints: 512,
        ais,
      })
      cache.set(item.key, forecastNoiseSpectrum(result, frameIndex, item))
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()))
  return normalized.map(point => cache.get(`${point.lon.toFixed(6)},${point.lat.toFixed(6)}`))
}

/**
 * 后端时频矩阵的紧凑表示。
 *
 * `levels` 按「频率先行」存储：`levels[frequencyIndex * timeCount + timeIndex]`，
 * 与后端 psd_db 的 [频率][时间] 行结构一致，方便整行拷贝。缺失值写 NaN。
 * 不再预先生成逐点 `[t, f, level]` 三元组：300 s 连续缓冲区约 4800 列 × 128
 * 频率 = 61 万单元，逐点数组既占内存又会在每个播放帧制造大量 GC。
 */
function denseSpectrogramLevels(times, frequencies, rows) {
  const timeCount = times.length
  const frequencyCount = frequencies.length
  const levels = new Float32Array(timeCount * frequencyCount)
  levels.fill(Number.NaN)
  let minimum = Infinity
  let maximum = -Infinity
  for (let frequencyIndex = 0; frequencyIndex < frequencyCount; frequencyIndex += 1) {
    const row = rows?.[frequencyIndex]
    if (!Array.isArray(row)) continue
    const base = frequencyIndex * timeCount
    const limit = Math.min(row.length, timeCount)
    for (let timeIndex = 0; timeIndex < limit; timeIndex += 1) {
      const level = Number(row[timeIndex])
      if (!Number.isFinite(level)) continue
      levels[base + timeIndex] = level
      if (level < minimum) minimum = level
      if (level > maximum) maximum = level
    }
  }
  if (!Number.isFinite(minimum)) return { levels: new Float32Array(0), minDb: 0, maxDb: 1 }
  return {
    levels,
    minDb: Math.floor(minimum / 5) * 5,
    maxDb: Math.ceil(maximum / 5) * 5,
  }
}

export function backendSpectrogramMatrix(payload) {
  const times = numericSequence(payload?.time_s)
  const frequencies = numericSequence(payload?.frequency_hz)
  const rows = Array.isArray(payload?.psd_db)
    ? payload.psd_db
    : Array.isArray(payload?.dbfs_per_hz) ? payload.dbfs_per_hz : []
  if (!times.length || !frequencies.length || rows.length !== frequencies.length) {
    return { times: [], frequencies: [], levels: new Float32Array(0), minDb: 0, maxDb: 1 }
  }
  const { levels, minDb, maxDb } = denseSpectrogramLevels(times, frequencies, rows)
  if (!levels.length) {
    return { times: [], frequencies: [], levels: new Float32Array(0), minDb: 0, maxDb: 1 }
  }
  return {
    times,
    frequencies,
    continuous: Boolean(payload?.continuous),
    levels,
    minDb,
    maxDb,
  }
}

export function backendWaveformSeries(payload) {
  // 后端数组通常已经是等长、有限的普通数组。保持原引用可避免每个 chunk 都复制
  // 30 万个采样点；只有确实存在缺测/长度不一致时才逐点过滤。
  const rawTimes = numericSequence(payload?.time_s)
  const rawValues = numericSequence(payload?.values)
  const count = Math.min(rawTimes.length, rawValues.length)
  let clean = rawTimes.length === count && rawValues.length === count
  if (clean) {
    for (let index = 0; index < count; index += 1) {
      if (!Number.isFinite(rawTimes[index]) || !Number.isFinite(rawValues[index])) {
        clean = false
        break
      }
    }
  }
  if (clean) {
    return { times: rawTimes, values: rawValues, ...(payload?.continuous ? { continuous: true } : {}) }
  }
  const times = []
  const values = []
  for (let index = 0; index < count; index += 1) {
    const time = Number(rawTimes[index])
    const value = Number(rawValues[index])
    if (!Number.isFinite(time) || !Number.isFinite(value)) continue
    times.push(time)
    values.push(value)
  }
  return { times, values, ...(payload?.continuous ? { continuous: true } : {}) }
}

function repeatedWindowCycles(dataStart, dataEnd, currentTime, windowDuration, sampleStep = 0) {
  const period = Math.max(1e-9, dataEnd - dataStart + Math.max(0, sampleStep))
  const current = Math.max(0, Number(currentTime) || 0)
  const duration = Math.max(1e-6, Number(windowDuration) || 1)
  const windowStart = Math.max(0, current - duration)
  const windowEnd = windowStart + duration
  const firstCycle = Math.max(0, Math.floor((windowStart - dataEnd) / period))
  const lastCycle = Math.max(firstCycle, Math.ceil((current - dataStart) / period))
  return { period, current, duration, windowStart, windowEnd, firstCycle, lastCycle }
}

/** 升序数组中第一个 >= target 的下标（限定前 count 个元素）。 */
function lowerBoundIndex(values, target, count) {
  let lower = 0
  let upper = count
  while (lower < upper) {
    const middle = (lower + upper) >> 1
    if (values[middle] < target) lower = middle + 1
    else upper = middle
  }
  return lower
}

/** 升序数组中最后一个 <= target 的下标 + 1（限定前 count 个元素）。 */
function upperBoundIndex(values, target, count) {
  let lower = 0
  let upper = count
  while (lower < upper) {
    const middle = (lower + upper) >> 1
    if (values[middle] <= target) lower = middle + 1
    else upper = middle
  }
  return lower
}

/**
 * 将后端一次性分析块按播放时间组成滚动显示窗。超过分析块时循环使用后端块，
 * 前端只做截取与坐标重排，不生成新的声学数据。
 */
export function rollingBackendWaveformSeries(series, currentTime, windowDuration) {
  // 兼容普通数组与 TypedArray；两者都支持二分查找和 slice，不应每帧复制。
  const times = series?.times && typeof series.times.length === 'number' ? series.times : []
  const values = series?.values && typeof series.values.length === 'number' ? series.values : []
  const count = Math.min(times.length, values.length)
  if (count < 2) return { times: [], values: [], windowStartS: 0, windowEndS: Math.max(1e-6, Number(windowDuration) || 1) }
  const dataStart = times[0]
  const dataEnd = times[count - 1]
  const sampleStep = (dataEnd - dataStart) / Math.max(1, count - 1)
  const window = repeatedWindowCycles(dataStart, dataEnd, currentTime, windowDuration, sampleStep)
  if (series?.continuous) {
    // 连续信号的时间轴单调递增。300 s 缓冲最多约 36 万个采样点，逐点 map/filter
    // 会在每个播放帧产生数十万次分配；二分定位窗口后直接 slice 即可。
    const first = lowerBoundIndex(times, window.windowStart, count)
    const last = upperBoundIndex(times, window.current, count)
    return {
      times: times.slice(first, last),
      values: values.slice(first, last),
      windowStartS: window.windowStart,
      windowEndS: window.windowEnd,
    }
  }
  const output = []
  for (let cycle = window.firstCycle; cycle <= window.lastCycle; cycle += 1) {
    const offset = cycle * window.period
    for (let index = 0; index < count; index += 1) {
      const time = times[index] + offset
      if (time < window.windowStart - 1e-9 || time > window.current + 1e-9) continue
      output.push([time, values[index]])
    }
  }
  output.sort((left, right) => left[0] - right[0])
  return {
    times: output.map(item => item[0]),
    values: output.map(item => item[1]),
    windowStartS: window.windowStart,
    windowEndS: window.windowEnd,
  }
}

/**
 * 时频矩阵的源数据缓存。`matrix` 在一整个连续 chunk 生命周期内保持不变，
 * 因此只需在首个播放帧把后端 psd_db / 旧三元组整理成按频率先行的 Float32Array。
 */
const spectrogramSourceCache = new WeakMap()

function spectrogramSource(matrix) {
  if (!matrix || typeof matrix !== 'object') return null
  const cached = spectrogramSourceCache.get(matrix)
  if (cached) return cached
  const times = numericSequence(matrix.times)
  const frequencies = numericSequence(matrix.frequencies)
  const timeCount = times.length
  const frequencyCount = frequencies.length
  let levels = matrix.levels instanceof Float32Array ? matrix.levels : null
  if (!levels || levels.length !== timeCount * frequencyCount) {
    levels = new Float32Array(timeCount * frequencyCount)
    levels.fill(Number.NaN)
    for (const entry of matrix.data || []) {
      const timeIndex = Number(entry?.[0])
      const frequencyIndex = Number(entry?.[1])
      const level = Number(entry?.[2])
      if (!Number.isInteger(timeIndex) || timeIndex < 0 || timeIndex >= timeCount) continue
      if (!Number.isInteger(frequencyIndex) || frequencyIndex < 0 || frequencyIndex >= frequencyCount) continue
      if (!Number.isFinite(level)) continue
      levels[frequencyIndex * timeCount + timeIndex] = level
    }
  }
  const source = {
    times,
    frequencies,
    levels,
    timeCount,
    frequencyCount,
    dataStart: timeCount ? times[0] : 0,
    dataEnd: timeCount ? times[timeCount - 1] : 0,
    sampleStep: timeCount > 1 ? (times[timeCount - 1] - times[0]) / (timeCount - 1) : 1,
    continuous: Boolean(matrix.continuous),
  }
  spectrogramSourceCache.set(matrix, source)
  return source
}

/**
 * 按播放时间裁剪时频矩阵。
 *
 * 返回的 `levels` 同样是频率先行：`levels[f * width + t]`，缺失值 NaN。
 * 这样绘制时每行是连续内存，不再逐帧生成数万个 `[t, f, level]` 小数组。
 */
export function rollingBackendSpectrogramMatrix(matrix, currentTime, windowDuration) {
  const source = spectrogramSource(matrix)
  const sourceTimes = source?.times || []
  const frequencies = source?.frequencies || []
  const sourceLevels = source?.levels
  const empty = () => ({
    times: [],
    frequencies,
    levels: new Float32Array(0),
    minDb: Number(matrix?.minDb) || 0,
    maxDb: Number(matrix?.maxDb) || 1,
  })
  if (!source || sourceTimes.length < 2 || !frequencies.length || !sourceLevels?.length) return empty()
  const { dataStart, dataEnd, sampleStep, timeCount, frequencyCount, continuous } = source
  const window = repeatedWindowCycles(dataStart, dataEnd, currentTime, windowDuration, sampleStep)
  // 输出列数按“显示窗长 / 后端帧间隔”确定，避免把较短窗口稀疏映射到
  // 整个后端分析块宽度而产生规则透明竖列。
  const width = Math.max(2, Math.min(4096, Math.round(window.duration / Math.max(1e-9, sampleStep)) + 1))
  const times = Array.from({ length: width }, (_, index) => (
    window.windowStart + index / Math.max(1, width - 1) * window.duration
  ))
  // 后端为控制响应体积会把时频列抽取到最多 200 列。抽取后的时间轴可能由
  // 两种相邻步长交替组成，若再把原列四舍五入映射到等距画布，会发生两列
  // 撞到同一像素、另一像素无人填充的情况，表现为规则黑色竖线。这里改为
  // 逐个输出列反查最近的后端列，确保每个可见时间列都被完整填充。
  function nearestSourceIndex(absoluteTime) {
    const phase = ((absoluteTime - dataStart) % window.period + window.period) % window.period
    const localTime = continuous ? absoluteTime : dataStart + phase
    if (localTime >= dataEnd) {
      return localTime - dataEnd <= dataStart + window.period - localTime
        ? timeCount - 1
        : 0
    }
    let lower = 0
    let upper = timeCount - 1
    while (upper - lower > 1) {
      const middle = (lower + upper) >> 1
      if (sourceTimes[middle] <= localTime) lower = middle
      else upper = middle
    }
    return localTime - sourceTimes[lower] <= sourceTimes[upper] - localTime
      ? lower
      : upper
  }
  const rowIndices = new Int32Array(width).fill(-1)
  for (let timeIndex = 0; timeIndex < width; timeIndex += 1) {
    const time = times[timeIndex]
    if (time > window.current + 1e-9) continue
    if (continuous && (time < dataStart || time > dataEnd)) continue
    rowIndices[timeIndex] = nearestSourceIndex(time)
  }
  const levels = new Float32Array(width * frequencyCount)
  levels.fill(Number.NaN)
  for (let frequencyIndex = 0; frequencyIndex < frequencyCount; frequencyIndex += 1) {
    const sourceBase = frequencyIndex * timeCount
    const targetBase = frequencyIndex * width
    for (let timeIndex = 0; timeIndex < width; timeIndex += 1) {
      const sourceTimeIndex = rowIndices[timeIndex]
      if (sourceTimeIndex < 0) continue
      levels[targetBase + timeIndex] = sourceLevels[sourceBase + sourceTimeIndex]
    }
  }
  return {
    times,
    frequencies,
    levels,
    minDb: Number(matrix.minDb),
    maxDb: Number(matrix.maxDb),
  }
}
