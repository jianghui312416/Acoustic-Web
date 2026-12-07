import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  offlineAisSnapshot,
  offlineForecastEnvironmentNoise,
  offlineRegionalEnvironmentNoise,
  offlineRegionalWeather,
} from '../src/mocks/offlineWeatherNoise.js'

test('离线天气噪声响应保持线上接口的48帧与频谱结构', () => {
  const ais = offlineAisSnapshot()
  const result = offlineForecastEnvironmentNoise({
    coordX: 121.5, coordY: 22.3, minFreq: 10, maxFreq: 100000, numPoints: 64, ais,
  })
  assert.equal(result.offline, true)
  assert.deepEqual(result.receiver, { longitude: 121.5, latitude: 22.3 })
  assert.equal(result.frames.length, 48)
  assert.equal(result.frequency_hz.length, 64)
  assert.equal(result.frames[0].varying_components_db.wind.length, 64)
  assert.equal(result.frames[0].varying_components_db.total.length, 64)
  assert.ok(result.frames.some(frame => Array.isArray(frame.varying_components_db.rain)))
  assert.equal(ais.vessels.length, 6)
})

test('离线区域天气与环境噪声网格字段兼容覆盖层', () => {
  const params = {
    bottomLeftX: 115.4, bottomLeftY: 15.4, topRightX: 116.6, topRightY: 16.6,
    forecastTime: '2026-10-30T12:00:00Z', minFreq: 100, maxFreq: 10000,
  }
  const weather = offlineRegionalWeather(params)
  const noise = offlineRegionalEnvironmentNoise(params)
  assert.equal(weather.grid.rows, weather.grid.latitudes.length)
  assert.equal(weather.grid.columns, weather.grid.longitudes.length)
  assert.equal(weather.data.wind_speed_mps.length, weather.grid.rows)
  assert.equal(noise.data.noise_level_db.length, weather.grid.rows)
  assert.equal(noise.data.noise_level_db[0].length, weather.grid.columns)
})

test('环境变量开关接入天气、AIS与区域接口', async () => {
  const api = await readFile(new URL('../src/api/soundFieldApi.js', import.meta.url), 'utf8')
  const config = await readFile(new URL('../src/config/runtimeConfig.js', import.meta.url), 'utf8')
  assert.match(config, /VITE_WEATHER_NOISE_MODE/)
  assert.match(api, /weatherNoiseMode\(\) === 'offline'/)
  assert.match(api, /offlineAisSnapshot/)
  assert.match(api, /offlineForecastEnvironmentNoise/)
  assert.match(api, /offlineRegionalWeather/)
  assert.match(api, /offlineRegionalEnvironmentNoise/)
})

test('固定离线响应保存在可直接替换的JSON文件中', async () => {
  const raw = await readFile(new URL('../src/mocks/data/weather-noise-response.json', import.meta.url), 'utf8')
  const snapshot = JSON.parse(raw)
  assert.equal(snapshot.forecast.hourly.wind10.length, 48)
  assert.equal(snapshot.forecast.hourly.rain.length, 48)
  assert.equal(snapshot.ais.vessels.length, snapshot.ais.vessel_count)
})
