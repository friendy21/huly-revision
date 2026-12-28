// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHmac, randomBytes } from 'crypto'
import {
  parseWahaEvent,
  sessionName,
  verifyWahaSignature,
  WahaClient,
  WahaHttpError,
  WahaKeyRejected,
  WahaUnreachable
} from '../waha'
import type { Config } from '../config'

const testConfig = (wahaApiKey = 'local-test-placeholder'): Config => ({
  port: 0,
  accountsUrl: '',
  secret: '',
  publicUrl: 'http://localhost',
  allowedOrigins: [],
  graphUrl: '',
  graphVersion: '',
  wahaUrl: 'http://localhost',
  wahaApiKey
})

test('WAHA HMAC authenticates the exact bytes and refuses an unset secret', () => {
  const raw = Buffer.from('{"event":"message"}')
  const secret = randomBytes(32).toString('hex')
  const signature = createHmac('sha512', secret).update(raw).digest('hex')
  expect(verifyWahaSignature(raw, signature, secret)).toBe(true)
  expect(verifyWahaSignature(Buffer.from('changed'), signature, secret)).toBe(false)
  expect(verifyWahaSignature(raw, signature, '')).toBe(false)
})

test('WAHA maps only direct conversations and preserves outbound phone messages', () => {
  const payload = { id: 'fake', timestamp: 1, fromMe: true, from: '15550100001@c.us', body: 'test' }
  for (const to of ['status@broadcast', '1@g.us', '1@newsletter']) {
    expect(parseWahaEvent('message.any', 'session', '15550100001', { ...payload, to }).messages).toEqual([])
  }
  expect(
    parseWahaEvent('message.any', 'session', '15550100001', { ...payload, to: '15550100002@c.us' }).messages
  ).toMatchObject([{ outgoing: true, phone: '15550100002', wamid: 'fake' }])
  expect(sessionName('test', 'owner')).toMatch(/^huly-[a-f0-9]{32}$/)
  expect(sessionName('test', 'owner')).not.toBe(sessionName('test', 'other'))
})

test('a single-session Core response maps to a stable application error', async () => {
  const client = new WahaClient(
    {
      port: 0,
      accountsUrl: '',
      secret: '',
      publicUrl: 'http://localhost',
      allowedOrigins: [],
      graphUrl: '',
      graphVersion: '',
      wahaUrl: 'http://localhost',
      wahaApiKey: randomBytes(32).toString('hex')
    },
    jest
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('WAHA Core supports only the default session', { status: 422 }))
  )
  await expect(client.bind(sessionName('fake', 'fake'))).rejects.toThrow('SingleSession')
})

test('WAHA Core refusing a session name on a read is SingleSession too, before any create', async () => {
  const fetcher = jest.fn(
    async (_url: URL, _init: RequestInit) =>
      new Response('{"message":"WAHA Core supports only the default session"}', { status: 422 })
  )
  const client = new WahaClient(testConfig(), fetcher as unknown as typeof fetch)
  await expect(client.status('huly-session')).rejects.toThrow('SingleSession')
  await expect(client.bind('huly-session')).rejects.toThrow('SingleSession')
  expect(fetcher.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
})

test('WAHA failures carry their cause: HTTP status, rejected key or no answer, never the key', async () => {
  const key = randomBytes(24).toString('hex')
  const failing = new WahaClient(testConfig(key), jest.fn().mockResolvedValue(new Response('', { status: 500 })))
  const http = await failing.status('huly-session').catch((err) => err)
  expect(http).toBeInstanceOf(WahaHttpError)
  expect(http.status).toBe(500)
  expect(http.message).toBe('WAHA GET /api/sessions/huly-session answered HTTP 500')
  const rejected = await new WahaClient(testConfig(key), jest.fn().mockResolvedValue(new Response('', { status: 401 })))
    .status('huly-session')
    .catch((err) => err)
  expect(rejected).toBeInstanceOf(WahaKeyRejected)
  expect(rejected.status).toBe(401)
  expect(rejected.message).toContain('HTTP 401')
  expect(rejected.message).toContain('/api/sessions/huly-session')
  expect(rejected.message).not.toContain(key)
  const refused = Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
  })
  const unreachable = await new WahaClient(testConfig(key), jest.fn().mockRejectedValue(refused))
    .status('huly-session')
    .catch((err) => err)
  expect(unreachable).toBeInstanceOf(WahaUnreachable)
  expect(unreachable.reason).toBe('unreachable: ECONNREFUSED')
  const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
  const slow = await new WahaClient({ ...testConfig(key), wahaTimeoutMs: 5000 }, jest.fn().mockRejectedValue(timeout))
    .status('huly-session')
    .catch((err) => err)
  expect(slow.reason).toBe('unreachable: timed out after 5 s')
  const keys = await new WahaClient(testConfig(key), jest.fn().mockResolvedValue(new Response('', { status: 404 })))
    .createSessionKey('huly-session')
    .catch((err) => err)
  expect(keys).toBeInstanceOf(WahaHttpError)
  expect(keys.message).toBe('WAHA POST /api/keys answered HTTP 404')
})

