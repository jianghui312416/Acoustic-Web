const encoder = new TextEncoder()

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

function u16(value) {
  const bytes = new Uint8Array(2)
  new DataView(bytes.buffer).setUint16(0, value, true)
  return bytes
}

function u32(value) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value >>> 0, true)
  return bytes
}

function concat(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

async function compress(bytes) {
  if (typeof CompressionStream !== 'function') return { method: 0, bytes }
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    return { method: 8, bytes: new Uint8Array(await new Response(stream).arrayBuffer()) }
  } catch {
    return { method: 0, bytes }
  }
}

async function zipFiles(files) {
  const localParts = []
  const centralParts = []
  const stamp = dosDateTime()
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.name.replace(/\\/g, '/'))
    const source = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
    const packed = await compress(source)
    const checksum = crc32(source)
    const local = concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(packed.method), u16(stamp.time), u16(stamp.date),
      u32(checksum), u32(packed.bytes.length), u32(source.length), u16(name.length), u16(0), name,
    ])
    localParts.push(local, packed.bytes)
    centralParts.push(concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(packed.method), u16(stamp.time), u16(stamp.date),
      u32(checksum), u32(packed.bytes.length), u32(source.length), u16(name.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), name,
    ]))
    offset += local.length + packed.bytes.length
  }
  const central = concat(centralParts)
  const end = concat([
    u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(central.length), u32(offset), u16(0),
  ])
  return new Blob([...localParts, central, end], { type: 'application/zip' })
}

function csvValue(value, digits = 4) {
  const number = Number(value)
  return Number.isFinite(number) ? Number(number.toFixed(digits)).toString() : ''
}

function profileCsv(profile) {
  const depths = Array.isArray(profile?.depth) ? profile.depth : []
  const speeds = Array.isArray(profile?.speed) ? profile.speed : []
  const rows = ['depth_m,sound_speed_mps']
  for (let index = 0; index < Math.min(depths.length, speeds.length); index += 1) {
    rows.push(`${csvValue(depths[index], 3)},${csvValue(speeds[index], 4)}`)
  }
  return `\ufeff${rows.join('\r\n')}`
}

function tlCsv(field, sectorIndex) {
  const row = Number(field?.grid?.row) || 0
  const col = Number(field?.grid?.col) || 0
  const depths = field?.grid?.depth || []
  const ranges = field?.grid?.distance || []
  const lines = [`depth_m,${ranges.slice(0, col).map(value => `range_${csvValue(Number(value) / 1000, 4)}_km`).join(',')}`]
  for (let depthIndex = 0; depthIndex < row; depthIndex += 1) {
    const values = [csvValue(depths[depthIndex], 3)]
    const base = (sectorIndex * row + depthIndex) * col
    for (let rangeIndex = 0; rangeIndex < col; rangeIndex += 1) values.push(csvValue(field.tl?.[base + rangeIndex], 4))
    lines.push(values.join(','))
  }
  return `\ufeff${lines.join('\r\n')}`
}

function bathymetryCsv(field) {
  const ranges = Array.isArray(field?.grid?.distance) ? field.grid.distance : []
  const bearings = Array.isArray(field?.grid?.compassBearings) ? field.grid.compassBearings : []
  const bottom = Array.isArray(field?.bottom) ? field.bottom : []
  const sector = Number(field?.grid?.sector) || bottom.length
  const col = Number(field?.grid?.col) || ranges.length
  const lines = ['azimuth_deg,range_km,bottom_altitude_m,bottom_depth_m']
  for (let sectorIndex = 0; sectorIndex < sector; sectorIndex += 1) {
    const bearing = Number(bearings[sectorIndex] ?? (sectorIndex * 360) / Math.max(1, sector))
    for (let rangeIndex = 0; rangeIndex < col; rangeIndex += 1) {
      const altitude = Number(bottom?.[sectorIndex]?.[rangeIndex])
      lines.push([
        csvValue(bearing, 4),
        csvValue(Number(ranges[rangeIndex]) / 1000, 6),
        csvValue(altitude, 3),
        csvValue(Number.isFinite(altitude) && altitude < 0 ? -altitude : 0, 3),
      ].join(','))
    }
  }
  return `\ufeff${lines.join('\r\n')}`
}

function fieldMetadata(result) {
  const field = result.field || {}
  return {
    id: result.id,
    label: result.label,
    visible: result.visible !== false,
    source: result.source || null,
    parameters: result.params || {},
    response: field.meta || {},
    grid: field.grid || {},
    statistics: field.stats || {},
    files: {
      soundSpeedProfile: 'ssp.csv',
      bathymetry: 'bathymetry.csv',
      propagationLoss: 'propagation_loss/azimuth_<bearing>_deg.csv',
    },
  }
}

export async function buildSspBatchExport(results) {
  const files = []
  const manifest = { generatedAt: new Date().toISOString(), results: [] }
  for (const result of results) {
    const folder = String(result.id || 'ssp').replace(/[^a-zA-Z0-9_-]/g, '_')
    const field = result.field
    files.push({ name: `${folder}/ssp.csv`, data: profileCsv(field?.soundProfile || result.profile) })
    files.push({ name: `${folder}/parameters.json`, data: JSON.stringify(result.params || {}, null, 2) })
    files.push({ name: `${folder}/sound_field_metadata.json`, data: JSON.stringify(fieldMetadata(result), null, 2) })
    files.push({ name: `${folder}/bathymetry.csv`, data: bathymetryCsv(field) })
    const bearings = field?.grid?.compassBearings || []
    const sector = Number(field?.grid?.sector) || 0
    const azimuths = []
    for (let index = 0; index < sector; index += 1) {
      const bearing = Number(bearings[index] ?? (index * 360) / Math.max(1, sector))
      const tag = bearing.toFixed(2).replace('.', '_')
      files.push({ name: `${folder}/propagation_loss/azimuth_${tag}_deg.csv`, data: tlCsv(field, index) })
      azimuths.push(bearing)
    }
    manifest.results.push({
      id: result.id,
      label: result.label,
      visible: result.visible !== false,
      source: result.source || null,
      azimuths,
      parameters: result.params,
    })
  }
  files.unshift({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) })
  return zipFiles(files)
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
