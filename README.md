# 海洋声场分析前端

基于 Vue 3、Vite、ECharts 和 Cesium/GeoVis 的海洋声场分析前端。

## 开发与验证

```bash
npm install
copy .env.example .env.local
npm run dev
```

交付前执行：

```bash
npm run check
```

## 构建并交付到另一台电脑

```bash
npm run package:dist
```

`package:dist` 会执行 `vite build`，并在 `dist/` 中生成 `start.bat`。它只使用
Python 标准库托管前端静态文件，并打开 `http://127.0.0.1:8080`；不再加载
GEBCO、ERA5、HYCOM 文件，也不要求安装 h5py、numpy 或 netCDF4。

把整个 `dist/` 复制到另一台电脑即可启动前端。地形、风场、海流、认证与声场
计算等接口统一由 `VITE_PORTAL_API_URL`、`VITE_GEBCO_URL`、
`VITE_ERA5_WIND_URL`、`VITE_HYCOM_CURRENT_URL` 指向的 Acoustic-Backend 提供。
这些 `VITE_` 地址在构建时写入产物，因此修改地址后需要重新构建。

## 目录职责

```text
src/
├─ api/                 通用网络层和各业务领域接口
├─ components/
│  └─ layout/           顶部导航、左侧子模块导航等通用界面
├─ config/              模块目录、部署运行配置
├─ layouts/             应用外壳
├─ modules/             复杂业务模块的数据模型与专属逻辑
├─ plugins/             第三方库的按需注册与统一初始化
├─ sdk/                 声场解析与 Cesium 渲染能力
├─ utils/               无界面依赖的数据转换和辅助方法
└─ views/               一级业务视图
```

`App.vue` 只负责模块选择与视图装配，`ApplicationShell.vue` 负责通用布局，
`AcousticFieldView.vue` 负责水声传播业务。新增模块时不要继续把业务代码堆进
`App.vue` 或 `AcousticFieldView.vue`。

## 阵列信号多域联动

顶部选择“阵列信号”可进入时频域、波束域和声场态势的统一时间轴展示。模块默认
使用可重复的本地演示帧，因此后端未启动时也可直接查看完整联动效果。

如需接入 `SouthSea_SonarDetect.html` 使用的实时波束服务，在 `.env.local` 中配置：

```dotenv
VITE_ARRAY_FUSION_WS_URL=ws://127.0.0.1:8888/ws/array-fusion
```

实时帧兼容 `frame`、`t`、`az_true`、`az_peak`、`range_km`、`snr`、`detected`、
`event` 和 `curve` 字段，并使用 `frequencies_hz`、`spectrum_db` 绘制实时阵元时频图。
连接中断时界面自动回退至演示数据并定时重连。接口随 `backend_worker.py` 一起启动。

## 新增一级模块

1. 在 `src/views/` 新建业务视图，复杂模块可在 `src/modules/<module-name>/` 下组织专属组件与状态。
2. 在 `src/config/moduleCatalog.js` 登记模块、子模块和 `viewKey`。
3. 在 `src/App.vue` 的 `viewRegistry` 中登记 `viewKey` 与业务视图的对应关系。
4. 在 `src/api/` 下新增该业务领域的接口文件，复用 `httpClient.js`，不要在组件内直接调用 `fetch`。

## 新增现有模块的子模块

1. 在 `moduleCatalog.js` 对应模块的 `children` 中增加稳定的英文 `id` 和中文展示名。
2. 由对应业务视图接收 `activeSubmoduleId`，按 id 切换面板或功能组件。
3. 子模块包含独立表单、结果或状态时，创建独立 Vue 组件；不要只为了增加菜单项而创建空组件。

## 接口联调

复制 `.env.example` 为 `.env.local`，按环境设置：

```dotenv
VITE_PORTAL_API_URL=http://127.0.0.1:8888/
VITE_API_TIMEOUT_MS=120000
```

### 免登录模式

在前端 `.env.local` 中设置：

```dotenv
VITE_AUTH_ENABLED=false
```

页面将直接进入主界面，不显示登录、注册、个人中心和用户菜单；工作区记录保存在
当前浏览器。后端 `config/data_config.json` 的 `AUTH.enabled` 也需设为 `false`，
此时后端不会初始化认证数据库。修改 `VITE_` 配置后需要重启开发服务或重新构建。

环境地址不写进组件或提交到仓库。`api/httpClient.js` 处理网络、JSON 和超时，
`api/soundFieldApi.js` 处理声场门户的 SN、Plugin、ResultCode 和业务错误。

