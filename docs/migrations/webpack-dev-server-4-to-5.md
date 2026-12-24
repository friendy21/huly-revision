# webpack-dev-server 4 → 5 migration

Applied 2026-12-21 as phase **C-wds** of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).
Closed 6 outstanding advisories (all moderates: HMR WebSocket interception,
CSRF on internal endpoints, DoS via malformed Host/Origin, source-code
exfiltration on non-HTTPS). Only one source change required — the
`devServer.proxy` shape in [dev/prod/webpack.config.js](../../dev/prod/webpack.config.js).

## What changed in package.json

| Project | Before | After | Note |
|---|---|---|---|
| [dev/prod](../../dev/prod/package.json) | `^4.11.1` | `^5.2.6` | the only active `webpack serve` consumer in the repo (9 scripts) |
| [templates/package](../../templates/package/package.json) | `^4.11.1` | `^5.2.6` | scaffolding template — bumped so new projects start on 5.x |
| [desktop](../../desktop/package.json) | `^4.11.1` | **removed** | dead devDep — no `webpack serve` script, no `devServer` block in [desktop/webpack.config.js](../../desktop/webpack.config.js). Same dead-pin pattern as the earlier `tar`, `csv-parse` removals. |

Plus a global override `"webpack-dev-server": "^5.2.6"` in
[common/config/rush/pnpm-config.json](../../common/config/rush/pnpm-config.json) that forces every transitive to 5.x. After
`rush update --full`: `+ webpack-dev-server 5.2.7 in @hcengineering/prod`
(5.2.7 is the current patch of the 5.2.x line).

## The only source change: proxy shape

The one real break between WDS 4 and 5 is the `devServer.proxy` option.
v4 accepted an object map keyed by path; v5 requires an array of
`{ context, ...httpProxyMiddlewareOptions }` entries. Related: WDS 5
bundles http-proxy-middleware v3, which dropped the string-valued
`logLevel` option.

### Before (v4, object-map)
```js
const devProxy = {
  '/prospects-api': { target: 'http://huly.local:8087', changeOrigin: true, logLevel: 'error' },
  '/account': {
    target: 'http://huly.local:3000',
    changeOrigin: true,
    pathRewrite: { '^/account': '' },
    logLevel: 'debug'
  },
  // …
}
```

### After (v5, array)
```js
const devProxy = [
  { context: ['/prospects-api'], target: 'http://huly.local:8087', changeOrigin: true },
  {
    context: ['/account'],
    target: 'http://huly.local:3000',
    changeOrigin: true,
    pathRewrite: { '^/account': '' }
  },
  // …
]
```

Applied in [dev/prod/webpack.config.js](../../dev/prod/webpack.config.js) to the five proxy constants
(`devProxy`, `devProxyTest`, `devHulyProxy`, `devBoldProxy`,
`devFrontProxy`). The `proxy: proxy[clientType]` reference at the bottom
of the `devServer` block is unchanged — `clientType` still picks the
matching array by name.

