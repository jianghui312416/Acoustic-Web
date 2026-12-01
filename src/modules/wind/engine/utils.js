/** 递归合并配置；数组整体替换，undefined 不覆盖已有值。 */
export function deepMerge(from, to) {
  if (!from) return to
  if (!to) return from
  const result = { ...to }
  for (const key of Object.keys(from)) {
    const fromValue = from[key]
    const toValue = to[key]
    if (Array.isArray(fromValue)) {
      result[key] = fromValue.slice()
      continue
    }
    if (fromValue && typeof fromValue === 'object') {
      result[key] = deepMerge(fromValue, toValue || {})
      continue
    }
    if (fromValue !== undefined) result[key] = fromValue
  }
  return result
}
