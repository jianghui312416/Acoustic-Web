import { reactive } from 'vue'
import {
  deleteAcousticJob,
  deleteWorkspaceRecord as deleteWorkspaceRecordApi,
  listAcousticJobs,
  listWorkspaceRecords,
  loadAcousticJobParams,
  saveWorkspaceRecord as saveWorkspaceRecordApi,
} from '@/api/jobWorkspaceApi.js'
import { isWorkspaceFieldParams } from './workspaceJobFilter.js'
import { recordJobIds, workspaceAttachedJobIds } from './workspaceAttachments.js'
import { authEnabled } from '@/config/runtimeConfig.js'

const LOCAL_WORKSPACE_KEY = 'acoustic_workspace_records:local'

function loadLocalRecords() {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(LOCAL_WORKSPACE_KEY) || '{}')
    return Object.values(value?.records || {}).filter(record => record?.id)
  } catch {
    return []
  }
}

function saveLocalRecords(records) {
  try {
    globalThis.localStorage?.setItem(LOCAL_WORKSPACE_KEY, JSON.stringify({ records }))
  } catch {
    /* localStorage 不可用时仍保留当前页面内的内存状态 */
  }
}

export const jobWorkspace = reactive({
  jobs: [],
  loading: false,
  error: '',
  openedIds: [],
  requestedJobId: '',
  openRequestToken: 0,
  closeRequestedJobId: '',
  closeRequestedJobIds: [],
  closeRequestToken: 0,
  saveRequestToken: 0,
  activeWorkspaceId: '',
  records: {},
})

function normalizeWorkspaceRecord(record) {
  const id = String(record?.workspace_id || record?.id || '')
  if (!id) return null
  return {
    ...record,
    id,
    workspace_id: id,
    job_ids: recordJobIds(record),
    snapshot: record?.snapshot && typeof record.snapshot === 'object' ? record.snapshot : {},
    updatedAt: Number(record?.updatedAt) || Date.parse(record?.updated_at || '') || Date.now(),
  }
}

/** 将上一版本保存在本机的记录一次性上传；成功后移除旧键，后续只使用后端。 */
async function migrateLegacyLocalRecords(serverRecords) {
  try {
    const user = JSON.parse(globalThis.localStorage?.getItem('acoustic_user') || 'null')
    const identity = user?.id ?? user?.user_id ?? user?.username ?? user?.name
    if (identity === undefined || identity === null || !String(identity).trim()) return serverRecords
    const key = `acoustic_workspace_records:${encodeURIComponent(String(identity).trim())}`
    const legacy = JSON.parse(globalThis.localStorage?.getItem(key) || 'null')
    const records = Object.values(legacy?.records || {}).filter(record => record?.id)
    if (!records.length) return serverRecords
    const known = new Set(serverRecords.map(record => String(record?.workspace_id || record?.id || '')))
    const migrated = [...serverRecords]
    for (const record of records) {
      if (known.has(String(record.id))) continue
      const saved = await saveWorkspaceRecordApi(record.id, {
        label: record.label || '工作区',
        snapshot: record.snapshot || {},
        job_ids: recordJobIds(record),
      })
      if (saved) migrated.push(saved)
    }
    globalThis.localStorage?.removeItem(key)
    return migrated
  } catch {
    // 保留旧键，下一次刷新时重试；迁移失败不阻断后端工作区列表。
    return serverRecords
  }
}

export function workspaceRecordById(recordId) {
  return jobWorkspace.records[String(recordId || '')] || null
}

function workspaceJobs() {
  return Object.values(jobWorkspace.records).map(record => {
    const jobIds = recordJobIds(record)
    // 三维 job_ids 与二维/噪声/信号链 resultRefs 都属于同一工作区，统一用于
    // 卡片数量、去重和级联删除，避免删除工作区后声场又变成独立卡片。
    const attachedJobIds = workspaceAttachedJobIds(record)
    const fieldCount = attachedJobIds.length
    return {
      job_id: record.id,
      model_label: record.label || '工作区',
      status: fieldCount ? 'completed' : 'draft',
      status_label: fieldCount ? `${fieldCount} 个声场` : '未计算',
      updated_at_ms: record.updatedAt,
      openable: true,
      local_only: fieldCount === 0,
      workspace_record: true,
      job_ids: jobIds,
      all_job_ids: attachedJobIds,
      field_count: fieldCount,
    }
  })
}

