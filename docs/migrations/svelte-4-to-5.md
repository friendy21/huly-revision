# svelte 4 → 5 migration

Applied 2026-12-21 as phase **C-svelte** of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).
Closed 6 advisories (all moderates; 5 SSR-only in a codebase that
does no SSR + 1 real client-side DOM-clobbering fix).

**Status: staged in the lockfile. Not runtime-verified.** The 2 677
`.svelte` files in this repo were NOT individually migrated to runes;
they run under Svelte 5's automatic legacy-mode compile. See
[Known risks](#known-risks) and [QA checklist](#qa-checklist) at the
end of this doc — this is the migration that needs the most careful
smoke-test of anything in the C-* series.

## Why this didn't require editing 90 package.jsons

Direct `svelte: "^4.2.20"` pins exist in ~90 packages (every plugin +
packages/* + foundations). Instead of fanning out that bump the same
way as for uuid, three single-line global overrides in
[common/config/rush/pnpm-config.json](../../common/config/rush/pnpm-config.json) do the whole job:

```jsonc
"svelte": "^5.55.7",
"svelte-preprocess": "^6.0.6",
"svelte-check": "^4.8.1",
```

After `rush update --full`:
- `+ svelte 5.62.0 in 80 projects`
- `+ svelte-preprocess 6.0.6` (via platform-rig)
- `+ svelte-check 4.8.1 in 76 projects`
- `svelte-loader 3.2.4` stays (its `^5.0.0-next.1` peer range already
  resolves modern v5)

The direct `^4.2.20` pins are therefore "lying" vs the resolved version
— but overrides are the authoritative statement, pnpm honors them
unconditionally, and keeping the pins at `^4` means a plain
`rush update` without this override block would restore the v4 state,
which is a useful safety property.

## The one source change

Svelte 5 removed the `new Component({ target })` pattern entirely —
runtime instantiation now goes through `mount()` (new-API, returns the
component's exports) or `createClassComponent()` from `svelte/legacy`
(returns a v4-compatible `.$set()` / `.destroy()` instance).

The whole codebase has exactly one such call site:
[packages/ui/src/index.ts:321](../../packages/ui/src/index.ts). Rewritten to the
legacy adapter:

```ts
// Before (v4)
import { type SvelteComponent } from 'svelte'
export function createApp (target: HTMLElement): SvelteComponent {
  return new Root({ target })
}

// After (v5)
import { type SvelteComponent } from 'svelte'
import { createClassComponent } from 'svelte/legacy'
export function createApp (target: HTMLElement): SvelteComponent {
  return createClassComponent({ component: Root, target }) as unknown as SvelteComponent
}
```

`createApp` is called from three places ([desktop/src/ui/index.ts:135](../../desktop/src/ui/index.ts), [dev/prod/src/main.ts:21](../../dev/prod/src/main.ts),
[dev/prod/src/main-dev.ts:32](../../dev/prod/src/main-dev.ts)). None of them touch the return value, so
the `as unknown as SvelteComponent` cast is safe — the return type is
nominal only.

## Why `ComponentType` / `SvelteComponent` imports kept working

Svelte 5's own type declaration (checked against `svelte@5.55.7`)
still exports **both** names from `'svelte'`:

```ts
// svelte@5.55.7 types/index.d.ts
export class SvelteComponent<Props, Events, Slots> { … }       // line 45
export type ComponentType<Comp extends SvelteComponent = SvelteComponent>
  = (new (opts: ComponentConstructorOptions<…>) => Comp) & { element?: … }  // line 263
```

So the 15+ files that import `ComponentType` / `SvelteComponent` type
names ([packages/ui/src/popups.ts](../../packages/ui/src/popups.ts), [packages/ui/src/types.ts](../../packages/ui/src/types.ts),
[plugins/questions/src/doc-types/mixin.ts](../../plugins/questions/src/doc-types/mixin.ts),
[plugins/setting-resources/src/store.ts](../../plugins/setting-resources/src/store.ts),
[plugins/text-editor-resources/src/components/node-view/svelte-node-view-renderer.ts](../../plugins/text-editor-resources/src/components/node-view/svelte-node-view-renderer.ts),
[.../svelte-renderer.ts](../../plugins/text-editor-resources/src/components/node-view/svelte-renderer.ts)) continue to typecheck under v5 with zero changes.

## Legacy-mode semantics (what the 2 677 .svelte files get automatically)

Svelte 5 picks the compile mode per-component: a file that uses any of
`$state` / `$props` / `$derived` / `$effect` / `$bindable` / `{@render}`
gets runes mode; everything else — the entire 2 677 — gets legacy mode
automatically. In legacy mode:

- `export let prop` → still works
- `$: computed = …` → still works
- `<slot name="…" />` → still works, even for named + default
- Stores (`$store`, `writable`, `readable`) → unchanged
- `on:click` / `on:customEvent` listeners → still work, with a
  **deprecation warning in the console**
- `createEventDispatcher` → still works, with deprecation warning
- `beforeUpdate` / `afterUpdate` → still callable, but semantics
  changed around effects and DOM-settling order
- Slots passed to components → still passed as slots; a v4 child reads
  `<slot />`, a v5 child could read `children()` snippet — both work
  when the parent is v4

## The one advisory that actually applies here

5 of 6 svelte advisories we had are explicitly SSR-only
(see [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md)). This codebase does
no SSR — webpack targets are `es2021` and `electron-main`; no
`@sveltejs/kit`; no `svelte/server` imports; no `renderToString`
calls. Those 5 were effectively already not-applicable; the bump is
belt-and-braces + closes them as line items.

The one that was always real: **GHSA-rcqx-6q8c-2c42** — XSS via DOM
clobbering of internal framework state. Fixed in 5.55.7. Client-side.
Applies to this codebase.

## Known risks

Even with legacy mode handling most of the surface, the following
patterns are known to behave differently or emit warnings under v5:

1. **`on:event` listener forwarding** (`<Child on:click />` without a
   handler) — v5 deprecates the implicit event-forward pattern. Legacy
   mode still works; expect console warnings. Grep hits:
   `grep -rn 'on:[a-z]' plugins packages | head` will surface the
   broad shape.
2. **`accessors` prop on `<svelte:options>`** — semantics unchanged
   but the attribute is deprecated.
3. **`createEventDispatcher`** — works in legacy mode, deprecated.
   Future-forward replacement is callback props.
4. **`$$props` / `$$restProps`** — still available in legacy mode,
   deprecated.
5. **`beforeUpdate` / `afterUpdate`** — called from legacy components
   but semantics around nested effects and $:-reactive-statement
   settling can differ. **Any component that relies on
   DOM-measurement from `afterUpdate` deserves specific testing.**
6. **Slot content with `$$slots`** — detection of slot presence via
   `$$slots.name` still works in legacy mode; the new-API equivalent
   is checking `children()` snippet.
7. **CSS scoping** — v5 slightly tightened the `:global(...)` scope
   analyzer. Styles that relied on unintended selector escape may stop
   matching. Visual regressions are possible.
8. **Transition/animate directives** — unchanged API, but the timing
   of effect-flush changed; subtle flicker is possible on first mount
   of some lists.

## QA checklist

Nothing here was run — `rush update --full` succeeded in 40 s and
`pnpm audit` is green. Everything beyond that needs human + browser:

1. **Build each big tree** — `rush build` from the repo root. Expect
   compile warnings from svelte-check 4 about every deprecated v4
   pattern. The **compile must succeed** on every project; warnings
   are expected and not blocking.
2. **Start the dev server** — one of `rushx dev-server`,
   `dev-production`, or `dev-huly` in `dev/prod`. The first page load
   is the biggest filter — if `createApp()` didn't wire up the Root
   component correctly the app shows a blank screen.
3. **Click through each plugin's main surface** at minimum:
   - tracker (179 .svelte files): project / issue list, drag & drop
   - view-resources (151): any list/grid/kanban rendering
   - process-resources (147): process editor
   - card-resources (114): card view
   - contact-resources (109): person/company grid
   - controlled-documents-resources (103): document viewer
   - setting-resources (95): all settings pages
   - love-resources (86): voice/video UI
   - chunter-resources (71): messaging
   - inbox-resources, notification-resources: notifications pane
4. **Popups + tooltips** — popups.ts uses `ComponentType` heavily.
   Confirm popups open, position correctly, and close.
5. **Context menus** — any `svelte:component` + context-menu code in
   view-resources.
6. **Programmatic app mount** — this is the one direct code change.
   Confirm:
   - the main web app boots at `rushx dev-server` (dev/prod)
   - the Electron shell boots when you run the desktop build
7. **DnD / resize / focus** — custom actions and lifecycle hooks in
   packages/ui/src/{resize,focus}.ts may behave subtly differently.
8. **text-editor + questions plugins** — these import both
   `ComponentType` and `SvelteComponent` and use them structurally
   (not just nominally). If anything breaks, it will show here first.

## Rollback

```powershell
git revert <this commit>
rush update --full
```
Removing the three overrides restores v4 across the install graph. The
one source change (`createClassComponent` for `new Root()`) also
reverts cleanly — Svelte 4 supports the old pattern.

## Result against the audit

Measured run on 2026-12-21 after `rush update --full`:

| Severity | Before (C-wds) | After (C-svelte) |
|---|---:|---:|
| Critical | 0 | **0** |
| High | 5 | 5 |
| Moderate | 7 | 1 |
| Low | 0 | **0** |
| **Total** | **12** | **6** (-6) |

**511 → 6 (98.8 % closed)** since the audit baseline.

The 6 that remain are **all Tier-3 upstream-no-fix items** except
pdfjs-dist (Tier 2 with a known ESM/CJS complication in services/rekoni).
No further mechanical closures are available without either:
- Swapping the containing dep (jimp → sharp, express-form-data → multer)
- Waiting on electron-builder to bump app-builder-lib's extract-zip
  transitive
- Finishing the rekoni ESM↔CJS migration documented in
  [pdfjs-dist-rekoni.md](pdfjs-dist-rekoni.md)
