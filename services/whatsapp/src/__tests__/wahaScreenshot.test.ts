// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import { canScreenshot } from '../wahaAdmin'
import { WahaClient } from '../waha'
import type { Config } from '../config'

it('allows screenshots only in explicit disconnected or pairing states', () => {
  expect(canScreenshot('WORKING')).toBe(false)
  expect(canScreenshot(undefined)).toBe(false)
  expect(canScreenshot('STARTING')).toBe(true)
  expect(canScreenshot('FAILED')).toBe(true)
})
it('handles unsupported screenshots and rejects non-image data', async () => {
  const config = { wahaUrl: 'https://example.test', wahaApiKey: 'test-only' } as Config
  const unsupported = new WahaClient(config, async () => new Response(null, { status: 404 }))
  const invalid = new WahaClient(
    config,
    async () => new Response('bad bytes', { headers: { 'Content-Type': 'image/png' } })
  )
  await expect(unsupported.screenshot('fake')).rejects.toThrow('Unsupported')
  await expect(invalid.screenshot('fake')).rejects.toThrow('Failed')
})
it('asks WAHA for the image itself and also accepts the Base64 JSON form', async () => {
  const config = { wahaUrl: 'https://example.test', wahaApiKey: 'test-only' } as Config
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW6kAAAAASUVORK5CYII=',
    'base64'
  )
  const accept: string[] = []
  const raw = new WahaClient(config, (async (_url: URL, init: RequestInit) => {
    accept.push(new Headers(init.headers).get('Accept') ?? '')
    return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } })
  }) as typeof fetch)
  await expect(raw.screenshot('fake')).resolves.toBe('data:image/png;base64,' + png.toString('base64'))
  expect(accept).toEqual(['image/jpeg, image/png'])
  const json = new WahaClient(config, async () =>
    Response.json({ mimetype: 'image/png', data: png.toString('base64') })
  )
  await expect(json.screenshot('fake')).resolves.toBe('data:image/png;base64,' + png.toString('base64'))
  const fake = new WahaClient(config, async () =>
    Response.json({ mimetype: 'image/png', data: Buffer.from('not an image').toString('base64') })
  )
  await expect(fake.screenshot('fake')).rejects.toThrow('Failed')
  const other = new WahaClient(config, async () =>
    Response.json({ mimetype: 'text/html', data: png.toString('base64') })
  )
  await expect(other.screenshot('fake')).rejects.toThrow('Failed')
})
