/**
 * 轻量 glTF/GLB 三角网格读取与 2D 精灵预渲染。
 *
 * 区域声场页面使用自绘 WebGL/Canvas 地形，不能直接挂 Cesium Model；这里把
 * AUV_Survey.glb 解析成三角面，离线投影成带简单明暗的透明 PNG 精灵，
 * 运行时只按航向旋转/缩放贴到声场中心，既用上真实模型又不增加逐帧 WebGL 负担。
 */

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

const COMPONENT_READERS = {
  5120: (view, offset) => view.getInt8(offset),
  5121: (view, offset) => view.getUint8(offset),
  5122: (view, offset) => view.getInt16(offset, true),
  5123: (view, offset) => view.getUint16(offset, true),
  5125: (view, offset) => view.getUint32(offset, true),
  5126: (view, offset) => view.getFloat32(offset, true),
}

const TYPE_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }

function readGlbChunks(arrayBuffer) {
  const view = new DataView(arrayBuffer)
  if (view.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('不是有效的 GLB 文件')
  }
  const totalLength = Math.min(view.byteLength, view.getUint32(8, true))
  let offset = 12
  let json = null
  let bin = null
  while (offset + 8 <= totalLength) {
    const chunkLength = view.getUint32(offset, true)
    const chunkType = view.getUint32(offset + 4, true)
    const start = offset + 8
    const end = Math.min(totalLength, start + chunkLength)
    if (chunkType === JSON_CHUNK) {
      const bytes = new Uint8Array(arrayBuffer, start, end - start)
      json = JSON.parse(new TextDecoder('utf-8').decode(bytes).replace(/\u0000+$/g, '').trim())
    } else if (chunkType === BIN_CHUNK) {
      bin = arrayBuffer.slice(start, end)
    }
    offset = start + chunkLength
  }
  if (!json) throw new Error('GLB 缺少 JSON 块')
  return { json, bin }
}

function readAccessor(json, bin, accessorIndex) {
  const accessor = json.accessors?.[accessorIndex]
  if (!accessor) return null
  const bufferView = json.bufferViews?.[accessor.bufferView]
  if (!bufferView) return null
  const reader = COMPONENT_READERS[accessor.componentType]
  if (!reader) return null
  const componentCount = TYPE_COMPONENTS[accessor.type] || 1
  const componentBytes = accessor.componentType === 5126 ? 4
    : accessor.componentType === 5125 ? 4
      : accessor.componentType === 5123 ? 2
        : 1
  const view = new DataView(bin)
  const base = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0)
  const stride = bufferView.byteStride || componentBytes * componentCount
  const values = new Float32Array(accessor.count * componentCount)
  for (let index = 0; index < accessor.count; index += 1) {
    const row = base + index * stride
    for (let component = 0; component < componentCount; component += 1) {
      values[index * componentCount + component] = reader(view, row + component * componentBytes)
    }
  }
  return { values, componentCount, count: accessor.count }
}

function readIndices(json, bin, accessorIndex) {
  const values = readAccessor(json, bin, accessorIndex)
  if (!values) return null
  return Uint32Array.from(values.values)
}

/**
 * 解析 GLB 为扁平三角面列表。当前使用场景的 GLB 没有节点变换，因此直接使用
 * mesh 顶点；若将来模型带 matrix/translation，需要在这里补节点变换。
 */
