/**
 * 风场粒子着色器。
 *
 * 移植自 hongfaqiu/cesium-wind-layer（MIT）的 GPU 粒子引擎，按本项目
 * GeoVis 1.73 的 GLSL 约定调整，并针对数字地球边界做了系统性修复：
 *
 * - 双线性插值按「数据最小经纬度」对齐网格，区域数据/负经度都正确；
 * - RK2 积分加入极区距离下限与单帧位移上限，避免极区放射状长刺；
 * - 重生撒点按 sin(lat) 面积加权，避免高纬度粒子过度聚集；
 * - 顶点着色器在地球轮廓附近收紧线长/线宽（limbFade），
 *   并在粒子背向相机、零风速、无效投影时直接隐藏；
 * - 线宽按「半宽 = lineWidth / 2」计算，修复线宽翻倍；
 * - 片元着色器用 fwidth 做边缘抗锯齿，并用 opacity / 彩色/单色模式
 *   让粒子图层与底图解耦；
 * - 屏幕圆盘裁剪改为「仅当地球投影圆盘有效时启用」，避免整层被误裁掉。
 */

export const calculateSpeedShader = /* glsl */ `
precision highp float;

uniform sampler2D U; // eastward wind (m/s)
uniform sampler2D V; // northward wind (m/s)
uniform sampler2D currentParticlesPosition; // (lon, lat)

uniform vec2 speedRange; // (min, max)
uniform vec2 dimension; // (lon, lat) grid size
uniform vec2 minimum; // minimum of each dimension
uniform vec2 maximum; // maximum of each dimension

uniform float speedScaleFactor;
uniform float frameRateAdjustment;

in vec2 v_textureCoordinates;

vec2 getInterval(vec2 maxValue, vec2 minValue, vec2 dim) {
  return (maxValue - minValue) / max(dim - 1.0, vec2(1.0));
}

vec2 mapPositionToNormalizedIndex2D(vec2 lonLat) {
  vec2 clamped = clamp(lonLat, minimum, maximum);
  vec2 interval = getInterval(maximum, minimum, dimension);
  vec2 index2D = (clamped - minimum) / interval;
  // 与上游一致：除以维度而不是维度-1，配合 NEAREST 采样取到正确的网格点。
  return index2D / dimension;
}

vec2 getWindComponents(vec2 lonLat) {
  vec2 normalizedIndex2D = mapPositionToNormalizedIndex2D(lonLat);
  float u = texture(U, normalizedIndex2D).r;
  float v = texture(V, normalizedIndex2D).r;
  return vec2(u, v);
}

vec2 bilinearInterpolation(vec2 lonLat) {
  vec2 interval = getInterval(maximum, minimum, dimension);
  // 相对 minimum 对齐网格，兼容区域数据（west 不是 0）和负经度。
  float lon0 = minimum.x + floor((lonLat.x - minimum.x) / interval.x) * interval.x;
  float lon1 = lon0 + interval.x;
  float lat0 = minimum.y + floor((lonLat.y - minimum.y) / interval.y) * interval.y;
  float lat1 = lat0 + interval.y;

  vec2 v00 = getWindComponents(vec2(lon0, lat0));
  vec2 v10 = getWindComponents(vec2(lon1, lat0));
  vec2 v01 = getWindComponents(vec2(lon0, lat1));
  vec2 v11 = getWindComponents(vec2(lon1, lat1));

  float s = clamp((lonLat.x - lon0) / interval.x, 0.0, 1.0);
  float t = clamp((lonLat.y - lat0) / interval.y, 0.0, 1.0);
  vec2 v0 = mix(v00, v10, s);
  vec2 v1 = mix(v01, v11, s);
  return mix(v0, v1, t);
}

vec2 lengthOfLonLat(vec2 lonLat) {
  // 米/度（WGS84 近似）。极区 lonLength → 0，必须限制下限。
  float latitude = radians(lonLat.y);
  float latLength = 111132.92
    - 559.82 * cos(2.0 * latitude)
    + 1.175 * cos(4.0 * latitude)
    - 0.0023 * cos(6.0 * latitude);
  float lonLength = 111412.84 * cos(latitude)
    - 93.5 * cos(3.0 * latitude)
    + 0.118 * cos(5.0 * latitude);
  return vec2(max(abs(lonLength), 1.0), max(abs(latLength), 1.0));
}

vec2 convertSpeedUnitToLonLat(vec2 lonLat, vec2 speed) {
  vec2 lonLatLength = lengthOfLonLat(lonLat);
  return vec2(speed.x / lonLatLength.x, speed.y / lonLatLength.y);
}

vec2 calculateSpeedByRungeKutta2(vec2 lonLat) {
  const float h = 0.5;
  vec2 f_n = bilinearInterpolation(lonLat);
  vec2 midpoint = lonLat + 0.5 * h * convertSpeedUnitToLonLat(lonLat, f_n) * speedScaleFactor;
  return h * bilinearInterpolation(midpoint) * speedScaleFactor;
}

vec2 calculateWindNorm(vec2 speed) {
  float speedLength = length(speed.xy);
  if (speedLength == 0.0) return vec2(0.0);
  float clampedSpeed = clamp(speedLength, speedRange.x, speedRange.y);
  float normalizedSpeed = (clampedSpeed - speedRange.x) / max(speedRange.y - speedRange.x, 0.0001);
  return vec2(speedLength, normalizedSpeed);
}

void main() {
  vec2 lonLat = texture(currentParticlesPosition, v_textureCoordinates).rg;
  vec2 speedOrigin = bilinearInterpolation(lonLat);
  vec2 speed = calculateSpeedByRungeKutta2(lonLat) * frameRateAdjustment;

  // 把 m/s 积分结果换算成经纬度位移，并限制单帧位移：
  // 极区 1° 经度对应的地面距离很小，不加限制会产生每帧数度的跳跃。
  vec2 speedInLonLat = convertSpeedUnitToLonLat(lonLat, speed);
  float stepLength = length(speedInLonLat);
  const float MAX_STEP_DEGREES = 0.28;
  if (stepLength > MAX_STEP_DEGREES) {
    speedInLonLat *= MAX_STEP_DEGREES / stepLength;
  }
  // rg = 经纬度位移；b = 实际风速 m/s（用于色标）；a = 归一化风速（用于透明度/寿命）。
  gl_FragColor = vec4(speedInLonLat, calculateWindNorm(speedOrigin));
}
`

