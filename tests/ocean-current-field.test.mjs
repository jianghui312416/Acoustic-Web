import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFile(path.join(root, file), 'utf8')
const PYTHON = [
  'D:/Acoustic-Backend/.venv/Scripts/python.exe',
  'python',
].find((candidate) => candidate === 'python' || existsSync(candidate))
const CURRENT_FILE = 'D:/JD/HYdata/US058GCOM-OPSnce.espc-d-031-hycom_fcst_glby008_2025010212_t0000_u3z.nc'

test('前端提供本地 HYCOM 表层海流入口，并与风场共用流场引擎', async () => {
  const store = await read('src/modules/wind/windFieldStore.js')
  const api = await read('src/api/hycomCurrentApi.js')
  const panel = await read('src/components/wind/WindFieldPanel.vue')
  const vite = await read('vite.config.js')
  const serve = await read('scripts/serve_dist.py')

  assert.match(store, /getHycomCurrent/)
  assert.match(store, /FLOW_FIELD_KINDS/)
  assert.match(store, /fieldKind/)
  assert.match(store, /current:/)
  assert.match(api, /\/api\/hycom\/current|hycomCurrentUrl/)
  assert.match(panel, /setWindFieldKind/)
  assert.match(vite, /localHycomCurrentPlugin/)
  assert.match(vite, /\/api\/hycom\/current/)
  assert.match(serve, /\/api\/hycom\/current/)
  assert.match(serve, /hycom_current_server/)
})

test('海流读取器读取 water_u / water_v 表层并按 ERA5 同格式输出', async () => {
  const reader = await read('scripts/hycom_current_server.py')
  assert.match(reader, /water_u/)
  assert.match(reader, /water_v/)
  assert.match(reader, /depth/)
  assert.match(reader, /NATIVE_LAT_STEP|NATIVE_LON_STEP/)
  assert.match(reader, /normalized/)
  assert.match(reader, /speedRange/)
  assert.match(reader, /kind.*current|"kind": "current"/)
})

test('构造的区域海流网格尺寸、单位和表层信息正确', { skip: !existsSync(CURRENT_FILE) }, () => {
  const output = execFileSync(
    PYTHON,
    [
      path.join(root, 'scripts/hycom_current_server.py'),
      '--dir', 'D:/JD/HYdata',
      '--time', '2025-01-02T12:00:00Z',
      '--resolution', '2',
      '--bbox', '100,10,140,40',
    ],
    { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 }
  )
  const data = JSON.parse(output.replace(/^\uFEFF/, ''))
  assert.equal(data.error, undefined)
  assert.equal(data.kind, 'current')
  assert.equal(data.units, 'm/s')
  assert.equal(data.depthM, 0)
  assert.equal(data.width, 21)
  assert.equal(data.height, 16)
  assert.deepEqual(data.bounds, { west: 100, east: 140, south: 10, north: 40 })
  assert.ok(Array.isArray(data.u) && Array.isArray(data.v))
  assert.equal(data.u.length, data.v.length)
  assert.equal(data.u.length, data.width * data.height)
  assert.ok(data.speedRange[1] > 0)
  assert.ok(data.availableTimes.length >= 1)
  assert.ok(data.u.every((value) => Number.isFinite(value) && Math.abs(value) < 10))
})
