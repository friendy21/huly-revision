// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import express from 'express'
import { once } from 'node:events'
import { AccountRole, type WorkspaceUuid } from '@hcengineering/core'
import type { Response as ExpressResponse } from 'express'
import { canScreenshot, failureCause, registerWahaAdmin, safeSessionStatus, wahaFailure } from '../wahaAdmin'
import { applyProfile, profileTemplate } from '../wahaProfile'
import { FeatureError } from '../wahaFeatures'
import { WahaHttpError, WahaKeyRejected, WahaUnreachable, sessionName, type WahaClient } from '../waha'
import type { Config } from '../config'
import type { ConnectionStore } from '../integrations'

it('rejects non-owners, returns only this workspace, and stops only a scoped session', async () => {
  const workspace = 'test-demo-workspace' as WorkspaceUuid
  const socialId = 'demo-owner'
  const session = sessionName(workspace, socialId)
  const own = {
    workspaceUuid: workspace,
    socialId,
    data: { wahaSession: session, wahaStatus: 'WORKING', wahaPhone: '15550100001' }
  }
  const foreign = {
    ...own,
    workspaceUuid: 'other-workspace',
    data: { ...own.data, wahaSession: sessionName('other-workspace', socialId), wahaPhone: '15550100002' }
  }
  const updateWaha = jest.fn(async () => {})
  const store = { list: async () => [own, foreign], get: async () => own, updateWaha } as unknown as ConnectionStore
  const moves: Array<{ path: string, key: string | null }> = []
  const provider: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path === '/api/server/version') {
      return Response.json({ engine: 'MOCK', version: 'mock', environment: 'test-only' })
    }
    if (path === '/health') return Response.json({ status: 'ok' })
    if (path === '/api/server/status') return Response.json({ uptime: 100 })
    if (path === '/api/keys') return Response.json({ id: 'test-key-id', key: 'session-only' })
    if (path.endsWith('/stop')) {
      moves.push({ path, key: new Headers(init?.headers).get('X-Api-Key') })
      return Response.json({ status: 'STOPPED' })
    }
    return new Response(null, { status: 200 })
  }
  const app = express()
  app.use(express.json())
  app.use((req, res, next) => {
    res.locals.role = req.get('X-Test-Owner') === '1' ? AccountRole.Owner : AccountRole.User
    res.locals.workspace = workspace
    next()
  })
  const audit = jest.fn(async () => {})
  registerWahaAdmin({
    app,
    store,
    request: provider,
    employeeName: async () => 'Fake employee',
    audit,
    workspaceConfig: async () => ({ wahaUrl: 'https://example.test', wahaApiKey: 'test-only' }) as Config
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (address == null || typeof address === 'string') throw new Error('Missing test server')
    const send = async (path: string, owner: boolean, body?: object): Promise<Response> =>
      await fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
        method: body != null ? 'POST' : 'GET',
        headers: { 'X-Test-Owner': owner ? '1' : '0', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    expect((await send('waha-service-status', false)).status).toBe(403)
    expect((await send('waha-sessions-bulk', false, { action: 'stop', count: 1 })).status).toBe(403)
    const status = await (await send('waha-service-status', true)).json()
    expect(status).toMatchObject({ healthy: true, sessions: [{ phone: '•••• 0001', status: 'WORKING' }] })
    expect(JSON.stringify(status)).not.toContain('test-only')
    expect((await send('waha-sessions-bulk', true, { action: 'stop', count: 2 })).status).toBe(409)
    expect((await send('waha-sessions-bulk', true, { action: 'stop', count: 1 })).status).toBe(200)
    const job = await (await send('waha-sessions-bulk', true)).json()
    expect(job).toMatchObject({ count: 1, job: { done: true, results: [{ phone: '•••• 0001', outcome: 'ok' }] } })
    expect(moves).toEqual([{ path: '/api/sessions/' + session + '/stop', key: 'session-only' }])
    expect(updateWaha).toHaveBeenCalledWith(session, 'STOPPED')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

it('validates a company template and expands employee placeholders literally', async () => {
  expect(() =>
    profileTemplate({ name: 'Demo', about: 'Info', picture: { mimetype: 'image/png', data: 'aW52YWxpZA==' } })
  ).toThrow()
  const template = profileTemplate({ name: 'Demo - {employee} / {员工名}', about: 'Info', picture: 'remove' })
  const feature = jest.fn(async () => ({}))
  await applyProfile({ feature } as unknown as WahaClient, 'fake', template, 'Test $&')
  expect(feature.mock.calls).toEqual([
    ['/api/fake/profile/name', 'PUT', { name: 'Demo - Test $& / Test $&' }, true],
    ['/api/fake/profile/status', 'PUT', { status: 'Info' }, true],
    ['/api/fake/profile/picture', 'DELETE', undefined, true]
  ])
})

it('knows the passkey pairing states', () => {
  expect(safeSessionStatus('PASSKEY_REQUIRED')).toBe('PASSKEY_REQUIRED')
  expect(safeSessionStatus('PASSKEY_CONFIRMATION_REQUIRED')).toBe('PASSKEY_CONFIRMATION_REQUIRED')
  expect(safeSessionStatus('SOMETHING_NEW')).toBe('UNKNOWN')
  expect(canScreenshot('PASSKEY_REQUIRED')).toBe(true)
  expect(canScreenshot('PASSKEY_CONFIRMATION_REQUIRED')).toBe(true)
  expect(canScreenshot('WORKING')).toBe(false)
})

it('answers each WAHA failure with its own code and logs the cause without secrets', () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {})
  const answer = (err: unknown): { status: number, body: unknown } => {
    const result = { status: 0, body: undefined as unknown }
    const res = {
      req: { method: 'GET', path: '/api/screenshot' },
      status (code: number) {
        result.status = code
        return this
      },
      json (body: unknown) {
        result.body = body
        return this
      }
    }
    wahaFailure(res as unknown as ExpressResponse, err)
    return result
  }
  const network = new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 192.0.2.1:3200') })
  const unreachable = new WahaUnreachable(
    'GET',
    '/api/sessions/fake',
    new Error('connect ECONNREFUSED 192.0.2.1:3200'),
    10000
  )
  try {
    expect(answer(new WahaKeyRejected())).toEqual({ status: 503, body: { code: 'WahaKeyRejected' } })
    // A raw fetch failure can come from the account service, so it is not reported as a WAHA failure.
    expect(answer(network)).toEqual({ status: 503, body: { code: 'Unavailable' } })
    expect(answer(unreachable)).toEqual({ status: 503, body: { code: 'WahaUnreachable' } })
    expect(answer(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toEqual({
      status: 503,
      body: { code: 'Unavailable' }
    })
    expect(answer(new WahaHttpError(500, '/api/sessions/fake'))).toEqual({
      status: 503,
      body: { code: 'WahaUnreachable' }
    })
    expect(answer(new Error('SingleSession'))).toEqual({ status: 409, body: { code: 'SingleSession' } })
    expect(answer(new Error('account service failed'))).toEqual({ status: 503, body: { code: 'Unavailable' } })
    expect(answer(new FeatureError(409, 'NotReady'))).toEqual({ status: 409, body: { code: 'NotReady' } })
    const logged = error.mock.calls.map((call) => String(call[0])).join('\n')
    expect(logged).toContain('whatsapp GET /api/screenshot failed: WAHA rejected the API key')
    expect(logged).toContain('ECONNREFUSED 192.0.2.1:3200')
    expect(logged).not.toContain('NotReady')
  } finally {
    error.mockRestore()
  }
  expect(
    failureCause(
      new TypeError(
        'Request cannot be constructed from a URL that includes credentials: http://admin:test-only@example.test/api'
      )
    )
  ).not.toContain('test-only')
  expect(failureCause(new Error('chat 6588880001@c.us failed'))).toBe('Error: chat ••••0001@c.us failed')
})
