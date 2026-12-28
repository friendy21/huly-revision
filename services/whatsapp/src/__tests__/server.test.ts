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

import type { Server } from 'http'
import { createHmac, randomBytes } from 'crypto'
import { AccountRole } from '@hcengineering/core'
import { getClient } from '@hcengineering/account-client'
import platform, { PlatformError, Severity, Status } from '@hcengineering/platform'
import { createApp } from '../server'
import type { ConnectionStore } from '../integrations'
import type { Config } from '../config'

import { sessionName } from '../waha'

jest.mock('@hcengineering/account-client', () => ({
  ...jest.requireActual('@hcengineering/account-client'),
  getClient: jest.fn()
}))

let server: Server
let base: string
const getLogin = jest.fn()
const inbox = { enqueue: jest.fn().mockResolvedValue(undefined) }
const store = {
  serviceSettings: jest.fn().mockResolvedValue({}),
  list: jest.fn(),
  get: jest.fn(),
  connect: jest.fn(),
  disconnect: jest.fn().mockResolvedValue(undefined),
  accessToken: jest.fn()
}
const graphRequest = jest.fn()
const config: Config = {
  port: 0,
  accountsUrl: 'http://localhost:1',
  secret: 'unused',
  publicUrl: 'http://localhost',
  allowedOrigins: ['http://localhost'],
  graphUrl: 'http://localhost:2',
  graphVersion: 'mock',
  appSecret: randomBytes(32).toString('hex'),
  verifyToken: randomBytes(32).toString('hex')
}

beforeAll(async () => {
  server = createApp(
    config,
    store as unknown as ConnectionStore,
    inbox,
    graphRequest as unknown as typeof fetch
  ).listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.on('listening', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Missing server address')
  base = 'http://127.0.0.1:' + address.port
})
afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((err) => {
      err !== undefined ? reject(err) : resolve()
    })
  )
})
beforeEach(() => {
  jest.clearAllMocks()
  getLogin.mockResolvedValue({ workspace: 'ws', account: 'owner', role: AccountRole.Owner })
  ;(getClient as jest.Mock).mockReturnValue({
    getLoginInfoByToken: getLogin,
    getSocialIds: async () => [{ _id: 'social', verifiedOn: 1 }]
  })
})

it('provides health, rejects missing credentials and allows ordinary members to bind', async () => {
  expect((await fetch(base + '/health')).status).toBe(200)
  expect((await fetch(base + '/api/key')).status).toBe(401)
  getLogin.mockResolvedValue({ workspace: 'ws', account: 'owner', role: AccountRole.User })
  expect((await fetch(base + '/api/key', { headers: { Authorization: 'Bearer local-test' } })).status).toBe(200)
  expect(store.get).not.toHaveBeenCalled()
})

it('returns only public connection fields and never accepts a plaintext token', async () => {
  store.get.mockResolvedValue({ data: { phoneNumberId: '123', wabaId: '456', accessToken: 'do-not-return' } })
  const headers = { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' }
  const response = await fetch(base + '/api/connection', { headers })
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.text()).not.toContain('do-not-return')
  store.connect.mockRejectedValue(new Error('TOKEN_REQUIRED'))
  const plain = await fetch(base + '/api/connection', {
    method: 'POST',
    headers,
    body: JSON.stringify({ phoneNumberId: '123', wabaId: '456', accessToken: 'do-not-accept' })
  })
  expect(plain.status).toBe(400)
  expect(store.connect.mock.calls[0][3]).toBeUndefined()
  expect(await plain.text()).not.toContain('do-not-accept')
})

function incoming (): object {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '100001' },
              messages: [
                { id: 'wamid.http', from: '6588880001', timestamp: '1700000000', type: 'text', text: { body: 'Hello' } }
              ]
            }
          }
        ]
      }
    ]
  }
}

