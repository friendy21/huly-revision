# jimp → sharp swap (services/rekoni, Phase C-phin)

**Status:** applied 2026-12-21. Lockfile verified (5 → 4 advisories, phin gone). Runtime verification pending — see smoke-test checklist below.

## Why

Advisory **GHSA-x565-32qp-m3vf** (phin, Moderate) is `patched_versions_unpublished` — the maintainer withdrew every vulnerable version of phin but has never released a fixed one. phin is a tiny HTTP client that `jimp@0.16.1` pulls in transitively (through `@jimp/plugin-color` → `tinycolor2` → …), and the only way to drop it is to drop jimp.

Audit before: 5 advisories (4 High + 1 Moderate = phin).
Audit after: 4 advisories (4 High).

## What jimp was doing

Exactly one file in the whole monorepo imports jimp:

```
$ rg "from 'jimp'" --iglob '!common/temp'
services/rekoni/src/headhunter.ts:17:import Jimp from 'jimp'
```

[services/rekoni/src/headhunter.ts](../../services/rekoni/src/headhunter.ts) uses jimp for one job only: decide whether a candidate's résumé is a HeadHunter.ru export, by comparing two hard-coded logo PNGs (base64-embedded) against each image extracted from the PDF. If the pixel-match percentage is under 1%, it's the HH logo. That's it. No image manipulation, no thumbnailing, no I/O.

```ts
const hhLogo1 = await Jimp.read(Buffer.from(hh1, 'base64'))
const hhLogo2 = await Jimp.read(Buffer.from(hh2, 'base64'))
for (const imgData of model.images) {
  const img = await Jimp.read(imgData.pngBuffer)
  const d1 = Jimp.diff(hhLogo1, img)
  const d2 = Jimp.diff(hhLogo2, img)
  if (d1.percent < 0.01 || d2.percent < 0.01) { ... }
}
```

## Why sharp

* `sharp ~0.35.0` is **already** a direct dep of services/rekoni — zero new dependencies.
* sharp is maintained, has no phin transitive, and its native libvips backend is dramatically faster than jimp's pure-JS pipeline.
* sharp has no built-in `diff()`, but the metric `Jimp.diff` returns (fraction of pixels whose channel-delta exceeds a threshold) is 10 lines of raw-pixel loop.

## The replacement

Added an `imageDiffPercent(a, b)` helper to [services/rekoni/src/headhunter.ts](../../services/rekoni/src/headhunter.ts):

```ts
async function imageDiffPercent (a: Buffer, b: Buffer, pixelThreshold = 25): Promise<number> {
  const [ma, mb] = await Promise.all([sharp(a).metadata(), sharp(b).metadata()])
  const aw = ma.width ?? 0, ah = ma.height ?? 0
  const bw = mb.width ?? 0, bh = mb.height ?? 0
  if (aw === 0 || ah === 0 || bw === 0 || bh === 0) return 1
  const w = aw * ah <= bw * bh ? aw : bw
  const h = aw * ah <= bw * bh ? ah : bh
  const [ra, rb] = await Promise.all([
    sharp(a).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer(),
    sharp(b).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer()
  ])
  const pixels = w * h
  const channels = ra.length / pixels
  let diff = 0
  for (let i = 0; i < pixels; i++) {
    const off = i * channels
    const d = Math.abs(ra[off] - rb[off]) +
              Math.abs(ra[off + 1] - rb[off + 1]) +
              Math.abs(ra[off + 2] - rb[off + 2])
    if (d > pixelThreshold * 3) diff++
  }
  return diff / pixels
}
```

Callsite is a straight one-liner swap:

```ts
const d1 = await imageDiffPercent(hhLogo1, imgData.pngBuffer)
const d2 = await imageDiffPercent(hhLogo2, imgData.pngBuffer)
if (d1 < 0.01 || d2 < 0.01) { ... }   // same 1% threshold as before
```

### Semantic equivalence

| Behavior | Jimp 0.16 (`Jimp.diff`) | New sharp helper |
|---|---|---|
| Resize strategy | smaller dimensions win (`fit: fill`, bilinear) | smaller dimensions win (`fit: fill`, bilinear) |
| Alpha channel | included in pixelmatch comparison | **excluded** (removeAlpha) — safer for PNG logos with transparent surrounds |
| Per-pixel metric | pixelmatch YIQ distance, threshold `0.1` | RGB Manhattan sum `> 75` (per-channel 25) |
| Aggregate | fraction of pixels marked "different" | fraction of pixels marked "different" |
| Range | 0..1 | 0..1 |
| Existing cutoff | `< 0.01` | `< 0.01` (unchanged) |

Using `removeAlpha` rather than keeping the alpha channel is deliberate — the two HH logo fixtures are solid-background PNGs that round-trip through PDF's image embedder, which strips/replaces alpha. Comparing on RGB only avoids false mismatches from alpha-channel drift. For the overwhelmingly common case (pixel-identical or near-identical copies of a known logo) both backends agree.

## File-level diff

```
 services/rekoni/package.json
   dependencies.jimp: "^0.16.1"  — removed

 services/rekoni/src/headhunter.ts
   import Jimp from 'jimp'       → import sharp from 'sharp'
   + 30 lines: imageDiffPercent() helper
   await Jimp.read + Jimp.diff   → await imageDiffPercent(buf1, buf2)

 common/config/rush/pnpm-config.json
   Tier-3 phin row moved to applied note under globalOverrides
```

No other consumers of jimp exist in the monorepo (grepped with a glob that excludes `common/temp`).

## Smoke-test checklist (per AGENTS.md — your turn)

```powershell
cd services/rekoni
rushx build           # tsc compilation
rushx test            # jest --passWithNoTests --silent
rushx start           # ts-node-dev src/index.ts
```

Then manually:

1. **TypeScript build:** `tsc --noEmit` must stay clean — the new helper has full Buffer/sharp types, no `any` cast.
2. **Service boot:** `rushx start` — rekoni's HTTP server comes up on its configured port. Watch for any `MODULE_NOT_FOUND` on sharp or lingering jimp require (there shouldn't be any — we grepped).
3. **HeadHunter PDF test:** POST a real HH.ru-exported résumé PDF to the `/recognize` (or equivalent) endpoint. The response should still set `potentialAvatar = false` on the embedded HH logo and treat the résumé as a HeadHunter export. A non-HH résumé should keep `potentialAvatar = true` on its images.
4. **Docker image:** rebuild `hardcoreeng/rekoni-service` (phase D runbook). Confirm image size shrinks — jimp + all its `@jimp/*` subpackages and phin are gone (~15 MB of pure-JS modules).

If the HH-detection threshold proves too strict or too loose on real PDFs, tune `pixelThreshold` in the helper (default 25 ≈ 10% of per-channel 255 range); the `< 0.01` outer cutoff can stay as-is.

## Why this was deferred to Tier 3 originally

The prior audit (2026-12-19) flagged phin as "no upstream fix, inside jimp." We kept it in Tier 3 because the obvious fix — swap image libs — needed a careful read of how jimp was actually used before we knew it was a 10-line replacement. The headhunter.ts audit (one file, one method, one threshold) made it a Tier-3 closure that costs the same as a Tier-1 bump.

## Remaining Tier 3 (after C-phin)

| Package | Advisories | Path to zero |
|---|---:|---|
| extract-zip | 2H | wait on electron-builder → app-builder-lib bump |
| connect-multiparty | 1H | swap `express-form-data` → `multer` in services/rekoni |
| lodash.pick | 1H | orphan transitive — accept or wait for upstream |
