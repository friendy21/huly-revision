// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import departments, {
  templateStages,
  isPreset,
  presetStageName,
  type Order,
  type FlowChoice,
  type FlowKey,
  type OrderFlow,
  type OrderFlowStage
} from '@hcengineering/departments'
import { normalizeOrderStep, type Ref, type AccountUuid, type StepFields } from '@hcengineering/core'

export const flowLabels = {
  standard: departments.string.FlowStandard,
  custom: departments.string.FlowCustom,
  procurement: departments.string.FlowProcurement,
  overhaul: departments.string.FlowOverhaul,
  free: departments.string.FlowFree
}

// Added flows show their own name (Order.flowName) instead.
export const presetLabel = (flow: FlowChoice): typeof flowLabels.free =>
  flow !== 'free' && isPreset(flow) ? flowLabels[flow as FlowKey] : flowLabels.free

// Translate only unchanged preset names. Never write display names back into the order.
export function displayOrder (order: Order, language: string): Order {
  if (order.flow === undefined || order.flow === 'free' || !isPreset(order.flow)) return order
  return { ...order, stages: order.stages.map((stage) => ({ ...stage, name: presetStageName(stage, language) })) }
}

export type DraftStage = Omit<OrderFlowStage, 'steps'> & { steps: Array<StepFields<AccountUuid>> }

export function draftStages (key: FlowKey | Ref<OrderFlow>, docs: OrderFlow[], language: string): DraftStage[] {
  const stages = templateStages(key, docs)
  const saved = docs.some((doc) => doc.stages === stages)
  return stages.map((it, i) => ({
    ...it,
    name: saved ? it.name : presetStageName(it, language),
    waitForPayment: it.waitForPayment ?? i === 1,
    steps: it.steps.map((step) => normalizeOrderStep(step))
  }))
}

export const validDays = (days?: number): boolean => days === undefined || (Number.isSafeInteger(days) && days > 0)

export function validDraft (stages: DraftStage[], free: boolean): boolean {
  return (
    stages.length > 0 &&
    stages.length <= 30 &&
    stages.every(
      (stage) =>
        (!free || stage.department !== undefined) &&
        stage.name.trim() !== '' &&
        validDays(stage.limitDays) &&
        stage.steps.length <= 50 &&
        stage.steps.every((step) => step.name.trim() !== '' && validDays(step.estimateDays))
    )
  )
}