it('verifies webhook challenges and checks signatures on original request bytes', async () => {
  const params = new URLSearchParams({
    'hub.mode': 'subscribe',
    'hub.verify_token': config.verifyToken ?? '',
    'hub.challenge': '123456'
  })
  const challenge = await fetch(base + '/webhook?' + params.toString())
  expect(challenge.status).toBe(200)
  expect(await challenge.text()).toBe('123456')
  params.set('hub.verify_token', 'wrong')
  expect((await fetch(base + '/webhook?' + params.toString())).status).toBe(403)
  const raw = JSON.stringify(incoming(), null, 2)
  const signature =
    'sha256=' +
    createHmac('sha256', config.appSecret ?? '')
      .update(raw)
      .digest('hex')
  const headers = { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature }
  expect((await fetch(base + '/webhook', { method: 'POST', headers, body: raw })).status).toBe(200)
  expect(inbox.enqueue).toHaveBeenCalledTimes(1)
  expect((await fetch(base + '/webhook', { method: 'POST', headers, body: JSON.stringify(incoming()) })).status).toBe(
    401
  )
  expect(inbox.enqueue).toHaveBeenCalledTimes(1)
})

it('returns 503 if durable queue persistence fails so delivery can retry', async () => {
  inbox.enqueue.mockRejectedValueOnce(new Error('disk unavailable'))
  const raw = JSON.stringify(incoming())
  const signature =
    'sha256=' +
    createHmac('sha256', config.appSecret ?? '')
      .update(raw)
      .digest('hex')
  expect(
    (
      await fetch(base + '/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature },
        body: raw
      })
    ).status
  ).toBe(503)
})

it('lets members read non-secret connection settings for replies and manage their own connection', async () => {
  getLogin.mockResolvedValue({ workspace: 'ws', account: 'member', role: AccountRole.User })
  store.get.mockResolvedValue({ data: { phoneNumberId: '100001', wabaId: '200001', accessToken: 'hidden' } })
  const headers = { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' }
  const state = await fetch(base + '/api/connection', { headers })
  expect(state.status).toBe(200)
  expect(await state.text()).not.toContain('hidden')
  expect((await fetch(base + '/api/connection', { headers, method: 'DELETE' })).status).toBe(200)
  expect(store.disconnect).toHaveBeenCalledWith('ws', 'social')
  expect((await fetch(base + '/api/connections', { headers })).status).toBe(403)
})

it('lists only sendable approved templates with the server-side token', async () => {
  getLogin.mockResolvedValue({ workspace: 'ws', account: 'member', role: AccountRole.User })
  store.get.mockResolvedValue({ data: { phoneNumberId: '100001', wabaId: '200001' } })
  store.accessToken.mockResolvedValue('server-only-token')
  graphRequest.mockResolvedValue({
    ok: true,
    json: async () => ({
      data: [
        {
          name: 'b_followup',
          language: 'zh_CN',
          status: 'APPROVED',
          components: [{ type: 'BODY', text: 'Hello {{1}}' }]
        },
        { name: 'a_thanks', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Thanks' }] },
        { name: 'draft', language: 'en_US', status: 'PENDING', components: [{ type: 'BODY', text: 'x' }] },
        {
          name: 'header_var',
          language: 'en_US',
          status: 'APPROVED',
          components: [
            { type: 'HEADER', format: 'TEXT', text: 'Order {{1}}' },
            { type: 'BODY', text: 'Ready' }
          ]
        },
        { name: 'named', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{name}}' }] },
        {
          name: 'image_header',
          language: 'en_US',
          status: 'APPROVED',
          components: [
            { type: 'HEADER', format: 'IMAGE' },
            { type: 'BODY', text: 'x' }
          ]
        }
      ]
    })
  })
  const response = await fetch(base + '/api/templates', { headers: { Authorization: 'Bearer local-test' } })
  expect(response.status).toBe(200)
  const text = await response.text()
  expect(text).not.toContain('server-only-token')
  expect(JSON.parse(text).templates).toEqual([
    { name: 'a_thanks', language: 'en_US', body: 'Thanks', parameterCount: 0 },
    { name: 'b_followup', language: 'zh_CN', body: 'Hello {{1}}', parameterCount: 1 }
  ])
  const [url, init] = graphRequest.mock.calls[0]
  expect(url).toContain('http://localhost:2/mock/200001/message_templates?status=APPROVED')
  expect(init.headers).toMatchObject({ Authorization: 'Bearer server-only-token' })
})

it('reports template errors with fixed text and refuses when not connected', async () => {
  store.get.mockResolvedValue({ data: { phoneNumberId: '100001', wabaId: '200001' } })
  store.accessToken.mockResolvedValue('server-only-token')
  graphRequest.mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ error: { code: 190, message: 'provider text server-only-token' } })
  })
  const failed = await fetch(base + '/api/templates', { headers: { Authorization: 'Bearer local-test' } })
  expect(failed.status).toBe(502)
  const body = await failed.text()
  expect(body).not.toContain('server-only-token')
  expect(JSON.parse(body)).toMatchObject({ code: 'TemplatesFailed', errorCode: '190' })
  store.get.mockResolvedValue(undefined)
  expect((await fetch(base + '/api/templates', { headers: { Authorization: 'Bearer local-test' } })).status).toBe(409)
})

