// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Remembers the account service's "which workspace is this login for" answer for a short time,
// so a page with many images asks once instead of once per image.

export interface WorkspaceCacheOptions {
  ttlMs?: number
  maxEntries?: number
  now?: () => number
}

interface Entry<T> {
  value: Promise<T>
  expires: number
}

export function createWorkspaceCache<T> (
  load: (token: string) => Promise<T>,
  options: WorkspaceCacheOptions = {}
): (token: string) => Promise<T> {
  const ttlMs = options.ttlMs ?? 2 * 60 * 1000
  const maxEntries = options.maxEntries ?? 1000
  const now = options.now ?? Date.now
  const entries = new Map<string, Entry<T>>()

  return async (token: string): Promise<T> => {
    const time = now()
    const cached = entries.get(token)
    if (cached !== undefined && cached.expires > time) return await cached.value

    if (entries.size >= maxEntries) {
      for (const [key, entry] of entries) {
        if (entry.expires <= time) entries.delete(key)
      }
      if (entries.size >= maxEntries) entries.clear()
    }

    // Share one request between images that arrive at the same moment; never keep a failure.
    const value = load(token)
    const entry = { value, expires: time + ttlMs }
    entries.set(token, entry)
    value.catch(() => {
      if (entries.get(token) === entry) entries.delete(token)
    })
    return await value
  }
}
