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
  import WahaControls from './WahaControls.svelte'
  import { WorkSurface, Button, Label, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onDestroy } from 'svelte'
  import type { IntlString } from '@hcengineering/platform'
  import type { Integration } from '@hcengineering/account-client'
  import whatsapp from '@hcengineering/whatsapp'
  import {
    request,
    ConnectionError,
    describeFailure,
    getConnection,
    getWahaQr,
    saveConnection,
    startWahaConnection,
    type ConnectionState
  } from '../api'

  export let standalone = false
  export let integration: Integration | undefined = undefined
  let phoneNumberId = integration?.data?.phoneNumberId ?? ''
  let wabaId = integration?.data?.wabaId ?? ''
  let token = ''
  let webhook = ''
  let connected = integration !== undefined
  // Auraplex: poll the owner's QR while the pairing dialog is open.
  let state: ConnectionState | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const waits = new Set<ReturnType<typeof setTimeout>>()
  let disposed = false
  // Every polling loop gets a number. Starting a new loop or stopping makes older loops end at their next step.
  let run = 0
  let failures = 0
  let busy = true
  let error: IntlString | undefined
  const dispatch = createEventDispatcher()
  // The last connection check failed: offer Retry.
  let checkFailed = false
  // WAHA is still pairing in these statuses, so polling goes on.
  const pairing = ['STARTING', 'SCAN_QR_CODE', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED']
  // A failed start with one of these codes will not fix itself by polling.
  const finalStartCodes = ['WahaKeyRejected', 'SingleSession', 'Conflict', 'Forbidden', 'InvalidParameters']
  onDestroy(() => {
    disposed = true
    run++
    if (timer !== undefined) clearTimeout(timer)
    for (const wait of waits) clearTimeout(wait)
    waits.clear()
  })

  const failureLabel = (err: unknown): IntlString =>
    err instanceof ConnectionError ? err.label : whatsapp.string.Failed

  async function sleep (ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      const wait = setTimeout(() => {
        waits.delete(wait)
        resolve()
      }, ms)
      waits.add(wait)
    })
  }

  function stopPolling (): void {
    run++
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  function startPolling (): void {
    stopPolling()
    failures = 0
    void poll(run)
  }

  // One failed or slow answer is not final: back off (2 s, 4 s, 8 s, then every 15 s) and stop only on a final status.
  const poll = async (loop: number): Promise<void> => {
    let delay: number | undefined
    try {
      const current = await getWahaQr()
      if (disposed || loop !== run) return
      const linked = state?.connected === true
      state = current
      failures = 0
      checkFailed = false
      const waiting = !current.connected && pairing.includes(current.status ?? '')
      // An earlier error (for example a failed Connect) stays until WAHA shows progress.
      if (waiting || current.connected) error = undefined
      delay = waiting ? 3000 : undefined
      if (current.connected && !linked) dispatch('refresh')
    } catch (err) {
      if (disposed || loop !== run) return
      error = failureLabel(err)
      checkFailed = true
      failures++
      if (failures === 1) console.warn('WhatsApp pairing check failed:', describeFailure(err))
      delay = Math.min(1000 * 2 ** failures, 15000)
    } finally {
      if (!disposed && loop === run && delay !== undefined) {
        timer = setTimeout(() => {
          void poll(loop)
        }, delay)
      }
    }
  }

  let screenshot: string | undefined
  let screenshotBusy = false
  let screenshotFailure = false
  let screenshotUnsupported = false
  let pair = false
  let number = ''
  let pairCode = ''
  let pairFailure = false
  let pairReason: IntlString | undefined
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (state?.connected || state?.screenshotAvailable === undefined) {
    screenshot = undefined
    screenshotFailure = false
  }

  async function viewScreenshot (): Promise<void> {
    if (screenshotBusy || state?.connected || state?.screenshotAvailable !== true || screenshotUnsupported) return
    if (screenshot !== undefined) {
      screenshot = undefined
      return
    }
    screenshotFailure = false
    screenshotBusy = true
    try {
      screenshot = (await request<{ image: string }>('waha-screenshot')).image
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') screenshotUnsupported = true
      else screenshotFailure = true
    } finally {
      screenshotBusy = false
    }
  }

  // A new session needs a few seconds before WAHA accepts a pairing code: wait (at most 20 s) for the QR stage.
  async function waitForQrStage (): Promise<void> {
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      if (disposed || state?.connected === true) return
      if (['SCAN_QR_CODE', 'FAILED', 'STOPPED', 'CONFLICT'].includes(state?.status ?? '')) return
      await sleep(1000)
    }
  }

  async function askPairCode (): Promise<string> {
    return (await request<{ code: string }>('pair-code', 'POST', { phone: number })).code
  }

  async function requestCode (): Promise<void> {
    busy = true
    pairFailure = false
    pairReason = undefined
    pairCode = ''
    let stopped = false
    try {
      if (state?.status !== 'SCAN_QR_CODE') {
        stopPolling()
        stopped = true
        state = await startWahaConnection()
        checkFailed = false
        startPolling()
        stopped = false
        await waitForQrStage()
      }
      try {
        pairCode = await askPairCode()
      } catch (err) {
        // WAHA may still be starting the session: try once more after a short wait.
        if (!(err instanceof ConnectionError) || err.code !== 'NotReady' || disposed) throw err
        await sleep(3000)
        pairCode = await askPairCode()
      }
    } catch (err) {
      pairFailure = true
      const reason = failureLabel(err)
      pairReason = reason === whatsapp.string.Failed ? undefined : reason
      console.warn('WhatsApp pairing code failed:', describeFailure(err))
      // Starting failed after polling was stopped: keep following a session that is still pairing.
      if (stopped && !disposed && state?.provider === 'waha' && pairing.includes(state.status ?? '')) startPolling()
    } finally {
      busy = false
    }
  }

  // Without an answer the provider is unknown. When it is or may be WAHA, the pairing controls stay,
  // so Connect, pairing with a code and Retry can repair a broken link.
  function mayBeWaha (err: unknown): boolean {
    if (!(err instanceof ConnectionError) || err.label === whatsapp.string.Forbidden) return false
    if (['WahaUnreachable', 'WahaKeyRejected', 'SingleSession'].includes(err.code ?? '')) return true
    if (integration !== undefined) return integration.data?.wahaSession !== undefined
    return standalone
  }

  async function init (): Promise<void> {
    try {
      const current = await getConnection()
      if (disposed) return
      state = current
      checkFailed = false
      error = undefined
      connected = current.connected
      phoneNumberId = current.phoneNumberId ?? ''
      wabaId = current.wabaId ?? ''
      webhook = current.webhook ?? ''
      if (current.provider === 'waha' && pairing.includes(current.status ?? '')) startPolling()
    } catch (err) {
      if (disposed) return
      error = failureLabel(err)
      checkFailed = true
      console.warn('WhatsApp connection check failed:', describeFailure(err))
      if (state === undefined && mayBeWaha(err)) state = { provider: 'waha', connected: false, webhook: '', mode: '' }
    } finally {
      busy = false
    }
  }

  async function retry (): Promise<void> {
    stopPolling()
    busy = true
    error = undefined
    await init()
    if (!disposed) dispatch('refresh')
  }

  async function save (): Promise<void> {
    busy = true
    error = undefined
    try {
      if (state?.provider === 'waha') {
        stopPolling()
        try {
          state = await startWahaConnection()
          checkFailed = false
        } catch (err) {
          error = failureLabel(err)
          console.warn('WhatsApp pairing start failed:', describeFailure(err))
          // The session may have started although the answer failed or timed out: keep checking.
          if (
            !(err instanceof ConnectionError) ||
            (err.label !== whatsapp.string.Forbidden && !finalStartCodes.includes(err.code ?? ''))
          ) {
            startPolling()
          }
          return
        }
        startPolling()
        if (!disposed) dispatch('refresh')
        return
      }
      const saving = saveConnection(phoneNumberId.trim(), wabaId.trim(), token)
      token = ''
      await saving
      dispatch('close', { connected: true })
    } catch (err) {
      error = failureLabel(err)
    } finally {
      busy = false
    }
  }

  void init()