function refreshLocalWorkspaceCards() {
  // 工作列表只展示工作区记录；声场任务属于工作区内部数据，不再单独成卡。
  jobWorkspace.jobs = workspaceJobs()
}

const WORKSPACE_JOB_CACHE_LIMIT = 200
/** 任务参数判定缓存：updated_at_ms 变化后会重新读取。 */
const workspaceJobCache = new Map()

async function isWorkspaceJob(job) {
  const id = String(job?.job_id || '')
  if (!id) return false
  // 后端 /jobs 已在汇总里给出工作区归属判定：刷新时无需逐个请求 params.json。
  if (typeof job?.workspace_eligible === 'boolean') return job.workspace_eligible
  const updatedAt = Number(job?.updated_at_ms) || 0
  const cached = workspaceJobCache.get(id)
  if (cached && cached.updatedAt === updatedAt) return cached.eligible
  try {
    const params = await loadAcousticJobParams(id)
    const eligible = isWorkspaceFieldParams(params)
    workspaceJobCache.set(id, { updatedAt, eligible })
    if (workspaceJobCache.size > WORKSPACE_JOB_CACHE_LIMIT) {
      workspaceJobCache.delete(workspaceJobCache.keys().next().value)
    }
    return eligible
  } catch {
    workspaceJobCache.set(id, { updatedAt, eligible: false })
    return false
  }
}

let refreshPromise = null

export function refreshJobWorkspace() {
  // 侧边栏挂载与会话恢复都会触发刷新；并发时复用同一次请求，
  // 避免重复拉取任务列表与逐个读取 params.json。
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    jobWorkspace.loading = true
    jobWorkspace.error = ''
    try {
      if (!authEnabled()) {
        const records = loadLocalRecords()
        jobWorkspace.records = Object.fromEntries(
          records.map(normalizeWorkspaceRecord).filter(Boolean).map(record => [record.id, record])
        )
        refreshLocalWorkspaceCards()
        return
      }
      const remoteRecords = await listWorkspaceRecords()
      const records = await migrateLegacyLocalRecords(remoteRecords)
      jobWorkspace.records = Object.fromEntries(
        records.map(normalizeWorkspaceRecord).filter(Boolean).map(record => [record.id, record])
      )
      jobWorkspace.jobs = workspaceJobs()
    } catch (error) {
      jobWorkspace.error = error?.message || String(error)
      jobWorkspace.jobs = workspaceJobs()
    } finally {
      jobWorkspace.loading = false
    }
  })()
  refreshPromise.finally(() => { refreshPromise = null })
  return refreshPromise
}

export function requestOpenJob(jobId) {
  jobWorkspace.requestedJobId = String(jobId || '')
  jobWorkspace.openRequestToken += 1
}

export function markJobOpened(jobId) {
  const id = String(jobId || '')
  jobWorkspace.openedIds = [...jobWorkspace.openedIds.filter(value => value !== id), id]
}

export function markJobClosed(jobId) {
  const id = String(jobId || '')
  jobWorkspace.openedIds = jobWorkspace.openedIds.filter(value => value !== id)
}

export function requestSaveWorkspaceDraft() {
  jobWorkspace.saveRequestToken += 1
}

function newWorkspaceId() {
  const uuid = globalThis.crypto?.randomUUID?.().replaceAll('-', '')
  return `workspace-${uuid || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`
}

