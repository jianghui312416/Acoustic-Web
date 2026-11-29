/**
 * 工作区实际挂载的声场任务：
 * - 三维声场记录在 record.job_ids；
 * - 二维/噪声/信号链记录在 snapshot.resultRefs[].jobId。
 * 二者都属于该工作区，不能在后端任务列表里再显示成独立工作区。
 */
export function recordJobIds(record) {
  const values = Array.isArray(record?.job_ids)
    ? record.job_ids
    : Array.isArray(record?.jobIds) ? record.jobIds : record?.jobId ? [record.jobId] : []
  return [...new Set(values.map(String).filter(Boolean))]
}

export function recordResultJobIds(record) {
  const refs = Array.isArray(record?.snapshot?.resultRefs) ? record.snapshot.resultRefs : []
  return [...new Set(refs
    .map(ref => String(ref?.jobId || ref?.job_id || ref?.id || ''))
    .filter(Boolean))]
}

export function workspaceAttachedJobIds(record) {
  return [...new Set([...recordJobIds(record), ...recordResultJobIds(record)])]
}
