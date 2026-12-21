# pdfjs-dist 2 → 4 migration — services/rekoni

Applied 2026-12-21 as phase **C-pdfjs** of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).
Closed GHSA-wgrm-67xf-hhpq (high severity, arbitrary JS execution via
malicious PDF; vulnerable `<=4.1.392`, patched `4.2.67`). This was the
only pre-existing deferred Tier-2 bump.

## Why it was deferred and what unblocked it

The earlier analysis was correct in substance:
- pdfjs-dist 4 is ESM-only — `legacy/build/` contains only `.mjs`
  files (verified against 4.10.38).
- rekoni's toolchain emits CJS (platform-rig default tsconfig,
  `module: "commonjs"`).
- A naive `require('pdfjs-dist')` from CJS code would throw
  `ERR_REQUIRE_ESM` on older Node.

What unblocked it: **Node 22.12+ supports `require(esm)` by default**
(and this project's [base.Dockerfile](../../dev/base-image/base.Dockerfile) builds from `node:22-bookworm`,
which pulls the latest 22.x LTS patch — currently well past 22.12). The
same Node feature that let us bump faker to its ESM-only v10 in phase
C-trio also lets rekoni's CJS bundle `require` pdfjs-dist 4's ESM
legacy build at runtime.

## What actually changed

### 1. Package pin

[services/rekoni/package.json:82](../../services/rekoni/package.json): `"pdfjs-dist": "2.12.313"` →
`"pdfjs-dist": "^4.10.38"` (latest 4.x line; patches GHSA at 4.2.67+).

Plus a defensive global override `"pdfjs-dist": "^4.10.38"` in
[common/config/rush/pnpm-config.json](../../common/config/rush/pnpm-config.json), matching the pattern used for
tar/nodemailer/faker/uuid/svelte.

### 2. Base-image cache primer

[dev/base-image/rekoni.Dockerfile](../../dev/base-image/rekoni.Dockerfile): the pre-install hint for
rekoni-base bumped `pdfjs-dist@v2.12.313` → `pdfjs-dist@v4.10.38`, so
the base-image layer still matches what rekoni's `rush install` will
resolve. Comments updated.

### 3. Source — the import path

[services/rekoni/src/extractpdf.ts:16](../../services/rekoni/src/extractpdf.ts): added the `.mjs` extension so
Node resolves to the ESM file.
```ts
// Before (v2)
import { getDocument, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf'

// After (v4)
import { getDocument, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
```
TypeScript resolves this against the colocated `pdf.d.mts` type file;
`esModuleInterop` wraps the require call so the named imports keep
working. At runtime the CJS bundle calls `require("…/pdf.mjs")`, which
Node 22.12+ transparently routes through `require(esm)`. Verified: the
pdf.mjs file has no top-level `await` and no CJS-incompatible patterns
that `require(esm)` would refuse.

[services/rekoni/src/extractpdf.ts:17](../../services/rekoni/src/extractpdf.ts) and [services/rekoni/src/process.ts:16](../../services/rekoni/src/process.ts) continue to
import `TextItem` + `TypedArray` from `pdfjs-dist/types/src/display/api`
— that type-only subpath still exists in v4 and the type signatures
are compatible.

### 4. Source — `getTextContent` option removal

pdfjs-dist 4's `getTextContent()` dropped two options from v2:
- `normalizeWhitespace` — gone (behavior is now always-on, matching
  what rekoni was already requesting)
- `disableCombineTextItems` — gone (baked into the text-layer pipeline)

TypeScript would flag these as unknown properties under v4, so
[services/rekoni/src/extractpdf.ts:72](../../services/rekoni/src/extractpdf.ts) was trimmed to the one option
that still exists:
```ts
// Before (v2)
const textContent = await page.getTextContent({
  normalizeWhitespace: true,
  disableCombineTextItems: false,
  includeMarkedContent: false
})

// After (v4)
const textContent = await page.getTextContent({
  includeMarkedContent: false
})
```

Net runtime behavior is essentially identical — v4 always normalizes
whitespace (what `normalizeWhitespace: true` requested), and the item
combination behavior is now the default.

### 5. Nothing else

