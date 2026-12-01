import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url),
  'utf8',
)
const rightClickBlock = source.slice(
  source.indexOf("if (!moved && mode === 'rotate'"),
  source.indexOf("if (!moved && mode === 'pan'"),
)

test('测量编辑下右键删除当前测量航线的最后一个点，而不是要求点中标记', () => {
  assert.match(rightClickBlock, /signalTransmissionControls\.receiverEditMode/)
  assert.match(rightClickBlock, /const activeRouteId = props\.activeReceiverId/)
  assert.match(rightClickBlock, /emit\('receiver-delete', activeRouteId\)/)
  assert.match(rightClickBlock, /receiverEditing\.value = false/)
  assert.match(rightClickBlock, /receiverAnchor\.value = null/)
  // 不再依赖右键是否命中某个测量点。
  assert.doesNotMatch(rightClickBlock, /const receiverHit = pickReceiverMarker\(event\)/)
})

test('测量航线录入中右键撤销最后一个测量航迹点', () => {
  assert.match(rightClickBlock, /signalTransmissionControls\.showReceiver/)
  assert.match(rightClickBlock, /undoLastMeasurementPoint\(\)/)
})

test('测量编辑优先于航线编辑处理右键撤销', () => {
  const receiverIndex = rightClickBlock.indexOf('signalTransmissionControls.receiverEditMode')
  const routeIndex = rightClickBlock.indexOf('signalTransmissionControls.routeEditMode')
  assert.ok(receiverIndex >= 0)
  assert.ok(routeIndex > receiverIndex)
  assert.match(
    rightClickBlock.slice(receiverIndex, routeIndex),
    /emit\('receiver-delete', activeRouteId\)[\s\S]*?return/,
  )
})
