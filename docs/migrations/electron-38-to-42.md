# Electron 38 → 42 migration — 2026-12-20

Closes **32 CVE advisories** (9 high / 16 moderate / 7 low) across electron and its transitives. Part of Phase C of [SECURITY_AUDIT_2026-12-19.md](../SECURITY_AUDIT_2026-12-19.md).

## What landed

| Package | Was | Now | Where |
|---|---|---|---|
| electron | `^38.8.6` | `^42.11.18` | [desktop/](../../desktop/package.json), [desktop-package/](../../desktop-package/package.json), [qms-desktop-package/](../../qms-desktop-package/package.json) |
| electron-builder | `^25.1.8` | `^26.18.0` | desktop-package, qms-desktop-package |
| electron-updater | `^6.3.4` | `^6.8.11` | desktop |
| @electron/notarize | `^2.3.2` | `^3.1.2` | desktop-package, qms-desktop-package |
| pnpm override | commented | `electron@<42.11.18 → ^42.11.18` | [pnpm-config.json](../../common/config/rush/pnpm-config.json) |

Lockfile regenerated 2026-12-20; `pnpm audit` 87 → 55 (32 electron advisories gone).

## Code impact — none required

Scanned all three app source trees for the breaking-change patterns across 38→42:

| Breaking change | Introduced | Hits in repo | Status |
|---|---|---:|---|
| Renderer `clipboard` deprecated (must move to preload) | 40 | 0 | safe — no renderer clipboard imports |
| `Session.clearStorageData({quotas})` removed | 42 | 0 | safe |
| `nativeImage.createFromNamedImage` hslShift deprecated | 42 | 0 | safe |
| `desktopCapturer` audio needs `NSAudioCaptureUsageDescription` | 39 | 0 | n/a — we only capture video (`types: ['window','screen']`) |
| `window.open` popups always resizable | 39 | 0 | already using `setWindowOpenHandler` ([start.ts:127](../../desktop/src/main/start.ts#L127)) |
| `--host-rules` switch removed | 39 | 0 | safe |
| `enableRemoteModule` | gone since 14 | 0 | safe |
| `BrowserView` deprecation | 30 | 4 | **deprecated, still works in 42 — migrate to WebContentsView when convenient** ([findInPage.ts](../../desktop/src/main/findInPage.ts), [findInPageOverlayHost.ts](../../desktop/src/main/findInPageOverlayHost.ts)) |

**No code changes required** for the bump itself. The only outstanding tech debt is BrowserView → WebContentsView, which can land separately — API is a mechanical rename (`win.addBrowserView(view)` → `win.contentView.addChildView(view)`).

## Runtime verification checklist

Must smoke-test on real builds before merging — static scans can't catch these:

### All three apps
- [ ] `rush build` completes for desktop, desktop-package, qms-desktop-package
- [ ] `webpack` bundles without errors (webpack 5 config vs electron 42 preload)
- [ ] App launches locally (`cross-env` + webpack-dev-server flow)
- [ ] Preload exposes the same API to renderer (one IPC round-trip; [preload.ts:232](../../desktop/src/ui/preload.ts#L232) `contextBridge.exposeInMainWorld('electron', expose)`)
- [ ] Main window renders UI from workspace
- [ ] Tray icon loads + tray menu opens ([tray.ts](../../desktop/src/main/tray.ts))
- [ ] File dialogs (open + save)
- [ ] External link opens in system browser ([start.ts:139](../../desktop/src/main/start.ts#L139) `shell.openExternal`)
- [ ] Global shortcut `CloseTabHotKey` registers + fires ([start.ts:320](../../desktop/src/main/start.ts#L320))
- [ ] Clean quit from tray / menu / window close button
- [ ] `findInPage` overlay still shows on Ctrl+F (BrowserView path)

### macOS-specific — Electron 42 gotcha
- [ ] **Signed + notarized** build shows system notifications. Electron 42 switched macOS notifications to `UNNotification`; **unsigned builds silently fail and fire `failed` event.** Unsigned local dev will not show notifications — this is expected.
- [ ] `systemPreferences.getMediaAccessStatus('screen')` reports correct value ([permissions.ts:29](../../desktop/src/main/permissions.ts#L29))
- [ ] `desktopCapturer.getSources` returns windows + screens ([start.ts:528](../../desktop/src/main/start.ts#L528))
- [ ] Notarize script runs ([desktop-package/scripts/notarize.js](../../desktop-package/scripts/notarize.js)) — `@electron/notarize` 3.x API unchanged from 2.x for `notarize()` call
- [ ] DMG mounts, app launches from Applications folder

### Windows-specific
- [ ] NSIS installer builds via `electron-builder`
- [ ] Squirrel startup handler fires ([electron-squirrel-startup](../../desktop-package/package.json))
- [ ] `windowsSpecificSetup.ts` still runs ([start.ts imports](../../desktop/src/main/windowsSpecificSetup.ts))

### Linux-specific
- [ ] AppImage / deb package builds
- [ ] `showHiddenFiles` dialog property — deprecated in 41 on Linux. Grep showed no uses, but confirm during file-open test.

### Auto-updater
- [ ] `autoUpdater.setFeedURL` accepts current feed URL ([start.ts:456](../../desktop/src/main/start.ts#L456))
- [ ] `autoUpdater.checkForUpdatesAndNotify` runs without error
- [ ] Publish a point-release to staging and verify `update-downloaded` fires + `quitAndInstall` works

## CI concern — `ELECTRON_SKIP_BINARY_DOWNLOAD`

Electron 42 removed support for `ELECTRON_SKIP_BINARY_DOWNLOAD=1`. Grep showed no usages in this repo. If your CI caches use it, remove.

## If something breaks

Revert is clean — bump the four package.json entries back and re-comment the override line. Lockfile will regenerate on the next `rush update --full`.

## Follow-up tickets (not blocking this migration)

1. **BrowserView → WebContentsView** in findInPage.ts + findInPageOverlayHost.ts. Deprecation warnings will appear in main-process console starting with Electron 42. Removal is scheduled but no firm major yet.
2. **Consider Electron 43** — released 2026-12-18, adds no CVE closures beyond what 42.11.18 covers, but keeps you on the supported window longer. Renovate will PR this on its next run.
