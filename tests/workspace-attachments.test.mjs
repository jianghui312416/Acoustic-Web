import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import {
  recordJobIds,
  recordResultJobIds,
  workspaceAttachedJobIds,
} from '../src/modules/acoustic/workspaceAttachments.js'

const jobWorkspace = await readFile(
  new URL('../src/modules/acoustic/jobWorkspace.js', import.meta.url), 'utf8',
)
const sidebar = await readFile(
  new URL('../src/components/layout/AppSidebar.vue', import.meta.url), 'utf8',
)

test('工作区同时统计三维 job_ids 和 resultRefs 中的声场任务', () => {
  const record = {
    job_ids: ['aaa111', 'bbb222'],
    snapshot: {
      resultRefs: [
        { kind: '2d', jobId: 'ccc333' },
        { kind: 'noise', jobId: 'ddd444' },
        { kind: 'signal', jobId: 'bbb222' },
      ],
    },
  }
  assert.deepEqual(recordJobIds(record), ['aaa111', 'bbb222'])
  assert.deepEqual(recordResultJobIds(record), ['ccc333', 'ddd444', 'bbb222'])
  assert.deepEqual(
    workspaceAttachedJobIds(record),
    ['aaa111', 'bbb222', 'ccc333', 'ddd444'],
  )
})

test('声场任务只作为工作区内部字段，不再单独显示成工作卡片', () => {
  assert.match(jobWorkspace, /const attachedJobIds = workspaceAttachedJobIds\(record\)/)
  assert.match(jobWorkspace, /all_job_ids: attachedJobIds/)
  assert.match(jobWorkspace, /jobWorkspace\.jobs = workspaceJobs\(\)/)
  assert.doesNotMatch(jobWorkspace, /backendJobs/)
})

test('删除工作区时级联删除其声场任务并先去重其它工作区引用', () => {
  assert.match(jobWorkspace, /await deleteAcousticJob\(jobId\)/)
  assert.match(jobWorkspace, /const otherReferenced = new Set/)
  assert.match(jobWorkspace, /if \(otherReferenced\.has\(jobId\)\) continue/)
  assert.match(jobWorkspace, /Number\(error\?\.status\) === 404/)
  assert.match(sidebar, /requestCloseWorkspace\(job\.job_id, job\.all_job_ids \|\| job\.job_ids \|\| \[\]\)/)
  assert.match(sidebar, /及其全部声场/)
})