export const updatePositionShader = /* glsl */ `
precision highp float;

uniform sampler2D currentParticlesPosition;
uniform sampler2D particlesSpeed;

in vec2 v_textureCoordinates;

void main() {
  vec2 currentPos = texture(currentParticlesPosition, v_textureCoordinates).rg;
  vec2 speed = texture(particlesSpeed, v_textureCoordinates).rg;
  // 注意：alpha=1 只用于 update 阶段的占位，渲染阶段以 postProcessing 的
  // alpha 标志为准（1=刚重生，需要隐藏这一帧，避免新旧位置连线）。
  gl_FragColor = vec4(currentPos + speed, 0.0, 1.0);
}
`

export const postProcessingPositionFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D nextParticlesPosition;
uniform sampler2D particlesSpeed; // (u, v, speed, norm)

uniform vec2 lonRange;
uniform vec2 latRange;
uniform vec2 dataLonRange;
uniform vec2 dataLatRange;
uniform float randomCoefficient;
uniform float dropRate;
uniform float dropRateBump;
uniform bool useViewerBounds;

in vec2 v_textureCoordinates;

const vec3 randomConstants = vec3(12.9898, 78.233, 4375.85453);
const vec2 normalRange = vec2(0.0, 1.0);

float rand(vec2 seed, vec2 range) {
  vec2 randomSeed = randomCoefficient * seed;
  float temp = dot(randomConstants.xy, randomSeed);
  temp = fract(sin(temp) * (randomConstants.z + temp));
  return temp * (range.y - range.x) + range.x;
}

vec2 generateRandomParticle(vec2 seed) {
  vec2 lonBounds = useViewerBounds ? lonRange : dataLonRange;
  vec2 latBounds = useViewerBounds ? latRange : dataLatRange;
  float randomLon = rand(seed, lonBounds);
  float latT = rand(-seed, normalRange);

  // 面积加权：纬度按 sin(lat) 采样，球面单位面积内粒子数均匀，
  // 避免赤道稀疏、两极大量聚集。
  float sinLow = sin(radians(latBounds.x));
  float sinHigh = sin(radians(latBounds.y));
  float randomLat = degrees(asin(clamp(mix(sinLow, sinHigh, latT), -1.0, 1.0)));
  return vec2(randomLon, randomLat);
}

bool particleOutbound(vec2 particle) {
  // 用正向条件取反，NaN 也会被判为越界并重生。
  bool inside = particle.x >= dataLonRange.x && particle.x <= dataLonRange.y
    && particle.y >= dataLatRange.x && particle.y <= dataLatRange.y;
  return !inside;
}

