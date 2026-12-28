// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Plain requests to the workspace server for the pages without sign-in. A full client would download
// and build the whole model each time, which takes seconds.
import { getClient as getAccountClient } from '@hcengineering/account-client'
import {
  concatLink,
  systemAccountUuid,
  type Class,
  type Doc,
  type DocumentQuery,
  type FindOptions,
  type Ref,
  type WorkspaceUuid
} from '@hcengineering/core'
import platform, { PlatformError } from '@hcengineering/platform'
import { generateToken } from '@hcengineering/server-token'

export interface WorkspaceReader {
  /** The short name in the address of the workspace. */
  url: string
  find: <T extends Doc>(_class: Ref<Class<T>>, query: DocumentQuery<T>, options?: FindOptions<T>) => Promise<T[]>
}

const timeout = 5000

/** Undefined when there is no such workspace. */
export async function openWorkspace (
  accountsUrl: string,
  workspace: WorkspaceUuid,
  service: string
): Promise<WorkspaceReader | undefined> {
  const token = generateToken(systemAccountUuid, workspace, { service })
  let login
  try {
    login = await getAccountClient(accountsUrl, token, timeout).selectWorkspace('', 'internal')
  } catch (err) {
    // Someone tries made up workspaces: a refusal, not a failure of this server.
    if (err instanceof PlatformError && err.status.code === platform.status.WorkspaceNotFound) return undefined
    throw err
  }
  if (login === undefined) return undefined
  const address = concatLink(login.endpoint.replace(/^ws/, 'http'), `/api/v1/find-all/${workspace}`)
  return {
    url: login.workspaceUrl,
    find: async (_class, query, options) => {
      const response = await fetch(address, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ _class, query, options }),
        signal: AbortSignal.timeout(timeout)
      })
      if (!response.ok) throw new Error(`${service}: ${response.status}`)
      const found = await response.json()
      return Array.isArray(found) ? found : (found?.value ?? [])
    }
  }
}