</script>

<WorkSurface>
  <WahaControls>
    <form class="whatsapp-connect" on:submit|preventDefault={save}>
      <h2><Label label={whatsapp.string.Whatsapp} /></h2>
      <p><Label label={whatsapp.string.SupervisionBindingHint} /></p>
      {#if state?.provider === 'waha'}
        <p><Label label={whatsapp.string.WahaRisk} /></p>
        {#if state.connected}
          <p><Label label={whatsapp.string.Connected} /> {state.displayPhone ?? ''}</p>
        {:else if state.status === 'UNCONFIGURED'}
          <p role="status"><Label label={whatsapp.string.Unavailable} /></p>
        {:else if state.status === 'CONFLICT'}
          <p role="alert"><Label label={whatsapp.string.Conflict} /></p>
        {:else if state.status === 'PASSKEY_REQUIRED' || state.status === 'PASSKEY_CONFIRMATION_REQUIRED'}
          <p role="status">
            {L(
              '请在手机上确认这次连接。确认后这里会自动更新。',
              'Confirm the link on your phone. This page updates by itself once you confirm.'
            )}
          </p>
        {:else if state.qr}
          <p><Label label={whatsapp.string.WahaScan} /></p>
          <img class="waha-qr" alt="" src={'data:image/png;base64,' + state.qr} />
        {:else if state.status === 'STARTING' || state.status === 'SCAN_QR_CODE'}
          <p role="status"><Label label={whatsapp.string.WahaWaiting} /></p>
        {:else if state.status}
          <p role="status"><Label label={whatsapp.string.WahaDisconnected} /></p>
        {/if}
        {#if standalone && !state.connected && state.screenshotAvailable !== undefined}
          <button
            type="button"
            class="work-surface-button"
            disabled={screenshotBusy || screenshotUnsupported || !state.screenshotAvailable}
            title={screenshotUnsupported || !state.screenshotAvailable
              ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
              : undefined}
            aria-expanded={screenshot !== undefined}
            on:click={viewScreenshot}
          >
            {screenshot === undefined
              ? L('看 WhatsApp 那边的画面', 'View the WhatsApp session screen')
              : L('隐藏画面', 'Hide the screen')}
          </button>
          {#if screenshot}<img
              class="session-screen"
              src={screenshot}
              alt={L('自己的 WhatsApp 会话画面', 'Your WhatsApp session screen')}
            />{/if}
          {#if screenshotFailure}<p class="error" role="status">
              {L('暂时看不到画面，请稍后再试。', 'Could not view the screen. Try again later.')}
            </p>{/if}
        {/if}
        {#if standalone && !state.connected && state.status !== 'UNCONFIGURED'}
          <button
            class="work-surface-button"
            type="button"
            aria-expanded={pair}
            on:click={() => {
              pair = !pair
              pairCode = ''
            }}>{L('用验证码配对', 'Pair with a code')}</button
          >
          {#if pair}
            <label
              >{L('手机号（含国家区号）', 'Phone number with country code')}<input
                class="waha-field"
                type="tel"
                bind:value={number}
              /></label
            >
            <button class="work-surface-button" type="button" disabled={busy || !number.trim()} on:click={requestCode}
              >{L('取得验证码', 'Get pairing code')}</button
            >
            {#if pairCode}
              <p role="status">
                <strong class="pair-code">{pairCode.slice(0, 4)}-{pairCode.slice(4)}</strong>
                {L(
                  '手机打开「已连接的设备」→「用电话号码连接」，输入此码。',
                  'Open Linked devices → Link with phone number on your phone and enter this code.'
                )}
              </p>
            {/if}
            {#if pairFailure}
              <p role="alert">
                {L(
                  '暂时取不到验证码，请等候后重试或用二维码。',
                  'Could not get a code. Wait and retry or use the QR code.'
                )}
                {#if pairReason !== undefined}<Label label={pairReason} />{/if}
              </p>
            {/if}
          {/if}
        {/if}
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        <div class="buttons">
          {#if checkFailed}
            <Button disabled={busy} on:click={retry}><span slot="content">{L('重试', 'Retry')}</span></Button>
          {/if}
          <Button
            label={state.connected ? whatsapp.string.Save : whatsapp.string.Cancel}
            on:click={() => dispatch('close', { connected: state?.connected })}
          />
          {#if !state.connected && state.status !== 'UNCONFIGURED'}
            <Button
              label={state.status === 'FAILED' ? whatsapp.string.WahaRefreshQr : whatsapp.string.Connect}
              kind="primary"
              disabled={busy}
              on:click={save}
            />
          {/if}
        </div>
      {:else if state !== undefined}
        <label>
          <span><Label label={whatsapp.string.PhoneNumberId} /></span>
          <input
            class="waha-field"
            name="phoneNumberId"
            bind:value={phoneNumberId}
            inputmode="numeric"
            pattern="[0-9]+"
            required
            disabled={busy || error === whatsapp.string.Unavailable || connected}
          />
        </label>
        <label>
          <span><Label label={whatsapp.string.WabaId} /></span>
          <input
            class="waha-field"
            name="wabaId"
            bind:value={wabaId}
            inputmode="numeric"
            pattern="[0-9]+"
            required
            disabled={busy || error === whatsapp.string.Unavailable || connected}
          />
        </label>
        <label>
          <span><Label label={whatsapp.string.AccessToken} /></span>
          <input
            class="waha-field"
            name="accessToken"
            type="password"
            bind:value={token}
            autocomplete="off"
            spellcheck="false"
            required={!connected}
            disabled={busy}
          />
        </label>
        {#if connected}<small><Label label={whatsapp.string.TokenHint} /></small>{/if}
        {#if webhook !== ''}
          <label>
            <span><Label label={whatsapp.string.Webhook} /></span>
            <input class="waha-field" aria-label="Webhook" value={webhook} readonly />
          </label>
        {/if}
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        <div class="buttons">
          <Button label={whatsapp.string.Cancel} disabled={busy} on:click={() => dispatch('close')} />
          <Button
            label={connected ? whatsapp.string.Save : whatsapp.string.Connect}
            kind="primary"
            loading={busy}
            disabled={busy ||
              error === whatsapp.string.Unavailable ||
              !/^[0-9]+$/.test(phoneNumberId) ||
              !/^[0-9]+$/.test(wabaId) ||
              (!connected && token.trim() === '')}
            on:click={save}
          />
        </div>
      {:else if error !== undefined}
        <p role="alert"><Label label={error} /></p>
        <div class="buttons">
          <Button disabled={busy} on:click={retry}><span slot="content">{L('重试', 'Retry')}</span></Button>
          <Button label={whatsapp.string.Cancel} on:click={() => dispatch('close')} />
        </div>
      {/if}
    </form>
  </WahaControls>
</WorkSurface>

<style>
  .pair-code {
    display: block;
    margin-block: 0.6rem;
    font-size: 1.8rem;
    letter-spacing: 0.14em;
    color: var(--theme-heading);
  }
  .session-screen {
    display: block;
    max-width: 100%;
    max-height: 24rem;
    object-fit: contain;
    margin-top: 0.6rem;
  }
  .waha-qr {
    width: min(16rem, 100%);
    height: auto;
  }
  .whatsapp-connect {
    width: min(28rem, 90vw);
    padding: 1.5rem;
    border-radius: 0.75rem;
    background: var(--popup-bg-color);
    box-shadow: var(--popup-shadow);
  }
  h2 {
    margin: 0 0 1.5rem;
    font-size: 1.2rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  input {
    width: 100%;
    min-width: 0;
    padding: 0.6rem;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.4rem;
    background: var(--theme-button-default);
    color: var(--theme-content-color);
  }
  small {
    display: block;
    margin-top: 0.5rem;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  .error {
    color: var(--theme-error-color);
    margin-top: 1rem;
  }
</style>
