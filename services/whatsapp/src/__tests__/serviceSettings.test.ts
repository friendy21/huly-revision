// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomBytes } from 'crypto'
import { changeSettings, publicSettings, runtimeConfig } from '../serviceSettings'

test('service settings responses expose only secret suffixes', () => {
  const secret = randomBytes(24).toString('hex')
  const settings = changeSettings({}, { wahaApiKey: secret, regenerateWebhook: true }, new Set())
  const publicValue = publicSettings(settings.value)
  expect(publicValue.wahaKeyConfigured).toBe(true)
  expect(publicValue.wahaApiKey).toBeUndefined()
  expect(JSON.stringify(publicValue)).not.toContain(secret)
  expect(JSON.stringify(publicValue)).not.toContain(settings.value.webhookSecret)
})

test('settings report which WAHA values the server provides, and a saved value still wins', () => {
  const base = {
    port: 0,
    accountsUrl: '',
    secret: '',
    publicUrl: '',
    graphUrl: '',
    graphVersion: '',
    allowedOrigins: [],
    wahaUrl: 'http://127.0.0.1:3200',
    wahaApiKey: randomBytes(24).toString('hex')
  }
  const fromServer = publicSettings({}, base)
  expect(fromServer).toMatchObject({
    wahaAddressConfigured: false,
    wahaKeyConfigured: false,
    webhookConfigured: false,
    wahaAddressFromServer: true,
    wahaKeyFromServer: true,
    webhookFromServer: false
  })
  expect(JSON.stringify(fromServer)).not.toContain(base.wahaApiKey)
  expect(publicSettings({})).toMatchObject({
    wahaAddressFromServer: false,
    wahaKeyFromServer: false,
    webhookFromServer: false
  })
  const saved = changeSettings({}, { wahaApiKey: 'saved-test-key' }, new Set()).value
  expect(publicSettings(saved, base)).toMatchObject({ wahaKeyConfigured: true, wahaKeyFromServer: true })
  expect(runtimeConfig(base, saved).wahaApiKey).toBe('saved-test-key')
})

test('only workspace members may be selected and short secrets are fully masked', () => {
  expect(() => changeSettings({}, { supervisors: ['outsider'] }, new Set(['member']))).toThrow()
  const { value } = changeSettings({}, { supervisors: ['member', 'member'], historyDays: 45 }, new Set(['member']))
  expect(value.supervisors).toEqual(['member'])
  expect(publicSettings({ mailPassword: randomBytes(2).toString('hex') }).mailPassword).toBe('••••')
  expect(
    runtimeConfig(
      {
        port: 0,
        accountsUrl: '',
        secret: '',
        publicUrl: '',
        graphUrl: '',
        graphVersion: '',
        allowedOrigins: [],
        wahaApiKey: 'test-fallback'
      },
      value
    ).wahaApiKey
  ).toBe('test-fallback')
})