export function parseGlbTriangles(arrayBuffer) {
  const { json, bin } = readGlbChunks(arrayBuffer)
  if (!bin) throw new Error('GLB 缺少 BIN 块')
  const materials = json.materials || []
  const triangles = []
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if ((primitive.mode ?? 4) !== 4) continue
      const position = readAccessor(json, bin, primitive.attributes?.POSITION)
      if (!position) continue
      const normal = primitive.attributes?.NORMAL != null
        ? readAccessor(json, bin, primitive.attributes.NORMAL)
        : null
      const indices = primitive.indices != null
        ? readIndices(json, bin, primitive.indices)
        : null
      const material = materials[primitive.material] || {}
      const color = material.pbrMetallicRoughness?.baseColorFactor || material.baseColorFactor || [0.8, 0.8, 0.8, 1]
      const count = indices ? indices.length : position.count
      for (let index = 0; index + 2 < count; index += 3) {
        const ia = indices ? indices[index] : index
        const ib = indices ? indices[index + 1] : index + 1
        const ic = indices ? indices[index + 2] : index + 2
        const ax = position.values[ia * 3]
        const ay = position.values[ia * 3 + 1]
        const az = position.values[ia * 3 + 2]
        const bx = position.values[ib * 3]
        const by = position.values[ib * 3 + 1]
        const bz = position.values[ib * 3 + 2]
        const cx = position.values[ic * 3]
        const cy = position.values[ic * 3 + 1]
        const cz = position.values[ic * 3 + 2]
        // 面法向用于平直明暗；有顶点法向时取平均让曲面更平滑。
        let nx = 0
        let ny = 0
        let nz = 0
        if (normal) {
          for (const vertex of [ia, ib, ic]) {
            nx += normal.values[vertex * 3]
            ny += normal.values[vertex * 3 + 1]
            nz += normal.values[vertex * 3 + 2]
          }
        } else {
          nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
          ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
          nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        }
        const length = Math.hypot(nx, ny, nz) || 1
        triangles.push({
          ax, ay, az, bx, by, bz, cx, cy, cz,
          nx: nx / length, ny: ny / length, nz: nz / length,
          r: Number(color[0]) || 0.8,
          g: Number(color[1]) || 0.8,
          b: Number(color[2]) || 0.8,
          a: Number.isFinite(Number(color[3])) ? Number(color[3]) : 1,
        })
      }
    }
  }
  return triangles
}

/**
 * 把三角面离线渲染成透明精灵。模型 +Z 作为船头，投影到精灵 +X 方向，
 * 运行时再按屏幕航向旋转。
 */
export function renderModelSprite(triangles, options = {}) {
  const size = Math.max(64, Math.round(Number(options.size) || 320))
  const yaw = (Number(options.yawDeg) || 68) * Math.PI / 180
  const pitch = (Number(options.pitchDeg) || 16) * Math.PI / 180
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  const projectVertex = (x, y, z) => {
    // 绕 Y 轴旋转：模型 +Z 船头转到屏幕 +X 附近。
    const x1 = x * cosYaw + z * sinYaw
    const z1 = -x * sinYaw + z * cosYaw
    const y2 = y * cosPitch - z1 * sinPitch
    const depth = y * sinPitch + z1 * cosPitch
    return { x: x1, y: -y2, depth }
  }
  const faces = triangles.map(triangle => {
    const p0 = projectVertex(triangle.ax, triangle.ay, triangle.az)
    const p1 = projectVertex(triangle.bx, triangle.by, triangle.bz)
    const p2 = projectVertex(triangle.cx, triangle.cy, triangle.cz)
    const nx = triangle.nx * cosYaw + triangle.nz * sinYaw
    const nz = -triangle.nx * sinYaw + triangle.nz * cosYaw
    const ny = triangle.ny * cosPitch - nz * sinPitch
    const light = Math.max(0, -0.35 * nx + 0.62 * ny - 0.7 * nz)
    return {
      points: [p0, p1, p2],
      depth: (p0.depth + p1.depth + p2.depth) / 3,
      color: [triangle.r, triangle.g, triangle.b, triangle.a],
      shade: 0.48 + 0.52 * light,
    }
  })
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const face of faces) {
    for (const point of face.points) {
      if (point.x < minX) minX = point.x
      if (point.x > maxX) maxX = point.x
      if (point.y < minY) minY = point.y
      if (point.y > maxY) maxY = point.y
    }
  }
  const spanX = Math.max(1e-6, maxX - minX)
  const spanY = Math.max(1e-6, maxY - minY)
  const scale = (size * 0.9) / Math.max(spanX, spanY)
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return canvas
  faces.sort((left, right) => right.depth - left.depth)
  for (const face of faces) {
    const [red, green, blue, alpha] = face.color
    context.fillStyle = `rgba(${Math.round(red * 255 * face.shade)},${Math.round(green * 255 * face.shade)},${Math.round(blue * 255 * face.shade)},${alpha})`
    context.beginPath()
    face.points.forEach((point, index) => {
      const x = size / 2 + (point.x - centerX) * scale
      const y = size / 2 + (point.y - centerY) * scale
      if (index) context.lineTo(x, y)
      else context.moveTo(x, y)
    })
    context.closePath()
    context.fill()
  }
  return canvas
}

/** 加载并缓存 AUV 模型精灵；失败时返回 null，由调用方保留原来的点标记。 */
export async function loadModelSprite(url, options = {}) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`模型加载失败：HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  const triangles = parseGlbTriangles(buffer)
  if (!triangles.length) throw new Error('模型没有可用三角面')
  return renderModelSprite(triangles, options)
}
