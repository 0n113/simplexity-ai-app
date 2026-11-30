# Context: what this app is, what was changed, what is known

Read this before touching code. Everything here was checked on the maintainer's
machine on 2026-11-29 unless it says otherwise.

## The app

SimplexityAI is an unofficial Electron desktop wrapper around perplexity.ai.
This repository (`0n113/simplexity-ai-app`) is a fork of
`inulute/simplexity-ai-app` (remote `upstream`). The fork has its own version
line starting at 5.3.0; the current release is **5.3.3**.

| File | Role |
|---|---|
| `main.js` (~1950 lines) | Main process: windows, tabs, tray, shortcuts, settings, IPC (33 handlers), update check, crash recovery, memory guard, autostart |
| `notification-manager.js` | In-app announcements fetched from `notifications/` in this repo via jsDelivr |
| `search-service.js` | Quick search / prefix search from selected text (xclip on Linux) |
| `src/js/preload/preload_inject.js` | Preload for the Perplexity tabs: hides nag overlays, sidebar shortcuts, reports editor focus |
| `src/js/preload/preload*.js` | Preloads for sidebar, settings, update, notification windows (contextBridge) |
| `src/js/renderer/*.js` | Renderer scripts for the local HTML pages |
| `index.html` | The 60 px sidebar; the Perplexity tabs are `WebContentsView`s beside it |
| `settings.html`, `prefix-search.html`, `update.html`, `notification*.html` | Secondary windows |
| `.github/workflows/build-release.yml` | On a `v*` tag: builds Windows/macOS/Linux and creates a **draft** release |
| `release_notes/vX.Y.Z.md` | Release notes; the workflow uses them as the release body |
| `tools/` | Measurement and debugging scripts (see RUNBOOK.md) |

Layout at runtime: one `BrowserWindow` (sidebar page `index.html`) with up to
two `WebContentsView` tabs (`tab1`, `tab2`) attached to its `contentView`. Only
the active tab is attached; the other stays alive detached (reported as
`document.hidden`, so Chromium throttles it).

There are **no automated tests** and no linter in the repository.

Packaging: `build.files` includes everything (`**/*`) minus a deny list. Until
the agent handoff, releases up to 5.3.3 also shipped upstream's
`.claude/settings.local.json` inside `app.asar`; `.claude`, `tools`, `agents`
and `release-builds` are now excluded. When adding folders, check the package
with `npx @electron/asar list <app.asar>`.

## Changes made in the fork (5.3.0 to 5.3.3)

Read `release_notes/v5.3.0.md` to `v5.3.3.md` for the user-facing version.

- Removed `--max-old-space-size=256` (was the cause of renderer OOM crashes) and a set of contradictory GPU switches.
- Electron 33 to 45; `BrowserView` to `WebContentsView`, sandboxed views.
- Renderer crash recovery with backoff (`attachCrashRecovery`), `child-process-gone` logging, single-instance lock at the top of `main.js`.
- MutationObserver in `preload_inject.js` throttled to one pass per 300 ms.
- Linux tray icon scaled to 64 px (was decoded at 1058 px, ~240 MB).
- Memory guard: hidden tabs above 2 GB are reloaded (`trimIdleTabs`, every 10 min).
- Linux autostart via an XDG `.desktop` file (`configureLinuxAutoStart`); an existing entry not written by the app is left alone.
- Update checks and announcements point at this fork.
- Global shortcuts: only `restoreApp`, `quickSearch`, `customPrefixSearch` are global; window shortcuts (Ctrl+1/2, send to tray) are handled in `before-input-event`.
- Wayland global shortcuts via the xdg-desktop-portal: `desktopName` is `com.inulute.simplexityai.desktop`; the portal requires a desktop file with that name to exist.
- Ctrl+Enter to Send only acts while a textarea/contenteditable has focus.
- Tab home is `https://www.perplexity.ai/` (the bare domain only redirects).

## The maintainer's environment (the reference machine)