void main() {
  vec2 nextParticle = texture(nextParticlesPosition, v_textureCoordinates).rg;
  vec4 nextSpeed = texture(particlesSpeed, v_textureCoordinates);
  float speedNorm = nextSpeed.a;

  // dropRate 已按帧间隔在 JS 侧缩放，这里只做叠加与裁剪。
  float particleDropRate = clamp(dropRate + dropRateBump * speedNorm, 0.0, 1.0);

  vec2 seed1 = nextParticle.xy + v_textureCoordinates;
  vec2 seed2 = nextSpeed.rg + v_textureCoordinates;
  vec2 randomParticle = generateRandomParticle(seed1);
  float randomNumber = rand(seed2, normalRange);

  if (randomNumber < particleDropRate || particleOutbound(nextParticle)) {
    // alpha=1 标记「刚重生」，渲染阶段据此隐藏该粒子 1~2 帧，
    // 避免从旧位置到随机新位置画出横跨地球的长线。
    gl_FragColor = vec4(randomParticle, 0.0, 1.0);
  } else {
    gl_FragColor = vec4(nextParticle, 0.0, 0.0);
  }
}
`

export const renderParticlesVertexShader = /* glsl */ `
precision highp float;

in vec2 st;
in vec3 normal;

uniform sampler2D previousParticlesPosition;
uniform sampler2D currentParticlesPosition;
uniform sampler2D postProcessingPosition;
uniform sampler2D particlesSpeed;

uniform float particleHeight;
uniform float aspect;
uniform float pixelRatio;
uniform vec2 lineWidth;
uniform vec2 lineLength;
uniform vec2 domain;
uniform bool is3D;

out vec4 speed;
out float v_segmentPosition;
out float v_side;
out vec2 textureCoordinate;

vec3 convertCoordinate(vec2 lonLat) {
  // WGS84 (lon, lat, lev) → ECEF (x, y, z)
  float a = 6378137.0;
  float b = 6356752.3142;
  float e2 = 6.69437999014e-3;

  float latitude = radians(lonLat.y);
  float longitude = radians(lonLat.x);
  float cosLat = cos(latitude);
  float sinLat = sin(latitude);
  float cosLon = cos(longitude);
  float sinLon = sin(longitude);
  float N_Phi = a / sqrt(1.0 - e2 * sinLat * sinLat);
  float h = particleHeight;
  return vec3(
    (N_Phi + h) * cosLat * cosLon,
    (N_Phi + h) * cosLat * sinLon,
    ((b * b) / (a * a) * N_Phi + h) * sinLat
  );
}

vec4 calculateProjectedCoordinate(vec2 lonLat) {
  if (is3D) {
    return czm_modelViewProjection * vec4(convertCoordinate(lonLat), 1.0);
  }
  vec3 position2D = vec3(radians(lonLat.x), radians(lonLat.y), 0.0);
  return czm_modelViewProjection * vec4(position2D, 1.0);
}

bool isFrontFacing(vec2 lonLat) {
  if (!is3D) return true;
  vec3 position = convertCoordinate(lonLat);
  vec3 normal = normalize(position);
  vec3 toViewer = normalize(czm_viewerPositionWC - position);
  return dot(normal, toViewer) > 0.0;
}

float frontFacingFactor(vec2 lonLat) {
  if (!is3D) return 1.0;
  vec3 position = convertCoordinate(lonLat);
  return dot(normalize(position), normalize(czm_viewerPositionWC - position));
}

bool validProjection(vec4 point) {
  // w 必须明显大于 0；裁剪到屏幕附近，避免近裁剪面附近的端点
  // 形成横穿整个屏幕的大三角形。
  return point.w > 1.0
    && abs(point.x) <= point.w * 4.0
    && abs(point.y) <= point.w * 4.0;
}

