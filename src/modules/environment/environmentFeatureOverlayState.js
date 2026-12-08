/** 环境特征贴图与区域边界在组件卸载/切换视图后仍需保留的轻量状态。 */
export const environmentFeatureOverlayState = {
  oceanFront: null,
  mesoscaleEddy: null,
  boundary: null,
}

export function rememberOceanFrontOverlay(payload, bounds) {
  environmentFeatureOverlayState.oceanFront = { payload, bounds: bounds ? { ...bounds } : null }
}

export function rememberMesoscaleEddyOverlay(payload, bounds) {
  environmentFeatureOverlayState.mesoscaleEddy = { payload, bounds: bounds ? { ...bounds } : null }
}

export function rememberFeatureBoundary(bounds) {
  environmentFeatureOverlayState.boundary = bounds ? { ...bounds } : null
}

export function forgetOceanFrontOverlay() {
  environmentFeatureOverlayState.oceanFront = null
  if (!environmentFeatureOverlayState.mesoscaleEddy) environmentFeatureOverlayState.boundary = null
}

export function forgetMesoscaleEddyOverlay() {
  environmentFeatureOverlayState.mesoscaleEddy = null
  if (!environmentFeatureOverlayState.oceanFront) environmentFeatureOverlayState.boundary = null
}
