import { access, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')

await access(path.join(dist, 'index.html')).catch(() => {
  throw new Error('未找到 dist/index.html，请先执行 npm run build')
})

// 地形、风场、海流均由 Acoustic-Backend 提供。清理旧版构建遗留的数据服务脚本，
// 避免前端启动器继续要求 GEBCO/ERA5/HYCOM 文件及 h5py/netCDF4 等依赖。
await Promise.all([
  rm(path.join(dist, 'serve_dist.py'), { force: true }),
  rm(path.join(dist, 'hycom_current_server.py'), { force: true }),
])

const startBat = [
  '@echo off',
  'cd /d "%~dp0"',
  'start "" "http://127.0.0.1:8080/"',
  'python -m http.server 8080 --bind 0.0.0.0',
  'pause',
  '',
].join('\r\n')
await writeFile(path.join(dist, 'start.bat'), startBat, 'utf8')

console.log('dist 已准备好，可整体复制到另一台电脑：')
console.log('  dist/start.bat       仅启动前端静态服务并打开浏览器')
console.log('  地形、ERA5 风场、HYCOM 海流及业务接口统一由 Acoustic-Backend 提供')
console.log('目标电脑只需 Python 标准库来启动前端，不需要 h5py/numpy/netCDF4 或本地数据文件。')
