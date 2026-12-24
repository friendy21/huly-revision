<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { Breadcrumb, Button, Header, Label, languageStore } from '@hcengineering/ui'
  import { translate } from '@hcengineering/platform'
  import { departmentModuleLevel } from '@hcengineering/presentation'
  $: moduleCanEdit = $departmentModuleLevel('orders') === 'edit'
  import contact, { type Employee } from '@hcengineering/contact'
  import FlowEditor from './FlowEditor.svelte'
  import { draftStages, flowLabels, validDraft, type DraftStage } from './flow'
  import core, { AccountRole, getCurrentAccount } from '@hcengineering/core'
  import departments, { flowKeys, flowId, type FlowKey, type DepartmentAccess, type OrderFlow } from '@hcengineering/departments'
  import hr from '@hcengineering/hr'
  import { createQuery, getClient } from '@hcengineering/presentation'

  /**
   * The order flow every new order copies. Super admins change the stages (add, rename, reorder,
   * which department); a department admin only adds sub-steps to their own department's stage.
   * Orders already running keep the flow they started with.
   */
  const client = getClient()
  const hierarchy = client.getHierarchy()
  const me = getCurrentAccount()
  const owner = me.role === AccountRole.Owner

  let flow: OrderFlow | undefined
  let flows: OrderFlow[] = []
  let key: FlowKey = 'standard'
  let stages: DraftStage[] = []
  let baseline = ''
  $: dirty = JSON.stringify(stages) !== baseline
  let depts: DepartmentAccess[] = []
  let busy = false
  let error = ''
  let notice = ''
  let openStage = ''
  let staff: Employee[] = []
  createQuery().query(contact.mixin.Employee, { active: true }, (items) => { staff = items })

  function load (next: FlowKey): void {
    key = next
    flow = flows.find((doc) => doc._id === flowId(key))
    stages = draftStages(key, flows, $languageStore)
    baseline = JSON.stringify(stages)
    openStage = ''
    error = ''
    notice = ''
  }

  async function switchTab (next: FlowKey): Promise<void> {
    if (key === next || busy) return
    if (dirty && !window.confirm(await translate(departments.string.FlowDiscard, {}, $languageStore))) return
    load(next)
  }

  createQuery().query(departments.class.OrderFlow, { _id: { $in: flowKeys.map(flowId) } }, (res) => {
    flows = res
    if (busy || (baseline && JSON.stringify(stages) !== baseline)) return
    // A refresh after saving keeps the saved message and the open stage.
    const kept = { notice, openStage }
    load(key)
    notice = kept.notice
    openStage = kept.openStage
  })
  createQuery().query(hr.class.Department, {}, (res) => {
    depts = res.flatMap((it) => hierarchy.asIf(it, departments.mixin.DepartmentAccess) ?? []).filter((it) => !it.archived)
  })

  async function save (): Promise<void> {
    if (busy || !moduleCanEdit) return
    busy = true
    error = ''
    notice = ''
    const clean = stages.map((it) => {
      if (!owner && !depts.some((team) => team._id === it.department && team.administrators.includes(me.uuid))) return it
      return { ...it, name: owner ? it.name.trim() : it.name, steps: it.steps.map((step) => ({ ...step, name: step.name.trim() })) }
    })
    try {
      if (!validDraft(clean, false)) throw new Error('stage-name')
      const ops = client.apply('edit-order-flow')
      if (flow === undefined) {
        ops.notMatch(departments.class.OrderFlow, { _id: flowId(key) })
        await ops.createDoc(departments.class.OrderFlow, core.space.Workspace, { stages: clean }, flowId(key))
      } else {
        ops.match(departments.class.OrderFlow, { _id: flow._id, modifiedOn: flow.modifiedOn })
        await ops.update(flow, { stages: clean })
      }
      if (!(await ops.commit()).result) throw new Error('Could not save order flow')
      flow = await client.findOne(departments.class.OrderFlow, { _id: flowId(key) })
      if (flow) flows = [...flows.filter((doc) => doc._id !== flowId(key)), flow]
      stages = clean
      baseline = JSON.stringify(stages)
      notice = await translate(departments.string.FlowSaved, {}, $languageStore)
    } catch (e) {
      error = await translate(e instanceof Error && e.message === 'stage-name' ? departments.string.FlowStageNameRequired : departments.string.FlowSaveFailed, {}, $languageStore)
    } finally {
      busy = false
    }
  }
</script>

<section class="flow">
  <Header adaptive="disabled"><Breadcrumb label={departments.string.OrderFlow} size="large" isCurrent /></Header>
  <p class="hint">
    <Label label={owner ? departments.string.FlowOwnerHint : departments.string.FlowAdminHint} />
    <Label label={departments.string.FlowNewOrdersOnly} />
  </p>
  <div class="row">
    {#each flowKeys as tab}
      <button aria-pressed={key === tab} disabled={busy} on:click={() => switchTab(tab)}><Label label={flowLabels[tab]} /></button>
    {/each}
  </div>
  <fieldset disabled={busy}>
    <FlowEditor bind:stages bind:openStage {staff} {depts} {busy} {moduleCanEdit} {owner} />
  </fieldset>
  {#if owner || depts.some((dept) => dept.administrators.includes(me.uuid))}
    <Button kind="primary" disabled={busy || !moduleCanEdit} on:click={save} label={busy ? departments.string.FlowSaving : departments.string.OrderPage15} />
  {/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}{#if notice}<p class="ok">{notice}</p>{/if}
</section>

<style>
  .flow { display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem 1.25rem; overflow: auto; height: 100%; }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  button[aria-pressed=true] { color: var(--theme-accent); background: var(--theme-active-surface); border-color: var(--theme-accent); }
  .row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  button {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.35rem 0.6rem;
    border-radius: 0.3rem;
    font: inherit;
  }
  button { cursor: pointer; }
  button:disabled { opacity: 0.45; cursor: default; }
  .hint { color: var(--theme-dark-color); margin: 0; }
  .err { color: var(--theme-error-color); margin: 0; }
  .ok { color: var(--theme-success-color); margin: 0; }
</style>
