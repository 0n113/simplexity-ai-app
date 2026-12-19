# Runbook: build, run, measure, test, release

All commands run from the repository root.

## Setup

- Node.js 22.12 or newer (Electron 45 and `@electron/get` refuse older ones). The CI uses Node 22.
- `npm ci` (installs Electron into `node_modules/electron/dist/`).
- Linux packages used at runtime: `xclip` (quick search), optionally `wl-clipboard`.

## Run an isolated dev instance

Never test against the maintainer's installed copy or profile. Use:

```bash
tools/dev-instance.sh start            # hidden, like the login autostart
tools/dev-instance.sh start --visible  # window shown
tools/dev-instance.sh start --config my-config.json   # seed settings
tools/dev-instance.sh status
tools/dev-instance.sh stop
```

It uses a fresh `XDG_CONFIG_HOME`, so it has its own settings, cookies and
single-instance lock. Log: `<config dir>/app.log`. The instance is not logged in
to Perplexity; features that need a session (threads, library, credit balance)
cannot be tested this way.

Settings keys (`config.json`): `defaultAI`, `closeToTray`, `restoreLastSession`,
`ctrlEnterToSend`, `disableHardwareAcceleration`, `autoStartEnabled`,
`sidebarShortcuts`, `shortcuts` (`{name: {key, enabled}}` for `perplexityAI`,
`secondTab`, `sendToTray`, `restoreApp`, `quickSearch`, `customPrefixSearch`),
`dismissedNotifications`.

## Look inside a running dev instance

```bash
node tools/main-eval.mjs "require('electron').BrowserWindow.getAllWindows().map(w => w.isVisible())"
node tools/main-eval.mjs --file some-test.js      # async scripts allowed
node tools/cdp-eval.mjs perplexity.ai 'document.visibilityState'
```

Useful main-process handles: `require('electron').webContents.getAllWebContents()`,
the window's `contentView.children` (the attached tab is the active one),
`webContents.sendInputEvent(...)` for synthetic keys (these pass through
`before-input-event` synchronously), `webContents.forcefullyCrashRenderer()`
to test crash recovery, `globalShortcut.isRegistered(...)`.

Module-level variables of `main.js` (for example `activeTabId`) are not reachable
from the inspector; observe effects instead.

## Measure

```bash
node tools/measure-startup.mjs cold 5
node tools/measure-startup.mjs show-from-hidden 5 20
tools/measure-idle.sh 60                          # dev instance
tools/measure-idle.sh 60 Apps/simplexity-         # installed copy (read-only)
```

Do not time the cold start through the Node inspector: `--inspect` alone
adds about 4 s. `measure-startup.mjs cold` reads the app's log lines instead.
Measured on 2026-11-30 (dev instance, frameless chrome, 3 runs each): main
process ready ≈ 0.8 s, sidebar loaded ≈ 1.3 s; opening from the tray: window
visible ≈ 0.3 s, first painted tab frame ≈ 1.0 s, the same with the system
title bar.

Rules for claims about speed or memory: at least 5 runs, report the median and
the spread, measure before and after on the same machine in the same session,
and say what was not measured. A change that does not move the median outside
the spread is not an improvement.

Portal traffic (Wayland shortcuts):

```bash
dbus-monitor --session "interface='org.freedesktop.portal.GlobalShortcuts'" "interface='org.freedesktop.portal.Request'" "type='error'"
```

## Build

```bash
npx electron-builder --linux AppImage --publish never   # release-builds/Simplexity AI-<version>.AppImage
npm run package-linux                                    # AppImage + deb
```

`tools/` and `agents/` are excluded from the package (`build.files`). Check a
build by extracting it: `"<file>.AppImage" --appimage-extract` in an empty temp
directory.

## Test

There is no test suite yet (see BACKLOG.md, T-04). Until there is one, every
change needs a scripted check through `tools/` that a reviewer can re-run, kept
in the pull request description.

## Release (human-gated, see MISSION.md)

1. Bump `version` with `npm version X.Y.Z --no-git-tag-version`, write `release_notes/vX.Y.Z.md`.
2. Pull request to `main`; merge only after review and the maintainer's approval.
3. Tag `vX.Y.Z` on `main` and push the tag: the workflow builds all platforms and creates a **draft** release.
4. The maintainer publishes the draft.

## Install on the maintainer's machine (only when the maintainer asks)

Stop the running app (SIGTERM to the main process, not the bridge), move the
old `~/Apps/simplexity-<old>` out of `~/Apps` (the bridge takes the
lexicographically last folder), extract the new AppImage to
`~/Apps/simplexity-<new>/squashfs-root`, start through the launcher
(`gtk-launch com.github.ryonakano.pinit.30b121b9-cdf8-4fde-9e4b-46ad559cbe81`)
and check that `~/.local/state/ai-dev-tray/konto/perplexity.json` gets
`"error": ""` within about 15 s.
