import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('dist 启动器只托管前端，不再打包本地地形与流场依赖', async () => {
  const source = await readFile(new URL('../scripts/package-dist.mjs', import.meta.url), 'utf8')
  assert.match(source, /python -m http\.server 8080/)
  assert.doesNotMatch(source, /copyFile\([\s\S]*serve_dist\.py/)
  assert.doesNotMatch(source, /copyFile\([\s\S]*hycom_current_server\.py/)
  assert.match(source, /rm\(path\.join\(dist, 'serve_dist\.py'\)/)
  assert.match(source, /不需要 h5py\/numpy\/netCDF4/)
})