test('unlinking deletes the WAHA session even when a stopped session refuses the logout', async () => {
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 422 }))
    .mockResolvedValueOnce(new Response('', { status: 200 }))
  await new WahaClient(testConfig(), fetcher).disconnect('huly-session')
  expect(fetcher.mock.calls.map(([url, init]) => init.method + ' ' + url.pathname)).toEqual([
    'POST /api/sessions/huly-session/logout',
    'DELETE /api/sessions/huly-session'
  ])
})

test('history chats are sorted by a field WAHA accepts and WEBJS object ids are normalised', async () => {
  const fetcher = jest
    .fn()
    .mockResolvedValue(
      Response.json([{ id: '15550100002@c.us' }, { id: { _serialized: '15550100003@c.us' } }, { id: 42 }])
    )
  const chats = await new WahaClient(testConfig(), fetcher).historyChats('huly-session', 0, 50)
  expect(new URL(fetcher.mock.calls[0][0]).searchParams.get('sortBy')).toBe('conversationTimestamp')
  // One entry per row so the caller's paging still sees a full page.
  expect(chats).toEqual([{ id: '15550100002@c.us' }, { id: '15550100003@c.us' }, { id: undefined }])
})

test('group discovery reads GOWS rows and pages past the first 100 groups', async () => {
  const page = Array.from({ length: 100 }, (_, i) => ({
    JID: '1555010' + String(1000 + i) + '@g.us',
    Name: 'Group ' + String(i)
  }))
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json([{ id: { _serialized: '155501234567@g.us' }, name: 'Last' }]))
  const groups = await new WahaClient(testConfig(), fetcher).groups('huly-session')
  expect(groups).toHaveLength(101)
  expect(groups[0]).toEqual({ id: '15550101000@g.us', name: 'Group 0' })
  expect(groups[100]).toEqual({ id: '155501234567@g.us', name: 'Last' })
  expect(fetcher.mock.calls.map(([url]) => new URL(url).searchParams.get('offset'))).toEqual(['0', '100'])
  // An engine that ignores the offset repeats the same page: stop instead of looping to the cap.
  const repeating = jest.fn(async () => Response.json(page))
  expect(await new WahaClient(testConfig(), repeating).groups('huly-session')).toHaveLength(100)
  expect(repeating).toHaveBeenCalledTimes(2)
})

test('incoming calls are recorded distinctly without inferring a missed call', () => {
  const payload = { id: 'fake-call', from: '15550100002@c.us', timestamp: 1 }
  expect(parseWahaEvent('call.received', 'session', '15550100001', payload).messages).toEqual([
    expect.objectContaining({ wamid: 'call:fake-call', outgoing: false, phone: '15550100002' })
  ])
  expect(parseWahaEvent('call.received', 'session', '15550100001', { ...payload, isGroup: true }).messages).toEqual([])
})

test('group send keeps the group JID and filters invalid group IDs from discovery', async () => {
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { id: '155501234567@g.us', subject: 'Fake Team' },
          { id: 'status@broadcast', subject: 'Ignore' }
        ])
      )
    )
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'fake-outgoing' })))
  const client = new WahaClient(testConfig(), fetcher)
  expect(await client.groups('session')).toEqual([{ id: '155501234567@g.us', name: 'Fake Team' }])
  await client.send('session', '155501234567@g.us', 'Fake text')
  expect(JSON.parse(fetcher.mock.calls[1][1].body).chatId).toBe('155501234567@g.us')
})
