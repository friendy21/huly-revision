//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//

import { getMetadata, type IntlString } from '@hcengineering/platform'
import presentation from '@hcengineering/presentation'
import { getIntegrationEventBus } from '@hcengineering/integration-client'
import { pki, md, cipher, util } from 'node-forge'
import whatsapp, { type WhatsappTemplate } from '@hcengineering/whatsapp'

export interface ConnectionState {
  provider?: 'waha' | 'meta'
  status?: string
  historyState?: string
  historyCount?: number
  mediaLimitMb?: number
  qr?: string
  screenshotAvailable?: boolean
  displayPhone?: string
  connected: boolean
  phoneNumberId?: string
  wabaId?: string
  webhook: string
  mode: string
  /** Free-form reply window in ms (24 hours unless shortened for local testing). */
  replyWindowMs?: number
}

export class ConnectionError extends Error {
  /**
   * `code` is the service's error code (or Timeout / Network when no answer came), `status` the HTTP status.
   * Neither ever holds a secret, so both are safe to log.
   */
  constructor (
    readonly label: IntlString,
    readonly code?: string,
    readonly status?: number
  ) {
    super(
      'WhatsApp connection failed' + (code !== undefined ? ': ' + code : status !== undefined ? ': HTTP ' + status : '')
    )
  }
}

// Codes the service may send with a 503 that name a WAHA problem instead of missing configuration.
const unavailableLabels: Record<string, IntlString> = {
  WahaUnreachable: whatsapp.string.WahaUnreachable,
  WahaKeyRejected: whatsapp.string.WahaKeyRejected,
  // A failed unlink or connect answers 503 Failed; that is not missing configuration.
  Failed: whatsapp.string.Failed
}

const errorLabels: Record<string, IntlString> = {
  ...unavailableLabels,
  Forbidden: whatsapp.string.Forbidden,
  SingleSession: whatsapp.string.WahaSingleSession,
  Conflict: whatsapp.string.Conflict,
  InvalidParameters: whatsapp.string.InvalidParameters,
  NotConnected: whatsapp.string.ConnectionRequired,
  TemplatesFailed: whatsapp.string.TemplatesFailed
}

function labelFor (labels: Record<string, IntlString>, code: string | undefined): IntlString | undefined {
  return code !== undefined && Object.prototype.hasOwnProperty.call(labels, code) ? labels[code] : undefined
}

