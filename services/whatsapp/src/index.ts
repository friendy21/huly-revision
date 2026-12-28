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

import 'dotenv/config'
import { systemAccountUuid, MeasureMetricsContext, type Tx } from '@hcengineering/core'
import { getPlatformQueue } from '@hcengineering/kafka'
import { QueueTopic } from '@hcengineering/server-core'
import { setMetadata } from '@hcengineering/platform'
import serverClient, { getAccountClient } from '@hcengineering/server-client'
import serverToken, { generateToken } from '@hcengineering/server-token'
import { readConfig } from './config'
import { ConnectionStore } from './integrations'
import { createApp } from './server'
import { PersistentInbox } from './inbox'
import { WorkspaceReceiver } from './workspaceClient'
import { WhatsappAutomation } from './automation'
import { WahaHistory } from './wahaHistory'
import { OutgoingService, outgoingMessageId } from './outgoing'
import { WahaClient, WahaHttpError, WahaKeyRejected, WahaUnreachable } from './waha'

const config = readConfig()
setMetadata(serverClient.metadata.Endpoint, config.accountsUrl)
setMetadata(serverToken.metadata.Secret, config.secret)
setMetadata(serverToken.metadata.Service, 'whatsapp')
const account = getAccountClient(generateToken(systemAccountUuid, undefined, { service: 'whatsapp' }))
const store = new ConnectionStore(account)
const receiver: WorkspaceReceiver = new WorkspaceReceiver(account, store, async (client, entry, message, id) => {
  await automation.run(client, entry, message, id)
})
const automation = new WhatsappAutomation(config, store, receiver)
const inbox = new PersistentInbox(
  config.inboxDirectory ?? '/var/lib/whatsapp/inbox',
  (batch) => receiver.consume(batch),
  (file) => {
    console.error(
      file === undefined ? 'WhatsApp inbox storage unavailable' : 'WhatsApp event moved to failed folder',
      file ?? ''
    )
  }
)
// Per-session names and keys need WAHA 2026.6.1 or later (Plus was merged into Core there).
const minimumWaha = [2026, 6, 1]

function olderThan (version: string, minimum: number[]): boolean {
  const parts = version.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (parts === null) return false
  const current = parts.slice(1).map(Number)
  for (const [i, value] of minimum.entries()) {
    if (current[i] !== value) return current[i] < value
  }
  return false
}

/** One startup line naming the WAHA in use and whether it accepts the configured key (never the key). */
async function checkWaha (): Promise<void> {
  const { provider, wahaUrl, wahaApiKey } = config
  if (provider !== 'waha' || wahaUrl === undefined || wahaUrl === '' || (wahaApiKey ?? '') === '') return
  let host: string
  try {
    host = new URL(wahaUrl).host
  } catch {
    console.error('whatsapp: WHATSAPP_WAHA_URL is not a valid URL')
    return
  }
  try {
    const { version, engine, tier } = await new WahaClient({ ...config, wahaTimeoutMs: 5000 }).serverVersion()
    const details = [tier, engine].filter((value) => value !== undefined).join('/')
    console.log(
      `whatsapp: WAHA ${version ?? '(unknown version)'}${details === '' ? '' : ' ' + details} at ${host}, key accepted`
    )
    if (version !== undefined && olderThan(version, minimumWaha)) {
      console.warn(
        `whatsapp: WAHA ${version} is older than ${minimumWaha.join('.')}; per-session names and keys need ${minimumWaha.join('.')} or later`
      )
    }
  } catch (err) {
    const cause =
      err instanceof WahaKeyRejected
        ? 'key rejected HTTP ' + String(err.status ?? '401/403')
        : err instanceof WahaUnreachable
          ? err.reason
          : err instanceof WahaHttpError
            ? err.message.replace(/^WAHA /, '')
            : 'check failed: ' + (err instanceof Error ? err.name : 'unknown error')
    console.error(`whatsapp: WAHA at ${host} ${cause}`)
  }
}

async function main (): Promise<void> {
  // Diagnostic only: never blocks or fails the start.
  void checkWaha().catch(() => {})
  await inbox.start()
  const outgoing = new OutgoingService(store, receiver, config)
  const queue = getPlatformQueue('whatsapp-service')
  const ctx = new MeasureMetricsContext('whatsapp', {})
  queue.createConsumer<Tx>(
    ctx,
    QueueTopic.Tx,
    queue.getClientId(),
    async (_ctx, event, control) => {
      const id = outgoingMessageId(event.value)
      if (id === undefined) return
      try {
        await outgoing.handle(event.workspace, id)
      } catch {
        // Recovery reads pending records from Huly. Do not let the shared queue log message bodies.
        console.error('WhatsApp send processing interrupted', { messageId: id })
      }
      await control.heartbeat()
    },
    { fromBegining: true }
  )
  outgoing.start()
  const history = new WahaHistory(config, store, receiver)
  history.start()
  const server = createApp(
    config,
    store,
    inbox,
    fetch,
    async (entry) => {
      await receiver.notifyDisconnected(entry)
    },
    receiver,
    () => {
      history.wake()
    }
  ).listen(config.port, () => {
    console.log('WhatsApp service started', { port: config.port })
  })
  const shutdown = (): void => {
    server.close(() => {
      void queue
        .shutdown()
        .then(() => outgoing.close())
        .then(() => history.close())
        .then(() => inbox.close())
        .then(() => receiver.close())
    })
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
void main().catch(() => {
  console.error('WhatsApp service could not start')
  process.exitCode = 1
})
