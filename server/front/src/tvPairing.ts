// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// TVs waiting to be connected. With Redis every front instance sees them; without it they are kept in
// memory, which is enough for a single instance.
import { randomBytes, randomInt } from 'crypto'
import type { PictureStore } from './pictureCache'

export interface TvTarget {
  workspace: string
  key: string
}
export interface Pairings {
  /** Undefined when there is no room for another waiting TV. */
  create: () => Promise<{ id: string, code: string } | undefined>
  /**
   * Undefined: unknown or expired. The target is handed out once. Only the workspace is stored;
   * its key is read when the TV comes for it.
   */
  collect: (
    id: string,
    key: (workspace: string) => Promise<string | undefined>
  ) => Promise<{ target?: TvTarget } | undefined>
  /** False: no TV waits with this code. */
  claim: (code: string, workspace: string) => Promise<boolean>
  /** Counts one try for each caller, across all servers; false when one of them had too many. */
  attempt: (callers: string[], max: number) => Promise<boolean>
}
export type PairingStore = Pick<PictureStore, 'get' | 'set' | 'add' | 'take' | 'count'>

export const pairSeconds = 10 * 60
/** Waiting TVs on all servers together. */
const maxWaiting = 10_000
const maxInMemory = 3 * maxWaiting
const prefix = 'auraplex:tv:'

/** The few commands of Redis that are needed here, for a front that runs alone. */
export function memoryStore (): PairingStore {
  const entries = new Map<string, { expires: number, value: Buffer }>()
  const read = (key: string): Buffer | null => {
    const found = entries.get(key)
    if (found === undefined) return null
    if (found.expires > Date.now()) return found.value
    entries.delete(key)
    return null
  }
  const write = (key: string, value: Buffer, seconds: number): void => {
    entries.set(key, { expires: Date.now() + seconds * 1000, value })
  }
  return {
    get: async (key) => read(key),
    set: async (key, value, seconds) => {
      write(key, value, seconds)
    },
    add: async (key, value, seconds) => {
      if (entries.size >= maxInMemory) {
        const now = Date.now()
        for (const [id, it] of entries) if (it.expires <= now) entries.delete(id)
        if (entries.size >= maxInMemory) return false
      }
      if (read(key) !== null) return false
      write(key, value, seconds)
      return true
    },
    take: async (key) => {
      const value = read(key)
      entries.delete(key)
      return value
    },
    count: async (key, seconds) => {
      const count = Number(read(key)?.toString() ?? 0) + 1
      if (count === 1) write(key, Buffer.from('1'), seconds)
      else (entries.get(key) as { value: Buffer }).value = Buffer.from(String(count))
      return count
    }
  }
}

/** A store that does not answer must not keep the TV waiting. */
function withTimeout (store: PairingStore, ms: number): PairingStore {
  const limit = async <T>(value: Promise<T>): Promise<T> => {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('the store of the TV codes does not answer'))
      }, ms)
    })
    try {
      return await Promise.race([value, late])
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    get: async (key) => await limit(store.get(key)),
    set: async (key, value, seconds) => {
      await limit(store.set(key, value, seconds))
    },
    add: async (key, value, seconds) => await limit(store.add(key, value, seconds)),
    take: async (key) => await limit(store.take(key)),
    count: async (key, seconds) => await limit(store.count(key, seconds))
  }
}

export function createPairings (source: PairingStore = memoryStore(), timeout = 2000): Pairings {
  const store = withTimeout(source, timeout)
  const codeKey = (code: string): string => prefix + 'code:' + code
  const idKey = (id: string): string => prefix + 'id:' + id
  const waiting = Buffer.from('{}')
  return {
    create: async () => {
      if ((await store.count(prefix + 'waiting', pairSeconds)) > maxWaiting) return undefined
      const id = randomBytes(24).toString('hex')
      for (let attempt = 0; attempt < 20; attempt++) {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
        if (!(await store.add(codeKey(code), Buffer.from(id), pairSeconds))) continue
        await store.set(idKey(id), waiting, pairSeconds)
        return { id, code }
      }
    },
    collect: async (id, current) => {
      if (!/^[0-9a-f]{48}$/.test(id)) return undefined
      const value = await store.get(idKey(id))
      if (value === null) return undefined
      const { workspace } = JSON.parse(value.toString())
      if (typeof workspace !== 'string') return {}
      const key = await current(workspace)
      if (key === undefined || key === '') return undefined
      // Only one of two requests at the same time gets it.
      return (await store.take(idKey(id))) === null ? undefined : { target: { workspace, key } }
    },
    claim: async (code, workspace) => {
      if (!/^\d{6}$/.test(code)) return false
      // Taking the code away makes sure that nobody else connects the same TV.
      const id = await store.take(codeKey(code))
      if (id === null) return false
      if ((await store.get(idKey(id.toString()))) === null) return false
      await store.set(idKey(id.toString()), Buffer.from(JSON.stringify({ workspace })), pairSeconds)
      return true
    },
    attempt: async (callers, max) => {
      const counts = await Promise.all(callers.map(async (it) => await store.count(prefix + 'try:' + it, pairSeconds)))
      return counts.every((it) => it <= max)
    }
  }
}
