/**
 * Three.js AUV 实时三维渲染。
 *
 * 区域声场使用自绘 Canvas/WebGL 地形，没有 Cesium 场景和统一深度缓冲；
 * 这里用 Three.js 把 GLB 逐帧渲染成带光照/透视的透明画布，再由地形叠加层
 * 按声源投影位置合成。相比原来的离线精灵，模型会随航向和相机俯仰实时变化。
 */

let gltfLoaderPromise = null

async function getGltfLoader() {
  if (!gltfLoaderPromise) {
    gltfLoaderPromise = import('three/addons/loaders/GLTFLoader.js')
      .then(module => new module.GLTFLoader())
  }
  return gltfLoaderPromise
}

function disposeObject(root) {
  root.traverse(object => {
    if (object.geometry) object.geometry.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      if (material?.map) material.map.dispose()
      if (material) material.dispose()
    }
  })
}

/**
 * 创建可复用的 AUV 三维渲染器。
 * render() 返回透明 WebGL canvas，调用方立即 drawImage 合成。
 */
export async function createAuvModel3D(url, { size = 320 } = {}) {
  const [{ WebGLRenderer, Scene, PerspectiveCamera, Color, Box3, Vector3,
    AmbientLight, DirectionalLight, HemisphereLight }] = await Promise.all([
    import('three'),
  ])
  const loader = await getGltfLoader()
  const gltf = await loader.loadAsync(url)
  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(1)
  renderer.setSize(size, size, false)
  renderer.outputColorSpace = 'srgb'
  renderer.setClearColor(new Color(0x000000), 0)

  const scene = new Scene()
  const camera = new PerspectiveCamera(32, 1, 0.1, 1000)
  scene.add(new AmbientLight(0xffffff, 1.15))
  scene.add(new HemisphereLight(0xdff4ff, 0x10202c, 1.4))
  const keyLight = new DirectionalLight(0xffffff, 2.2)
  keyLight.position.set(4, 6, 5)
  scene.add(keyLight)
  const fillLight = new DirectionalLight(0x9bd8ff, 0.9)
  fillLight.position.set(-5, 2, -4)
  scene.add(fillLight)

  const model = gltf.scene
  const box = new Box3().setFromObject(model)
  const center = box.getCenter(new Vector3())
  const extent = box.getSize(new Vector3())
  model.position.sub(center)
  const maxDim = Math.max(extent.x, extent.y, extent.z) || 1
  const scale = 2.4 / maxDim
  model.scale.setScalar(scale)
  scene.add(model)

  const render = ({ headingDeg = 0, pitchDeg = 16, yawDeg = 0 } = {}) => {
    const heading = (Number(headingDeg) || 0) * Math.PI / 180
    const viewYaw = (Number(yawDeg) || 0) * Math.PI / 180
    const pitch = Math.max(-1.2, Math.min(1.2, (Number(pitchDeg) || 16) * Math.PI / 180))
    model.rotation.set(0, heading + Math.PI, 0)
    const distance = 7
    // 相机绕模型旋转，模拟地形视角的方位/俯仰。
    camera.position.set(
      Math.sin(viewYaw) * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance,
      Math.cos(viewYaw) * Math.cos(pitch) * distance,
    )
    camera.lookAt(0, 0, 0)
    renderer.render(scene, camera)
    return renderer.domElement
  }

  const dispose = () => {
    disposeObject(model)
    renderer.dispose()
  }

  return { render, dispose, domElement: renderer.domElement }
}
