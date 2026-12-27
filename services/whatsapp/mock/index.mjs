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

import { createServer } from 'node:http'
import { createHmac, randomUUID, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

// This tool is mounted only by compose.mock.yaml and is excluded from the service image.
try {
  for (const line of readFileSync(new URL('../../../dev/.env.whatsapp.local', import.meta.url), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^(WHATSAPP_[A-Z_]+)=(.*)$/)
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2]
  }
} catch { /* Docker supplies the same settings via env_file. */ }

// Fake approved templates. The last two must never be offered in Huly:
// one is still under review, one has a header variable that this version cannot fill.
const TEMPLATES = [
  { name: 'product_followup_uk', language: 'en_GB', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}, there is new information about {{2}}, the product you asked about.' }] },
  { name: 'product_followup_en', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}, we have an update on {{2}}.' }] },
  { name: 'thanks_uk', language: 'en_GB', status: 'APPROVED', components: [{ type: 'BODY', text: 'Thank you for contacting us. If you have any questions, just reply to this message.' }, { type: 'FOOTER', text: 'Auraplex' }] },
  { name: 'draft_example', language: 'en_US', status: 'PENDING', components: [{ type: 'BODY', text: 'Draft' }] },
  { name: 'order_header_example', language: 'en_US', status: 'APPROVED', components: [{ type: 'HEADER', format: 'TEXT', text: 'Order {{1}}' }, { type: 'BODY', text: 'Your order is ready.' }] }
]

const [command = 'start', ...args] = process.argv.slice(2)
const options = {}
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) throw new Error('Arguments must start with --')
  const key = args[i].slice(2)
  options[key] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true
}

function localUrl (value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '::1', '[::1]', 'huly.local', 'whatsapp', 'host.docker.internal'].includes(url.hostname)) {
    throw new Error('The mock only connects to this machine or local Docker services')
  }
  return url
}
if (command === 'setup') {
  const file = new URL('../../../dev/.env.whatsapp.local', import.meta.url)
  if (!existsSync(file)) {
    if (typeof options.token !== 'string' || options.token.trim() === '' || /[\r\n]/.test(options.token)) throw new Error('--token with a local test token is required')
    writeFileSync(file, '# For local mock testing only. Never use with a real account.\nWHATSAPP_APP_SECRET=' + randomBytes(32).toString('hex') + '\nWHATSAPP_VERIFY_TOKEN=' + randomBytes(24).toString('hex') + '\nWHATSAPP_MOCK_TOKEN=' + options.token + '\n', { flag: 'wx', mode: 0o600 })
    console.log('Local mock configuration created')
  } else console.log('Local mock configuration already exists; keeping it')
  process.exit(0)
}
const webhook = localUrl(String(options.webhook ?? 'http://127.0.0.1:8098/webhook'))
const secret = process.env.WHATSAPP_APP_SECRET
if (!secret) throw new Error('Set up dev/.env.whatsapp.local as described in the README first')
const phoneNumberId = String(options['phone-number-id'] ?? '100001')