`logLevel` was dropped from every entry. http-proxy-middleware v3 uses a
standard logger object (configured via `logger:` or left implicit, which
inherits WDS's own logger). Our prior `logLevel: 'debug'` / `'error'`
strings produced no observable output in normal runs — they were
diagnostic knobs for proxy chatter; the WDS 5 default logging level is
equivalent for this project's needs.

## Breaking changes we checked (and don't hit)

The WDS 5 migration guide also lists these — all verified not applicable:

| Break | Where it would matter | Status in this repo |
|---|---|---|
| `onBeforeSetupMiddleware` / `onAfterSetupMiddleware` → `setupMiddlewares` | custom middleware wiring | zero hits across the three WDS consumers |
| `https` / `http2` top-level → `server: { type: '...' }` | TLS dev servers | zero hits — HTTP only |
| Node 18.12+ required | runtime floor | [.nvmrc](../../.nvmrc) is `v22`; local dev on v24.24.0 ✓ |
| `webpack-cli serve` behavior changes | CLI invocation | all nine scripts use `webpack serve` through `cross-env`; no CLI flags affected |
| `dev` middleware option shape | custom dev middleware | not used |
| `transportMode` renamed → `webSocketServer` | websocket transport | default is used; no explicit opt |
| `serveIndex` moved inside `static` | directory browsing | already uses the nested `static.serveIndex: true` form that works in both versions ✓ |

## Unchanged (verified)

The following `devServer` keys in [dev/prod/webpack.config.js:481](../../dev/prod/webpack.config.js) carry across
untouched:

- `static: { directory, publicPath, serveIndex, watch }` ✓
- `historyApiFallback: { disableDotRule }` ✓
- `host: '0.0.0.0'` ✓
- `allowedHosts: 'all'` ✓
- `hot: true` ✓
- `client: { logging, overlay, progress }` including the
  `runtimeErrors` function filter for ResizeObserver noise ✓

## Overall result

Measured run on 2026-12-21 after `rush update --full`:

| Severity | Before (C-trio) | After (C-wds) |
|---|---:|---:|
| Critical | 0 | **0** |
| High | 5 | 5 |
| Moderate | 13 | 7 |
| Low | 0 | **0** |
| **Total** | **18** | **12** (-6) |

**511 → 12 (97.6 % closed)** since the audit baseline.

The 6 advisories now gone:
- GHSA-f5vj-f2hx-8m93 (CSRF via internal dev endpoint) — patched 5.2.6
- GHSA-m28w-2pqf-7qgj (DoS via malformed Host/Origin) — patched 5.2.6
- GHSA-mx8g-39q3-5c79 (HMR WebSocket interception) — patched 5.2.5
- GHSA-79cf-xcqc-c78w (cross-origin source-code exposure) — patched 5.2.4
- GHSA-9jgg-88mc-972h / GHSA-4v9v-hfq4-rm2v (source-code theft on malicious sites) — both patched 5.2.1

## 12 remain, in 6 packages

| Package | Adv | Sev | Category | Why it's here |
|---|---:|---|---|---|
| svelte | 6 | 6M | Tier 2 | large migration — runes + lifecycle rewrite |
| extract-zip | 2 | 2H | **Tier 3** | no upstream fix; pulled by electron-builder |
| connect-multiparty | 1 | 1H | **Tier 3** | pulled by `express-form-data` in services/rekoni |
| lodash.pick | 1 | 1H | **Tier 3** | orphan transitive |
| pdfjs-dist | 1 | 1H | Tier 2 | services/rekoni — ESM-only v4 vs rekoni's CJS emit (see [pdfjs-dist-rekoni.md](pdfjs-dist-rekoni.md)) |
| phin | 1 | 1M | **Tier 3** | inside `jimp@^0.16.1` in services/rekoni |

Five of these twelve (extract-zip 2H, connect-multiparty 1H, lodash.pick
1H, phin 1M) are the **Tier-3 floor** — no upstream fix published.
Closing them requires swapping the containing dep (jimp → sharp,
express-form-data → multer) or waiting on electron-builder to bump
app-builder-lib's extract-zip transitive.

## Verification

```powershell
rush update --full
cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low --json | jq '.metadata.vulnerabilities'
# → expect: { critical: 0, high: 5, moderate: 7, low: 0 }  (12 total)

# Confirm 5.x in the install graph
cd ../../common/temp
pnpm why webpack-dev-server | head
```

## Smoke-test checklist (manual)

The project's `AGENTS.md` asks the human to run builds manually.

1. **`rush dev-server` family** — pick one script from
   [dev/prod/package.json](../../dev/prod/package.json) (`dev-server`, `dev-worker`, `dev-huly`,
   `dev-bold`, `dev-production`) and run it. Confirm:
   - the server starts without a schema-validation error from WDS
     (which would mean a proxy key was still object-shaped somewhere)
   - navigating to a path that triggers each of the proxied upstreams
     (`/account`, `/files`, `/api/v1`, `/rekoni/recognize`, and for the
     plain `dev-server` script also `/prospects-api` and
     `/prospect-mail-api`) hits the backend
2. **HMR** — edit a Svelte source file under `plugins/*/src/` and
   confirm the browser updates without a full reload.
3. **Overlay** — introduce a transient TS error and confirm the
   webpack-dev-server overlay still appears (the custom
   `runtimeErrors: (error) => !error.message.includes('ResizeObserver')`
   filter still runs — verify a real runtime error shows while a
   ResizeObserver noise does not).
4. **Logging regression** — WDS 5 logs more verbosely by default than
   WDS 4 + `logLevel: 'error'` did on proxy chatter. If the terminal
   output becomes noisy, add `logger: console` or wire in a custom
   silent logger via the `onProxyReq`/`onError` hooks on individual
   proxy entries — this is a cosmetic issue, not a functional one.

## Rollback

```powershell
git revert <this commit>
rush update --full
```
pnpm restores WDS 4 via the reverted direct pin and removed override;
the proxy object-map shape is also restored in [dev/prod/webpack.config.js](../../dev/prod/webpack.config.js).
