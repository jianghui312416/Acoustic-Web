import { reactive } from 'vue'

/**
 * 动态声场分组（当前 + 历史）。
 *
 * 每个动态声场在一组里对应一个滑杆。分组只保存轻量元数据；实际帧纹理
 * （parsed / texture）保存在视图层，避免把大体数据放进全局响应式。
 *
 * 分组结构：
 *  - id       当前声场为 'current'，历史声场为对应图层 id
 *  - time     该声场运行时间
 *  - axis     动态维度 time / frequency / sourceDepth
 *  - labels   各帧标签
 *  - index    当前帧下标
 *  - current  是否当前声场
 */
export const dynamicFieldGroups = reactive({
  groups: [],
  revision: 0,
})

function bump() {
  dynamicFieldGroups.revision += 1
}

export function registerDynamicGroup(group) {
  if (!group?.id) return
  const id = String(group.id)
  const entry = {
    id,
    time: String(group.time || ''),
    axis: String(group.axis || ''),
    labels: Array.isArray(group.labels) ? [...group.labels] : [],
    index: Math.max(0, Math.round(Number(group.index) || 0)),
    current: Boolean(group.current),
  }
  const existingIndex = dynamicFieldGroups.groups.findIndex(item => item.id === id)
  if (existingIndex >= 0) {
    dynamicFieldGroups.groups.splice(existingIndex, 1, { ...dynamicFieldGroups.groups[existingIndex], ...entry })
  } else {
    dynamicFieldGroups.groups.push(entry)
  }
  // 当前声场分组排在最后，便于滑杆区域总是显示“当前”在底部。
  dynamicFieldGroups.groups.sort((a, b) => Number(a.current) - Number(b.current))
  bump()
}

export function removeDynamicGroup(id) {
  const target = String(id || '')
  if (!target) return
  const index = dynamicFieldGroups.groups.findIndex(item => item.id === target)
  if (index < 0) return
  dynamicFieldGroups.groups.splice(index, 1)
  bump()
}

export function setDynamicGroupIndex(id, index) {
  const target = String(id || '')
  const group = dynamicFieldGroups.groups.find(item => item.id === target)
  if (!group) return
  const maximum = Math.max(0, (group.labels.length || 1) - 1)
  const clamped = Math.max(0, Math.min(maximum, Math.round(Number(index) || 0)))
  if (group.index === clamped) return
  group.index = clamped
  bump()
}

export function clearDynamicGroups() {
  if (!dynamicFieldGroups.groups.length) return
  dynamicFieldGroups.groups.splice(0)
  bump()
}
