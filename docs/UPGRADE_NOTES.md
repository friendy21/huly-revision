# Phase 3 — Toolchain Upgrade Notes (2026-12-19)

Three drop-in upgrades to the build toolchain, applied as configuration changes only. No projects were rebuilt here (per `AGENTS.md`). This note is the verification runbook.

## Summary of what changed on disk

| File | Change |
|---|---|
| [rush.json](../rush.json) | `rushVersion`: `5.158.1` → `5.183.0` |
| [rush.json](../rush.json) | `pnpmVersion`: `10.15.1` → `12.30.1` |
| [common/config/rush/build-cache.json](../common/config/rush/build-cache.json) | Added header note; `cacheProvider` still `local-only` (flip to `amazon-s3`/`azure-blob-storage`/`http` for CI) |
| [foundations/utils/packages/platform-rig/package.json](../foundations/utils/packages/platform-rig/package.json) | Added `@typescript/native-preview: ^7.0.2` dependency |
| [foundations/utils/packages/platform-rig/bin/compile.js](../foundations/utils/packages/platform-rig/bin/compile.js) | Opt-in `USE_TSGO=1` env flag routes `validate` to the native (Go-rewrite) compiler |

Default behavior is unchanged. tsgo is opt-in per shell session.

## Rationale

Sourced from the research pass that preceded this change.

- **Rush 5.183.0** (2026-12-18, [CHANGELOG](https://github.com/microsoft/rushstack/blob/main/apps/rush/CHANGELOG.md)) — monthly releases through Q4 2026, daemon mode, outputless-op caching, PNPM 12 support. **Skipped 5.180** (known Windows `rush.lock` bug, [#6114](https://github.com/microsoft/rushstack/issues/6114)).
- **pnpm 12.30.1** — Rust engine (Sep 2026, [pnpm blog](https://pnpm.io/blog/whats-different-in-pnpm-12)). Vercel measured 64–90 % install-time drop vs pnpm 10 on a 1,670-pkg workspace.
- **TypeScript 7 / tsgo** — Go rewrite, stable 2026-07-08. Measured 7–10× type-check speedup (VS Code 78s → 7.5s). We wire it opt-in because `validateTSC` uses the TS programmatic API, which tsgo does not yet mirror — swapping it in blind would be reckless. CLI `--build --emitDeclarationOnly` is marked Done on the compat matrix.

## Verification runbook (run in this order)

### Step 1 — Rush + pnpm bump (highest leverage, lowest risk)

```bash
# 1a. Clean out the old pnpm 10 install and let Rush fetch the new bits.
rush purge

# 1b. Let Rush regenerate the lockfile against pnpm 12.
rush update --full

# Expected: new pnpm-lock.yaml at common/config/rush/pnpm-lock.yaml.
# Review the lockfile diff — it WILL be noisy (pnpm 12 lockfile format
# normalises a few fields vs pnpm 10). Scan for any unintended
# version jumps on load-bearing deps (typescript, svelte, esbuild).

# 1c. Full build to confirm nothing broke.
rush rebuild

# 1d. Measure cold install vs the old pnpm 10 baseline if you have one.
```

Rollback if anything misbehaves: revert both `rushVersion` and `pnpmVersion` lines in `rush.json`, re-run `rush update --full`.

### Step 2 — Build cache for CI

`build-cache.json` currently uses `local-only`. That already caches on each dev machine. To share cache across CI runners:

1. Pick a backend:
   - **S3 / S3-compatible** (Cloudflare R2, MinIO) — cheapest for self-hosted.
   - **Azure Blob Storage** — if you're already on Azure.
   - **HTTP** — thin Nginx proxy if you want zero third-party dependency.
2. In `common/config/rush/build-cache.json`, set `cacheProvider` and fill in the matching config block (templates are present in the file, commented out).
3. On CI only, set `RUSH_BUILD_CACHE_CREDENTIAL` (the backend's auth token / SAS URL) **and** `isCacheWriteAllowed: true` in the config.
4. Dev machines get READ-only hits automatically — no secrets on laptops.

Validate with:
```bash
rush build --verbose 2>&1 | grep -E "(cache hit|cache miss)"
```

Reference: <https://rushjs.io/pages/maintainer/build_cache/>

### Step 3 — tsgo type-check (opt-in benchmark)

After Step 1 is green:

```bash
# tsgo is installed as a dep of platform-rig; it lands in node_modules/.bin.
# Benchmark one package first (login-resources is a reasonable mid-sized candidate).
cd plugins/login-resources
time rushx _phase:validate                   # baseline, tsc via the TS API
time USE_TSGO=1 rushx _phase:validate        # tsgo CLI path

# Try the full repo once the single-project run looks right.
rush rebuild --only validate                 # baseline
USE_TSGO=1 rush rebuild --only validate      # tsgo
```

Expected: 7–10× speedup, same diagnostics. If diagnostics diverge, that's a tsgo compat gap — report upstream and leave `USE_TSGO` unset. The tsc path stays wired and remains the default.

Promote tsgo to the default only after:
- Full `rush rebuild` is green with `USE_TSGO=1` on main.
- CI job runs with `USE_TSGO=1` for one week without diagnostic regressions.
- No `.d.ts` output drift (diff `.validate/` outputs between the two runs).

To promote: change line 127 of `compile.js` from `if (process.env.USE_TSGO === '1')` to `if (process.env.USE_TSGO !== '0')`, then delete the `USE_TSGO` opt-out once confident.

## Known gotchas

- **pnpm 12 strict peer deps.** `common/config/rush/pnpm-config.json` has `strictPeerDependencies: false`. Keep it off during the migration. Flip to `true` only after you've landed and have one clean build week.
- **PNPM lockfile format change.** The `rush update --full` run will produce a large `pnpm-lock.yaml` diff. Do NOT split the lockfile change across PRs — it must land atomically with the `pnpmVersion` bump.
- **tsgo + Svelte.** `@typescript/native-preview` does not type-check `.svelte` files directly; the existing `generateSvelteTypes()` step (which calls `svelte2tsx`) still runs upstream of validation, so tsgo sees the generated `.d.ts`. No change needed there.
- **Rush daemon** (5.181+) is off by default. To try it, add `"daemon.enabled": true` to `common/config/rush/experiments.json`.

## Rollback

All three changes are independently reversible:
- Rush/pnpm: edit the two version lines in `rush.json`, `rush purge && rush update --full`.
- Build cache: set `cacheProvider` back to `local-only`.
- tsgo: leave `USE_TSGO` unset. The default `validateTSC` path is untouched.

## Next

Phase 4 (migrate to Turborepo/Nx) remains an option — but only if, after this phase lands and CI has been measured for a week, install/build time is still the bottleneck. The research indicated most teams never need it once Rush 5.183 + pnpm 12 + tsgo land.
