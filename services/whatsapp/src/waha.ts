// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { readWahaDisplay } from './wahaDisplay'
import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { Config } from './config'
import { SendError } from './graph'
import type { WebhookBatch } from './webhook'
import type { WhatsAppProvider } from './provider'
import { FeatureError } from './wahaFeatures'

export interface WahaSession {
  status: string
  me?: { id?: string, jid?: string }
  config?: Record<string, unknown>
}

// WAHA Core before 2026.6.1 refuses every session name but 'default' (HTTP 422 with this text).
const SINGLE_SESSION = /only.{0,60}(default|one session)|core.{0,60}(default|session)|default.{0,60}session/i
const SCREENSHOT_LIMIT = 4 * 1024 * 1024

export function sessionName (workspace: string, owner: string): string {
  return (
    'huly-' +
    createHash('sha256')
      .update(JSON.stringify([workspace, owner]))
      .digest('hex')
      .slice(0, 32)
  )
}

export function verifyWahaSignature (raw: Buffer, signature: string, secret: string): boolean {
  if (secret === '' || !/^[a-f0-9]{128}$/i.test(signature)) return false
  const expected = createHmac('sha512', secret).update(raw).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

/** WAHA refused the key (HTTP 401/403). The message names the status and the path, never the key. */
export class WahaKeyRejected extends Error {
  constructor (
    message = 'WAHA rejected the API key',
    readonly status?: number
  ) {
    super(message)
    this.name = 'WahaKeyRejected'
  }
}

/** WAHA answered with an unexpected HTTP status. */
export class WahaHttpError extends Error {
  readonly path: string
  constructor (
    readonly status: number,
    path: string,
    method = 'GET',
    detail?: string
  ) {
    super(
      'WAHA ' +
        method +
        ' ' +
        safePath(path) +
        ' answered HTTP ' +
        String(status) +
        (detail !== undefined ? ' ' + detail : '')
    )
    this.name = 'WahaHttpError'
    this.path = safePath(path)
  }
}

/** No answer from WAHA: refused, reset, DNS, redirect, invalid address or timeout. */
export class WahaUnreachable extends Error {
  /** 'unreachable: <cause>', safe to log. */
  readonly reason: string
  constructor (method: string, path: string, cause: unknown, timeoutMs: number) {
    const reason = 'unreachable: ' + networkCause(cause, timeoutMs)
    super('WAHA ' + method + ' ' + safePath(path) + ' ' + reason, { cause })
    this.name = 'WahaUnreachable'
    this.reason = reason
  }
}

/** The request path for messages: no query string, no key id, and phone or chat numbers masked. */
function safePath (path: string): string {
  return path
    .split('?')[0]
    .replace(/^\/api\/keys\/[^/]+/, '/api/keys/:id')
    .replace(/\d{5,}(\d{4})/g, '••••$1')
}

function networkCause (err: unknown, timeoutMs: number): string {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return 'timed out after ' + String(Math.round(timeoutMs / 1000)) + ' s'
  }
  const inner = (err as { cause?: { code?: unknown, message?: unknown } } | undefined)?.cause
  if (typeof inner?.code === 'string') return inner.code
  // Some fetch errors quote the URL: drop any user:password part.
  const text = typeof inner?.message === 'string' ? inner.message : err instanceof Error ? err.message : String(err)
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*@/gi, '$1')
}

function validImageBytes (mime: string, bytes: Buffer): boolean {
  return mime === 'image/png'
    ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    : mime === 'image/jpeg' && bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
}

export class WahaClient implements WhatsAppProvider<string, string, WahaSession | undefined, void> {
  constructor (
    private readonly config: Config,
    private readonly request: typeof fetch = fetch
  ) {}

