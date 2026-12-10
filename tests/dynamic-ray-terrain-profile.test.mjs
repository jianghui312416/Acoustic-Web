import assert from 'node:assert/strict'
import test from 'node:test'

class EllipsoidTerrainProvider {}

globalThis.window = {
  GeoVis: {
    Math: {
      toRadians: value => (Number(value) * Math.PI) / 180,
      toDegrees: value => (Number(value) * 180) / Math.PI,
    },
    EllipsoidTerrainProvider,
    Cartographic: {
      fromDegrees: (longitude, latitude) => ({ longitude, latitude }),
    },
    sampleTerrainMostDetailed: async (_provider, positions) =>
      positions.map((position, index) => ({ ...position, height: -50 - index })),
  },
}

const { maskVolumeByTerrain, sampleTerrainProfile } = await import('../src/sdk/terrainVolumeMask.js')

test('samples a finite terrain profile from source to arrow range', async () => {
  const profile = await sampleTerrainProfile(
    { availability: {} },
    {
      sourceLon: 116,
      sourceLat: 16,
      bearingDeg: 90,
      rangeM: 1852,
      spacingM: 500,
      minSamples: 8,
      maxSamples: 32,
    }
  )

  assert.equal(profile.distanceM.length, 8)
  assert.equal(profile.distanceM[0], 0)
  assert.equal(profile.distanceM.at(-1), 1852)
  assert.deepEqual(profile.elevationM, [-50, -51, -52, -53, -54, -55, -56, -57])
  assert.equal(profile.source, 'GeoVis.sampleTerrainMostDetailed')
})

test('does not sample an ellipsoid-only terrain provider', async () => {
  const profile = await sampleTerrainProfile(
    new EllipsoidTerrainProvider(),
    { sourceLon: 116, sourceLat: 16, bearingDeg: 90, rangeM: 1852 }
  )
  assert.equal(profile, null)
})

test('volume mask consumes backend GEBCO columns and keeps land blocking continuous', async () => {
  const texture = {
    width: 3,
    height: 1,
    depth: 2,
    depthValues: [10, 200],
    data: new Uint8Array(3 * 1 * 2 * 4).fill(255),
    terrainElevationM: new Float32Array([-100, 1, -900]),
    terrainLandMask: new Uint8Array([0, 1, 0]),
    wedgeMeta: {
      sourceLon: 0,
      sourceLat: 0,
      angleMin: 90,
      angleMax: 90,
      pathMinM: 0,
      pathMaxM: 2000,
    },
  }
  const result = await maskVolumeByTerrain(texture, null)

  assert.equal(result.source, 'backend-GEBCO-bilinear-450m')
  assert.equal(result.spacingM, 450)
  assert.equal(result.sourceOnLand, false)
  assert.ok(result.landColumns >= 1)
  assert.equal(texture.data[((0 * 1 + 0) * 3 + 2) * 4 + 3], 0)
})
