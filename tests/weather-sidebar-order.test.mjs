import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(
  new URL('../src/components/weather/WeatherNoiseSidebar.vue', import.meta.url), 'utf8',
)

test('海流在缩略图天气层上方，缩略图天气层在航迹点选择上方', () => {
  const current = source.indexOf('<span>海流</span>')
  const thumbnail = source.indexOf('<span>缩略图天气层</span>')
  const track = source.indexOf('<span>航迹点选择</span>')
  assert.ok(current >= 0)
  assert.ok(thumbnail > current)
  assert.ok(track > thumbnail)
})

test('海流/缩略图天气层/航迹点选择位于天气预报结果之外，加载失败也可操作', () => {
  const frameStart = source.indexOf('<template v-if="frame">')
  const frameEnd = source.indexOf('</template>', frameStart)
  assert.ok(frameStart > 0)
  assert.ok(frameEnd > frameStart)
  const beforeForecast = source.slice(0, frameStart)
  const afterForecast = source.slice(frameEnd)
  assert.doesNotMatch(beforeForecast, /<span>海流<\/span>/)
  assert.doesNotMatch(beforeForecast, /<span>缩略图天气层<\/span>/)
  assert.match(afterForecast, /<span>海流<\/span>/)
  assert.match(afterForecast, /<span>缩略图天气层<\/span>/)
  assert.match(afterForecast, /<span>航迹点选择<\/span>/)
})