it('returns only safe connection summaries to the workspace owner', async () => {
  store.list.mockResolvedValue([
    {
      workspaceUuid: 'ws',
      socialId: 'person-a',
      data: { phoneNumberId: '123', connectedOn: 42, token: 'hidden', content: 'private' }
    },
    { workspaceUuid: 'other', socialId: 'person-b', data: { phoneNumberId: '456' } }
  ])
  store.accessToken.mockResolvedValue('never-return')
  graphRequest.mockResolvedValue({ ok: true, json: async () => ({ display_phone_number: '+123' }) })
  const res = await fetch(base + '/api/connections', { headers: { Authorization: 'Bearer local-test' } })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual([
    { person: 'person-a', phoneNumberId: '123', connectedOn: 42, status: 'valid', displayPhone: '+123' }
  ])
})

it('never retrieves a WAHA QR from a session owned by someone else, even for an owner', async () => {
  const request = jest.fn()
  const session = sessionName('ws', 'other-person')
  store.get.mockResolvedValue({ data: { wahaSession: session } })
  const waha = createApp(
    {
      ...config,
      provider: 'waha',
      wahaUrl: 'http://127.0.0.1:2',
      wahaApiKey: randomBytes(32).toString('hex'),
      wahaWebhookSecret: randomBytes(32).toString('hex')
    },
    store as unknown as ConnectionStore,
    inbox,
    request
  ).listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve) => waha.once('listening', resolve))
    const address = waha.address()
    if (address === null || typeof address === 'string') throw new Error('Missing server address')
    const result = await fetch('http://127.0.0.1:' + address.port + '/api/qr?session=' + session, {
      headers: { Authorization: 'Bearer local-test' }
    })
    expect(await result.json()).toEqual({ provider: 'waha', connected: false })
    expect(request).not.toHaveBeenCalled()
  } finally {
    await new Promise<void>((resolve) =>
      waha.close(() => {
        resolve()
      })
    )
  }
})

it('keeps supervision opt-in even for owners and audits a granted conversation read', async () => {
  store.serviceSettings.mockResolvedValue({})
  const audits = jest.fn().mockResolvedValue(undefined)
  const rows = [
    { channel: 'channel', id: 'id', phone: '15550100001', name: 'Synthetic customer', content: 'synthetic' }
  ]
  const receiver = { auditAccess: audits, supervisionMessages: jest.fn().mockResolvedValue(rows) }
  const app = createApp(
    config,
    store as unknown as ConnectionStore,
    inbox,
    graphRequest,
    undefined,
    receiver as any
  ).listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve) => app.once('listening', resolve))
    const address = app.address()
    if (address === null || typeof address === 'string') throw new Error('Missing server address')
    const url = 'http://127.0.0.1:' + address.port + '/api/supervision/messages?employee=staff&channel=channel'
    const headers = { Authorization: 'Bearer local-test' }
    expect((await fetch(url, { headers })).status).toBe(403)
    expect(receiver.supervisionMessages).not.toHaveBeenCalled()
    store.serviceSettings.mockResolvedValue({ supervisors: ['owner'] })
    expect((await fetch(url, { headers })).status).toBe(200)
    expect(audits).toHaveBeenCalledWith('ws', 'owner', expect.stringContaining('staff'), 'channel')
  } finally {
    store.serviceSettings.mockResolvedValue({})
    await new Promise<void>((resolve) =>
      app.close(() => {
        resolve()
      })
    )
  }
})

const wahaConfig = (): Config => ({
  ...config,
  provider: 'waha',
  wahaUrl: 'http://127.0.0.1:2',
  wahaApiKey: randomBytes(32).toString('hex'),
  wahaWebhookSecret: randomBytes(32).toString('hex')
})