  private async call (path: string, method = 'GET', body?: unknown, accept = 'application/json'): Promise<Response> {
    const { wahaUrl, wahaApiKey } = this.config
    if (wahaUrl === undefined || wahaUrl === '' || wahaApiKey === undefined || wahaApiKey === '') {
      throw new SendError('UNCONFIGURED', 'WhatsApp is not configured. Contact an administrator.')
    }
    const timeout = this.config.wahaTimeoutMs ?? 10000
    let response: Response
    try {
      response = await this.request(new URL(path, wahaUrl), {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: { 'X-Api-Key': wahaApiKey, 'Content-Type': 'application/json', Accept: accept },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    } catch (err) {
      // Tag network failures so callers can tell them from account-service or transactor errors.
      throw new WahaUnreachable(method, path, err, timeout)
    }
    if ([401, 403].includes(response.status)) {
      throw new WahaKeyRejected(
        'WAHA rejected the API key: ' + method + ' ' + safePath(path) + ' answered HTTP ' + String(response.status),
        response.status
      )
    }
    return response
  }

  /** GET /api/server/version with the configured key. Throws WahaKeyRejected, WahaUnreachable or WahaHttpError. */
  async serverVersion (): Promise<{ version?: string, engine?: string, tier?: string }> {
    const res = await this.call('/api/server/version')
    if (!res.ok) throw new WahaHttpError(res.status, '/api/server/version')
    const value = (await res.json().catch(() => undefined)) as Record<string, unknown> | null | undefined
    const text = (field: unknown): string | undefined =>
      typeof field === 'string' && /^[\w.+-]{1,40}$/.test(field) ? field : undefined
    const version = text(value?.version)
    // Only a WAHA answer names its version; anything else must not be reported as "key accepted".
    if (version === undefined) {
      throw new WahaHttpError(res.status, '/api/server/version', 'GET', 'without a WAHA version (is this WAHA?)')
    }
    return { version, engine: text(value?.engine), tier: text(value?.tier) }
  }

  async feature<T = unknown>(path: string, method = 'GET', body?: unknown, missingUnsupported = false): Promise<T> {
    const response = await this.call(path, method, body)
    if (response.status === 501 || response.status === 405 || (missingUnsupported && response.status === 404)) {
      throw new FeatureError(422, 'Unsupported')
    }
    if (!response.ok) {
      throw new FeatureError(response.status === 429 ? 429 : 409, response.status === 429 ? 'TooFast' : 'Failed')
    }
    return (await response.json().catch(() => ({}))) as T
  }

  async optionalFeature<T>(path: string): Promise<T | undefined> {
    try {
      return await this.feature<T>(path, 'GET', undefined, true)
    } catch (err) {
      if (err instanceof FeatureError && err.code === 'Unsupported') return undefined
      throw err
    }
  }

  async screenshot (session: string): Promise<string> {
    // WAHA answers JSON instead of the image when the client asks for application/json.
    const response = await this.call(
      '/api/screenshot?' + new URLSearchParams({ session }).toString(),
      'GET',
      undefined,
      'image/jpeg, image/png'
    )
    if ([404, 405, 501].includes(response.status)) throw new FeatureError(422, 'Unsupported')
    const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (
      !response.ok ||
      response.body === null ||
      !['image/png', 'image/jpeg', 'application/json'].includes(mime ?? '')
    ) {
      await response.body?.cancel()
      throw new FeatureError(409, 'Failed')
    }
    // The JSON form carries the image as Base64, about 4/3 of its size.
    const limit = mime === 'application/json' ? Math.ceil(SCREENSHOT_LIMIT / 3) * 4 + 1024 : SCREENSHOT_LIMIT
    const reader = response.body.getReader()
    let size = 0
    const chunks: Uint8Array[] = []
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) throw new FeatureError(413, 'Failed')
        chunks.push(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
    let type = mime ?? ''
    let bytes = Buffer.concat(chunks)
    if (type === 'application/json') {
      let file: { mimetype?: unknown, data?: unknown } | null = null
      try {
        file = JSON.parse(bytes.toString('utf8'))
      } catch {
        throw new FeatureError(409, 'Failed')
      }
      const fileType = file?.mimetype
      const data = file?.data
      if ((fileType !== 'image/png' && fileType !== 'image/jpeg') || typeof data !== 'string') {
        throw new FeatureError(409, 'Failed')
      }
      type = fileType
      bytes = Buffer.from(data, 'base64')
      if (bytes.length > SCREENSHOT_LIMIT) throw new FeatureError(413, 'Failed')
    }
    if (!validImageBytes(type, bytes)) throw new FeatureError(409, 'Failed')
    return 'data:' + type + ';base64,' + bytes.toString('base64')
  }

  async createSessionKey (session: string, controlOnly = false): Promise<{ id: string, key: string }> {
    const result = await this.call('/api/keys', 'POST', {
      session,
      isAdmin: false,
      isActive: true,
      actions: {
        read: !controlOnly,
        send: !controlOnly,
        control: controlOnly,
        setting: false,
        app: false,
        delete: false
      }
    })
    // HTTP 404/405 here means a WAHA without per-session keys (needs 2026.6.1 or later).
    if (!result.ok) throw new WahaHttpError(result.status, '/api/keys', 'POST')
    const key = (await result.json()) as { id?: unknown, key?: unknown }
    if (typeof key.id !== 'string' || typeof key.key !== 'string' || key.id === '' || key.key === '') {
      throw new Error('Invalid WAHA key')
    }
    return { id: key.id, key: key.key }
  }

  async removeSessionKey (id: string): Promise<void> {
    const result = await this.call('/api/keys/' + encodeURIComponent(id), 'DELETE')
    if (!result.ok && result.status !== 404) throw new WahaHttpError(result.status, '/api/keys/:id', 'DELETE')
  }

  async status (session: string): Promise<WahaSession | undefined> {
    const path = '/api/sessions/' + session
    const res = await this.call(path)
    if (res.status === 404) return undefined
    if (!res.ok) {
      const detail = res.status === 422 ? (await res.text().catch(() => '')).slice(0, 4000) : ''
      if (SINGLE_SESSION.test(detail)) throw new Error('SingleSession')
      throw new WahaHttpError(res.status, path)
    }
    // Something other than WAHA (another app or a proxy page) can answer on the configured address.
    return (await res.json().catch(() => {
      throw new WahaHttpError(res.status, path, 'GET', 'that is not JSON (is this WAHA?)')
    })) as WahaSession
  }

  async me (session: string): Promise<{ id?: string, jid?: string } | undefined> {
    const res = await this.call('/api/sessions/' + session + '/me')
    return res.ok ? (((await res.json()) as { id?: string, jid?: string } | null) ?? undefined) : undefined
  }

  async resolveLid (session: string, lid: string): Promise<string | undefined> {
    if (!/^\d+@lid$/.test(lid)) return undefined
    try {
      const res = await this.call('/api/' + session + '/lids/' + encodeURIComponent(lid))
      if (!res.ok) return undefined
      const { pn } = (await res.json()) as { pn?: string }
      return typeof pn === 'string' && /^\d+@c\.us$/.test(pn) ? pn : undefined
    } catch (err) {
      if (err instanceof WahaKeyRejected) throw err
      return undefined
    }
  }

  private sessionConfig (existing: Record<string, unknown> = {}): Record<string, unknown> {
    const webjs = existing.webjs as Record<string, unknown> | undefined
    return {
      ...existing,
      webjs: { ...webjs, tagsEventsOn: true },
      webhooks: [
        {
          url: this.config.wahaWebhookUrl ?? this.config.publicUrl + '/webhook/waha',
          events: ['message.any', 'message.ack', 'session.status', 'call.received', 'poll.vote'],
          retries: { policy: 'linear', delaySeconds: 2, attempts: 12 },
          hmac: { key: this.config.wahaWebhookSecret }
        }
      ]
    }
  }

  async checkConnection (): Promise<boolean> {
    try {
      return (await this.call('/api/server/version')).ok
    } catch {
      return false
    }
  }

  async refreshWebhook (session: string): Promise<void> {
    const existing = await this.status(session)
    if (existing === undefined) return
    const result = await this.call('/api/sessions/' + session, 'PUT', {
      name: session,
      config: this.sessionConfig(existing.config)
    })
    if (!result.ok) throw new WahaHttpError(result.status, '/api/sessions/' + session, 'PUT')
  }

  async messageMedia (session: string, chatId: string, id: string): Promise<unknown> {
    const result = await this.call(
      '/api/' +
        session +
        '/chats/' +
        encodeURIComponent(chatId) +
        '/messages/' +
        encodeURIComponent(id) +
        '?downloadMedia=true'
    )
    if (!result.ok) return undefined
    return ((await result.json()) as { media?: unknown }).media
  }

  async bind (session: string): Promise<void> {
    const existing = await this.status(session)
    if (existing === undefined) {
      const res = await this.call('/api/sessions', 'POST', { name: session, start: true, config: this.sessionConfig() })
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 4000)
        if (SINGLE_SESSION.test(detail)) throw new Error('SingleSession')
        throw new WahaHttpError(res.status, '/api/sessions', 'POST')
      }
    } else if (['FAILED', 'STOPPED'].includes(existing.status)) {
      const path = '/api/sessions/' + session + '/' + (existing.status === 'FAILED' ? 'restart' : 'start')
      const res = await this.call(path, 'POST')
      if (!res.ok && existing.status === 'FAILED') {
        const logout = await this.call('/api/sessions/' + session + '/logout', 'POST')
        if (logout.ok) {
          const start = await this.call('/api/sessions/' + session + '/start', 'POST')
          if (start.ok) return
        }
      }
      if (!res.ok) throw new WahaHttpError(res.status, path, 'POST')
    }
  }

