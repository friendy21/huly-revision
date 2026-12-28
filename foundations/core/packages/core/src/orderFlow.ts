// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
// Shared with middleware, which cannot depend on application plugins.
export const orderFlowIds = {
  standard: 'departments:ids:OrderFlow',
  custom: 'departments:ids:OrderFlowCustom',
  procurement: 'departments:ids:OrderFlowProcurement',
  overhaul: 'departments:ids:OrderFlowOverhaul'
} as const

export interface StepFields<T extends string = string> {
  name: string
  assignee?: T
  estimateDays?: number
}

export function normalizeOrderStep<T extends string> (value: string | StepFields<T>): StepFields<T> {
  if (typeof value === 'string') return { name: value }
  return { name: value.name, assignee: value.assignee, estimateDays: value.estimateDays }
}
