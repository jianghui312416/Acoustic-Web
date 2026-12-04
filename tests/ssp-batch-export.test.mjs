import test from 'node:test'
import assert from 'node:assert/strict'

import { buildSspBatchExport } from '../src/utils/sspBatchExport.js'

test('scene sound-field export contains SSP, bathymetry, metadata and every azimuth', async () => {
  const field = {
    meta: { taskId: 'task-1' },
    grid: {
      sector: 2,
      row: 2,
      col: 2,
      distance: [0, 1000],
      depth: [0, 100],
      compassBearings: [0, 180],
    },
    tl: new Float32Array([60, 61, 62, 63, 70, 71, 72, 73]),
    bottom: [[-100, -110], [-100, -120]],
    soundProfile: { depth: [0, 100], speed: [1500, 1490] },
    stats: { validCount: 8 },
  }
  const blob = await buildSspBatchExport([
    { id: 'field-1', label: '声场 1', field, params: { frequency: 100 }, source: { lon: 120, lat: 30 } },
  ])
  const archive = new TextDecoder().decode(await blob.arrayBuffer())

  assert.match(archive, /field-1\/ssp\.csv/)
  assert.match(archive, /field-1\/bathymetry\.csv/)
  assert.match(archive, /field-1\/sound_field_metadata\.json/)
  assert.match(archive, /field-1\/propagation_loss\/azimuth_0_00_deg\.csv/)
  assert.match(archive, /field-1\/propagation_loss\/azimuth_180_00_deg\.csv/)
})
