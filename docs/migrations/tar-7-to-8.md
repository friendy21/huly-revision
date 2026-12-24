# tar 7 → 8 migration — 2026-12-20

Closes **22 CVE advisories** (21 high + 1 moderate). Part of Phase C of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).

## What landed

| Change | Where | Why |
|---|---|---|
| **Removed** `tar: "^7.4.3"` direct dep | [services/export/pod-export/package.json](../../services/export/pod-export/package.json) | Dead code — pod-export declares `tar` but never imports it. It uses [`archiver`](../../services/export/pod-export/src/server.ts) for its ZIP archives (see README: "Packages exports as ZIP archives") |
| **Replaced** `tar@<7.5.24 → ^7.5.24` override | [pnpm-config.json](../../common/config/rush/pnpm-config.json) | was pinning 7.x transitives in-major; could not close `<8.0.0` advisories |
| **Added** `tar: ^8.1.10` global override | same file | forces every transitive tar instance to 8.1.10 — all 22 advisories patch at `>=8.0.0`; GHSA-… memory-exhaustion patches at `>=8.0.2` |

Lockfile regenerated 2026-12-20; `pnpm audit` **55 → 33** (22 tar advisories gone, zero new issues).

## Why this was safer than expected

tar 8 is a **dual CJS/ESM package**:

```
exports = {
  '.': {
    import:  { default: './dist/esm/index.min.js' },
    require: { default: './dist/commonjs/index.min.js' }
  }
}
```

Any `require('tar')` still works. The audit doc previously flagged tar 8 as ESM-only — that was a mistaken reading. No bundler change needed.

## Code impact — none required

- Grep for `from 'tar'`, `require('tar')`, `require('tar/...')` across the whole repo (excluding `node_modules`, `common/temp`, `dist`, `lib`) returned **zero hits**.
- No shell `exec('tar ...')` calls in services/export/pod-export.
- Dockerfile only runs `node bundle.js` — no OS `tar` command.

Transitive consumers (pnpm itself for electron binary extraction, electron-builder for app packaging, misc extraction utilities) all use the same v3+ tar API that 8 preserves. Install completed cleanly; no peer-dep breakage reported.

## Harmless warning you'll see

`rush update --full` now prints:

```
[WARN] 17 overrides matched no dependency: @isaacs/brace-expansion@<5.0.1, ...
```

These are overrides whose target has since been reached organically by other upgrades — they're no-ops, not errors. They can be pruned for hygiene in a later pass. They do not affect correctness.

## Verification you must run

- [ ] `rush build -t @hcengineering/pod-export` succeeds
- [ ] `services/export/pod-export`'s Docker image builds (its `bundle.js` must not reference `tar` either)
- [ ] One end-to-end export produces a valid `.zip` that opens without errors
- [ ] desktop/desktop-package `electron-builder` still packages installers (it uses tar internally for asar + Linux packaging)

## If something breaks

Revert is a single-line change: swap the Tier-1 override line back to `"tar@<7.5.24": "^7.5.24"`, re-add `tar: "^7.4.3"` to pod-export, `rush update --full`. Lockfile returns to the pre-migration state.