  async pairCode (session: string, phoneNumber: string): Promise<string> {
    const result = await this.feature<{ code?: unknown }>('/api/' + session + '/auth/request-code', 'POST', {
      phoneNumber
    })
    if (typeof result.code !== 'string' || !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(result.code)) {
      throw new FeatureError(409, 'Failed')
    }
    return result.code.replace('-', '').toUpperCase()
  }

  async qr (session: string): Promise<string | undefined> {
    const res = await this.call('/api/' + session + '/auth/qr')
    if (!res.ok) return undefined
    const mime = res.headers.get('content-type')?.split(';')[0]
    if (mime === 'image/png') return Buffer.from(await res.arrayBuffer()).toString('base64')
    if (mime !== 'application/json') return undefined
    const { data, mimetype } = (await res.json()) as { data?: string, mimetype?: string }
    return mimetype === 'image/png' && typeof data === 'string' ? data : undefined
  }

  async disconnect (session: string): Promise<void> {
    const path = '/api/sessions/' + session
    // A stopped session may refuse the logout, and a WEBJS logout can outlast the timeout while the browser restarts.
    // Delete the session either way (WAHA's DELETE also stops and logs out) so a later bind cannot revive it.
    await this.call(path + '/logout', 'POST').catch(() => undefined)
    const remove = await this.call(path, 'DELETE')
    if (!remove.ok && remove.status !== 404) throw new WahaHttpError(remove.status, path, 'DELETE')
  }

