import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const controls = await readFile(
  new URL('../src/components/acoustic/SignalTransmissionControls.vue', import.meta.url), 'utf8',
)
const terrainScene = await readFile(
  new URL('../src/utils/terrainScene.js', import.meta.url), 'utf8',
)
const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)
const store = await readFile(
  new URL('../src/modules/acoustic/measurementPointStore.js', import.meta.url), 'utf8',
)

test('测量航迹与发射航线一样显示编号表格', () => {
  assert.match(controls, /aria-label="测量航迹列表"/)
  assert.match(controls, /测量 \{\{ index \+ 1 \}\}/)
  assert.match(controls, /measurementPoints\.length/)
  assert.match(controls, /v-for="\(point, index\) in measurementPoints"/)
  assert.match(controls, /测量点按编号顺序连成接收器移动航迹/)
  assert.match(store, /points: \[\]/)
  assert.match(store, /activeId: ''/)
})

test('测量点共享状态供侧栏表格和地形视图共同读取', () => {
  assert.match(view, /measurementPointState/)
  assert.match(view, /const measurementPoints = computed/)
  assert.match(view, /const activeMeasurementId = computed/)
})

test('地形上的测量点标记也显示测量1/2编号', () => {
  assert.match(terrainScene, /for \(const \[index, item\] of receiverList\.entries\(\)\)/)
  assert.match(terrainScene, /`测量\$\{index \+ 1\}`/)
})

test('相邻测量点连接成带方向箭头的接收器移动航迹', () => {
  assert.match(terrainScene, /const receiverTrackPoints = receiverList\.map/)
  assert.match(terrainScene, /receiverTrackPoints\.length > 1/)
  assert.match(terrainScene, /ctx\.setLineDash\(\[8, 5\]\)/)
  assert.match(terrainScene, /start\.x \+ dx \* 0\.58/)
})
