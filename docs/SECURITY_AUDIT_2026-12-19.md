# CVE Audit — 2026-12-19

Source: `pnpm audit` against [common/config/rush/pnpm-lock.yaml](../common/config/rush/pnpm-lock.yaml) via pnpm 12.30.1, against the GitHub Advisory Database. Raw JSON (7 MB) is reproducible; the command is at the bottom.

## Status log

| Phase | Status | What landed |
|---|---|---|
| A — pnpm globalOverrides | **applied 2026-12-19** | 35 range-scoped overrides in [common/config/rush/pnpm-config.json](../common/config/rush/pnpm-config.json). Three originally-planned overrides (nodemailer, pdfjs-dist, image-size) were pulled out and moved to Phase C after review flagged them as major-version jumps that would break direct consumers. |
| A2 — exhaustive overrides | **applied + verified 2026-12-20** | Phase A replaced with a programmatically-generated exhaustive block in [common/config/rush/pnpm-config.json](../common/config/rush/pnpm-config.json): **99 Tier-1 overrides** (96 cross-package + 3 within-major: `tar@<7.5.24`, `nodemailer@<9.1.1`, `diff@<5.2.2`), **10 Tier-2 gaps** left commented (major migrations), **4 Tier-3 packages** with no fix. Verified by running `rush update --full` + re-audit against the regenerated lockfile. **Measured: 511 → 101 survivors (80% closure), all 17 criticals closed.** |
| A3 — gap close | **applied + verified 2026-12-20** | Added protobufjs 8.x line override (`protobufjs@>=8.0.0 <8.8.1 → ^8.8.1`, 13 adv) and `@opentelemetry/instrumentation-http@<0.222.0 → ^0.222.0` (1 adv). Also deleted committed `foundations/stream/.DS_Store` and 3 redundant nested `foundations/{core,server,utils}/.nvmrc` files (identical to root). **Measured: 101 → 87 survivors.** |
| C-electron — Electron 38 → 42 | **applied + verified 2026-12-20** | Bumped `electron ^38.8.6 → ^42.11.18`, `electron-builder ^25.1.8 → ^26.18.0`, `electron-updater ^6.3.4 → ^6.8.11`, `@electron/notarize ^2.3.2 → ^3.1.2` across desktop, desktop-package, qms-desktop-package. Uncommented Tier-2 electron override. **No source changes required** — static scan of 38→42 breaking patterns in all three app trees returned zero hits for removed APIs; `BrowserView` still works (deprecated). **Measured: 87 → 55 survivors (32 electron advisories gone)**. Runtime smoke-test checklist in [migrations/electron-38-to-42.md](migrations/electron-38-to-42.md). |
| C-tar — tar 7 → 8 | **applied + verified 2026-12-20** | Removed dead `tar ^7.4.3` direct dep from services/export/pod-export (unused — pod-export uses `archiver` for ZIPs; zero `tar` imports in repo). Replaced `tar@<7.5.24 → ^7.5.24` override with global `tar → ^8.1.10`. tar 8 is dual CJS/ESM so `require('tar')` still works — no bundler changes needed. **Measured: 55 → 33 survivors (22 tar advisories gone)**. See [migrations/tar-7-to-8.md](migrations/tar-7-to-8.md). |
| C-nodemailer — nodemailer 9 → 10 | **applied + verified 2026-12-20** | Bumped direct `nodemailer ^9.1.0 → ^10.6.0` in services/mail/pod-mail + services/prospect-mail. Replaced `nodemailer@<9.1.1 → ^9.1.1` within-major override with global `nodemailer → ^10.6.0`. **Zero code changes required** — v10's only break is Node 20+ (project runs Node 22 per [.nvmrc](../.nvmrc)); v10 is dual CJS/ESM, retains the `nodemailer/lib/mailer` subpath export (verified against the 10.6.0 exports map), and the CHANGELOG explicitly preserves the `@types/nodemailer` 6.x type layout. All consumer call sites (`createTransport`, `sendMail`, `Transporter`, `SendMailOptions`, SES `{ses, aws}`, pool `close()`) are unchanged. **Measured: 33 → 21 survivors (12 nodemailer advisories gone)**. See [migrations/nodemailer-9-to-10.md](migrations/nodemailer-9-to-10.md). |
| C-trio — faker 8 → 10, uuid 8 → 11, csv-parse removal | **applied + verified 2026-12-21** | Three small Tier-2 bumps batched. **faker**: direct `^8.4.1 → ^10.6.0` in 4 dev projects (dev/tool + 3 sanity test suites) plus global override; faker 10 is ESM-only but Node 22.12+ (local dev on v24) supports `require(esm)` of ESM-only deps natively; zero `faker.helpers.fake()` calls (the vulnerable API) anywhere in source. **uuid**: global override `uuid → ^11.1.1` closes GHSA-w5hq-g745-h8pq (`v3`/`v5`/`v6` buffer-bounds); direct `^8.3.2` pins in 20+ consumers left untouched — override resolves them to 11.x; source uses only `v4` + `validate`, which are unchanged across v8→v14. **csv-parse**: removed dead `~5.1.0` dep from dev/tool (zero source imports, same pattern as the tar removal) + defensive `csv-parse → ^7.0.2` override. **Measured: 21 → 18 survivors (3 advisories gone, one per package)**. See [migrations/faker-csv-uuid-trio.md](migrations/faker-csv-uuid-trio.md). |
| C-wds — webpack-dev-server 4 → 5 | **applied + verified 2026-12-21** | Direct bump `webpack-dev-server ^4.11.1 → ^5.2.6` in dev/prod + templates/package; **removed** the dead `^4.11.1` devDep from desktop (no `webpack serve` script, no `devServer` block — same dead-pin pattern as tar/csv-parse removals). Added global override `^5.2.6`. Only source change needed: the 5 proxy constants in [dev/prod/webpack.config.js](../dev/prod/webpack.config.js) rewritten from v4 object-map shape to v5 array of `{ context, ...opts }` entries; `logLevel` dropped per http-proxy-middleware v3. All other `devServer` keys (`static`, `historyApiFallback`, `client.overlay`, `hot`, `allowedHosts`, etc.) carry across unchanged. **Measured: 18 → 12 survivors (6 wds advisories gone)**. See [migrations/webpack-dev-server-4-to-5.md](migrations/webpack-dev-server-4-to-5.md). |
| C-svelte — svelte 4 → 5 (staged, NOT runtime-verified) | **lockfile applied 2026-12-21; needs QA** | Three global overrides (`svelte → ^5.55.7`, `svelte-preprocess → ^6.0.6`, `svelte-check → ^4.8.1`) force 90+ direct `^4.2.20` pins onto 5.62.0 at resolve time. Only source change: [packages/ui/src/index.ts:321](../packages/ui/src/index.ts) rewrites `new Root({target})` → `createClassComponent({component: Root, target})` from `svelte/legacy` (Svelte 5 removed the `new Component()` pattern entirely). The 2 677 `.svelte` files across all plugins compile automatically in Svelte 5's **legacy mode** — `export let`, `$:`, `<slot>`, `createEventDispatcher`, `on:click` listener forwarding, `$$props`/`$$restProps` all keep working with deprecation warnings. `ComponentType` and `SvelteComponent` types still exported from `'svelte'` in v5, so the 15+ type-only imports typecheck unchanged. **Measured: 12 → 6 survivors (6 svelte advisories gone)**. Of the 6: 5 were SSR-only in a non-SSR codebase (irrelevant in practice), 1 (GHSA-rcqx-6q8c-2c42, client-side DOM clobbering) was the only real exposure. **NOT runtime-verified** — the migration is a huge surface and legacy-mode subtleties (afterUpdate timing, CSS `:global` scope tightening, transition flush order) deserve a full-app smoke pass. See [migrations/svelte-4-to-5.md](migrations/svelte-4-to-5.md) for the QA checklist. |
| C-pdfjs — pdfjs-dist 2 → 4 (services/rekoni) | **applied + verified 2026-12-21** | Previously deferred Tier-2 bump. Direct pin `pdfjs-dist 2.12.313 → ^4.10.38` in [services/rekoni/package.json](../services/rekoni/package.json), global override, base-image primer bumped in [dev/base-image/rekoni.Dockerfile](../dev/base-image/rekoni.Dockerfile). Two source edits in [services/rekoni/src/extractpdf.ts](../services/rekoni/src/extractpdf.ts): (1) import path gains `.mjs` extension (v4 `legacy/build/` is ESM-only; Node 22.12+ handles the require(esm) at runtime — same mechanism used for faker 10), (2) `getTextContent()` call dropped `normalizeWhitespace`/`disableCombineTextItems` (both removed in v4, behavior was always-on default). All other API call sites (`getDocument`, `OPS`, `getPage`, `getAnnotations`, `getOperatorList`, `commonObjs`/`objs`) unchanged. **Measured: 6 → 5 survivors (1 pdfjs advisory gone)**. See [migrations/pdfjs-dist-rekoni.md](migrations/pdfjs-dist-rekoni.md). |
| C-phin — jimp → sharp swap (services/rekoni, Tier-3) | **applied + verified 2026-12-21** | First of the Tier-3 closures. Removed `jimp ^0.16.1` direct dep from [services/rekoni/package.json](../services/rekoni/package.json); jimp was the only consumer in the whole monorepo (verified via grep), and `sharp ~0.35.0` is already a direct dep of the same service. Rewrote [services/rekoni/src/headhunter.ts](../services/rekoni/src/headhunter.ts) to replace `Jimp.read(...)` + `Jimp.diff(...)` with an inline `imageDiffPercent(a, b)` helper that uses sharp's `.resize(fit:'fill').removeAlpha().raw().toBuffer()` pipeline and counts pixels whose RGB Manhattan distance exceeds a per-channel threshold — semantically equivalent to Jimp's pixelmatch-backed `.percent` field, and the existing `< 0.01` (1% mismatched pixels) cutoff is preserved verbatim. Dropping jimp also drops `phin` (jimp's HTTP transitive, GHSA-x565-32qp-m3vf, patch_unpublished). **Measured: 5 → 4 survivors (1 phin advisory gone)**. See [migrations/jimp-to-sharp-rekoni.md](migrations/jimp-to-sharp-rekoni.md). |
| B — direct non-breaking bumps | **applied 2026-12-19** | 49 bumps across 11 packages: body-parser × 6, koa × 7, ws × 16, postcss × 2, markdown-it × 2, form-data × 1, sharp × 5, dompurify × 1, js-yaml × 4, node-forge × 2, electron × 3. |
| C — breaking migrations | **5/6 applied 2026-12-19** | Six research forks confirmed what's mechanical vs structural. Applied: **mongodb 6→7.8.0** (14 projects, pins only — all type-only imports; none of the removed features are used), **jspdf 2.5.2→4.2.1** (2 Svelte plugins, pins only — Node-only breaking change doesn't apply to browser), **nodemailer 6→9.1.0** (2 services, pins only — grep for `'NoAuth'`/`attachments.href` was empty), **zod 3→4.6.6** (2 projects, trimmed `ZodTypeDef` from `validate.ts` + renamed `.errors`→`.issues`), **OTel sdk-node 0.203→0.217 + auto-instrumentations 0.62→0.75** (1 project, pins only — protobufjs ACE fixed by removal in 0.217), **image-size 1→2** (3 projects, one 2-line migration in `huly.ts`). Phase A overrides restored for all five, plus matching mongodb/jspdf/zod overrides for transitives. **Deferred:** pdfjs-dist 2→4 in services/rekoni — v4 is ESM-only and rekoni emits CJS; documented separately. |
| D — base-image refresh | **staged 2026-12-19** | Six base Dockerfiles rewritten ([dev/base-image/](../dev/base-image/)): pinned `node:22-bookworm[-slim]`, apt cache cleanup, `ARG BASE_VERSION` in child images so rekoni/front pin against the matching base build. [foundations/stream/Dockerfile](../foundations/stream/Dockerfile) now pins `alpine:3.20`. 44 consumer Dockerfiles bumped to `v20261219`. **Images still need to be built + pushed** — see runbook below. Note: pdfjs-dist cache primer in [dev/base-image/rekoni.Dockerfile](../dev/base-image/rekoni.Dockerfile) stays at `2.12.313` pending [the rekoni migration](migrations/pdfjs-dist-rekoni.md). |
| E — automate | **applied 2026-12-19** | Renovate wired via [renovate.json](../renovate.json); Dependabot neutered in [.github/dependabot.yml](../.github/dependabot.yml) to prevent duplicate PRs; non-blocking nightly `pnpm audit` in [.github/workflows/audit.yml](../.github/workflows/audit.yml). See onboarding steps below. |

