<!--
//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//
-->
<script lang="ts">
  import type { Integration } from '@hcengineering/account-client'
  import type { IntlString } from '@hcengineering/platform'
  import { Button, Label } from '@hcengineering/ui'
  import whatsapp from '@hcengineering/whatsapp'
  import { onDestroy, onMount } from 'svelte'
  import { ConnectionError, describeFailure, getConnection, request, type ConnectionState } from '../api'
  export let integration: Integration
  // Label of the last failed check, shown as is; cleared by the next successful one.
  let failure: IntlString | undefined
  let failures = 0
  let retryError = false
  let state: ConnectionState | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  // WAHA is still pairing in these statuses.
  const pairing = ['STARTING', 'SCAN_QR_CODE', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED']
  // A WAHA integration has a session and no Meta ids: never show the Meta fields for it.
  $: meta = integration.data?.wahaSession === undefined && integration.data?.phoneNumberId !== undefined

  // Auraplex: keep checking while WAHA waits for the scan, so the card turns "connected" by itself.
  const load = (): void => {
    void getConnection()
      .then((result) => {
        if (disposed) return
        state = result
        failure = undefined
        failures = 0
        if (result.provider === 'waha' && (pairing.includes(result.status ?? '') || result.connected)) {
          timer = setTimeout(load, result.connected ? 10000 : 3000)
        }
      })
      .catch((error) => {
        if (disposed) return
        failure = error instanceof ConnectionError ? error.label : whatsapp.string.Failed
        failures++
        if (failures === 1) console.warn('WhatsApp connection check failed:', describeFailure(error))
        // One failure is not final: check again with a growing pause (5 s, 10 s, 20 s, then every 30 s).
        timer = setTimeout(load, Math.min(5000 * 2 ** (failures - 1), 30000))
      })
  }

  onMount(load)
  onDestroy(() => {
    disposed = true
    if (timer !== undefined) clearTimeout(timer)
  })
</script>

<div class="state">
  {#if failure !== undefined}
    <p role="status"><Label label={failure} /></p>
  {:else if state?.provider === 'waha'}
    <p>
      WAHA · <Label
        label={state.connected
          ? whatsapp.string.Connected
          : pairing.includes(state.status ?? '')
            ? whatsapp.string.WahaWaiting
            : state.status === 'UNCONFIGURED'
              ? whatsapp.string.Unavailable
              : whatsapp.string.WahaDisconnected}
      />
      {state.displayPhone ?? ''}
      {#if state.historyState === 'running'}<Label
          label={whatsapp.string.HistoryRunning}
          params={{ count: state.historyCount ?? 0 }}
        />{/if}
      {#if state.historyState === 'failed'}
        <Label label={whatsapp.string.HistoryFailed} />
        <Button
          label={whatsapp.string.RetryHistory}
          on:click={() => {
            retryError = false
            void request('history/retry', 'POST', {}).catch(() => {
              retryError = true
            })
          }}
        />
      {/if}
      {#if retryError}<Label label={whatsapp.string.Failed} />{/if}
    </p>
  {:else if state !== undefined || meta}
    <p><Label label={whatsapp.string.PhoneNumberId} /> — {integration.data?.phoneNumberId}</p>
    <p><Label label={whatsapp.string.WabaId} /> — {integration.data?.wabaId}</p>
    <p><Label label={whatsapp.string.TokenStored} /></p>
  {:else}
    <p role="status"><Label label={whatsapp.string.WorkspaceLoading} /></p>
  {/if}
</div>

<style>
  .state p {
    margin: 0.5rem 0;
    overflow-wrap: anywhere;
  }
</style>