  async sendMedia (
    session: string,
    phone: string,
    bytes: Buffer,
    mime: string,
    filename: string,
    caption: string
  ): Promise<string> {
    const method =
      mime === 'image/jpeg'
        ? 'sendImage'
        : mime.startsWith('video/')
          ? 'sendVideo'
          : mime.startsWith('audio/')
            ? 'sendVoice'
            : 'sendFile'
    const response = await this.call('/api/' + method, 'POST', {
      session,
      chatId: phone.endsWith('@g.us') ? phone : phone + '@c.us',
      caption,
      file: { data: bytes.toString('base64'), mimetype: mime, filename },
      ...(method === 'sendVideo' || method === 'sendVoice' ? { convert: true } : {})
    })
    if (!response.ok) throw new SendError('WAHA_SEND', 'The attachment could not be sent. Check the connection.')
    const { id } = (await response.json()) as { id?: string }
    if (typeof id !== 'string' || id === '') {
      throw new SendError('WAHA_SEND', 'The attachment send status could not be confirmed.')
    }
    return id
  }

  async groups (session: string): Promise<Array<{ id: string, name: string }>> {
    type Row = { id?: unknown, name?: string, subject?: string, JID?: unknown, Name?: string } | null
    const pageSize = 100
    const found = new Map<string, string>()
    // Page past the first 100 groups (capped at 1,000). Engines that ignore the offset repeat the
    // same rows, so stop as soon as a page adds nothing new.
    for (let offset = 0; offset < 1000; offset += pageSize) {
      const path = '/api/' + session + '/groups'
      const result = await this.call(
        path +
          '?' +
          new URLSearchParams({ limit: String(pageSize), offset: String(offset), exclude: 'participants' }).toString()
      )
      if (!result.ok) throw new WahaHttpError(result.status, path)
      const response = (await result.json()) as Row[] | Record<string, Row> | null
      const rows = response !== null && typeof response === 'object' ? Object.values(response) : []
      const before = found.size
      for (const group of rows) {
        // WEBJS: id._serialized; NOWEB: id; GOWS: JID and Name.
        const id =
          typeof group?.id === 'string'
            ? group.id
            : ((group?.id as { _serialized?: unknown } | undefined)?._serialized ?? group?.JID)
        if (typeof id !== 'string' || !/^[0-9-]{5,40}@g\.us$/.test(id) || found.has(id)) continue
        found.set(id, String(group?.name ?? group?.subject ?? group?.Name ?? id).slice(0, 160))
      }
      if (rows.length < pageSize || found.size === before) break
    }
    return [...found].map(([id, name]) => ({ id, name }))
  }

