// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createWorkspaceCache } from './workspaceCache'

describe('workspace cache', () => {
  it('asks once for many images with the same login', async () => {
    const load = jest.fn(async (token: string) => `ws-${token}`)
    const get = createWorkspaceCache(load)
    const results = await Promise.all(Array.from({ length: 50 }, async () => await get('a')))
    expect(new Set(results)).toEqual(new Set(['ws-a']))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('keeps different logins apart', async () => {
    const load = jest.fn(async (token: string) => `ws-${token}`)
    const get = createWorkspaceCache(load)
    expect(await get('a')).toBe('ws-a')
    expect(await get('b')).toBe('ws-b')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('asks again after the time runs out', async () => {
    let time = 0
    const load = jest.fn(async () => 'ws')
    const get = createWorkspaceCache(load, { ttlMs: 1000, now: () => time })
    await get('a')
    time = 999
    await get('a')
    time = 1000
    await get('a')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('does not remember a failure', async () => {
    const load = jest.fn().mockRejectedValueOnce(new Error('dns')).mockResolvedValue('ws')
    const get = createWorkspaceCache(load)
    await expect(get('a')).rejects.toThrow('dns')
    expect(await get('a')).toBe('ws')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('stays within the size limit', async () => {
    const load = jest.fn(async (token: string) => token)
    const get = createWorkspaceCache(load, { maxEntries: 2 })
    await get('a')
    await get('b')
    await get('c')
    await get('c')
    expect(load).toHaveBeenCalledTimes(3)
  })
})
