/**
 * 地形 WebGL 体渲染队列规划。
 *
 * 区域地形视图会同时用 GPU 光线步进绘制「当前声场」和所有可见历史声场。
 * 完整传输链路复用航迹点归档声场时，当前声场会把归档层的 texture 直接设为
 * `terrainTexture`，于是 current 与某个历史层持有**同一个纹理对象**。同一体纹理：
 *
 *  - 只能在 GPU 队列中出现一次，否则会被重复积分、透明度翻倍；
 *  - 一旦由 GPU 绘制，Canvas 就不能再按历史层 id 画一遍面片，否则块状面片会
 *    重新叠在光线步进体上，看起来就像该声场退回了 Canvas 渲染。
 *
 * 本模块只做纯数据规划，便于单元测试；实际 GPU 上传与 Canvas 跳过由调用方完成。
 */

/**
 * 规划 GPU 体渲染条目。
 *
 * @param {object} options
 * @param {object|null} options.currentVolume 当前声场的体纹理（未解码时为 null）
 * @param {Array<object>} [options.layers] 历史声场图层，元素含 { id, texture, visible }
 * @param {string} [options.activeLayerId] 方向方位线 / 剖切所属声场 id；'current' 表示当前声场
 * @param {boolean} [options.clipBody] 是否开启体裁剪
 * @param {number} [options.clipAzimuthDeg] 缺省裁剪方位（内部角，正东 0°、逆时针）
 * @param {Map<string, number>} [options.clipAzimuthById] 各声场体自己的裁剪方位
 * @returns {{
 *   entries: Array<{ id: string, volume: object, clip: boolean, clipAzimuthDeg: number }>,
 *   dedupedLayerIds: Array<string>,
 *   primaryOwnerId: string|null,
 *   sharedLayerId: string|null,
 * }}
 */
