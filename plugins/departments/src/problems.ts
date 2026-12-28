// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, Doc, Blob as PlatformBlob, Ref } from '@hcengineering/core'
import type { Department } from '@hcengineering/hr'

export type ProblemSourceKind = 'todo' | 'issue' | 'order'
export interface ProblemSource {
  id: Ref<Doc>
  kind: ProblemSourceKind
  stage?: string
  title: string
  href: string
}

export interface ProblemAttachment {
  file: Ref<PlatformBlob>
  name: string
}

export interface ProblemEvent {
  kind: 'report' | 'transfer' | 'resolve'
  actor: AccountUuid
  time: number
  note: string
  department: Ref<Department>
  departmentName: string
  assignee?: AccountUuid
  recipients: AccountUuid[]
  informed?: AccountUuid[]
  notifyOwners?: boolean
}

export interface Problem extends Doc {
  sequence: number
  number: string
  description: string
  reporter: AccountUuid
  reporterDepartment?: Ref<Department>
  department: Ref<Department>
  departmentName: string
  previousDepartments: Array<Ref<Department>>
  informed: AccountUuid[]
  assignee?: AccountUuid | null
  source?: ProblemSource
  attachments: ProblemAttachment[]
  files: string[]
  status: 'open' | 'resolved'
  resolvedBy?: AccountUuid
  resolution?: string
  history: ProblemEvent[]
  revision: number
}

export type ProblemView = Omit<Problem, 'history' | 'informed' | 'previousDepartments' | 'files'> & {
  history: Array<Omit<ProblemEvent, 'recipients' | 'informed' | 'notifyOwners'>>
  canHandle: boolean
}

export interface ProblemDepartment {
  id: Ref<Department>
  name: string
  people: AccountUuid[]
}

export const problemFilePrefix = 'problem-file-'
export const problemFileLimit = 5
export const problemNoteLimit = 1000
export const problemRecentMs = 30 * 24 * 60 * 60 * 1000

export function problemLink (workspace: string, id: Ref<Problem>): string {
  return '/workbench/' + encodeURIComponent(workspace) + '/today-tasks?problem=' + encodeURIComponent(id)
}

export function problemNoticeText (problem: Problem, event: ProblemEvent, reporter: string): string {
  const action =
    event.kind === 'transfer'
      ? 'Work problem transferred'
      : event.kind === 'resolve'
        ? 'Work problem resolved'
        : 'Work problem reported'
  return [
    action + ' · ' + problem.number,
    'Reported by: ' + reporter,
    'Department: ' + event.departmentName,
    'Task: ' + (problem.source?.title ?? '—'),
    'Description: ' + problem.description,
    ...(event.kind === 'report' ? [] : ['Update: ' + event.note])
  ].join('\n')
}
