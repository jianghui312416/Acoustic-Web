import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(
  new URL('../src/modules/acoustic/simulationControls.js', import.meta.url), 'utf8',
)
const sidebar = await readFile(
  new URL('../src/components/layout/AppSidebar.vue', import.meta.url), 'utf8',
)
const workspace = await readFile(
  new URL('../src/views/WorkspaceView.vue', import.meta.url), 'utf8',
)
const fieldView = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const runPanel = await readFile(
  new URL('../src/components/terrain/AcousticRunPanel.vue', import.meta.url), 'utf8',
)

test('仿真配置新增噪声模型、目标模型和空的 3D 模型', () => {
  assert.match(source, /export const NOISE_MODELS = Object\.freeze\(\[\s*Object\.freeze\(\{ id: 'wenz', label: 'Wenz 噪声谱模型' \}\),/)
  assert.match(source, /export const TARGET_MODELS = Object\.freeze\(\[\s*Object\.freeze\(\{ id: 'jomopans_echo', label: 'JOMOPANS_ECHO' \}\),/)
  assert.match(source, /export const MODEL_3D_OPTIONS = Object\.freeze\(\[\]\)/)
  assert.match(source, /noiseModel: 'wenz'/)
  assert.match(source, /targetModel: 'jomopans_echo'/)
  assert.match(source, /model3d: ''/)
})

test('非法噪声/目标/3D 模型回退到默认值', () => {
  assert.match(source, /controls\.noiseModel = NOISE_MODELS\.some[\s\S]*?NOISE_MODELS\[0\]\.id/)
  assert.match(source, /controls\.targetModel = TARGET_MODELS\.some[\s\S]*?TARGET_MODELS\[0\]\.id/)
  assert.match(source, /controls\.model3d = MODEL_3D_OPTIONS\.some[\s\S]*?: ''/)
})

test('侧栏显示声场计算模型及新增三个下拉菜单', () => {
  assert.match(sidebar, /<span>声场计算模型<\/span>/)
  assert.match(sidebar, /<span>噪声模型<\/span>/)
  assert.match(sidebar, /<span>目标模型<\/span>/)
  assert.match(sidebar, /<span>3D模型<\/span>/)
  assert.match(sidebar, /v-for="item in noiseModels"/)
  assert.match(sidebar, /v-for="item in targetModels"/)
  assert.match(sidebar, /v-for="item in model3dOptions"/)
  assert.match(sidebar, /<option value="">（暂未设置）<\/option>/)
  assert.doesNotMatch(sidebar, /<span>仿真模型<\/span>/)
})

test('顶部示例运行与仿真配置运行使用不同区域来源', () => {
  assert.match(sidebar, /\$emit\('run', \{ source: 'example' \}\)/)
  assert.match(sidebar, /\$emit\('run', \{ source: 'configured' \}\)/)
  assert.match(workspace, /:run-source="runSource"/)
  assert.match(workspace, /runSource\.value = request\?\.source === 'configured'/)
  assert.match(fieldView, /function prepareTerrainRegionForRun\(source\)/)
  assert.match(fieldView, /const configuredFieldRadiusKm = Number\(calcParams\.value\.range\) \* 1\.852/)
  assert.match(fieldView, /\? configuredFieldRadiusKm \* 4/)
  assert.match(fieldView, /squareTerrainBounds\(center, sceneSpanKm\)/)
  assert.match(fieldView, /terrainSceneBounds\.value = \{ \.\.\.targetBounds \}/)
  assert.match(fieldView, /const activeSceneBounds = terrainSceneBounds\.value \|\| globeSelection\.value/)
  assert.match(fieldView, /prepareTerrainRegionForRun\(props\.runSource\)/)
})

test('声场胶囊重新运行保留当前场景区域', () => {
  const rerun = fieldView.match(/function runTerrainField\(\) \{([\s\S]*?)\n\}/)?.[1] || ''
  assert.match(rerun, /submitCalculation\(\)/)
  assert.doesNotMatch(rerun, /pendingRun/)
  assert.doesNotMatch(rerun, /executeRunRequest/)
  assert.doesNotMatch(rerun, /prepareTerrainRegionForRun/)
})

test('声场胶囊修改经纬度时在组件和计算入口双重校验场景边界', () => {
  assert.match(runPanel, /terrainBoundsContainPoint\(props\.sceneBounds, coords\.lon, coords\.lat\)/)
  assert.match(fieldView, /function terrainRunCoordinates\(coords\)/)
  assert.match(fieldView, /terrainBoundsContainPoint\(terrainSceneBounds\.value, target\.lon, target\.lat\)/)
  assert.match(fieldView, /const target = terrainRunCoordinates\(coords\)/)
  assert.match(fieldView, /输入位置超出场景范围，须重新加载场景再尝试/)
})
