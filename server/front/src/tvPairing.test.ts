// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { addressGroup, clientAddress, createGuardedCache } from './guardedCache'
import { createPairings, memoryStore } from './tvPairing'

const target = { workspace: 'ws', key: 'k' }
const current = async (): Promise<string> => 'k'

test('a TV that asked one server is connected through another one', async () => {
  const store = memoryStore()
  const [one, two] = [createPairings(store), createPairings(store)]
  const pairing = await one.create()
  if (pairing === undefined) throw new Error('no pairing')
  expect(await two.collect(pairing.id, current)).toEqual({})
  expect(await two.claim(pairing.code, 'ws')).toBe(true)
  // The code works once, and the key is handed out once.
  expect(await one.claim(pairing.code, 'other')).toBe(false)
  const answers = await Promise.all([one.collect(pairing.id, current), two.collect(pairing.id, current)])
  expect(answers.filter((it) => it?.target !== undefined)).toEqual([{ target }])
  expect(await one.collect(pairing.id, current)).toBeUndefined()
})

test('codes end after ten minutes', async () => {
  const pairings = createPairings()
  const pairing = await pairings.create()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000 + 1)
  expect(await pairings.claim(pairing?.code ?? '', 'ws')).toBe(false)
  expect(await pairings.collect(pairing?.id ?? '', current)).toBeUndefined()
  clock.mockRestore()
})

test('made up workspaces do not push out the ones with a valid key', async () => {
  const load = jest.fn(async (key: string) => key)
  const cache = createGuardedCache(3, 1000, load)
  await cache.get('real')
  cache.trust('real')
  for (let i = 0; i < 20; i++) await cache.get('fake' + i)
  expect(load).toHaveBeenCalledTimes(21)
  await cache.get('real')
  expect(load).toHaveBeenCalledTimes(21)
  cache.forget('real')
  expect(cache.last('real')).toBe('real')
  await cache.get('real')
  expect(load).toHaveBeenCalledTimes(22)
})

test('only the entry written by the own proxy counts as the address', () => {
  const from = (forwarded: string | undefined, proxies: number): string =>
    clientAddress({ headers: { 'x-forwarded-for': forwarded }, socket: { remoteAddress: 'socket' } } as any, proxies)
  expect(from('fake, real', 1)).toBe('real')
  expect(from('fake, real, cdn', 2)).toBe('real')
  expect(from('fake', 0)).toBe('socket')
  expect(from(undefined, 1)).toBe('socket')
})

test('the key is never stored, and a closed screen connects nobody', async () => {
  const store = memoryStore()
  const set = jest.spyOn(store, 'set')
  const pairings = createPairings(store)
  const pairing = await pairings.create()
  expect(await pairings.claim(pairing?.code ?? '', 'ws')).toBe(true)
  expect(set.mock.calls.map(([, value]) => value.toString())).toEqual(['{}', '{"workspace":"ws"}'])
  expect(await pairings.collect(pairing?.id ?? '', async () => undefined)).toBeUndefined()
})

test('tries are counted across servers', async () => {
  const store = memoryStore()
  const [one, two] = [createPairings(store), createPairings(store)]
  const results = await Promise.all([one, two, one, two].map(async (it) => await it.attempt(['a'], 3)))
  expect(results.filter((it) => it)).toHaveLength(3)
  expect(await one.attempt(['b'], 3)).toBe(true)
})

test('a store that does not answer fails soon', async () => {
  const store = { ...memoryStore(), count: async () => await new Promise<number>(() => {}) }
  await expect(createPairings(store, 20).create()).rejects.toThrow('does not answer')
})

test('an older answer is used while the next one is read, but not for long', async () => {
  let time = 1_000_000
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => time)
  let answer = 0
  const load = jest.fn(async () => ++answer)
  const cache = createGuardedCache(10, 1000, load, 5000)
  expect(await cache.get('a')).toBe(1)
  time += 2000
  expect(await cache.get('a')).toBe(1)
  await new Promise(setImmediate)
  expect(await cache.get('a')).toBe(2)
  time += 7000
  expect(await cache.get('a')).toBe(3)
  // A failed read keeps the last answer for now and is tried again.
  time += 2000
  load.mockRejectedValueOnce(new Error('away'))
  expect(await cache.get('a')).toBe(3)
  await new Promise(setImmediate)
  expect(await cache.get('a')).toBe(3)
  await new Promise(setImmediate)
  expect(await cache.get('a')).toBe(4)
  clock.mockRestore()
})

test('a whole IPv6 network counts as one caller', () => {
  expect(addressGroup('2001:db8:1:2:aaaa::1')).toBe(addressGroup('2001:0db8:1:2::ffff'))
  expect(addressGroup('2001:db8:1:3::1')).not.toBe(addressGroup('2001:db8:1:2::1'))
  expect(addressGroup('::ffff:10.0.0.1')).toBe('10.0.0.1')
  expect(addressGroup('10.0.0.1')).toBe('10.0.0.1')
})