void main() {
  // 纹理坐标原点在左下，粒子索引在左上，需要翻转 Y。
  vec2 particleIndex = vec2(st.x, 1.0 - st.y);
  speed = texture(particlesSpeed, particleIndex);

  vec2 previousPosition = texture(previousParticlesPosition, particleIndex).rg;
  vec2 currentPosition = texture(currentParticlesPosition, particleIndex).rg;
  vec2 nextPosition = texture(postProcessingPosition, particleIndex).rg;

  float isAnyRandomPointUsed = texture(postProcessingPosition, particleIndex).a
    + texture(currentParticlesPosition, particleIndex).a
    + texture(previousParticlesPosition, particleIndex).a;

  v_side = normal.y;
  v_segmentPosition = 1.0;
  textureCoordinate = st;

  // 刚重生 / 零风速：放到裁剪空间外，避免 NaN 和错误连线。
  if (isAnyRandomPointUsed > 0.0 || !(speed.a > 0.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec4 currentProjected = calculateProjectedCoordinate(currentPosition);
  float facing = frontFacingFactor(currentPosition);
  if (!validProjection(currentProjected) || !(facing > 0.0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // 靠近地球轮廓时逐步收短、收细，避免拖尾沿切线方向伸出球体轮廓。
  float limbFade = smoothstep(0.0, 0.22, facing);

  vec4 previousProjected = calculateProjectedCoordinate(previousPosition);
  vec4 nextProjected = calculateProjectedCoordinate(nextPosition);
  if (!validProjection(previousProjected) || !isFrontFacing(previousPosition)) {
    previousProjected = currentProjected;
  }
  if (!validProjection(nextProjected) || !isFrontFacing(nextPosition)) {
    nextProjected = currentProjected;
  }

  vec2 previousXY = previousProjected.xy / previousProjected.w;
  vec2 currentXY = currentProjected.xy / currentProjected.w;
  vec2 nextXY = nextProjected.xy / nextProjected.w;

  // 用前后两点的中心差分估计方向，比单侧差分更平滑，减少折转。
  vec2 direction = nextXY - previousXY;
  float directionLength = length(direction);
  if (!(directionLength > 0.00001)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  direction /= directionLength;

  int pointToUse = int(normal.x);
  float speedLength = clamp(speed.b, domain.x, domain.y);
  float normalizedSpeed = (speedLength - domain.x) / max(domain.y - domain.x, 0.0001);

  // lineWidth 指整条线的宽度；四边形顶点偏移 ±halfWidth，
  // 旧实现直接用 lineWidth 作为单侧偏移，导致实际线宽翻倍。
  float halfWidth = mix(lineWidth.x, lineWidth.y, normalizedSpeed) * 0.5 * pixelRatio * limbFade;
  float trailLength = mix(lineLength.x, lineLength.y, normalizedSpeed) * pixelRatio * limbFade;
  vec2 offset = vec2(-direction.y, direction.x) * halfWidth * normal.y;

  if (pointToUse < 0) {
    // 尾端：上一帧位置。
    gl_Position = previousProjected + vec4(offset * previousProjected.w, 0.0, 0.0);
    v_segmentPosition = 0.0;
  } else {
    // 头端：沿运动方向延伸 current → next。
    vec4 extendedPosition = currentProjected + vec4(direction * trailLength * currentProjected.w, 0.0, 0.0);
    if (!validProjection(extendedPosition)) extendedPosition = currentProjected;
    gl_Position = extendedPosition + vec4(offset * extendedPosition.w, 0.0, 0.0);
    v_segmentPosition = 1.0;
  }
}
`

export const renderParticlesFragmentShader = /* glsl */ `
precision highp float;

in vec4 speed;
in float v_segmentPosition;
in float v_side;
in vec2 textureCoordinate;

uniform vec2 domain;
uniform vec2 displayRange;
uniform sampler2D colorTable;
uniform vec4 globeClip; // (centerX, centerY, radiusPx, enabled)
uniform float opacity;
uniform float colorMode; // 0 = 按风速着色，1 = 单色
uniform vec3 monoColor;
uniform float tailAlpha;
uniform float speedThreshold;

void main() {
  // globeClip.w > 0.5 才启用；为 0 表示轮廓裁剪不可用，此时宁可交给
  // 深度测试和 front-facing 判断，也不要把整层丢弃。
  if (globeClip.w > 0.5) {
    if (distance(gl_FragCoord.xy, globeClip.xy) > globeClip.z) discard;
  }

  if (!(speed.a > speedThreshold)) discard;
  float speedLength = speed.b;
  if (!(speedLength >= displayRange.x && speedLength <= displayRange.y)) discard;

  float clampedSpeed = clamp(speedLength, domain.x, domain.y);
  float normalizedSpeed = clamp(
    (clampedSpeed - domain.x) / max(domain.y - domain.x, 0.0001),
    0.0,
    1.0
  );

  vec4 baseColor;
  if (colorMode > 0.5) {
    baseColor = vec4(monoColor, 1.0);
  } else {
    // 色标纹理高度为 1，y 取 0.5 采样到像素中心。
    baseColor = texture(colorTable, vec2(normalizedSpeed, 0.5));
  }

  // 逐像素抗锯齿：v_side 在 [-1, 1] 间插值，边缘根据屏幕空间导数淡出。
  float edge = abs(v_side);
  float aa = max(fwidth(edge), 1e-4);
  float sideCoverage = 1.0 - smoothstep(1.0 - aa * 1.5, 1.0, edge);

  // 头部亮、尾部渐隐；tailAlpha 允许保留 0~0.15 的尾部余量。
  float t = clamp(v_segmentPosition, 0.0, 1.0);
  float headAlpha = pow(smoothstep(0.0, 1.0, t), 1.35);
  float trailAlpha = mix(tailAlpha, 1.0, headAlpha);
  float speedAlpha = mix(0.6, 1.0, clamp(speed.a, 0.0, 1.0));
  float alpha = trailAlpha * sideCoverage * speedAlpha * opacity;

  gl_FragColor = vec4(baseColor.rgb, baseColor.a * alpha);
}
`

export const shaderSources = Object.freeze({
  calculateSpeedShader,
  updatePositionShader,
  postProcessingPositionFragmentShader,
  renderParticlesVertexShader,
  renderParticlesFragmentShader,
})
