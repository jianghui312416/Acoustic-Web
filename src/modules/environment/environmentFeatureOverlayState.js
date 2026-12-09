import { reactive } from 'vue'

/** 环境特征贴图与区域边界在组件卸载/切换视图后仍需保留的轻量状态。 */
export const environmentFeatureOverlayState = reactive({
  oceanFront: null,
  mesoscaleEddy: null,
  boundary: null,
  selection: null,
  /** 场景模式中各环境特征图层的显隐开关。 */
  layers: {
    oceanFront: true,
    mesoscaleEddy: true,
  },
})

export function rememberFeatureSelection(selection) {
  environmentFeatureOverlayState.selection = selection ? {
    featureId: selection.featureId || '',
    mode: selection.mode || '',
    bounds: selection.bounds ? { ...selection.bounds } : null,
    form: selection.form ? { ...selection.form } : null,
  } : null
}

export function forgetFeatureSelection() {
  environmentFeatureOverlayState.selection = null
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