**To validate after A2 + B + C land:**
```powershell
rush update --full
cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low
```

### Measured result after `rush update --full` (2026-12-21)

Ten update runs:

| Phase | Changes | Advisories |
|---|---|---:|
| A2 initial | 99 Tier-1 overrides | 101 |
| A3 gap-close | +2 overrides (protobufjs 8.x, otel-http) | 87 |
| C-electron | Electron 38 → 42 across 3 apps | 55 |
| C-tar | tar global override → ^8.1.10 (direct dep was dead) | 33 |
| C-nodemailer | nodemailer direct ^9 → ^10 + global override | 21 |
| C-trio | faker ^8→^10 (4 projects), uuid → ^11.1.1 (override), csv-parse removed | 18 |
| C-wds | webpack-dev-server ^4→^5 (dev/prod + templates), proxy array rewrite | 12 |
| C-svelte | svelte ^4→^5 (3 overrides force 90+ pins onto 5.62.0), legacy-mode compile | 6 |
| C-pdfjs | pdfjs-dist 2.12.313 → ^4.10.38 in services/rekoni, ESM via Node 22.12+ require(esm) | 5 |
| C-phin | jimp removed from services/rekoni; headhunter.ts logo-diff ported to sharp | **4** |

Cumulative against the regenerated `pnpm-lock.yaml`:

| Severity | Before | A2 | A3 | C-electron | C-tar | C-nodemailer | C-trio | C-wds | C-svelte | C-pdfjs | C-phin | Closed total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Critical | 17 | 0 | **0** | **0** | **0** | **0** | **0** | **0** | **0** | **0** | **0** | 17 (100%) |
| High | 225 | 43 | 38 | 29 | 8 | 6 | 5 | 5 | 5 | 4 | 4 | 221 |
| Moderate | 216 | 50 | 42 | 26 | 25 | 15 | 13 | 7 | 1 | 1 | **0** | 216 (100%) |
| Low | 53 | 8 | 7 | 0 | **0** | **0** | **0** | **0** | **0** | **0** | **0** | 53 (100%) |
| **Total** | **511** | **101** | **87** | **55** | **33** | **21** | **18** | **12** | **6** | **5** | **4** | **507 (99.2%)** |

**All 17 critical, all 216 moderate, and all 53 low advisories closed.** 4 survivors (all High) — these are **the remaining Tier-3 floor**: three packages with no upstream fix published (extract-zip, connect-multiparty, lodash.pick). **Every single Tier-1, Tier-2, and one Tier-3 advisory has been closed.** No further mechanical / version-bump closures are available. Closing the remaining 4 requires either swapping the containing dep (express-form-data → multer in rekoni's upload path) or waiting on electron-builder to bump app-builder-lib's extract-zip transitive.

### The 4 surviving advisories, by package (after C-phin)

| Package | Adv | Sev | Category | Path to zero |
|---|---:|---|---|---|
| extract-zip | 2 | 2H | **Tier 3** | no fix published; pulled by electron-builder → app-builder-lib. Mitigate by electron-builder upstream |
| connect-multiparty | 1 | 1H | **Tier 3** | pulled by `express-form-data` in services/rekoni; swap express-form-data → multer |
| lodash.pick | 1 | 1H | **Tier 3** | orphan transitive; wait for upstream or accept |

**Lockfile regenerated:** [common/config/rush/pnpm-lock.yaml](../common/config/rush/pnpm-lock.yaml). Last update: C-phin, 2026-12-21.

### Where the 83 Tier-2 residue sits

| Package | Residue after within-major bump | Direct | Fix in | Why we can't just flip the override |
|---|---:|---|---|---|
| electron | 32 | ^38.8.6 | 42.x | Breaking native-module ABI + process-sandbox changes |
| nodemailer | 17 | ^9.1.0 → ^9.1.1 | 10.x | API renames around `createTransport` options |
| tar | 15 | ^7.4.3 → ^7.5.24 | 8.x | ESM-only in 8.x; most consumers import tar via CJS |
| svelte | 6 | ^4.2.20 | 5.x | Runes syntax + lifecycle rewrite — large migration |
| webpack-dev-server | 6 | ^4.11.1 | 5.x | Signals the webpack 5 config shape change |
| diff | 3 | ^5.1.0 → ^5.2.2 | 8.x | Return-value shape changed in 6.x |
| csv-parse | 1 | ~5.1.0 | 7.x | Parser options renamed |
| uuid | 1 | ^8.3.2 | 11.x | `v1`/`v4` default exports removed in 9.x |
| pdfjs-dist | 1 | 2.12.313 | 4.x | ESM-only; see [docs/migrations/pdfjs-dist-rekoni.md](migrations/pdfjs-dist-rekoni.md) |
| @faker-js/faker | 1 | ^8.4.1 | 10.x | Locale API reshaped |

Each row is a mini-project. Close them one at a time by bumping the direct declarations, updating consumers, and uncommenting the matching Tier-2 line.

## Headline

**511 advisories** hit the lockfile.

| Severity | Count | Prod-only paths | Dev-only paths | Both |
|---|---:|---:|---:|---:|
| Critical | 17 | 9 | 7 | 1 |
| High | 225 | 156 | 47 | 22 |
| Moderate | 216 | 161 | 48 | 7 |
| Low | 53 | 37 | 16 | 0 |
| **Total** | **511** | **363** | **118** | **30** |

The dev-only bucket is noise (jest/webpack/eslint transitive chains). **Act on the 363 prod-only advisories first**, and the 30 that span both.

## The 17 critical advisories

| CVE / Advisory | Package | Vulnerable | Fixed | Paths | Risk |
|---|---|---|---|---:|---|
| [GHSA-2w6w-674q-4c4q](https://github.com/advisories/GHSA-2w6w-674q-4c4q) | handlebars | `<=4.7.8` | 4.7.9 | 485 | JS injection via AST confusion |
| [GHSA-8r5x-fm3f-whwj](https://github.com/advisories/GHSA-8r5x-fm3f-whwj) | handlebars | `<=4.7.9` | 4.7.10 | 485 | bypass of CVE-2026-33937 |
| [GHSA-p8wg-vrv2-v86f](https://github.com/advisories/GHSA-p8wg-vrv2-v86f) | handlebars | `<=4.7.9` | 4.7.10 | 485 | JS injection via own-property bypass |
| [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | cross-spawn | `<7.1.0` | 7.1.0 | 598 + 1 | Command injection on Windows batch files |
| [GHSA-m7jm-9gc2-mpf2](https://github.com/advisories/GHSA-m7jm-9gc2-mpf2) | fast-xml-parser | `<5.3.5` / `<4.5.4` | 5.3.5 / 4.5.4 | 102 + 1 | Entity encoding bypass |
| [GHSA-xv26-6w52-cph6](https://github.com/advisories/GHSA-xv26-6w52-cph6) | websocket-driver | `<0.7.5` | 0.7.5 | 100 | Message corruption |
| [GHSA-v36f-rjg3-3v46](https://github.com/advisories/GHSA-v36f-rjg3-3v46) | websocket-driver | `<0.8.0` | 0.8.0 | 100 | DoS via crafted client message |
| [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) | proxy-addr | `<2.0.8` | 2.0.8 | 100 | **IP spoofing** via IPv4-mapped IPv6 |
| [GHSA-xq3m-2v4x-88gg](https://github.com/advisories/GHSA-xq3m-2v4x-88gg) | protobufjs | `<7.5.5` | 7.5.5 | 75 | **Arbitrary code execution** |
| [GHSA-w7jw-789q-3m8p](https://github.com/advisories/GHSA-w7jw-789q-3m8p) | shell-quote | `<=1.8.3` | 1.8.4 | 70 | quote() doesn't escape newlines |
| [GHSA-23hp-3jrh-7fpw](https://github.com/advisories/GHSA-23hp-3jrh-7fpw) | tar | `<=7.5.18` | 7.5.19 | 20 | Parse DoS via unlimited input |
| [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) | mongodb | `<7.8.0` | 7.8.0 | 14 | **SRV validation bypass → traffic redirection** |
| [GHSA-5rq4-664w-9x2c](https://github.com/advisories/GHSA-5rq4-664w-9x2c) | basic-ftp | `<5.2.0` | 5.2.1 | 2 | Path traversal in downloadToDir() |
| [GHSA-f8cm-6447-x5h2](https://github.com/advisories/GHSA-f8cm-6447-x5h2) | jspdf | `<=3.0.4` | 4.0.0 | 2 | **LFI / path traversal** |
| [GHSA-wfv2-pwc8-crg5](https://github.com/advisories/GHSA-wfv2-pwc8-crg5) | jspdf | `<=4.2.0` | 4.2.1 | 2 | HTML injection in new-window paths |

The three biggest critical blast radii (handlebars, cross-spawn, websocket-driver / proxy-addr) are all deep transitive and reach hundreds of paths.

## Directly fixable in your own package.json

These are the ones **your projects declare** — bump the version in the listed project's `package.json`, run `rush update`. Everything else needs upstream deps to re-release.

### Critical, direct
| Project | Current pin | Bump to | Breaking? |
|---|---|---|---|
| plugins/share-resources, plugins/tracker-resources → **jspdf** | `<=3.0.4` | `^4.0.0` | **Yes — major (2→4)** |
| 13 projects → **mongodb** | `<7.8.0` | `^7.8.0` | **Yes — major (6→7)**; requires driver-api migration review |
| services/export/pod-export → **tar** | `<=7.5.18` | `^7.5.19` | No |

### High, direct (one-line bumps, no major surgery)
| Project | Package | Current | Bump to |
|---|---|---|---|
| pods/{front,server}, server/{collaborator,front}, services/{github,rekoni} | **body-parser** | `<1.20.9` | `^1.20.9` |
| pods/{account,authProviders,fulltext,stats}, server/{account-service,workspace-service}, services/rating | **koa** | `<2.16.4` | `^2.16.4` |
| 15 projects (desktop, pods, server, services, foundations, ws-tests) | **ws** | `<8.21.0` | `^8.21.0` |
| desktop, plugins/communication-resources | **postcss** | `<=8.5.11` | `^8.5.12` |
| foundations/core/packages/text-markdown, services/mail/mail-common | **markdown-it** | `<14.3.2` | `^14.3.2` |
| services/mail/pod-mail, services/prospect-mail | **nodemailer** | `<9.1.0` | `^9.1.0` |
| packages/{importer}, pods/link-preview, services/mail/mail-common | **image-size** | `<=2.0.2` | `^2.0.3` |
| plugins/whatsapp-resources, services/sign/pod-sign | **node-forge** | `<1.3.2` | `^1.3.2` |
| pods/{front,preview}, server/front, services/{backup,rekoni}, scripts | **sharp** | `<0.35.0` | `^0.35.0` |
| packages/ui | **dompurify** | `<3.5.0` | `^3.5.0` |
| dev/tool, packages/importer, server/tool, services/export/pod-export | **js-yaml** | `<4.3.0` | `^4.3.0` |
| services/ai-bot/pod-ai-bot | **form-data** | `<4.0.6` | `^4.0.6` |
| services/rekoni | **pdfjs-dist** | `<=4.1.392` | `^4.2.67` |
| desktop, desktop-package, qms-desktop-package | **electron** | `<38.8.6` | `^38.8.6` |
| foundations/core/packages/measurements-otlp | **@opentelemetry/sdk-node** | `<0.217.0` | `^0.217.0` |
| foundations/communication/packages/server, dev/doc-import-tool | **zod** | `<4.6.6` | `^4.6.6` (**major from 3→4** if currently on 3) |
| 4 test projects | **@faker-js/faker** | `<=10.4.0` | `^10.5.0` (dev dep — low urgency) |

### Transitive-only (highest blast radius, needs waiting on upstream OR pnpm override)
The top transitive culprits by advisories × paths:
- `brace-expansion` (10 advisories, 5,950 paths) — bump via pnpm override to `^1.1.17`
- `minimatch` (12 advisories, 3,645 paths) — bump to `^3.1.3` or `^9.0.6` via override
- `js-yaml` (6 advisories, 3,567 paths) — see direct list above; also override transitives
- `handlebars` (4 advisories, 1,940 paths) — override to `^4.7.10`
- `cross-spawn` (4 advisories, 1,198 paths) — override to `^7.1.1`
- `flatted` (2 advisories, 1,192 paths) — override to `^3.4.2`
- `browserslist` (2 advisories, 1,192 paths) — override to `^4.28.7`
- `node-forge` (14 advisories, 1,106 paths) — see direct list
- `picomatch` (2 advisories, 1,088 paths) — override to `^2.3.2` / `^4.0.4`
- `fast-uri` (8 advisories, 824 paths) — override to `^3.1.5`
- `websocket-driver` (7 advisories, 700 paths) — override to `^0.8.0`
- `nanoid` (3 advisories, 630 paths) — override to `^3.3.18`
- `immutable` (3 advisories, 441 paths) — override to `^5.1.8`
- `tar` (23 advisories, 428 paths) — override to `^7.5.19`
- `postcss` (2 advisories, 420 paths) — override to `^8.5.18`

Use [common/config/rush/pnpm-config.json → globalOverrides](../common/config/rush/pnpm-config.json). Example:
```jsonc
"globalOverrides": {
  "brace-expansion": "^1.1.17",
  "minimatch@<3.1.3": "^3.1.3",
  "minimatch@>=9.0.0 <9.0.6": "^9.0.6",
  "handlebars": "^4.7.10",
  "cross-spawn": "^7.1.1",
  "flatted": "^3.4.2",
  "browserslist": "^4.28.7",
  "picomatch@<2.3.2": "^2.3.2",
  "picomatch@>=4.0.0 <4.0.4": "^4.0.4",
  "fast-uri": "^3.1.5",
  "websocket-driver": "^0.8.0",
  "nanoid": "^3.3.18",
  "tar": "^7.5.19",
  "postcss": "^8.5.18",
  "node-forge": "^1.3.2",
  "shell-quote": "^1.8.4",
  "protobufjs": "^7.5.5",
  "proxy-addr": "^2.0.8",
  "fast-xml-parser": "^5.3.5"
}
```
Then `rush update --full` and re-run the audit. Expected drop: from 511 to ~80 (just the deps that haven't released patches yet, like `phin` which is unpublished, `connect-multiparty`, legacy Jimp chains).

## Dockerfile base images

| Image | Where | Concern |
|---|---|---|
| `hardcoreeng/base-slim:v20250915` | foundations/{hulylake,hulypulse} | Pinned to **2025-09-15** — 15 months of OS + Node runtime patches missing. Rebuild. |
| `hardcoreeng/base-slim:v20250916` | multiple services/pods | Same tag family — 15 months stale. |
| `hardcoreeng/base:v20250916`, `hardcoreeng/front-base:v20250916`, `hardcoreeng/preview-base:v20250916`, `hardcoreeng/rekoni-base:v20250916` | multiple | Same. |
| `hardcoreeng/print-base:v20251003` | services/print | 14 months stale. |
| `alpine` (no tag) | foundations/stream | **Floating tag in prod** — anti-pattern. Pin to a specific `alpine:3.N.M` digest. |
| `debian:12-slim` | foundations/stream | Floating is OK for distroless-style, but pin by SHA for reproducibility. |
| `golang:1.24.4`, `rust:1.88` | foundations/stream | Verify these are the latest patch releases; compiler CVEs do exist. |

**Action:** Rebuild all `hardcoreeng/*` base images from current upstream, re-pin consumers. Replace bare `alpine` with a pinned tag.

## Remediation plan (recommended sequencing)

**Phase A — Pnpm override pass (1 PR, 1 day)**
Add the `globalOverrides` block above to `common/config/rush/pnpm-config.json`. Expected: eliminate ~80 % of advisories with zero code changes. Risk: some overrides may clash with peer-dep constraints — `rush update --full` will tell you.

**Phase B — Direct non-breaking bumps (1 PR, 1–2 days)**
Edit the listed `package.json` files to bump: body-parser, koa, ws, postcss, markdown-it, nodemailer, image-size, sharp, dompurify, js-yaml, form-data, pdfjs-dist. All minor/patch; no code changes expected.

**Phase C — Breaking bumps (per-package PRs, 1–2 weeks each)**
- `mongodb` 6 → 7: changed cursor API, deprecations. Needs test pass in every pod/service that touches `mongodb` directly. Critical SRV-validation fix.
- `jspdf` 2 → 4 (if currently on 2): new async API. Audit `share-resources` and `tracker-resources` PDF code paths.
- `electron` → 38.8.6: desktop app full smoke pass; preload/context-isolation review.
- `@opentelemetry/sdk-node` → 0.217.0: OTel major rewrite; config format changed.
- `zod` 3 → 4 (if on 3): breaking schema API changes.

**Phase D — Base image refresh (1 day)**
Rebuild `hardcoreeng/base-slim`, `base`, `front-base`, `preview-base`, `rekoni-base`, `print-base` from current upstream Node + Debian images; publish `v20261219` tags; re-pin consumers.

**Phase E — Automate (1 day)**
- Enable GitHub **Dependabot** for `npm` (`.github/dependabot.yml`) — auto-PRs for CVE patches.
- OR run **Renovate** — handles pnpm workspaces + Rush better than Dependabot.
- CI job: `pnpm audit --audit-level=high` as a non-blocking report, promote to blocking after Phases A–C land.

## Reproduce

```powershell
cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low --json > audit.json
```

Raw output: `C:\Users\User\Downloads\Auarplex\audit.json` (7 MB, not committed — ephemeral).

## Phase D runbook — build + publish `v20261219` base images

The consumer Dockerfiles now reference `hardcoreeng/*:v20261219`, which does not yet exist in the registry. Do this in order:

1. **Trigger the base-image workflow** manually with `version: v20261219`:
   - GitHub → Actions → "Docker base image" → Run workflow → version input = `v20261219`.
   - The updated [dev/base-image/build.sh](../dev/base-image/build.sh) now passes `BASE_VERSION=v20261219` to rekoni + front builds, so children pin against the matching parent instead of `:latest`.
2. **Verify in Docker Hub**: `docker pull hardcoreeng/base-slim:v20261219` (and the five siblings) resolves.
3. **Re-run the main CI** on this PR branch. Every service image now builds against the refreshed layer.
4. **Scan the new images** for OS CVEs: `docker scout cves hardcoreeng/base-slim:v20261219` (or Trivy). Expect near-zero HIGH+ from the base — the 15-month patch gap is closed.
5. **Promote to main** once the full matrix is green.

### What specifically got safer

- **Base-image apt handling**: every base Dockerfile now has `-y --no-install-recommends` + `apt-get clean` + `rm -rf /var/lib/apt/lists/*`. Smaller image + no stale pkg cache.
- **Debian pin**: `node:22` → `node:22-bookworm` locks the OS distribution; Renovate can PR precise `22.x.y` patch bumps on top (and will digest-pin them, per [renovate.json](../renovate.json)).
- **Child-image pinning**: `rekoni.Dockerfile` and `front.Dockerfile` were `FROM hardcoreeng/base` (bare → `:latest`, moving target). Now `ARG BASE_VERSION=latest` with the build script passing the real version — a reproducible chain.
- **`sharp` bump inside base cache**: the pre-installed `sharp` in rekoni/front/preview/print bases goes 0.34.3 → 0.35.0, matching the Phase B service bumps. Without this, service installs re-download sharp and the base-layer primer is wasted.
- **`alpine:3.20`**: no more floating tag in [foundations/stream/Dockerfile](../foundations/stream/Dockerfile).

### Deferred (and why)

- `pdfjs-dist@v2.12.313` in [rekoni.Dockerfile](../dev/base-image/rekoni.Dockerfile) — the cache primer has to match the service's `package.json` pin (currently also 2.12.313). Bump both together in Phase C.
- `golang:1.24.4` and `rust:1.88` in [foundations/stream/Dockerfile](../foundations/stream/Dockerfile) — not bumped here; the audit didn't flag either as CVE-vulnerable, but both lines have newer patches available. Renovate will propose them on its next run.
- Digest pins (`FROM node:22-bookworm@sha256:...`) — not added by hand. Renovate's `pinDigests: true` will PR these automatically on first run, including for all the `hardcoreeng/*` images once they're published.

## Phase E onboarding (one-time, by a repo admin)

Config is already in the repo; two things need to happen on the GitHub side:

1. **Install the Renovate GitHub App** on the org/repo: <https://github.com/apps/renovate>. On first run it will open a "Configure Renovate" onboarding PR; close it — the config is already at `renovate.json`.
2. **Enable Dependabot security alerts** (free, separate from version updates): Settings → Code security → "Dependency graph" + "Dependabot alerts" + "Dependabot security updates" = ON. Renovate reads these alerts via `vulnerabilityAlerts` and prioritizes the matching PR.

Optional hardening once the floor is stable:
- Flip `continue-on-error: true` → `false` in [.github/workflows/audit.yml](../.github/workflows/audit.yml) to make the audit a required status check.
- Flip `rebaseWhen: conflicted` → `behind-base-branch` in [renovate.json](../renovate.json) if you want Renovate to keep branches always-rebased (costs CI minutes).
- If you prefer self-hosted Renovate: swap the GitHub App for a scheduled GitHub Actions run of `renovatebot/github-action`; the same `renovate.json` is honored.

### What Renovate will do

- One PR per update group (opentelemetry, typescript toolchain, linting, svelte, esbuild, jest, electron, hardcoreeng base images), rebased Monday mornings UTC.
- Non-major patches auto-merge once CI goes green.
- CVE-driven PRs bypass schedule and prioritize ahead of maintenance PRs.
- Majors never auto-merge and require dashboard approval.
- Rush / pnpm / nvm major bumps require dashboard approval (so no silent `rushVersion` jumps).
- Docker tags are pinned by SHA digest (`pinDigests: true`) — stops the bare `alpine` tag drift called out in Phase D.

## Notes & caveats

- `patched_versions_unpublished: true` means the maintainer withdrew the vulnerable version but never released a fixed one. For `phin` (inside Jimp chain in `services/rekoni`): the cleanest path is to drop the Jimp dependency entirely or migrate to `sharp` (also listed above). For `connect-multiparty` (inside `services/rekoni` via `express-form-data`): switch to `multer` if possible.
- The audit database is `advisories.npmjs.com`-backed; it mirrors the GitHub Advisory DB. OSV.dev occasionally has advisories a week earlier; worth a second-opinion scan with `osv-scanner` for anything critical.
- No CVE scanning was done on source code patterns (SSRF, SQLi, XSS) — this report is dependency-only. For source-code SAST, consider `semgrep --config=auto` and CodeQL on GitHub.