async function withApp (app: ReturnType<typeof createApp>, run: (url: string) => Promise<void>): Promise<void> {
  const listener = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve) => listener.once('listening', resolve))
    const address = listener.address()
    if (address === null || typeof address === 'string') throw new Error('Missing server address')
    await run('http://127.0.0.1:' + address.port)
  } finally {
    await new Promise<void>((resolve) =>
      listener.close(() => {
        resolve()
      })
    )
  }
}

const logged = (spy: jest.SpyInstance): string => spy.mock.calls.map((args) => String(args[0])).join('\n')

it('names the WAHA failure behind a connection check and keeps other failures Unavailable', async () => {
  const session = sessionName('ws', 'social')
  const linked = {
    workspaceUuid: 'ws',
    socialId: 'social',
    data: { wahaSession: session, wahaStatus: 'WORKING', wahaPhone: '15550100001' }
  }
  const settings = wahaConfig()
  const waha = { ...store, findWaha: jest.fn().mockResolvedValue(linked), updateWaha: jest.fn() }
  store.get.mockResolvedValue(linked)
  let answer = async (): Promise<Response> => new Response('', { status: 401 })
  const request = jest.fn(async () => await answer())
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await withApp(
      createApp(settings, waha as unknown as ConnectionStore, inbox, request as unknown as typeof fetch),
      async (url) => {
        const check = async (): Promise<[number, unknown]> => {
          const res = await fetch(url + '/api/connection', { headers: { Authorization: 'Bearer local-test' } })
          return [res.status, await res.json()]
        }
        expect(await check()).toEqual([503, { code: 'WahaKeyRejected' }])
        answer = async () => {
          throw new TypeError('fetch failed')
        }
        expect(await check()).toEqual([503, { code: 'WahaUnreachable' }])
        answer = async () => new Response('', { status: 500 })
        expect(await check()).toEqual([503, { code: 'WahaUnreachable' }])
        answer = async () => new Response('{"message":"WAHA Core supports only the default session"}', { status: 422 })
        expect(await check()).toEqual([409, { code: 'SingleSession' }])
        // An account-service failure is not a WAHA failure.
        store.get.mockRejectedValueOnce(new TypeError('fetch failed'))
        expect(await check()).toEqual([503, { code: 'Unavailable' }])
      }
    )
    const text = logged(errors)
    expect(text).toContain('GET /api/connection failed: WahaKeyRejected: WAHA rejected the API key')
    expect(text).toContain('answered HTTP 500')
    expect(text).toContain('admin key from server env')
    expect(text).not.toContain(settings.wahaApiKey)
    expect(waha.updateWaha).not.toHaveBeenCalled()
  } finally {
    errors.mockRestore()
  }
})

it('saves a lost session before notifying, survives a failed notification and can pair again', async () => {
  const session = sessionName('ws', 'social')
  const linked = {
    workspaceUuid: 'ws',
    socialId: 'social',
    data: { wahaSession: session, wahaStatus: 'WORKING', wahaPhone: '15550100001' }
  }
  const stopped = { ...linked, data: { wahaSession: session, wahaStatus: 'STOPPED' } }
  const updateWaha = jest.fn().mockResolvedValue(stopped)
  const notify = jest.fn().mockRejectedValue(new Error('transactor unavailable'))
  const waha = {
    ...store,
    findWaha: jest.fn().mockResolvedValueOnce(linked).mockResolvedValue(stopped),
    updateWaha,
    startWaha: jest.fn().mockResolvedValue(undefined)
  }
  store.get.mockResolvedValue(linked)
  let created = false
  const request = jest.fn(async (url: URL, init: RequestInit) => {
    if (url.pathname === '/api/sessions' && init.method === 'POST') {
      created = true
      return Response.json({ name: session, status: 'STARTING' }, { status: 201 })
    }
    if (url.pathname === '/api/sessions/' + session && init.method === 'GET') {
      return created ? Response.json({ name: session, status: 'SCAN_QR_CODE' }) : new Response('', { status: 404 })
    }
    return new Response('', { status: 404 })
  })
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await withApp(
      createApp(wahaConfig(), waha as unknown as ConnectionStore, inbox, request as unknown as typeof fetch, notify),
      async (url) => {
        const headers = { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' }
        const res = await fetch(url + '/api/connection', { headers })
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ provider: 'waha', connected: false, status: 'STOPPED' })
        expect(updateWaha).toHaveBeenCalledWith(session, 'STOPPED', undefined, true)
        expect(notify).toHaveBeenCalledWith(linked)
        expect(updateWaha.mock.invocationCallOrder[0]).toBeLessThan(notify.mock.invocationCallOrder[0])
        // WAHA no longer has the session: Connect creates it again.
        const again = await fetch(url + '/api/connection', { method: 'POST', headers, body: '{}' })
        expect(again.status).toBe(200)
        expect(await again.json()).toMatchObject({ provider: 'waha', connected: false, status: 'SCAN_QR_CODE' })
        expect(created).toBe(true)
        expect(waha.startWaha).toHaveBeenCalledWith('ws', 'social', session)
      }
    )
    await new Promise((resolve) => setImmediate(resolve))
    expect(notify).toHaveBeenCalledTimes(1)
    expect(logged(errors)).toContain('WAHA disconnect notification failed: Error: transactor unavailable')
  } finally {
    errors.mockRestore()
  }
})