- Fedora 45, kernel 7.3.6, **KDE Plasma 6.8.3 on Wayland**, with locally patched KDE modules (kwin, plasma-workspace, xdg-desktop-portal-kde, systemsettings) under `~/.local/p16/`.
- **Hybrid graphics**: Intel Raptor Lake UHD (iGPU) + NVIDIA RTX 2000 Ada Laptop GPU. **Two monitors.**
- Installed copy: extracted AppImage at `~/Apps/simplexity-<version>/squashfs-root/`.
- It is always started through `~/.local/bin/lisa-ai-bridge perplexity` (a separate project). The bridge launches the app with `--remote-debugging-pipe` and reads the Perplexity credit balance through that pipe into `~/.local/state/ai-dev-tray/konto/perplexity.json`. It picks the lexicographically last `~/Apps/simplexity-*/squashfs-root/simplexity-ai-app`. **Anything that breaks `--remote-debugging-pipe`, the binary name, or that folder layout breaks the bridge.**
- The maintainer's ai-dev-tray (`~/Projekte/Side-Projects/ai-dev-tray/lib/trayai.py`) also reads the app's **tray menu over the StatusNotifierItem** and finds items by label: `Show App` (or `Show`/`Open`/`Anzeigen`), `Quick Search`, `Quit` (or `Beenden`), `Settings`. Keep these labels, also when translating the UI (T-36); check `LABELS`, `SHOW_RE`, `QUIT_RE` and the assistant's `quick` pattern there before changing any tray label.
- Login autostart: `~/.config/autostart/simplexity-ai-app.desktop` runs the bridge with `--hidden`. Launcher: `com.github.ryonakano.pinit.30b121b9-cdf8-4fde-9e4b-46ad559cbe81.desktop` (bridge, visible). App-id desktop file: `~/.local/share/applications/com.inulute.simplexityai.desktop` (NoDisplay).
- Verified working: autostart at real login (hidden, balance fetched about 1 min after boot), Wayland global shortcut Alt+Shift+Q after confirming the KDE dialog.

## Measurements (dev instance, not logged in)

Take these as a baseline, not as truth: they vary by a factor of 2 to 3 between runs.

| What | Value |
|---|---|
| Idle, window hidden, logged in (installed copy) | ~0.02 s CPU per 60 s; ~330 MB PSS total after an hour |
| Idle, window visible, logged in | ~14 % of one core, almost all in the Perplexity renderer and the GPU process (page animations) |
| Cold start, process start to main inspector answering | 1.8 to 2.9 s (one outlier of 7.4 s in `measure-startup.mjs cold`) |
| Cold start, tab load finished (public page, network) | ~1 s after the tab is created |
| Show from hidden (second launch, like a launcher click) | window visible ~1.0 s, first non-black tab frame ~1.5 s |
| Memory (dev instance, 5 s after start) | ~490 MB PSS total |

`tools/measure-startup.mjs` and `tools/measure-idle.sh` produce these numbers.

## Open incident: black screen on one monitor and slow first open (2026-11-29 22:03)

Reported by the maintainer: "the first start just caused a short black screen on
one monitor and took really long". What the logs show:

- 21:32:42 the app started at login, hidden, through the bridge (autostart).
- 22:03:28 the maintainer clicked the launcher; the running instance logged `Second instance detected` (the second process hands over and exits).
- **22:03:29, one second later, `plasma-plasmashell.service` was stopped and started again by systemd**, and at 22:03:33 `org.kde.KSplash` was started. A full-screen splash and a restarting shell would explain a black monitor. What requested the restart is not in the journal; it was an orderly stop, not a crash (no plasmashell core dump).
- 22:03:46 a second launcher click (the first one apparently did not show the window in time).
- 22:03:05 kwin logged `Invalid framebuffer status: GL_FRAMEBUFFER_INCOMPLETE_ATTACHMENT` / `Failed to create an offscreen framebuffer`.
- 22:09:18 `ksmserver-logout-greeter` aborted twice (core dumps), so the maintainer probably logged out afterwards.

**Most likely cause found on 2026-11-30 (not the app):** the maintainer's desktop
is being rebuilt by other agents in `0n113/p16-setup`. Their deploy procedure for
Plasma widgets runs `kpackagetool6 -u` and then
`systemctl --user restart plasma-plasmashell.service` (p16 skill
"p16-macos-feature", section 5). p16-setup commit `15f5790` "Batterien-Widget:
Cherry-Maus und -Tastatur …" is timestamped **22:03:35**, six seconds after the
plasmashell restart at 22:03:29 and the KSplash start at 22:03:33. Further p16
commits followed at 22:11 (lock screen and logout dialog) and 22:16/22:18, which
also fits the logout-greeter core dumps at 22:09. Not proven: the journal does
not name who requested the restart. What remains for T-01: confirm by asking
the maintainer, and still check that the app's own first show after a long
hidden period has no flash (white `backgroundColor` under a dark UI, see
MACOS_UX.md W2).

Previously open question: whether the app caused the plasmashell restart (for example through the window first being mapped after 30 min hidden, the portal, the tray/StatusNotifierItem, or GPU selection on the hybrid system), or whether it coincided with something else (the patched KDE modules, a script). In a dev instance, showing from hidden produced no black frame in the tab capture and took ~1.5 s, so the slow part is not reproduced either. `capturePage()` does not see compositor-level black, so a real check needs the maintainer's eyes or a screen recording.

Cookie log noise `restricted_cookie_manager ... site_for_cookies` appears on every start; it predates the fork changes and login works.
