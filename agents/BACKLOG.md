# Backlog

IDs are stable; reference them in branch names and pull requests
(`t01-blackscreen`, "Fixes T-01"). Acceptance criteria are the minimum; the
reviewer may ask for more.

## P0: the reported incident

### T-01 Black screen on one monitor when opening the app
See CONTEXT.md, "Open incident". Determine cause and fix or rule out the app.
- Reproduce on the reference machine: login autostart (hidden), wait at least 30 min, open from the launcher. Write a script the maintainer can run that records the journal (`journalctl --user -f`), portal/StatusNotifier D-Bus traffic and timestamps around the open, and ask them to run it (human gate).
- Investigate in particular: first `show()` of a window created with `show: false` long ago; the plasmashell restart one second after `second-instance`; tray/StatusNotifierItem re-registration; GPU process on hybrid Intel+NVIDIA with two monitors (which GPU renders, does `--disable-gpu-compositing` or a `backgroundColor` change anything); window state restore (`electron-window-state`) onto the other monitor or maximized.
- Accept: a written root cause with evidence (logs, a reproduction that fails before and passes after), or proof that the app is not involved plus who is. If the app is involved, a fix verified by the maintainer on their screen.

### T-02 Slow first open from the tray
The maintainer had to click the launcher twice, 18 s apart.
- Measure the path launcher click → second process start → `second-instance` → `show()` → first painted frame, on the reference machine (installed build, logged in) and in a dev instance (`tools/measure-startup.mjs show-from-hidden`).
- Check what the second process does before it hands over (it loads all of `main.js`, including `electron-store`, before `requestSingleInstanceLock`? it is at the top, verify), and how long the bridge adds.
- Accept: window visible within 500 ms and a painted (non-black, non-white) tab within 1 s of the click on the reference machine, or a documented reason why not with the best achievable numbers.

### T-03 Cold start time
- Break down where time goes from process start to a usable tab (main script load, `electron-store` reads, window creation, sidebar load, tab creation, network). Use `--trace-startup` / `--cpu-prof` or timestamps in a dev build.
- Note: an earlier attempt to create the tab before the sidebar finished loading made the first navigation fail with `ERR_FAILED`; do not repeat it blindly.
- Accept: median of 5 cold starts improved measurably, or the breakdown shows the remaining time is network or Electron startup.

### T-14 Perplexity "Projects" do not work properly (reported 2026-11-30)
The maintainer reports that Perplexity Projects "do not seem to work properly"; no details yet. Their tab 1 is restored to a `/projects/<id>` URL on start. Facts checked so far:
- The nag-screen selectors in `preload_inject.js` match **nothing** on the current Perplexity markup (checked 2026-11-30, logged out, sign-in dialog), so they are not removing dialogs. They are dead code and should be updated or removed.
- The maintainer has **sidebar shortcuts enabled** (`discover`, `academic`, `patents`). `syncSidebarLinks()` clones a row of Perplexity's React-managed sidebar and inserts it with `insertBefore` into a React-owned parent. React can throw (`Failed to execute 'insertBefore'/'removeChild' on 'Node'`) or tear down that subtree when it later reconciles, which would break sidebar sections such as Projects/Spaces. Leading hypothesis.
- `setWindowOpenHandler` denies every popup and opens it in the external browser; project features that rely on popups (file connectors, OAuth, sharing) would break inside the app.
- Not checked: file upload/drag and drop into a project, downloads, the page after a restored `/projects/` deep link.
Steps: ask the maintainer what exactly fails, and to retry with all sidebar shortcuts unticked (human gate); capture the page console while logged in (script for the maintainer). Accept: the failing project flows work in the app as in a browser, with a regression test or script.

## P0: macOS UI/UX (full specification in `agents/design/MACOS_UX.md`)

The maintainer ranks this as important as the incident. Work in this order;
each item references the audit IDs it resolves.

### T-30 Appearance foundation
Follow the system appearance (light/dark) live via `nativeTheme`; window
`backgroundColor` from the appearance (no white flash, W2); system font and Mac
type scale (V2); semantic colour tokens and the system accent colour (V3) in one
shared stylesheet used by every window; spacing/radius scale (V7);
`prefers-reduced-motion`, `prefers-contrast` (V8, A3).
- Accept: every window renders correctly in light and dark; switching the system appearance updates open windows without restart; no hard-coded colour outside the token file.

### T-31 Main window chrome
macOS: `hiddenInset` title bar, traffic lights in a full-height vibrant sidebar (W1, W3). Linux: approach (a) or (b) per the maintainer's decision. Sidebar selection/hover states, tooltips with shortcuts, accessible names (V5, A2). Move donate and version to menus/About (V6, K6).

