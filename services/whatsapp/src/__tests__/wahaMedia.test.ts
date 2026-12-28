// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomBytes } from 'crypto'
import { mkdtemp, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { WahaMedia } from '../wahaMedia'

test('WAHA media is downloaded only from the configured WAHA and scoped to the owner session', async () => {
  const inboxDirectory = await mkdtemp(join(tmpdir(), 'waha-media-test-'))
  const key = randomBytes(32).toString('hex')
  const request = jest.fn(async (_input: URL | RequestInfo, _init?: RequestInit) => new Response('synthetic-media'))
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const media = new WahaMedia(
    {
      port: 0,
      accountsUrl: '',
      secret: '',
      publicUrl: 'http://localhost',
      allowedOrigins: [],
      graphUrl: '',
      graphVersion: '',
      wahaUrl: 'http://127.0.0.1:8099',
      wahaApiKey: key,
      inboxDirectory
    },
    request as unknown as typeof fetch
  )
  try {
    // Only WAHA's file route is accepted, wherever the URL claims to be.
    expect(await media.save('first', 'keys', { url: 'http://127.0.0.1:8099/api/keys' })).toBe(false)
    expect(await media.save('first', 'escape', { url: 'http://localhost:3000/api/files/../keys' })).toBe(false)
    expect(await media.save('first', 'other', { url: 'http://192.0.2.10:9999/media/a' })).toBe(false)
    // Non-http schemes keep backslashes and dot segments in the path; the fetched URL must still be a WAHA file.
    expect(await media.save('first', 'scheme', { url: 'foo://x/api/files/a\\..\\..\\keys' })).toBe(false)
    expect(request).not.toHaveBeenCalled()

    // WAHA builds media URLs from WAHA_BASE_URL (http://localhost:3000 by default); they are re-based onto the configured WAHA.
    expect(
      await media.save('first', 'msg', { url: 'http://localhost:3000/api/files/session/a.jpg?download=1#part' })
    ).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    const [target, init] = request.mock.calls[0]
    expect(String(target)).toBe('http://127.0.0.1:8099/api/files/session/a.jpg?download=1')
    expect(new Headers(init?.headers).get('X-Api-Key')).toBe(key)
    expect(String(await media.read('first', 'msg'))).toBe('synthetic-media')
    expect(await media.read('second', 'msg')).toBeUndefined()

    expect(await media.save('first', 'relative', { url: '/api/files/b' })).toBe(true)
    expect(String(request.mock.calls[1][0])).toBe('http://127.0.0.1:8099/api/files/b')

    // A failed download is reported in the log with its cause, never with the key.
    request.mockImplementationOnce(async () => new Response('missing', { status: 404 }))
    expect(await media.save('first', 'gone', { url: '/api/files/c' })).toBe(false)
    expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toContain('HTTP 404')
    expect(JSON.stringify(warn.mock.calls)).not.toContain(key)
  } finally {
    warn.mockRestore()
    await rm(inboxDirectory, { recursive: true, force: true })
  }
})
