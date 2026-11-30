# Definition of done: production release 6.0.0

Each line needs evidence (PR link, test name, measurement, or the maintainer's
confirmation). The release manager fills in the evidence column in the release
pull request.

## Correctness and stability

- [ ] T-01 resolved: root cause documented; no black screen on the reference machine in 5 consecutive opens after a 30 min hidden autostart (maintainer confirmed).
- [ ] No renderer or main process crash in an 8 h logged-in session on the reference machine (journal, core dumps).
- [ ] Crash recovery, tab switching, settings, tray, quit and restart covered by the end-to-end smoke test.
- [ ] Unit tests for all extracted pure logic; `npm test` green locally and in CI.
- [ ] No known open P0/P1 item in BACKLOG.md.

## macOS UI/UX (agents/design/MACOS_UX.md)

- [ ] Every B finding resolved; every M finding resolved or deferred by the maintainer in writing.
- [ ] Before/after screenshots of every window, light and dark, macOS and the maintainer's desktop, in `agents/design/after/`.
- [ ] Maintainer sign-off on the look and feel ("passt zu 100 %").
- [ ] Standard macOS menus and shortcuts (⌘, ⌘Q ⌘W ⌘H ⌘R ⌘0/+/-) work; app follows the system appearance live.
- [ ] Keyboard-only and screen-reader walkthrough documented.

## Performance (reference machine, median of 5, spread reported)

- [ ] Open from tray: window visible ≤ 500 ms, painted tab ≤ 1 s after the launcher click.
- [ ] Cold start to usable tab: not worse than 5.3.3, ideally better, with a breakdown.
- [ ] Idle with window hidden: < 0.1 s CPU per minute; with window visible: documented.
- [ ] Memory after 8 h logged-in use: within 20 % of the 1 h value (no leak).

## Platform

- [ ] Linux: AppImage and deb install and start; Wayland global shortcuts work after the KDE dialog; login autostart via the bridge works (maintainer confirmed).
- [ ] macOS and Windows: CI build plus start/quit smoke test pass.
- [ ] The lisa-ai-bridge still reads the credit balance (maintainer confirmed).

## Security

- [ ] `npm audit --omit=dev` has no high/critical findings; moderate ones justified.
- [ ] No weakened `contextIsolation`/`sandbox`/`nodeIntegration`; external links only http(s).
- [ ] Release workflow: no write token in build jobs (as now), provenance attestation present.

## Process

- [ ] Every change merged through a reviewed pull request (independent reviewer verdict in the PR).
- [ ] `release_notes/v6.0.0.md` written for users; every claim backed by evidence above.
- [ ] Version bumped, draft release built by CI, assets checked (four files), maintainer publishes.
