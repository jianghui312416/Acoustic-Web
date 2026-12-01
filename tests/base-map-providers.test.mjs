import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildTileUrl,
  tiandituTileTemplate,
} from '../src/config/baseMap.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFile(path.join(root, file), 'utf8')

test('天地图模板生成完整 WMTS KVP，并带子域名与编码后的 tk', () => {
  const url = tiandituTileTemplate({ key: 'a b', layer: 'img' })
  assert.match(url, /^https:\/\/\{s\}\.tianditu\.gov\.cn\/img_w\/wmts\?/)
  assert.match(url, /LAYER=img/)
  assert.match(url, /TILEMATRIXSET=w/)
  assert.match(url, /TILEMATRIX=\{z\}&TILEROW=\{y\}&TILECOL=\{x\}/)
  assert.match(url, /tk=a%20b$/)
  assert.equal(tiandituTileTemplate({ key: '' }), '')
})

test('天地图注记层复用同一模板，只是图层名不同', () => {
  const url = tiandituTileTemplate({ key: 'k', layer: 'cia', protocol: 'https', domain: 'tianditu.gov.cn' })
  assert.match(url, /cia_w\/wmts/)
  assert.match(url, /LAYER=cia/)
})

test('缩略图模板支持 {s} 子域名轮换', () => {
  const template = 'https://{s}.example.com/{z}/{x}/{y}.png'
  assert.equal(buildTileUrl(template, 3, 0, 0, ['t0', 't1']), 'https://t0.example.com/3/0/0.png')
  assert.equal(buildTileUrl(template, 3, 1, 0, ['t0', 't1']), 'https://t1.example.com/3/1/0.png')
})

test('源码支持天地图、tiles、tiles1、local 以及自定义服务', async () => {
  const source = await read('src/config/baseMap.js')
  for (const provider of ['tianditu', 'tiles', 'tiles1', 'local', 'custom']) {
    assert.match(source, new RegExp(`provider === '${provider}'`), `缺少 provider ${provider}`)
  }
  assert.match(source, /tianditu-imagery/)
  assert.match(source, /tianditu-label/)
  assert.match(source, /hasAlphaChannel/)
})

test('.env.example 记录本地瓦片与天地图配置项', async () => {
  const example = await read('.env.example')
  for (const key of [
    'VITE_TIANDITU_KEY',
    'VITE_TIANDITU_IMAGE_LAYER',
    'VITE_TIANDITU_LABEL_LAYER',
    'VITE_TILES_URL',
    'VITE_TILES1_URL',
    'VITE_LOCAL_TILE_URL',
    'VITE_LOCAL_TILE_MAX_LEVEL',
    'VITE_MAP_SUBDOMAINS',
  ]) {
    assert.match(example, new RegExp(`^${key}=`, 'm'), `缺少 ${key}`)
  }
})