async function persistWorkspaceRecord(id, record) {
  try {
    if (!authEnabled()) {
      const saved = normalizeWorkspaceRecord({
        ...record,
        id,
        workspace_id: id,
        updatedAt: Date.now(),
      })
      jobWorkspace.records = { ...jobWorkspace.records, [saved.id]: saved }
      jobWorkspace.activeWorkspaceId = saved.id
      saveLocalRecords(jobWorkspace.records)
      refreshLocalWorkspaceCards()
      return saved.id
    }
    const saved = normalizeWorkspaceRecord(await saveWorkspaceRecordApi(id, {
      label: record.label,
      snapshot: record.snapshot,
      job_ids: recordJobIds(record),
    }))
    if (!saved) throw new Error('后端未返回工作区记录')
    jobWorkspace.records = { ...jobWorkspace.records, [saved.id]: saved }
    jobWorkspace.activeWorkspaceId = saved.id
    refreshLocalWorkspaceCards()
    return saved.id
  } catch (error) {
    jobWorkspace.error = error?.message || String(error)
    return ''
  }
}

export async function saveWorkspaceDraft(snapshot, jobIds = []) {
  const active = workspaceRecordById(jobWorkspace.activeWorkspaceId)
  const id = active?.id || newWorkspaceId()
  return persistWorkspaceRecord(id, {
    ...active,
    label: active?.label || `工作区 ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    job_ids: [...new Set([
      ...recordJobIds(active),
      ...jobIds.map(String).filter(Boolean),
    ])],
    snapshot,
  })
}

export async function attachJobToActiveWorkspace(jobId, snapshot, label = '声场工作区') {
  const job = String(jobId || '')
  if (!job) return ''
  const active = workspaceRecordById(jobWorkspace.activeWorkspaceId)
  const id = active?.id || newWorkspaceId()
  return persistWorkspaceRecord(id, {
    ...active,
    label: active?.label || label,
    job_ids: [...new Set([...recordJobIds(active), job])],
    snapshot,
  })
}

export function activateWorkspace(recordId) {
  jobWorkspace.activeWorkspaceId = String(recordId || '')
}

export async function deleteLocalWorkspaceDraft(recordId) {
  const id = String(recordId || '')
  const record = workspaceRecordById(id)
  const attachedJobIds = workspaceAttachedJobIds(record)
  // 同一后端子任务只属于当前工作区时才级联删除；先删声场再删工作区记录，
  // 避免记录已消失、声场却以独立任务卡再次出现。
  const otherReferenced = new Set(
    Object.entries(jobWorkspace.records)
      .filter(([recordKey]) => recordKey !== id)
      .flatMap(([, other]) => workspaceAttachedJobIds(other)),
  )
  const failures = []
  for (const jobId of attachedJobIds) {
    if (otherReferenced.has(jobId)) continue
    try {
      await deleteAcousticJob(jobId)
    } catch (error) {
      // 404 表示任务已被清理，继续删除工作区记录即可。
      if (Number(error?.status) === 404) continue
      failures.push(`${jobId}: ${error?.message || error}`)
    }
  }
  if (failures.length) {
    jobWorkspace.error = `删除工作区声场失败：${failures.join('；')}`
    return false
  }
  try {
    if (authEnabled()) await deleteWorkspaceRecordApi(id)
    if (jobWorkspace.activeWorkspaceId === id) jobWorkspace.activeWorkspaceId = ''
    markJobClosed(id)
    const records = { ...jobWorkspace.records }
    delete records[id]
    jobWorkspace.records = records
    if (!authEnabled()) saveLocalRecords(records)
    refreshLocalWorkspaceCards()
    return true
  } catch (error) {
    jobWorkspace.error = error?.message || String(error)
    return false
  }
}

export function requestCloseJob(jobId) {
  const id = String(jobId || '')
  jobWorkspace.closeRequestedJobId = id
  jobWorkspace.closeRequestedJobIds = id ? [id] : []
  jobWorkspace.closeRequestToken += 1
}

export function requestCloseWorkspace(recordId, jobIds = []) {
  const id = String(recordId || '')
  jobWorkspace.closeRequestedJobId = id
  jobWorkspace.closeRequestedJobIds = [id, ...jobIds.map(String)].filter(Boolean)
  jobWorkspace.closeRequestToken += 1
}