function payload (value, numberId = phoneNumberId) {
  return { object: 'whatsapp_business_account', entry: [{ id: String(options['waba-id'] ?? '200001'), changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: numberId }, ...value } }] }] }
}
async function push (data, badSignature = false) {
  const body = JSON.stringify(data)
  const signature = badSignature ? '0'.repeat(64) : createHmac('sha256', secret).update(body).digest('hex')
  const response = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + signature }, body })
  if (!response.ok) throw new Error('Local webhook returned HTTP ' + response.status)
}
function json (res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)) }
async function body (req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024 * 1024) throw new Error('Request too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

async function main () {
  if (command === 'send') {
    const phone = String(options.phone ?? '').replace(/[^0-9]/g, '')
    if (!phone || typeof options.text !== 'string') throw new Error('--phone <number> --name <name> --text <text> are required')
    const id = String(options.id ?? 'wamid.mock.' + randomUUID())
    const type = String(options.type ?? 'text')
    const data = payload({ contacts: [{ wa_id: phone, profile: { name: String(options.name ?? phone) } }],
      messages: [{ id, from: phone, timestamp: String(options.timestamp ?? Math.floor(Date.now() / 1000 - Number(options['hours-ago'] ?? 0) * 3600)), type,
        ...(type === 'text' ? { text: { body: options.text } } : {}) }] })
    for (let i = 0; i < Number(options.repeat ?? 1); i++) await push(data, options['bad-signature'] === true)
    console.log('Local mock message submitted. Check Huly in a few seconds. Message ID ' + id)
    return
  }
  if (command === 'received') {
    const target = localUrl(String(options.url ?? 'http://127.0.0.1:8097/control/messages'))
    const response = await fetch(target)
    if (!response.ok) throw new Error('Could not read the mock messages')
    const data = await response.json()
    if (data.messages.length === 0) console.log('The mock has not received any replies yet')
    for (const message of data.messages) console.log(JSON.stringify(message))
    return
  }
  if (command === 'error') {
    const mode = String(options.mode ?? 'none')
    const target = localUrl(String(options.url ?? 'http://127.0.0.1:8097/control/error'))
    const response = await fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) })
    if (!response.ok) throw new Error('Could not switch the error mode')
    console.log('Mock error mode switched to ' + mode)
    return
  }
  if (command !== 'start') throw new Error('The command must be start, send, received or error')
  const expectedToken = process.env.WHATSAPP_MOCK_TOKEN
  if (!expectedToken) throw new Error('Set WHATSAPP_MOCK_TOKEN for local testing')
  let errorMode = 'none'
  const received = []
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/control/messages' && req.method === 'GET') { json(res, 200, { messages: received }); return }
      if (url.pathname === '/health') { json(res, 200, { status: 'ok', mode: errorMode }); return }
      if (url.pathname === '/control/error' && req.method === 'POST') {
        const data = await body(req)
        if (!['none', 'token', 'window'].includes(data.mode)) { json(res, 400, { error: 'Unknown mode' }); return }
        errorMode = data.mode
        json(res, 200, { mode: errorMode }); return
      }
      if (req.headers.authorization !== 'Bearer ' + expectedToken || errorMode === 'token') {
        json(res, 401, { error: { code: 190, message: 'Mock token is invalid' } }); return
      }
      const numberMatch = url.pathname.match(/\/(\d+)(?:\/messages)?$/)
      if (numberMatch !== null && req.method === 'GET') {
        json(res, 200, { display_phone_number: '+' + numberMatch[1] }); return
      }
      if (url.pathname.endsWith('/message_templates') && req.method === 'GET') {
        json(res, 200, { data: TEMPLATES }); return
      }
      if (url.pathname.endsWith('/messages') && req.method === 'POST') {
        const request = await body(req)
        if (errorMode === 'window' && request.type !== 'template') {
          json(res, 400, { error: { code: 131047, message: 'Mock: outside the 24-hour window' } }); return
        }
        if (request.type === 'template') {
          // Same checks Meta does: the template must exist in that language and get every variable.
          const template = TEMPLATES.find(t => t.status === 'APPROVED' && t.name === request.template?.name && t.language === request.template?.language?.code)
          if (template === undefined) { json(res, 404, { error: { code: 132001, message: 'Mock template does not exist' } }); return }
          const body = template.components.find(c => c.type === 'BODY')?.text ?? ''
          const expected = Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))
          const given = request.template.components?.find(c => c.type === 'body')?.parameters?.length ?? 0
          if (expected !== given) { json(res, 400, { error: { code: 132000, message: 'Mock template has the wrong number of variables' } }); return }
        }
        const id = 'wamid.mock.' + randomUUID()
        received.push({ id, phoneNumberId: numberMatch?.[1], to: request.to, type: request.type, text: request.text?.body, template: request.template, receivedOn: new Date().toISOString() })
        if (received.length > 1000) received.shift()
        json(res, 200, { messaging_product: 'whatsapp', messages: [{ id }] })
        for (const [index, status] of ['delivered', 'read'].entries()) {
          setTimeout(() => { void push(payload({ statuses: [{ id, status, recipient_id: request.to, timestamp: String(Math.floor(Date.now() / 1000)) }] }, numberMatch?.[1])).catch(() => console.error('Local message status push failed')) }, (index + 1) * 1500)
        }
        console.log('Mock API accepted the send request. Message ID ' + id)
        return
      }
      json(res, 404, { error: 'Mock endpoint not found' })
    })().catch(() => json(res, 400, { error: 'Invalid mock request' }))
  })
  server.listen(Number(options.port ?? 8097), String(options.bind ?? '127.0.0.1'), () => console.log('Local Graph mock started on port ' + server.address().port))
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
