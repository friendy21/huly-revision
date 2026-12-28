// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Helpers for the pages without sign-in: anyone can call them, so what they keep in memory is limited
// in a way that strangers cannot use against the screens and visitors that hold a valid key.
import type { Request } from 'express'
import { isIPv6 } from 'net'

export interface GuardedCache<T> {
  /** Reads at most once per ttl. With stale set, an older answer is used while the next one is read. */
  get: (key: string) => Promise<T>
  /** The last answer, also when it is too old to be used on its own. */
  last: (key: string) => T | undefined
  /** Asks again next time. */
  forget: (key: string) => void
  /** Someone showed a valid key for this entry: it is the last to make room. */
  trust: (key: string) => void
}

interface Entry<T> {
  expires: number
  value: Promise<T>
  known?: T
  /** When the known answer was read. */
  knownAt: number
  refreshing?: boolean
  trusted: boolean
}

export function createGuardedCache<T> (
  limit: number,
  ttl: number,
  load: (key: string) => Promise<T>,
  stale = 0
): GuardedCache<T> {
  const entries = new Map<string, Entry<T>>()
  const makeRoom = (): void => {
    if (entries.size < limit) return
    // The first is the one read longest ago.
    let oldest: string | undefined
    for (const [key, entry] of entries) {
      if (!entry.trusted) {
        entries.delete(key)
        return
      }
      oldest ??= key
    }
    if (oldest !== undefined) entries.delete(oldest)
  }
  return {
    get: async (key) => {
      const now = Date.now()
      const found = entries.get(key)
      if (found !== undefined && found.expires > now) {
        return found.refreshing === true ? (found.known as T) : await found.value
      }
      // Nobody has to wait for the next answer while the last one is recent.
      const refreshing = found !== undefined && found.knownAt > 0 && found.knownAt + ttl + stale > now && stale > 0
      entries.delete(key)
      makeRoom()
      const entry: Entry<T> = {
        expires: now + ttl,
        value: load(key),
        known: found?.known,
        knownAt: found?.knownAt ?? 0,
        refreshing,
        trusted: found?.trusted ?? false
      }
      entries.set(key, entry)
      const done = entry.value.then((value) => {
        entry.known = value
        entry.knownAt = Date.now()
        entry.refreshing = false
        return value
      })
      if (!refreshing) return await done
      done.catch(() => {
        // Asked again next time, and waited for once the last answer is too old.
        entry.refreshing = false
        entry.expires = 0
      })
      return entry.known as T
    },
    last: (key) => entries.get(key)?.known,
    forget: (key) => {
      const entry = entries.get(key)
      if (entry !== undefined) {
        entry.expires = 0
        entry.knownAt = 0
      }
    },
    trust: (key) => {
      const entry = entries.get(key)
      if (entry !== undefined) entry.trusted = true
    }
  }
}

/** Counts events per caller; true while there are fewer than the maximum in the window. */
export function createLimiter (
  max: number,
  windowMs: number
): { allowed: (id: string) => boolean, count: (id: string) => void, take: (ids: string[]) => boolean } {
  const counters = new Map<string, { until: number, count: number }>()
  const current = (id: string): number => {
    const found = counters.get(id)
    return found !== undefined && found.until > Date.now() ? found.count : 0
  }
  const allowed = (id: string): boolean => current(id) < max
  const count = (id: string): void => {
    const now = Date.now()
    if (current(id) > 0) {
      ;(counters.get(id) as { count: number }).count++
      return
    }
    if (counters.size >= 10_000) for (const [key, it] of counters) if (it.until <= now) counters.delete(key)
    counters.set(id, { until: now + windowMs, count: 1 })
  }
  return {
    allowed,
    count,
    // Checked and counted in one go, so requests at the same moment cannot slip through together.
    take: (ids) => {
      if (!ids.every(allowed)) return false
      ids.forEach(count)
      return true
    }
  }
}

/**
 * The address of the caller. Each proxy adds the address it was called from at the end of
 * x-forwarded-for, and everything before that can be made up by the caller, so only the entry of
 * the outermost own proxy counts: 1 for a single proxy, 2 for a CDN in front of it, 0 without any.
 * See docs/auraplex/front-settings.md for FRONT_PROXY_COUNT.
 */
export function clientAddress (req: Request, proxies: number): string {
  const list = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((it) => it.trim())
    .filter((it) => it !== '')
  const forwarded = proxies > 0 ? list[Math.max(0, list.length - proxies)] : undefined
  return addressGroup(forwarded ?? req.socket.remoteAddress ?? '')
}

/** One line has a whole /64 of IPv6 addresses, so these count as one caller. */
export function addressGroup (address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped !== null) return mapped[1]
  if (!isIPv6(address)) return address
  const [head, tail] = address.split('%')[0].toLowerCase().split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === undefined || tail === '' ? [] : tail.split(':')
  // An IPv4 address at the end takes the room of two groups.
  const size = left.length + right.length + (address.includes('.') ? 1 : 0)
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - size)).fill('0'), ...right]
  return (
    groups
      .slice(0, 4)
      .map((it) => it.replace(/^0+(?=.)/, ''))
      .join(':') + '::/64'
  )
}