### T-32 Standard menus and shortcuts
Role-based macOS menu bar as specified (K1), ⌘, / ⌘W / ⌘N / ⌘R / ⌘0/+/- / ⌃⌘F working without configuration (K3), About panel (K6), Dock behaviour and Dock menu (K5), context menu wording (K7). On Linux keep the menu bar hidden but keep the accelerators.

### T-33 Settings window
Non-modal Settings window with toolbar panes and grouped form (W5, V4), Mac-style shortcut recorder, opened by ⌘, and the sidebar. Settings keep their keys and stored values (migration test with a real `config.json`).

### T-34 Notifications popover, secondary windows
Notifications as a popover anchored to the bell (W6); Update and Prefix-search windows with native frame/traffic lights or as sheets/panels, no "X" glyph close buttons (W4).

### T-35 Tray / menu bar extra
Template image on macOS, symbolic icon on KDE, menu as specified (K4).

### T-36 German and English UI
i18n for all app chrome (A1), following the system language; strings in one file per language.

### T-37 Design review gate
Before/after screenshots of every window, light and dark, macOS and the maintainer's desktop; maintainer sign-off (see MACOS_UX.md, Acceptance).

## P1: safety net

### T-04 Test suite
- Extract pure logic from `main.js` into small modules without changing behaviour: `acceleratorMatches`, `isRestorableUrl`, `compareVersions`, Linux autostart file content and Exec quoting, `shortcutEntries`, settings normalization.
- Unit tests with `node:test` (no new framework unless justified).
- One end-to-end smoke test that starts the app (Playwright's `_electron` or the `tools/` scripts), checks the window, the tab, tab switching, crash recovery, and quits cleanly. Must run headless on Linux CI (xvfb).
- Accept: `npm test` runs locally and in CI and fails when a tested function is broken on purpose.

### T-05 Pull request checks
- Workflow on `pull_request`: `npm ci`, `npm test`, syntax check, Linux build. Keep `build-release.yml` as is apart from shared steps.
- Accept: a deliberately broken PR fails the check.

## P2: robustness and remaining defects

### T-06 `electron-store` 7 → current
`conf`/`ajv` audit warning (ReDoS with `$data`, not used here). Versions 9+ are ESM-only; evaluate migration or replace with a small JSON store with atomic writes. Settings must migrate without loss (test with a copy of a real `config.json`).

### T-07 CPU while the window is visible
~14 % of one core with the window open, from the Perplexity page (animations) and the GPU process. Find what animates on the logged-in page (the maintainer must run a profiling script while logged in, human gate). Only throttle if it cannot affect streaming answers; measure.

### T-08 Selection reading on Wayland
`search-service.js` uses `xclip` (works on KDE through XWayland sync). Prefer `wl-paste --primary` on Wayland with `xclip` fallback; remove the Arch-only `pacman` hint.

### T-09 Startup log noise
`restricted_cookie_manager ... site_for_cookies` errors on every start. Find the frame causing it; fix if it is ours, document if it is Perplexity's.

### T-10 Unhandled `loadFile` promises
`prefix-search` and `update` windows call `loadFile` without `.catch`. Low impact (global handler logs), tidy up.

### T-11 Second tab and memory guard
Verify the 2 GB per-tab limit is sensible; consider discarding (`webContents` destroy and recreate) a hidden tab after long inactivity instead of reloading. Measure memory over 8 h with real use (human gate for the logged-in run).

### T-12 macOS and Windows sanity
Nobody can test by hand. At least: CI builds start and quit in a smoke test on `macos-latest` and `windows-latest`; review platform branches in `main.js` for Linux-only assumptions introduced by the fork.

### T-13 Code quality pass
`main.js` is ~1950 lines. Split by concern (windows/tabs, shortcuts, settings, tray, updates) only after T-04 exists, in small pull requests with no behaviour change.

## P3: features (proposals only until approved)

Write a one-page proposal per idea in `agents/proposals/` (problem, user value, scope, risks, effort) and ask the maintainer. Candidates:

- T-20 Respect the system dark/light theme in the sidebar and secondary windows.
- T-21 Per-tab zoom persisted across restarts.
- T-22 A visible "update available" link that points at this fork's release page (exists partly).
- T-23 Optional start minimized to tray without a window flash (relevant to T-01).
- T-24 Configurable second-tab home (for example Perplexity Labs).
- T-25 Signed Windows/macOS builds (needs certificates from the maintainer).
