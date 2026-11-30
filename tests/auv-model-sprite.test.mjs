import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { parseGlbTriangles } from '../src/utils/glbModelSprite.js'

const terrain = await readFile(
  new URL('../src/components/terrain/TerrainPreviewMode.vue', import.meta.url), 'utf8',
)
const view = await readFile(
  new URL('../src/views/AcousticFieldView.vue', import.meta.url), 'utf8',
)

test('AUV_Survey.glb 是可解析的 glTF 2.0 三角网格', async () => {
  const buffer = await readFile(new URL('../public/AUV_Survey.glb', import.meta.url))
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  const triangles = parseGlbTriangles(arrayBuffer)
  assert.ok(triangles.length > 1000, `三角面数量异常：${triangles.length}`)
  const zValues = triangles.flatMap(t => [t.az, t.bz, t.cz])
  const length = Math.max(...zValues) - Math.min(...zValues)
  // 模型长轴约 4.5 m，适合作为声场中心标记。
  assert.ok(length > 3 && length < 6, `模型长度异常：${length}`)
})

test('信号传输时在声场中心用 AUV 模型替代声源点', () => {
  assert.match(view, /const signalAuvMarkers = computed/)
  assert.match(view, /:auv-markers="signalPlaybackMode && signalPlaybackRoutes\.length \? signalAuvMarkers : \[\]"/)
  assert.match(view, /signalPlaybackPrimaryHeadingDeg/)
  assert.match(view, /for \(const state of signalPlaybackRoutes\.value\)/)
  assert.match(view, /signalRoutePositionAtTime\(state, localTime\)/)
  assert.match(view, /params\[position\.index\]\?\.sourceDepthM/)
  assert.match(view, /params\[position\.index \+ 1\]\?\.sourceDepthM/)
  assert.match(terrain, /const lengthPx = clamp\(40 \* ppm \* 8, 20, \d+\)/)
  assert.match(terrain, /auvMarkers: \{ type: Array, default: \(\) => \[\] \}/)
  assert.match(terrain, /loadModelSprite\('\/AUV_Survey\.glb'/)
  assert.match(terrain, /createAuvModel3D\('\/AUV_Survey\.glb'/)
  assert.match(terrain, /function drawAuvMarkers\(\)/)
  assert.match(terrain, /showSourceMarkers: !\(props\.auvMarkers\?\.length && \(auvModel3D\.value \|\| auvSprite\.value\)\)/)
  assert.match(terrain, /auv-canvas/)
  assert.match(terrain, /context\.drawImage\(sprite/)
  assert.match(terrain, /model3d\.render\(/)
})