// Auraplex: settings and supervision use the same authenticated service API.
export async function request<T> (path: string, method = 'GET', body?: object, timeoutMs = 15000): Promise<T> {
  const base = getMetadata(whatsapp.metadata.WhatsappURL)
  if (base === undefined || base === '') throw new ConnectionError(whatsapp.string.Unavailable, 'NoServiceUrl')
  let response: Response
  try {
    response = await fetch(base.replace(/\/$/, '') + '/api/' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + (getMetadata(presentation.metadata.Token) ?? ''),
        'Content-Type': 'application/json'
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (err) {
    // No answer at all (timeout, network, proxy reset): the service did not answer, which is not a configuration problem.
    const name = (err as { name?: unknown } | null)?.name
    throw new ConnectionError(
      whatsapp.string.ServiceUnreachable,
      name === 'TimeoutError' || name === 'AbortError' ? 'Timeout' : 'Network'
    )
  }
  // Read the JSON body first: a 503 may name a WAHA problem, and only the rest of them mean "not configured".
  let result: unknown
  let parsed = true
  try {
    result = await response.json()
  } catch {
    parsed = false
  }
  const field = (result as { code?: unknown } | null | undefined)?.code
  const code = typeof field === 'string' ? field : undefined
  if (response.status === 503) {
    throw new ConnectionError(labelFor(unavailableLabels, code) ?? whatsapp.string.Unavailable, code, response.status)
  }
  if (!parsed) {
    if (response.ok) throw new ConnectionError(whatsapp.string.Unavailable, undefined, response.status)
    // Some endpoints answer errors with a bare status: a refused request is a permission problem, anything else a plain failure.
    throw new ConnectionError(
      response.status === 401 || response.status === 403 ? whatsapp.string.Forbidden : whatsapp.string.Failed,
      undefined,
      response.status
    )
  }
  if (!response.ok) {
    throw new ConnectionError(labelFor(errorLabels, code) ?? whatsapp.string.Failed, code, response.status)
  }
  return result as T
}

/** Short, secret-free description of a failure for the browser console. */
export function describeFailure (err: unknown): string {
  if (err instanceof ConnectionError) {
    const parts = [err.code, err.status !== undefined ? 'HTTP ' + err.status : undefined]
    const text = parts.filter((part) => part !== undefined).join(' ')
    return text === '' ? 'unknown' : text
  }
  return err instanceof Error ? err.name + ': ' + err.message : String(err)
}

export interface ConnectionSummary {
  person: string
  phoneNumberId?: string
  displayPhone?: string
  connectedOn?: number
  provider?: 'waha' | 'meta'
  status?: string
}
export async function getConnections (): Promise<ConnectionSummary[]> {
  return await request<ConnectionSummary[]>('connections')
}

export async function getConnection (): Promise<ConnectionState> {
  return await request<ConnectionState>('connection')
}

export async function saveConnection (phoneNumberId: string, wabaId: string, token: string): Promise<void> {
  let encryptedToken
  if (token !== '') {
    const challenge = await request<{ keyId: string, publicKey: string }>('key')
    // Native randomness works on the local HTTP host too. Never fall back to a PRNG.
    const bytes = new Uint8Array(44)
    window.crypto.getRandomValues(bytes)
    const key = String.fromCharCode(...bytes.slice(0, 32))
    const iv = String.fromCharCode(...bytes.slice(32))
    const aes = cipher.createCipher('AES-GCM', key)
    aes.start({ iv, tagLength: 128 })
    aes.update(util.createBuffer(util.encodeUtf8(token)))
    aes.finish()
    const publicKey = pki.publicKeyFromPem(challenge.publicKey)
    encryptedToken = {
      keyId: challenge.keyId,
      key: util.encode64(
        publicKey.encrypt(key, 'RSA-OAEP', { md: md.sha256.create(), mgf1: { md: md.sha256.create() } })
      ),
      iv: util.encode64(iv),
      ciphertext: util.encode64(aes.output.getBytes()),
      tag: util.encode64(aes.mode.tag.getBytes())
    }
  }
  await request('connection', 'POST', { phoneNumberId, wabaId, encryptedToken })
  getIntegrationEventBus().emit('integration:created', {})
}

export async function disconnect (): Promise<void> {
  await request('connection', 'DELETE')
  getIntegrationEventBus().emit('integration:deleted', {})
}

export async function getTemplates (): Promise<WhatsappTemplate[]> {
  const result = await request<{ templates: WhatsappTemplate[] }>('templates')
  return result.templates
}

// Auraplex: all pairing operations act on the authenticated user's session.
export async function startWahaConnection (): Promise<ConnectionState> {
  // Starting a session runs several WAHA calls one after another, so it gets more time than a plain read.
  const result = await request<ConnectionState>('connection', 'POST', {}, 30000)
  getIntegrationEventBus().emit('integration:created', {})
  return result
}

export async function getWahaQr (): Promise<ConnectionState> {
  return await request<ConnectionState>('qr')
}

export async function readWahaAttachment (
  id: string,
  scope?: { employee: string, channel: string } | { group: string, employee?: string }
): Promise<{
    blob: Blob
    mime: string
    name: string
  }> {
  const base = getMetadata(whatsapp.metadata.WhatsappURL)
  if (base === undefined || base === '') throw new ConnectionError(whatsapp.string.Unavailable)
  const result = await fetch(
    base.replace(/\/$/, '') + (scope !== undefined && 'group' in scope ? '/api/group-media' : '/api/media'),
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + (getMetadata(presentation.metadata.Token) ?? ''),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ id, ...scope }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000)
    }
  )
  if (!result.ok) throw new ConnectionError(whatsapp.string.Failed)
  const mime = result.headers.get('X-WA-Mime') ?? 'application/octet-stream'
  return {
    blob: (await result.blob()).slice(0, undefined, mime),
    mime,
    name: decodeURIComponent(result.headers.get('X-WA-Name') ?? 'attachment')
  }
}

export async function sendWahaAttachment (channel: string, file: File, caption: string): Promise<void> {
  const base = getMetadata(whatsapp.metadata.WhatsappURL)
  if (base === undefined || base === '') throw new ConnectionError(whatsapp.string.Unavailable)
  const result = await fetch(base.replace(/\/$/, '') + '/api/send-media', {
    method: 'POST',
    body: file,
    headers: {
      Authorization: 'Bearer ' + (getMetadata(presentation.metadata.Token) ?? ''),
      'Content-Type': 'application/octet-stream',
      'X-WA-Channel': channel,
      'X-WA-Name': encodeURIComponent(file.name),
      'X-WA-Mime': file.type !== '' ? file.type : 'application/octet-stream',
      'X-WA-Caption': encodeURIComponent(caption.slice(0, 1000))
    },
    signal: AbortSignal.timeout(45000)
  })
  if (!result.ok) throw new ConnectionError(whatsapp.string.Failed)
}
