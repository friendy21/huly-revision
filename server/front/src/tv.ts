// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// The TV screen: a page without sign-in that only shows a few order fields and the cards of the day.
// The browser never gets a workspace token; this server checks the link key and hands out the finished board.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { getClient as getAccountClient } from '@hcengineering/account-client'
import { systemAccountUuid, type WorkspaceUuid } from '@hcengineering/core'
import departments, { singaporeClock, stepCountdown, type Order, type TvCard, type TvSettings } from '@hcengineering/departments'
import { createClient } from '@hcengineering/server-client'
import { decodeToken, generateToken } from '@hcengineering/server-token'
import type { Express, Request, Response } from 'express'
import QRCode from 'qrcode'
import { tvPage } from './tvPage'

export interface TvData {
  url: string
  settings?: TvSettings
  cards: TvCard[]
  orders: Order[]
}
export interface TvOrder {
  number: string
  title: string
  flow?: string
  flowName?: string
  stages: string[]
  current: number
  step?: string
  state: 'payment' | 'approval' | 'remaining' | 'overdue' | 'active'
  days?: number
}

const urgency = (it: TvOrder): number =>
  it.state === 'overdue' ? -(it.days ?? 0) : it.state === 'remaining' ? it.days ?? 0 : it.state === 'approval' ? 1000 : it.state === 'active' ? 1001 : 1002

/** Only what the screen shows. Customers, prices, notes and accounts stay on the server. */
export function buildBoard (data: TvData, now: number): Record<string, unknown> {
  const today = singaporeClock(now).end
  const orders = data.orders.filter((it) => it.state === 'active' && it.stages[it.current] !== undefined).map((order): TvOrder => {
    const stage = order.stages[order.current]
    const step = stage.steps.find((it) => !it.done)
    const left = (step !== undefined ? stepCountdown(step, now) : undefined) ??
      stepCountdown({ estimateDays: stage.limitDays, startedOn: stage.startedOn, done: false }, now)
    const base = {
      number: order.number, title: order.title, flow: order.flow, flowName: order.flowName,
      stages: order.stages.map((it) => it.name), current: order.current, step: step?.name
    }
    if (stage.status === 'waiting') return { ...base, state: 'payment' }
    if (stage.status === 'approval') return { ...base, state: 'approval' }
    if (left?.state === 'overdue' || left?.state === 'remaining') return { ...base, state: left.state, days: left.count }
    return { ...base, state: 'active' }
  }).sort((a, b) => urgency(a) - urgency(b) || a.number.localeCompare(b.number))
  const cards = data.cards
    .filter((it) => it.status !== 'left' && (it.at == null || singaporeClock(it.at).end === today))
    .sort((a, b) => (a.at ?? Infinity) === (b.at ?? Infinity) ? 0 : (a.at ?? Infinity) - (b.at ?? Infinity))
    .map(({ kind, title, text, lines, at, status }) => ({ kind, title, text, lines: lines?.map(({ label, value }) => ({ label, value })), at, status }))
  const { welcome, subtitle, sideTitle, images, language } = data.settings ?? {}
  return { now, welcome, subtitle, sideTitle, images, language: language ?? 'zh', orders, cards }
}

export function keyMatches (expected: string | undefined, given: unknown): boolean {
  if (expected === undefined || expected === '' || typeof given !== 'string' || given === '') return false
  const hash = (value: string): Buffer => createHash('sha256').update(value).digest()
  return timingSafeEqual(hash(expected), hash(given))
}

