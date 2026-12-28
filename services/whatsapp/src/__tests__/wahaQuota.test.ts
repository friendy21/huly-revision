// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { quotaStatus, withinNewChatQuota } from '../wahaQuota'
import { FeatureError } from '../wahaFeatures'
import type { WahaClient } from '../waha'

it('shares a quota snapshot and leaves established chats and groups available', async () => {
  const optionalFeature = jest.fn(async (path: string) =>
    path.endsWith('timelock') ? { isActive: true } : { totalQuota: 10, usedQuota: 8 }
  )
  const api = {
    feature: async () => ({ engine: 'MOCK' }),
    optionalFeature,
    historyMessages: async (_session: string, chat: string) => (chat.startsWith('15550111') ? [{}] : [])
  } as unknown as WahaClient
  const send = jest.fn(async () => 'sent')
  expect(await quotaStatus(api, api, 'quota-fixture', '15550222222@c.us')).toMatchObject({
    remaining: 2,
    locked: true,
    newChat: true
  })
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550222222@c.us', send)).rejects.toThrow('NewChatLocked')
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550111111@c.us', send)).resolves.toBe('sent')
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550111111@g.us', send)).resolves.toBe('sent')
  expect(optionalFeature).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(2)
})

it('sends when the quota cannot be read and reads it again soon instead of after a minute', async () => {
  let now = 1_800_000_000_000
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  let failing = true
  const optionalFeature = jest.fn(async (path: string) => {
    if (failing) throw new FeatureError(409, 'Failed')
    return path.endsWith('timelock') ? { isActive: false } : { totalQuota: 10, usedQuota: 10, cappingStatus: 'CAPPED' }
  })
  const api = {
    feature: async () => ({ engine: 'MOCK' }),
    optionalFeature,
    historyMessages: async () => []
  } as unknown as WahaClient
  const send = jest.fn(async () => 'sent')
  try {
    await expect(withinNewChatQuota(api, api, 'quota-unreadable', '15550333333@c.us', send)).resolves.toBe('sent')
    expect(await quotaStatus(api, api, 'quota-unreadable', '15550333333@c.us')).toMatchObject({
      capped: false,
      newChat: undefined
    })
    expect(optionalFeature).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('whatsapp quota read failed'))

    failing = false
    now += 6_000
    await expect(withinNewChatQuota(api, api, 'quota-unreadable', '15550333333@c.us', send)).rejects.toThrow(
      'NewChatQuota'
    )
    expect(optionalFeature).toHaveBeenCalledTimes(4)
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    clock.mockRestore()
    warn.mockRestore()
  }
})