## 数字地球底图（卫星影像）

底图由 `src/config/baseMap.js` 统一解析，全部在 `.env.local` 里改，不需要动代码。

| `VITE_MAP_PROVIDER` | 说明 |
| --- | --- |
| `mapbox` | Mapbox Static Tiles，需要 `VITE_MAPBOX_TOKEN` |
| `maptiler` | MapTiler Maps，需要 `VITE_MAPTILER_KEY`，国内通常比 Mapbox 稳 |
| `arcgis` | ArcGIS World Imagery，免 Key（默认） |
| `osm` | OpenStreetMap 标准图 |
| `custom` | 使用 `VITE_BASE_MAP_URL` 的任意 XYZ 模板，模板里的 `{token}` 会替换成密钥 |
| `none` | 不加载底图 |

留空时自动判断：Mapbox token > MapTiler key > `VITE_BASE_MAP_URL` > ArcGIS。
地图都以 `ImageryLayer` 挂到 GeoVis 地球上，WGS84 与声源经纬度直接对齐。

### 换成 Google 地图那样的“卫星 + 地名”效果

1. 在 https://console.mapbox.com/account/access-tokens/ 创建一个公开 token（建议加 URL 限制）。
2. 在 `.env.local` 中设置：

```dotenv
VITE_MAP_PROVIDER=mapbox
VITE_MAPBOX_TOKEN=pk.你的公开token
VITE_MAPBOX_STYLE=satellite-streets-v12
VITE_BASE_MAP_MAX_LEVEL=18
```

3. 重启 `npm run dev`。

- `satellite-streets-v12`：卫星影像叠加国界、道路、地名注记，接近 Google 地图的卫星视图。
- `satellite-v9`：只要纯卫星影像，不要任何注记。
- MapTiler 对应 `VITE_MAPTILER_MAP_ID=hybrid`（卫星 + 注记）或 `satellite`（纯卫星）。

注意：

- `VITE_` 变量会被打进前端包，token 属于公开 token，务必在服务商控制台设置 URL 限制，不要放私有 token。
- 本地瓦片（`public/tiles*`）只有 0–7 级，继续用本地瓦片时保留 `VITE_BASE_MAP_MAX_LEVEL=7`；换成在线卫星要改成 18 或删掉，否则缩放会被卡在 7 级。
- 高德/腾讯是 GCJ-02 火星坐标，与声源经纬度会有偏移；需要精确对位请用 ArcGIS / Mapbox / MapTiler / 天地图。
- 天地图这类带 `tk` 参数的 WMTS，可写成 `custom` 模板并用 `{token}` 占位，密钥只放 `.env.local`。

## 区域地形与声场悬浮窗口

- 第一次点击地形图标自动加载当前声源附近的区域，左下角保留可移动、缩放选框的缩略图；右侧箭头可隐藏或恢复缩略图。
- 全球视图缩放到区域后显示红色选框：拖动框体只平移、不改变大小，拖拽角点/边可缩放；点击选框后在下方出现「加载」，点击后进入地形模式并加载所选区域。选框按屏幕像素工作，拖动时不会因透视产生尺寸变化；选区跨过 180° 经线或覆盖极区时会提示先转动地球到目标海域。
- 地形区域使用以选区左下角海面为原点的三条参考轴：经度、纬度方向和垂直向下的深度轴；每条轴 6 个刻度、无箭头，深度轴从海面 0 m 到区域最深点。
- 在地形模式继续向外滚轮，缩放到最小时地形整体淡出，数字地球先定位到同一区域再以该区域为中心飞回全球视角，避免突然跳回。缩回后关闭三维结果窗、隐藏声场体/二维投影/声线/图例，保持与首次进入页面一致的干净全球视图；此时不显示红框，继续放大到阈值后红框才出现在刚才的区域中心，点击红框或下方「加载」返回刚才的地形（保留原视角）。转动地球或拖动红框后转为新选区。
- 侧栏收起后保留运行、全球、地形、展开和模块图标。品牌与视图图标采用紧凑尺寸。
- 运行自动进入地形视图，使用现有三维计算接口；计算成功后，将真实 TL 数据按经纬度、距离、方位、深度投影在海底上方。拖动旋转，滚轮缩放。
- 声源上方菜单提供运行、二维声场、参数设置图标。参数窗口复用原有三维参数；最小化后保留顶部恢复按钮。
- 二维按钮同时打开可拖动的动态传播损失剖面和声速剖面，使用同一次计算的声线与 `reconstructDataVS` 数据。无数据时显示空态，不合成计算结果。
- 海底高程支持两种数据源，底部状态栏可运行时切换：`本地 GEBCO`（默认，读取本地 GEBCO 2026 NetCDF 子网格）和 `在线瓦片`（AWS Terrain Tiles，Terrarium 编码）。选择会记住在浏览器本地，也可用 `VITE_BATHYMETRY_SOURCE=local|online` 设置默认值。
- 两种数据源都返回有符号高程（负值表示海底），显示高程色标和悬停水深。服务失败时保留上次成功区域或显示重试提示，不将影像或模拟高程当作真实水深。
- 在线瓦片在开发环境通过 Vite `/bathy` 代理读取，生产环境直连公开服务，或通过 `VITE_BATHYMETRY_TILE_URL` 配置内部同格式瓦片服务。数据源归属链接显示在底部状态栏。地形和声场为带垂向夸张的透视展示，数值标签保留实际米数。

