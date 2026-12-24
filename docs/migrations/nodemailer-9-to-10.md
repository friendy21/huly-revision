# nodemailer 9 → 10 migration

Applied 2026-12-20 as phase **C-nodemailer** of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).
Closed 12 outstanding advisories against the `nodemailer` package. **Zero source changes required.**

## What changed in package.json

Direct bumps, both in `dependencies`:

| Project | Package | Before | After |
|---|---|---|---|
| [services/mail/pod-mail](../../services/mail/pod-mail/package.json) | `nodemailer` | `^9.1.0` | `^10.6.0` |
| [services/prospect-mail](../../services/prospect-mail/package.json) | `nodemailer` | `^9.1.0` | `^10.6.0` |

`@types/nodemailer` stays at `^6.4.17` in both — the v10 release notes
(2026-09-03) explicitly preserved the DefinitelyTyped layout:
> "keep the @types/nodemailer type layout working"
> "keep a transporter assignable to the plain Transporter type"

## What changed in pnpm-config.json

In [common/config/rush/pnpm-config.json](../../common/config/rush/pnpm-config.json), the within-major Tier-1 entry
```jsonc
"nodemailer@<9.1.1": "^9.1.1",  // within 9.x (direct ^9.1.0); closes 5 adv
```
was replaced with a **global** override that forces every nodemailer in the
graph (direct and transitive) onto 10.x:
```jsonc
"nodemailer": "^10.6.0",  // Phase-C-nodemailer: force ALL nodemailer to 10.x (dual CJS/ESM, Node 20+); closes 12 adv (2026-12-20)
```
Matching Tier-2 comment under the breakdown block was updated to record
that the migration landed.

## Why this was a 1-line bump, not a 1-week migration

The nodemailer 10.0.0 CHANGELOG lists **one** breaking change:

> Node.js 20 or newer is required. The Node.js 6 syntax compatibility
> check and the .npmignore file are gone.

[.nvmrc](../../.nvmrc) already requires Node `v22`, so this project
cleared the floor before v10 shipped.

Three secondary risks were checked and ruled out:

1. **Module format.** The 10.6.0 package.json declares a dual CJS/ESM
   build:
   ```json
   "exports": { ".": { "import": "./dist/esm/nodemailer.js",
                       "require": "./dist/cjs/nodemailer.js" } }
   ```
   Both consumers import via CJS (`import nodemailer from 'nodemailer'`
   compiled through tsc → `require('nodemailer')`); nothing to change.

2. **Subpath exports.** [`services/mail/pod-mail/src/main.ts:18`](../../services/mail/pod-mail/src/main.ts) does
   `import Mail from 'nodemailer/lib/mailer'`. v10's `exports` map
   preserves every historical `./lib/*` entry with explicit CJS + ESM
   targets, including `"./lib/mailer"`, `"./lib/mail-composer"`, `"./lib/smtp-transport"`,
   `"./lib/ses-transport"`, and `"./lib/well-known/services.json"`.
   This import continues to resolve without a rewrite.

3. **Type compatibility.** `@types/nodemailer@^6.4.17` is still the
   maintained line; the v10 release notes explicitly call out keeping
   that type layout working. All consumer type imports
   (`SendMailOptions`, `Transporter`, `Mail.Attachment`) are stable.

## Consumer API surface (verified unchanged)

Both services use only the stable, long-standing APIs:

| API | Where | Status in v10 |
|---|---|---|
| `nodemailer.createTransport({ host, port, auth, tls, logger, debug })` | [pod-mail/src/transport.ts:30](../../services/mail/pod-mail/src/transport.ts), [prospect-mail/src/index.ts:73](../../services/prospect-mail/src/index.ts) | unchanged |
| `nodemailer.createTransport({ SES: { ses, aws } })` | [pod-mail/src/transport.ts:50](../../services/mail/pod-mail/src/transport.ts) | unchanged |
| `transporter.sendMail(message, callback)` | [pod-mail/src/mail.ts:51](../../services/mail/pod-mail/src/mail.ts) | unchanged |
| `await transporter.sendMail(options)` | [prospect-mail/src/sender.ts:88](../../services/prospect-mail/src/sender.ts), [forwarder.ts:86](../../services/prospect-mail/src/forwarder.ts) | unchanged |
| `transporter.close()` | [pod-mail/src/mail.ts:39,101](../../services/mail/pod-mail/src/mail.ts), test teardown | unchanged |
| `Mail.Attachment` (type) | [pod-mail/src/main.ts:143](../../services/mail/pod-mail/src/main.ts) | unchanged (via `./lib/mailer` subpath) |
| `SendMailOptions`, `Transporter` (types) | both services | unchanged |

