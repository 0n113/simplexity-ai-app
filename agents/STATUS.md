# Status

Last update: 2026-11-30, by the maintainer's Claude Code session (before the
swarm took over). Keep this file current: done (PR), in progress, blocked (on
whom), risks.

## Open pull requests (a stack, merge in this order: #10 first, #23 last)

Every PR's base is the branch of the PR before it; after merging one, GitHub
retargets the next to `main`. Each was tested locally (unit tests, e2e smoke
test, captures from the app); Linux CI is green on all of them.

| PR | Item | What |
|---|---|---|
| #10 | T-04, T-05 | `lib/` helpers, unit tests (`npm test`), e2e smoke test (`npm run test:e2e`), PR check workflow |
| #11 | T-30 | Design tokens (`src/css/theme.css`), light/dark, system font, system accent colour, no white first paint |
| #12 | T-32 | Sequoia menu structure, standard shortcuts on Linux; fix: Settings could become uncloseable |
| #13 | T-31 | Frameless window with app-drawn traffic lights on Linux, hiddenInset on macOS, 38 px unified title bar |
| #14 | T-33 | Settings window rebuilt (panes, grouped rows, instant apply, shortcut recorder with Mac glyphs on p16); fix: saving reset "disable hardware acceleration" |
| #15 | T-34 | Notifications as a popover at the bell (view inside the window, Wayland cannot place windows); donate/version out of the sidebar |
| #16 | T-35 | Monochrome tray/menu-bar icon; tray labels kept for the bridge |
| #17 | T-36 | German/English UI by system language; fix: update window read release notes from upstream |
| #18 | T-14 | Removed nag-screen code that deleted page elements by generic Tailwind classes |
| #19 | T-12 | Smoke test portable to macOS/Windows; from here on the smoke test passes on Linux, macOS and Windows in CI |
| #20 | T-08 | Selection via wl-paste on Wayland, xclip on X11 |
| #21 | – | STATUS.md, measurement tool fixes |
| #22 | T-10 | Prefix search as a Spotlight-like panel, announcement dialog in alert style, both light/dark and translated; load errors caught |
| #23 | T-06 | Own settings store instead of electron-store: in memory, atomic writes, corrupt file moved aside; npm audit 0 vulnerabilities; checked against a copy of the real config.json |

Design captures of the new state: `agents/design/after/`.

## Measurements (2026-11-30, dev instance, not logged in, 3 runs, median)

| What | Value |
|---|---|
| Cold start: main process ready / sidebar loaded | 0.8 s / 1.1–1.4 s |
| Open from tray (second launch): window visible / first painted tab frame | 0.3 s / 1.0 s (same with the system title bar) |
| CPU with the window open (logged-out page, 30 s) | 16.7 % frameless vs 17.4 % system frame of one core |
| Shutdown | ≈ 2.5 s with or without Settings open |

Earlier slow numbers for cold start (5–7 s) came from timing through the Node
inspector (`--inspect` adds ≈ 4 s) and through `dev-instance.sh`; the tool now
reads the app's log instead (RUNBOOK).

## Blocked on the maintainer

1. **Merge the PR stack** (#10 → #23) or say which parts to change.
2. **T-01:** confirm that a p16-setup widget deploy was running at 22:03 on 2026-11-29 (CONTEXT.md). If yes, T-01 is closed.
3. **Look at the new UI on the real desktop** (build from the top branch, or after merging): traffic lights next to a Lisa-framed window on both monitors (scales 1.6 / 0.95), resizing at the edges, double-click on the title bar, snapping, the ⌘-glyph shortcuts in Settings. Report deviations; they become backlog items (T-37).
4. **Window shadow for the frameless window:** KWin draws none for frameless windows and the app draws none either (it would need a transparent margin that catches clicks). Decide: accept, or ask p16-setup for a KWin rule/effect.

## Not done yet (backlog order)

- T-37 design review gate (needs item 3 above).
- T-02/T-03: numbers above look fine in the dev instance; confirm on the installed, logged-in app.
- T-07 CPU with the window open (logged in), T-11 long-run memory, T-13 splitting `main.js` (now safer with the tests in place).
- T-09 cookie log noise: does not occur in a logged-out dev instance (0 lines). In the installed, logged-in app the lines name `top_frame_origin null [anonymous]`, i.e. an anonymous (credentialless) iframe inside Perplexity's page; no app code touches cookies. Most likely Perplexity's, harmless; confirm with a logged-in capture before closing.
- Global menu bar export to the p16 menu bar (MACOS_UX.md, p16 section) not investigated.

## Risks

- The stack is long; a change requested in an early PR has to be merged up through the later branches (merge, not rebase: force-pushing is not allowed for the agent).
- macOS: menus, hiddenInset title bar, vibrancy and the template tray icon follow the documentation and pass the CI smoke test (start, tabs, crash recovery, Settings, quit), but nobody has looked at them on a Mac.