async function loadBoard (accountsUrl: string, workspace: WorkspaceUuid): Promise<TvData> {
  const token = generateToken(systemAccountUuid, workspace, { service: 'tv' })
  const login = await getAccountClient(accountsUrl, token, 5000).selectWorkspace('', 'internal')
  if (login === undefined) throw new Error('workspace not found')
  const client = await createClient(login.endpoint, token, undefined, 5000)
  try {
    const settings = (await client.findAll(departments.class.TvSettings, { _id: departments.ids.TvSettings }))[0]
    // A closed screen needs no orders.
    if (settings?.key === undefined || settings.key === '') return { url: login.workspaceUrl, settings, cards: [], orders: [] }
    const [cards, orders] = await Promise.all([
      client.findAll(departments.class.TvCard, {}),
      client.findAll(departments.class.Order, { state: 'active' })
    ])
    return { url: login.workspaceUrl, settings, cards, orders }
  } finally {
    await client.close()
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const boardTtl = 8000
const pairTtl = 10 * 60 * 1000

interface Pairing { code: string, expires: number, target?: { workspace: string, key: string } }

export function registerTv (
  app: Express, accountsUrl: string, load: (workspace: WorkspaceUuid) => Promise<TvData> = async (ws) => await loadBoard(accountsUrl, ws),
  onError: (err: any) => void = () => {}
): void {
  // Several screens, or someone guessing keys, cause at most one read per workspace every few seconds.
  const boards = new Map<string, { expires: number, value: Promise<TvData> }>()
  const pairings = new Map<string, Pairing>()

  const board = async (workspace: string): Promise<TvData> => {
    const now = Date.now()
    const cached = boards.get(workspace)
    if (cached !== undefined && cached.expires > now) return await cached.value
    if (boards.size >= 200) boards.clear()
    const value = load(workspace as WorkspaceUuid)
    boards.set(workspace, { expires: now + boardTtl, value })
    return await value
  }

  app.get('/tv', (_req: Request, res: Response) => {
    const nonce = randomBytes(16).toString('base64')
    res.setHeader('Content-Security-Policy',
      `default-src 'none'; img-src 'self' data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`)
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send(tvPage(nonce))
  })

  // The key travels in a header, so it is not written to the request log.
  app.get('/tv-api/board', (req: Request, res: Response) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store')
      const workspace = req.headers['x-tv-workspace']
      if (typeof workspace !== 'string' || !uuid.test(workspace)) { res.sendStatus(403); return }
      const data = await board(workspace)
      if (!keyMatches(data.settings?.key, req.headers['x-tv-key'])) { res.sendStatus(403); return }
      const result = buildBoard(data, Date.now())
      const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0]
      const link = `${proto === 'https' ? 'https' : 'http'}://${req.headers.host ?? ''}/workbench/${data.url}/orders/orders?scan=`
      const orders = await Promise.all((result.orders as TvOrder[]).map(async (it) =>
        ({ ...it, qr: await QRCode.toDataURL(link + encodeURIComponent(it.number), { margin: 1, width: 260 }) })))
      res.json({ ...result, orders })
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })

  const prune = (): void => {
    const now = Date.now()
    for (const [id, it] of pairings) if (it.expires <= now) pairings.delete(id)
  }
  // The TV asks for a short code, so nobody has to type a long link with a remote control.
  app.post('/tv-api/pair', (_req: Request, res: Response) => {
    prune()
    if (pairings.size >= 500) { res.sendStatus(429); return }
    const used = new Set([...pairings.values()].map((it) => it.code))
    let code = ''
    do { code = String(randomInt(0, 1_000_000)).padStart(6, '0') } while (used.has(code))
    const id = randomBytes(24).toString('hex')
    pairings.set(id, { code, expires: Date.now() + pairTtl })
    res.json({ id, code })
  })
  app.get('/tv-api/pair', (req: Request, res: Response) => {
    prune()
    const id = String(req.headers['x-tv-pair'] ?? '')
    const pairing = pairings.get(id)
    res.setHeader('Cache-Control', 'no-store')
    if (pairing === undefined) { res.sendStatus(404); return }
    if (pairing.target === undefined) { res.json({}); return }
    pairings.delete(id)
    res.json(pairing.target)
  })
  // Someone signed in to the workspace, who knows its key, connects the TV that shows the code.
  app.post('/tv-api/claim', (req: Request, res: Response) => {
    void (async () => {
      let workspace: string
      try {
        const token = decodeToken((req.headers.authorization ?? '').replace(/^Bearer /, ''))
        workspace = token.workspace
      } catch { res.sendStatus(401); return }
      if (!uuid.test(workspace)) { res.sendStatus(401); return }
      const { code, key } = req.body ?? {}
      boards.delete(workspace)
      if (!keyMatches((await board(workspace)).settings?.key, key)) { res.sendStatus(403); return }
      prune()
      const pairing = [...pairings.values()].find((it) => it.code === code && it.target === undefined)
      if (pairing === undefined) { res.sendStatus(404); return }
      pairing.target = { workspace, key }
      res.json({ ok: true })
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })
}