export function planTerrainVolumeEntries({
  currentVolume = null,
  currentSource = null,
  layers = [],
  activeLayerId = 'current',
  clipBody = false,
  clipAzimuthDeg = 0,
  clipAzimuthById = null,
} = {}) {
  const resolveClipAzimuth = (id) => {
    const fallback = Number.isFinite(Number(clipAzimuthDeg)) ? Number(clipAzimuthDeg) : 0
    if (!clipAzimuthById || typeof clipAzimuthById.get !== 'function') return fallback
    const value = clipAzimuthById.get(String(id))
    return Number.isFinite(Number(value)) ? Number(value) : fallback
  }
  const entries = []
  // 体纹理 → 在 GPU 队列中代表该纹理的条目 id。
  const volumeOwners = new Map()
  // 与已登记条目共用纹理、需要由 Canvas 跳过的历史层 id。
  const dedupedLayerIds = []
  const visibleLayers = (Array.isArray(layers) ? layers : []).filter(
    layer => layer && layer.visible !== false && layer.texture?.data,
  )
  // 当前声场与某个历史层共用纹理时，由该历史层代表这份体：它的 id 才是方向
  // 方位线 / 剖切的目标，裁剪应继续作用在同一个体上。
  const sharedLayer = currentVolume
    ? visibleLayers.find(layer => layer.texture === currentVolume && layer.allowSharedTexture !== true) || null
    : null
  if (currentVolume && !sharedLayer) {
    volumeOwners.set(currentVolume, 'current')
    entries.push({
      id: 'current',
      volume: currentVolume,
      // 播放中当前声场可以在两个航迹点之间平移，而体纹理仍复用同一个 GPU 资源。
      source: currentSource || null,
      // 裁剪体是全局开关，所有声场体都沿各自方向线裁剪。
      clip: clipBody,
      clipAzimuthDeg: resolveClipAzimuth('current'),
      sliceBearingDeg: currentSource?.sliceBearingDeg == null
        ? null
        : (Number.isFinite(Number(currentSource.sliceBearingDeg))
          ? Number(currentSource.sliceBearingDeg)
          : null),
      halfSpaceSide: Number(currentSource?.halfSpaceSide) === -1 || Number(currentSource?.halfSpaceSide) === 1
        ? Number(currentSource.halfSpaceSide)
        : 0,
      renderOpacityScale: Number.isFinite(Number(currentSource?.renderOpacityScale))
        ? Math.max(0, Math.min(1, Number(currentSource.renderOpacityScale)))
        : 1,
      sliceThicknessM: Number.isFinite(Number(currentSource?.sliceThicknessM))
        ? Math.max(0, Number(currentSource.sliceThicknessM))
        : 0,
    })
  }
  for (const layer of visibleLayers) {
    const allowSharedTexture = layer.allowSharedTexture === true
    if (volumeOwners.has(layer.texture) && !allowSharedTexture) {
      if (layer.id != null) dedupedLayerIds.push(layer.id)
      continue
    }
    if (!volumeOwners.has(layer.texture)) volumeOwners.set(layer.texture, layer.id)
    const representsCurrent = currentVolume != null && layer.texture === currentVolume
    entries.push({
      id: layer.id,
      volume: layer.texture,
      // 多航线/航段播放时，历史层也可以带独立的实时声源位置。
      source: layer.source || null,
      detectionClassVisibility: layer.detectionClassVisibility || null,
      // 每个可见声场体都按自己的方向线裁剪；共用纹理的历史层代表当前声场时同样裁剪。
      clip: clipBody,
      clipAzimuthDeg: resolveClipAzimuth(
        representsCurrent && activeLayerId === 'current' ? 'current' : layer.id
      ),
      sliceBearingDeg: layer.sliceBearingDeg == null
        ? null
        : (Number.isFinite(Number(layer.sliceBearingDeg))
          ? Number(layer.sliceBearingDeg)
          : null),
      halfSpaceSide: Number(layer.halfSpaceSide) === -1 || Number(layer.halfSpaceSide) === 1
        ? Number(layer.halfSpaceSide)
        : 0,
      renderOpacityScale: Number.isFinite(Number(layer.renderOpacityScale))
        ? Math.max(0, Math.min(1, Number(layer.renderOpacityScale)))
        : 1,
      sliceThicknessM: Number.isFinite(Number(layer.sliceThicknessM))
        ? Math.max(0, Number(layer.sliceThicknessM))
        : 0,
    })
  }
  return {
    entries,
    dedupedLayerIds,
    primaryOwnerId: currentVolume ? volumeOwners.get(currentVolume) : null,
    sharedLayerId: sharedLayer?.id ?? null,
  }
}

/**
 * 根据 GPU 实际渲染成功的条目，计算 Canvas 需要跳过的体面片入口。
 *
 * 主声场可能由 `current` 条目绘制，也可能由共用同一纹理的历史层条目绘制，
 * 因此不能只看 `gpuLayerIds.includes('current')`。共用纹理的历史层如果 GPU
 * 没有画成，则须让 Canvas 只按主声场画一次，避免同一份体被画两遍。
 *
 * @param {object} options
 * @param {Array<string>} [options.gpuLayerIds] GPU 实际渲染的条目 id
 * @param {Array<string>} [options.dedupedLayerIds] 因共用纹理而未进入 GPU 队列的层 id
 * @param {string|null} [options.primaryOwnerId] 代表当前声场的条目 id
 * @param {string|null} [options.sharedLayerId] 与当前声场共用纹理的历史层 id
 * @returns {{ primaryRendered: boolean, skipLayerIds: Array<string> }}
 */
export function resolveTerrainVolumeSkips({
  gpuLayerIds = [],
  dedupedLayerIds = [],
  primaryOwnerId = null,
  sharedLayerId = null,
} = {}) {
  const renderedIds = new Set(Array.isArray(gpuLayerIds) ? gpuLayerIds : [])
  const primaryRendered = primaryOwnerId != null && renderedIds.has(primaryOwnerId)
  const skipLayerIds = [...renderedIds]
    .filter(id => id !== 'current')
    .concat(Array.isArray(dedupedLayerIds) ? dedupedLayerIds : [])
  if (sharedLayerId != null && !primaryRendered) skipLayerIds.push(sharedLayerId)
  return { primaryRendered, skipLayerIds }
}