- API call sites unchanged: `getDocument({data, cMapUrl, cMapPacked, standardFontDataUrl}).promise`,
  `doc.numPages`, `doc.getPage(n)`, `page.getAnnotations({intent: 'any'})`,
  `page.getOperatorList()`, `page.commonObjs.get(…)`, `page.objs.get(…)`
  — all identical between v2 and v4.
- `OPS.paint*XObject*` numeric enum values are stable across v2→v4.
- `@napi-rs/canvas` was mentioned in the earlier migration doc as
  possibly required for server-side rendering. rekoni's extract path
  never calls `page.render()`; it reads text + raw image byte arrays
  via `getOperatorList()` + `commonObjs`/`objs`. No canvas backend
  change is needed.

## Why the global override is still useful

rekoni is the only project in the monorepo that depends on pdfjs-dist
directly. But if another plugin ever adds the dep transitively through
a PDF-handling library, the override forces 4.10.38+ instead of
letting an old 2.x/3.x sneak back into the lockfile.

## Verification

Measured on 2026-12-21:

```powershell
rush update --full
# → + pdfjs-dist 4.10.38  (in @hcengineering/rekoni-service)

cd common/config/rush
npx pnpm@12.30.1 audit --audit-level=low --json | jq '.metadata.vulnerabilities'
# → { critical: 0, high: 4, moderate: 1, low: 0 }  (5 total; pdfjs-dist gone)
```

The 1 advisory closed is **GHSA-wgrm-67xf-hhpq** (high — arbitrary JS
execution upon opening a malicious PDF). None of the remaining 5
touch pdfjs-dist.

## Smoke-test checklist (manual)

The project's AGENTS.md defers builds to the human.

1. **Build rekoni** — `rush build --to @hcengineering/rekoni-service`.
   Expect the esbuild bundle to succeed; expect no new TypeScript
   errors around `getTextContent` or the pdf.mjs import.
2. **Container smoke test** — rebuild and run the rekoni container
   from [services/rekoni/Dockerfile](../../services/rekoni/Dockerfile). Hit `GET /` or whichever health
   endpoint rekoni exposes to confirm the service boots (if the ESM
   require fails at module load, the service won't start at all).
3. **PDF extraction** — POST one standard PDF to `/recognize` (or the
   current rekoni endpoint; see
   [services/rekoni/src/server.ts](../../services/rekoni/src/server.ts) if unsure). Confirm
   `getTextContent()` returns tokens; compare to the v2 baseline for
   text layout drift.
4. **Resume parsing paths** — headhunter / podborio / linkedin
   detection in [services/rekoni/src/process.ts](../../services/rekoni/src/process.ts) still identifies format;
   `parseHeadHunter` / `parsePodborIO` / `parseLinkedin` still populate
   names and skills.
5. **Image extraction** — any PDF with embedded avatars should yield
   `text.images[]` entries of the right dimensions. The image-mask
   OPS enum values are stable.
6. **Password-protected PDF** — should still throw a
   password-required error at `getDocument(...).promise`.
7. **Large PDF (>50 pages)** — confirm no memory regression vs v2
   baseline. v4 changed internal caching; worth a check.

### Node version gating

The runtime fix depends on Node 22.12+ for `require(esm)`. If an older
Node slips in somewhere:
- the service will fail to start with `ERR_REQUIRE_ESM`
- the fix is either to pin the base image to `node:22-bookworm@sha256:…`
  or to a specific minor (`node:22.12-bookworm`)

Confirm the base image's installed Node with:
```bash
docker run --rm hardcoreeng/rekoni-base:v20261219 node --version
# expect v22.12.0 or newer
```

## Rollback

```powershell
git revert <this commit>
rush update --full
```
All five edits revert cleanly. The rekoni-base image doesn't need
rebuilding for rollback (the base-primer is a hint, not a hard
version); the `pdfjs-dist@2.12.313` pin restores the vulnerable but
functional v2 runtime.

## Sources (as of 2026-12-21)

- [pdfjs-dist CHANGELOG — v4.0 ESM-only announcement](https://github.com/mozilla/pdf.js/blob/master/CHANGELOG.md)
- [GHSA-wgrm-67xf-hhpq](https://github.com/advisories/GHSA-wgrm-67xf-hhpq)
- Node 22 release notes on `require(esm)` — enabled by default from 22.12
- Verified against `pdfjs-dist@4.10.38` package tarball (no top-level
  await; CJS-safe webpack bundle output)