  async historyChats (session: string, offset: number, limit: number): Promise<Array<{ id?: string, at?: number }>> {
    const path = '/api/' + session + '/chats'
    // WAHA sorts chats only by conversationTimestamp, id or name; anything else is a 400.
    const res = await this.call(
      path +
        '?' +
        new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
          sortBy: 'conversationTimestamp',
          sortOrder: 'desc'
        }).toString()
    )
    if (!res.ok) throw new WahaHttpError(res.status, path)
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('Invalid WAHA chats')
    // WEBJS returns raw chats whose id is an object. Keep one entry per row so paging still works.
    // at: the chat's last activity in seconds (NOWEB/GOWS conversationTimestamp, WEBJS timestamp), when known.
    const activity = (row: Record<string, unknown> | null): number | undefined => {
      const last = row?.lastMessage as { timestamp?: unknown } | undefined
      for (const value of [row?.conversationTimestamp, row?.timestamp, last?.timestamp]) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          return value > 1e11 ? Math.floor(value / 1000) : value
        }
      }
      return undefined
    }
    return rows.map((row: Record<string, unknown> | null) => {
      const id = typeof row?.id === 'string' ? row.id : (row?.id as { _serialized?: unknown } | undefined)?._serialized
      return { id: typeof id === 'string' ? id : undefined, at: activity(row) }
    })
  }

  async historyMessages (
    session: string,
    chat: string,
    after: number,
    before: number,
    offset: number,
    limit: number
  ): Promise<Array<Record<string, unknown>>> {
    const path = '/api/' + session + '/chats/' + encodeURIComponent(chat) + '/messages'
    const res = await this.call(
      path +
        '?' +
        new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
          downloadMedia: 'false',
          'filter.timestamp.gte': String(after),
          'filter.timestamp.lte': String(before)
        }).toString()
    )
    if (!res.ok) throw new WahaHttpError(res.status, path)
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('Invalid WAHA history')
    return rows
  }

  async send (session: string, phone: string, text: string): Promise<string> {
    const res = await this.call('/api/sendText', 'POST', {
      session,
      chatId: phone.endsWith('@g.us') ? phone : phone + '@c.us',
      text,
      linkPreview: false
    })
    if (!res.ok) {
      throw new SendError('WAHA_SEND', 'Sending failed. Check the number or scan the QR code again to reconnect.')
    }
    const { id } = (await res.json()) as { id?: string }
    if (typeof id !== 'string' || id === '') {
      throw new SendError('WAHA_SEND', 'The send status could not be confirmed. Check the phone.')
    }
    return id
  }
}

export function parseWahaEvent (
  event: string,
  session: string,
  ownPhone: string,
  payload: Record<string, unknown>
): WebhookBatch {
  const result: WebhookBatch = { messages: [], statuses: [] }
  if (typeof payload.id !== 'string' || payload.id === '') return result
  const outgoing = payload.fromMe === true
  const peer = payload.chatId ?? (outgoing && payload.to != null ? payload.to : payload.from)
  const phone =
    typeof peer === 'string'
      ? (peer.match(/^(\d+)@c\.us$/)?.[1] ?? (/^\d+@lid$/.test(peer) ? peer : undefined))
      : undefined
  if (phone === undefined || phone === ownPhone) return result
  if (event === 'message.ack') {
    const names: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
      SERVER: 'sent',
      DEVICE: 'delivered',
      READ: 'read',
      PLAYED: 'read',
      ERROR: 'failed'
    }
    const status =
      names[String(payload.ackName)] ??
      ({ 1: 'sent', 2: 'delivered', 3: 'read', 4: 'read' } as const)[Number(payload.ack) as 1 | 2 | 3 | 4]
    if (outgoing && status !== undefined) {
      result.statuses.push({ session, phoneNumberId: ownPhone, wamid: payload.id, status })
    }
    return result
  }
  if (event === 'call.received' && !outgoing && payload.isGroup !== true) {
    const timestamp = Number(payload.timestamp) * 1000
    if (Number.isFinite(timestamp) && timestamp > 0) {
      result.messages.push({
        session,
        outgoing: false,
        phoneNumberId: ownPhone,
        wamid: 'call:' + payload.id,
        phone,
        name: phone,
        content: '[Incoming WhatsApp call]',
        timestamp
      })
    }
    return result
  }
  if (event !== 'message' && event !== 'message.any') return result
  const media = payload.media as Record<string, unknown> | undefined
  const placeholder = mediaPlaceholder(media?.mimetype)
  const body = typeof payload.body === 'string' ? payload.body : ''
  const content = payload.hasMedia === true ? [body, placeholder].filter(Boolean).join(' ') : body
  const timestamp = Number(payload.timestamp) * 1000
  if (content === '' || !Number.isFinite(timestamp) || timestamp <= 0) return result
  result.messages.push({
    session,
    outgoing,
    phoneNumberId: ownPhone,
    wamid: payload.id,
    phone,
    name: phone.endsWith('@lid') ? 'WhatsApp · ' + phone.slice(-8, -4) : phone,
    content,
    timestamp,
    ...readWahaDisplay(payload)
  })
  return result
}

/** Auraplex: the text shown for a media message without a caption, by file type. */
export function mediaPlaceholder (mimetype: unknown): string {
  const type = typeof mimetype === 'string' ? mimetype.split('/')[0] : ''
  return type === 'image' ? '[Image]' : type === 'video' ? '[Video]' : type === 'audio' ? '[Audio]' : '[File]'
}
