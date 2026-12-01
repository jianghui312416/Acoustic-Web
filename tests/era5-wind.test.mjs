import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteConfig = await readFile(path.join(root, 'vite.config.js'), 'utf8')
const distServer = await readFile(path.join(root, 'scripts/serve_dist.py'), 'utf8')
const reader = await readFile(path.join(root, 'scripts/era5_wind_server.py'), 'utf8')
const store = await readFile(path.join(root, 'src/modules/wind/windFieldStore.js'), 'utf8')
const api = await readFile(path.join(root, 'src/api/era5WindApi.js'), 'utf8')
const panel = await readFile(path.join(root, 'src/components/wind/WindFieldPanel.vue'), 'utf8')
const globalWind = await readFile(path.join(root, 'src/components/wind/GlobalWindField.vue'), 'utf8')

test('风场入口已改为本机 ERA5，不再走 GFS', () => {
  assert.match(viteConfig, /localEra5WindPlugin/)
  assert.match(viteConfig, /\/api\/era5\/wind/)
  assert.doesNotMatch(viteConfig, /localGfsWindPlugin/)
  assert.match(distServer, /class Era5Wind/)
  assert.match(distServer, /\/api\/era5\/wind/)
  assert.doesNotMatch(distServer, /GFS_BASE|fetch_gfs_wind|gfs_cycles/)
  assert.match(store, /getEra5Wind/)
  assert.match(api, /\/api\/era5\/wind|era5WindUrl/)
  assert.match(panel, /ERA5 时次|flowKind\.timeLabel/)
  assert.match(panel, /本机 NetCDF|flowKind\.footer/)
})

test('ERA5 读取器使用 0.25° 全球网格并保留可用时次列表', () => {
  assert.match(reader, /ERA5-10m-\*_ws\.nc/)
  assert.match(reader, /u10/)
  assert.match(reader, /v10/)
  assert.match(reader, /availableTimes/)
  assert.match(reader, /np\.concatenate/)
  assert.match(reader, /\[::-1\]/)
})

test('本机存在 ERA5 文件时能读出全球风场网格', { skip: !existsSync('D:/JD/HYdata/ERA5-10m-20250102_12_0000_ws.nc') }, () => {
  const output = execFileSync(
    'python',
    [
      path.join(root, 'scripts/era5_wind_server.py'),
      '--dir', 'D:/JD/HYdata',
      '--time', '2025-01-02T12:00:00Z',
      '--resolution', '2',
    ],
    { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 }
  )
  const data = JSON.parse(output)
  assert.equal(data.width, 181)
  assert.equal(data.height, 91)
  assert.equal(data.validTime, '2025-01-02T12:00:00Z')
  assert.equal(data.bounds.west, -180)
  assert.equal(data.bounds.north, 90)
  assert.ok(Array.isArray(data.availableTimes) && data.availableTimes.length >= 1)
  assert.ok(data.u.length === data.v.length && data.u.length === 181 * 91)
  assert.ok(data.speedRange[1] > 0)
})

test('按视野 bbox 读取局部 ERA5 高分辨率网格', { skip: !existsSync('D:/JD/HYdata/ERA5-10m-20250102_12_0000_ws.nc') }, () => {
  const output = execFileSync(
    'python',
    [
      path.join(root, 'scripts/era5_wind_server.py'),
      '--dir', 'D:/JD/HYdata',
      '--bbox', '100,10,140,40',
      '--resolution', '0.25',
    ],
    { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 }
  )
  const data = JSON.parse(output)
  assert.equal(data.width, 161)
  assert.equal(data.height, 121)
  assert.deepEqual(data.bounds, { west: 100, east: 140, south: 10, north: 40 })
  assert.equal(data.resolutionDeg, 0.25)
  assert.equal(data.regional, true)
  assert.ok(data.u.length === 161 * 121)
})

test('前端按相机视野请求局部 ERA5 网格', () => {
  assert.match(globalWind, /computeViewRectangle/)
  assert.match(globalWind, /setWindViewport/)
  assert.match(globalWind, /resolutionDeg/)
  assert.match(store, /setWindViewport/)
  assert.match(store, /viewport/)
  assert.match(api, /bbox/)
})
