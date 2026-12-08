/** 运行时长与完成时间展示。 */

export function formatRunDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms) / 1000) || 0)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = value => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

export function formatRunAge(completedAt, now = Date.now()) {
  const finished = Number(completedAt)
  if (!Number.isFinite(finished) || finished <= 0) return ''
  const diff = Math.max(0, Number(now) - finished)
  if (diff < 10_000) return '刚刚完成'
  if (diff < 60_000) return `${Math.floor(diff / 1000)} 秒前完成`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前完成`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前完成`
  return `${Math.floor(diff / 86_400_000)} 天前完成`
}