Patterns that v10 did **not** break (grep returned zero hits, so even if
they had broken this project wouldn't care): `'NoAuth'` error code
(renamed `'ENOAUTH'` in v8), SES SDK v2 helpers (removed in v7),
`attachments[].href` (removed), `attachments[].path` with a bare URL (now
validates TLS by default — see v9 breaking changes — and we never passed
one).

## Why TLS defaults aren't a surprise

v9 (2026-06-14) made HTTPS fetches validate TLS by default. That already
landed in the Phase-C within-major `nodemailer ^9.1.0` pin, so it's not
new in this bump. No `tls.rejectUnauthorized=false` opt-out is in use
anywhere — the services only speak SMTP/SMTPS directly, not HTTPS
attachments.

## Verification

```powershell
# 1. Apply the edits above
# 2. Regenerate the lockfile
rush update --full

# 3. Confirm nodemailer resolves everywhere to 10.x
cd common/temp
pnpm why nodemailer

# 4. Re-audit
cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low --json | jq '.metadata.vulnerabilities'
# → expect: { critical: 0, high: 6, moderate: 15, low: 0 }  (21 total)
```

Measured run on 2026-12-20:
- lockfile regenerated in 44.6 s
- `+ nodemailer 10.6.8 in 2 projects` (10.6.8 is the current patch of
  the 10.6.x line; latest-tag at bump time)
- audit: **33 → 21 total advisories** (-12, exactly the nodemailer
  cluster)
- zero criticals, zero lows retained

## Smoke-test checklist (manual)

1. **pod-mail SMTP send** — hit `POST /send` with the API key, a real
   SMTP host (or MailHog), and a tiny message. Watch for `logger: true`
   output to show the EHLO/MAIL FROM handshake completes.
2. **pod-mail SES send** — same, but with an SES-configured workspace.
   Confirm no SDK-side error from the `{ SES: { ses, aws } }` shape; v10
   still accepts the SESv2 adapter shape unchanged.
3. **pod-mail per-user cached transporter** — call `/send` twice in
   quick succession from the same `from` with a non-empty `password`;
   watch logs for one connection open followed by a reuse, not two
   handshakes.
4. **prospect-mail outbound** — trigger a `send` via the prospect-mail
   REST surface; confirm the `ProspectMail` row flips to `delivery:
   sent` and the `messageId` header lands at the recipient.
5. **prospect-mail forwarder** — trigger a reply forward; confirm the
   owner's inbox receives the `Fwd:` subject and no exception leaks.
6. **prospect-mail scheduled sender** — let the daily-digest scheduler
   fire once; confirm `send()` returns and the record flips to `sent`.
7. **Jest unit tests** — run the two SMTPServer-backed tests
   ([smtp.test.ts](../../services/prospect-mail/src/__tests__/smtp.test.ts),
   [automationFlow.test.ts](../../services/prospect-mail/src/__tests__/automationFlow.test.ts)); they create a real
   local `smtp-server` and drive the real nodemailer client — the best
   end-to-end check available without external mail accounts.

## Harmless warning

`rush update --full` still prints:
```
[WARN] 17 overrides matched no dependency: ...
```
These are earlier within-major Tier-1 entries whose transitives have
since bumped past them on their own (e.g. `@isaacs/brace-expansion`,
`jspdf`, `shell-quote`). They are no-ops; they would be pruned in a
future hygiene sweep. The nodemailer swap does not add to this count —
the within-major v9 line was replaced, not left dangling.

## Rollback

```powershell
git revert <this commit>
rush update --full
```
pnpm will resolve nodemailer back to the 9.x line via the restored
within-major override; no transitive consumer depends on 10.x-only
APIs.