### 地形站点信息

在区域地形内部单击可选取站点；拖动仅旋转地形。信息卡显示水深、经纬度和取整风速，展开后显示详细风速、气象来向与降雨。卡片的运行按钮复用左侧运行流程，参数按钮将所选坐标载入现有三维参数窗口；噪声按钮暂为禁用占位。

站点数据通过 `GetEnvDataStation`（SN 22）获取，使用当前数据集和查询时间：`DT_ENV_10m_WIND_U`、`DT_ENV_10m_WIND_V`、`DT_ENV_RAIN`。风速为 U/V 合成值；降雨单位读取 `GetDataTypeMetaInfo`，累积量不冒充小时雨强。缺测和请求错误独立显示，不替换为零。后端须正确配置降雨对应的 NetCDF 变量和单位。

### 地形加载容错与默认取景

默认区域宽高约为声场直径的三倍，保留周围地形，不改变计算传播距离或压缩声场坐标。
地形请求在主图和缩略图之间共用最多 4 个并发连接；失败瓦片自动重试一次，区域仍失败则最多回退两级分辨率。
较低分辨率会在地形标题中标明。新区域未成功加载时不将新声场叠加到旧区域，避免裁剪后铺满旧选框。

## 全球风场（本机 ERA5）

数字地球右侧原来的 Windy 气象入口已替换为「风场」控制组件。风场是叠加在 GeoVis
地球上的 GPU 粒子图层，不再嵌入第二个 WebGL 地图，因此不会和数字地球争用
WebGL 上下文。

- 渲染引擎移植自 [hongfaqiu/cesium-wind-layer](https://github.com/hongfaqiu/cesium-wind-layer)
  （MIT），放在 `src/modules/wind/engine/`，保留 `WindLayer` 的参数命名；针对
  GeoVis 1.73 改写了着色器版本、深度遮挡和按需渲染逻辑。
- 数据直接读取本机 ERA5 10 m 风场 NetCDF（与天气和环境噪声使用同一批
  `ERA5-10m-*_ws.nc` 文件），取 `u10`/`v10`；按相机可见范围只请求当前
  bbox（含极区和边缘余量），整球视野用 2°，拉近后自动切到 1°/0.5°/0.25°，
  不再每次加载整球高分辨率网格。
- 服务端把区域网格裁剪出来，翻转为「南纬 → 北纬」；整球视图补齐 180° 接缝。
  相机移动结束后 0.7 s 才重新请求，避免拖动时抖动。
- 开发环境可由 Vite 中间件 `/api/era5/wind` 调用 Python/h5py 读取；发布后的
  `dist` 不再内置数据服务，由 Acoustic-Backend 统一提供该接口。
- 面板可切换 ERA5 时次（来自本机文件列表）、粒子数量、动画速度、拖尾长度和
  色标；网格精度随视野自动变化；图层关闭后停止连续渲染请求。

配置项（`.env.example` 末尾）：

```dotenv
# 本机 ERA5 10 m 风场目录
ERA5_WIND_DIR=D:\JD\HYdata
# 可选：读取 NetCDF 的 Python（需要 h5py/numpy）；留空复用 GEBCO_PYTHON
# ERA5_PYTHON=D:\Acoustic-Backend\.venv\Scripts\python.exe
# 前端风场接口，默认同源
VITE_ERA5_WIND_URL=/api/era5/wind
```

文件名需匹配 `ERA5-10m-YYYYMMDD_HH_0000_ws.nc`，文件内变量为 `u10`、`v10`。
发布环境的 ERA5 数据目录在 Acoustic-Backend 中配置。

地形缩略图里的 Windy 天气层未改动；本次只替换全球视图右侧的 Windy 面板。