it('unlinks even when WAHA cannot be reached and logs the cleanup failures', async () => {
  const session = sessionName('ws', 'social')
  const linked = { workspaceUuid: 'ws', socialId: 'social', data: { wahaSession: session, wahaStatus: 'WORKING' } }
  const waha = {
    ...store,
    revokeWahaKey: jest.fn().mockRejectedValue(new Error('synthetic revoke failure')),
    disconnectWaha: jest.fn().mockResolvedValue(undefined)
  }
  store.get.mockResolvedValue(linked)
  const request = jest.fn(async () => {
    throw new TypeError('fetch failed')
  })
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await withApp(
      createApp(wahaConfig(), waha as unknown as ConnectionStore, inbox, request as unknown as typeof fetch),
      async (url) => {
        const res = await fetch(url + '/api/connection', {
          method: 'DELETE',
          headers: { Authorization: 'Bearer local-test' }
        })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ connected: false })
      }
    )
    expect(waha.disconnectWaha).toHaveBeenCalledWith('ws', 'social')
    const text = logged(errors)
    expect(text).toContain('DELETE /api/connection WAHA key revoke failed: Error: synthetic revoke failure')
    expect(text).toContain('DELETE /api/connection WAHA logout failed: WahaUnreachable')
  } finally {
    errors.mockRestore()
  }
})

it('logs account-service outages during authentication and keeps refused tokens a 401', async () => {
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const headers = { Authorization: 'Bearer synthetic-user-token' }
    getLogin.mockRejectedValueOnce(new TypeError('fetch failed'))
    const outage = await fetch(base + '/api/key', { headers })
    expect(outage.status).toBe(503)
    expect(await outage.json()).toEqual({ code: 'Unavailable' })
    getLogin.mockRejectedValueOnce(new PlatformError(new Status(Severity.ERROR, platform.status.Unauthorized, {})))
    expect((await fetch(base + '/api/key', { headers })).status).toBe(401)
    expect(errors).toHaveBeenCalledTimes(1)
    expect(logged(errors)).toContain('GET /api/key (account service) failed: TypeError: fetch failed')
    expect(logged(errors)).not.toContain('synthetic-user-token')
  } finally {
    errors.mockRestore()
  }
})

it('tells the owner which WAHA values the server environment provides, without the values', async () => {
  const settings = { ...wahaConfig(), wahaWebhookSecret: undefined }
  ;(getClient as jest.Mock).mockReturnValue({
    getLoginInfoByToken: getLogin,
    getSocialIds: async () => [{ _id: 'social', verifiedOn: 1 }],
    getWorkspaceMembers: async () => []
  })
  await withApp(
    createApp(settings, store as unknown as ConnectionStore, inbox, jest.fn() as unknown as typeof fetch),
    async (url) => {
      const res = await fetch(url + '/api/service-settings', { headers: { Authorization: 'Bearer local-test' } })
      expect(res.status).toBe(200)
      const text = await res.text()
      expect(JSON.parse(text)).toMatchObject({
        wahaAddressConfigured: false,
        wahaKeyConfigured: false,
        wahaAddressFromServer: true,
        wahaKeyFromServer: true,
        webhookFromServer: false
      })
      expect(text).not.toContain(settings.wahaApiKey)
    }
  )
})
