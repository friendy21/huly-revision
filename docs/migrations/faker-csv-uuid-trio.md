# faker 8 → 10, uuid 8 → 11, csv-parse removal (trio migration)

Applied 2026-12-21 as phase **C-trio** of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).
Closed 3 outstanding advisories (one per package). **Zero source changes
required.**

## Why one doc for three packages

Each individual change is small. Grouping lets a reviewer confirm "all
three advisories have gone to zero" against the lockfile in one pass.

## 1 — csv-parse: remove dead dep (GHSA-8cw4-87c7-c6xx, moderate)

[dev/tool/package.json](../../dev/tool/package.json) declared `"csv-parse": "~5.1.0"` but zero source
files in the repo import it:

```
$ grep -rn --include='*.ts' --include='*.tsx' --include='*.js' "csv-parse" <repo>
# (no matches)
```

The pin was dead code (same pattern as the `tar` dep that was removed in
phase C-tar — pod-export declared it but used `archiver` instead).
Transitive paths through `mime-db` and `statuses` only list csv-parse
as a `devDependency` of those packages, so no runtime graph pulls it.

**Action:** delete the pin from `dev/tool/package.json`, add a defensive
global override. After `rush update --full`, `csv-parse` is gone from
the lockfile entirely.

## 2 — uuid: global override, direct pins untouched (GHSA-w5hq-g745-h8pq, moderate)

**Advisory:** Missing buffer bounds check in `v3`/`v5`/`v6` when `buf`
is provided. Vulnerable `<11.1.1`, patched `11.1.1`.

Our codebase never triggers it — grep shows only two call shapes:

| API | Call sites |
|---|---|
| `v4()` as `uuid` / `uuidv4` | 18 files (foundations/*, packages/*, server/tool, services/*) |
| `validate()` | 3 files ([foundations/core/packages/token/src/token.ts:4](../../foundations/core/packages/token/src/token.ts), [services/billing/pod-billing/src/billing.ts:22](../../services/billing/pod-billing/src/billing.ts), [services/datalake/pod-datalake/src/middleware.ts:20](../../services/datalake/pod-datalake/src/middleware.ts)) |

Zero calls to `v3`/`v5`/`v6` and zero calls with the `buf` parameter.
The advisory still counts against us because the 8.x lockfile entries
are reachable from the install graph, so the fix is version-level.

### What changed and what didn't

- **Changed:** Added `"uuid": "^11.1.1"` to
  [common/config/rush/pnpm-config.json](../../common/config/rush/pnpm-config.json) globalOverrides.
  After `rush update --full`: `+ uuid 11.1.1 in 21 projects`.
- **Deliberately not changed:** Direct pins in the 20+ consumer
  `package.json` files stay at `^8.3.2`. pnpm's override takes
  precedence over the semver range, so resolution lands on 11.1.1
  regardless of what the pin says. Fanning out the pin bump across
  20+ files would be pure churn — the override is the authoritative
  statement and it lives in one place next to the audit history.

### Why v11 not v14

uuid's latest is 14.0.3 (2026-10-10). We targeted `^11.1.1` because:

1. The advisory's minimum patch is 11.1.1; anything newer is overkill.
2. **@types/uuid** compat — some consumers still have `@types/uuid`
   declared (notably [ws-tests/sanity](../../ws-tests/sanity/package.json)). uuid 11+ ships its own
   TypeScript types, and `@types/uuid` is still structurally compatible
   through the v14 line, but every major past 11 risks a types drift.
   Staying on the floor of 11.x minimizes that surface.
3. uuid 11, 12, 13 and 14 all share the same breaking changes
   (`Uint8Array` binary UUIDs, `buf` argument options change). None of
   those affect our `v4()` + `validate()` usage.

### Follow-up (not done here)

- The [ws-tests/sanity/package.json](../../ws-tests/sanity/package.json) `@types/uuid: ^8.3.1`
  devDependency is now redundant (uuid 11+ ships types). Prunable in a
  later hygiene sweep; harmless as-is.

## 3 — @faker-js/faker: dev-only bump 8 → 10 (GHSA-qxc2-j82w-r537, high)

**Advisory:** `helpers.fake` arbitrary code execution through template
tag evaluation. Vulnerable `<=10.4.0`, patched `10.5.0`.

Our codebase never calls `faker.helpers.fake()` — grep confirms zero
hits in [dev/tool](../../dev/tool), [tests/sanity](../../tests/sanity), [qms-tests/sanity](../../qms-tests/sanity),
[ws-tests/sanity](../../ws-tests/sanity). All usage is through safe namespaced calls
(`faker.person.firstName()`, `faker.internet.email()`, `faker.word.*`,
`faker.lorem.*`, `faker.string.alpha()`). Not exploitable here, but the
lockfile still carries the advisory.

### Direct bumps

Four `package.json` files, all `devDependencies`:

| Project | Before | After |
|---|---|---|
| [dev/tool](../../dev/tool/package.json) | `^8.4.1` | `^10.6.0` |
| [tests/sanity](../../tests/sanity/package.json) | `^8.4.1` | `^10.6.0` |
| [qms-tests/sanity](../../qms-tests/sanity/package.json) | `^8.4.1` | `^10.6.0` |
| [ws-tests/sanity](../../ws-tests/sanity/package.json) | `^8.4.1` | `^10.6.0` |

Plus a global override to force resolution: `"@faker-js/faker": "^10.6.0"`
in [pnpm-config.json](../../common/config/rush/pnpm-config.json).

### The faker 10 ESM-only question (and why it's fine)

faker 10's release notes:
> esm only (for cjs support look into migration guide, we got you covered 😉)

The v10.6.0 exports map confirms it:
```json
"exports": { ".": {
  "types":   "./dist/index.d.ts",
  "default": "./dist/index.js"
} }
```
No `require` condition → CJS consumers must use Node's built-in
`require(esm)`.

| Concern | Status |
|---|---|
| Node version floor | Node 22.12+ enables `require(esm)` by default. [.nvmrc](../../.nvmrc) is `v22`; local dev box is on `v24.24.0`. ✓ |
| `dev/tool` output format | Compiled to CJS (`module: "commonjs"` in the inherited platform-rig node tsconfig). `require('@faker-js/faker')` succeeds on Node 22.12+ via require-of-ESM. ✓ |
| Playwright test suites | Playwright ≥ 1.42 (lockfile has 1.48.2) handles ESM-only deps directly. ✓ |

### Deprecations removed in v10

The v10 release also removed all v9-era deprecations (listed in the
[migration guide](https://v10.fakerjs.dev/guide/upgrading.html)):
- legacy namespace shims (`faker.name` → `faker.person`,
  `faker.random.*` → split across `faker.helpers`, `faker.string`,
  `faker.number`)
- `faker.image.business|fashion|food|...` category shortcuts
- Credit-card issuer patterns with invalid Luhn checksums

Grep for any of these in our own code (not the faker package itself)
returned zero hits.

## Overall result

Measured run on 2026-12-21 after `rush update --full`:

| Severity | Before (C-nodemailer) | After (C-trio) |
|---|---:|---:|
| Critical | 0 | **0** |
| High | 6 | 5 |
| Moderate | 15 | 13 |
| Low | 0 | **0** |
| **Total** | **21** | **18** (-3) |

Lockfile confirmations:
- `+ @faker-js/faker 10.6.0 in @hcengineering/tool`
  (dependencies) and `in 3 projects` (devDependencies)
- `+ uuid 11.1.1 in 21 projects`
- `csv-parse` absent from the entire lockfile

**511 → 18 (96.5 % closed)** since the audit baseline.

## Verification

```powershell
# After pulling this change
rush update --full
cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low --json | jq '.metadata.vulnerabilities'
# → expect: { critical: 0, high: 5, moderate: 13, low: 0 }  (18 total)

# Confirm the three bumps landed in the lockfile
cd ../../common/temp
pnpm why uuid | head
pnpm why @faker-js/faker | head
pnpm why csv-parse   # → "No match found" is correct
```

## Smoke-test checklist (manual)

The project's `AGENTS.md` asks the human to run builds manually.

1. **dev/tool CLI** — bundle and run one command that exercises
   `faker.person.firstName()` / `faker.internet.email()` (any of the
   fake-user creation subcommands in [dev/tool/src/index.ts](../../dev/tool/src/index.ts) around
   line 1104). Watch for `require(esm)` warnings from Node — none
   should appear on Node 22.12+ or 24.x.
2. **Playwright test suites** — run one spec from [tests/sanity](../../tests/sanity),
   [qms-tests/sanity](../../qms-tests/sanity) and [ws-tests/sanity](../../ws-tests/sanity) that imports faker
   (any file matched by `grep -l "from '@faker-js/faker'"` in each
   tree). Confirm the faker import resolves and generated values look
   right.
3. **uuid runtime check** — hit any endpoint that calls `v4()` (e.g. a
   create-workspace flow going through `server/tool/src/initializer.ts`),
   confirm the generated ID is a well-formed v4 UUID. Also confirm one
   endpoint that calls `validate()` still parses legacy IDs correctly
   (billing or datalake middleware).
4. **csv-parse absence** — attempt to `require('csv-parse')` from any
   script; it should throw "Cannot find module" (negative proof that
   the dep is gone and nothing still needs it).

## Rollback

```powershell
git revert <this commit>
rush update --full
```
pnpm restores csv-parse via the re-added dev/tool pin and resolves
faker + uuid back to their 8.x lines through the removed overrides. No
transitive consumer depends on faker 10-only or uuid 11-only APIs.
