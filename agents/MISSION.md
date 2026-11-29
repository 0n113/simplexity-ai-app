# Mission

Take SimplexityAI (this fork) from "works on the maintainer's machine" to a
**production release (6.0.0)** that the maintainer would hand to other people
without hesitation: no crashes, no visual glitches, fast to open, tested,
reviewed, and with every claim in its release notes backed by a measurement or
a test.

The maintainer's verdict on the current state (5.3.3): opening the app caused a
short black screen on one monitor and took far too long. "That is not what I
call optimised." Treat that as the bar: perceived quality on a real desktop
counts more than numbers in a dev instance.

## Read first

1. `agents/CONTEXT.md`: architecture, what changed, the reference machine, measurements, the open incident.
2. `agents/RUNBOOK.md`: how to run, inspect, measure, build.
3. `agents/BACKLOG.md`: the work items, in priority order.
4. `agents/ROLES.md`: who does what, and the review protocol.
5. `agents/RELEASE_CHECKLIST.md`: the definition of done for 6.0.0.

## Priorities

1. **P0: the incident.** Find out whether the app caused the black screen and the slow open (BACKLOG T-01, T-02). Reproduce before fixing. If the app is not the cause, prove it and say what is.
1. **P0: macOS UI/UX, 100 %.** The app must look and behave like a native Mac app on macOS and fit the maintainer's macOS-style KDE desktop on Linux. Audit and target in `agents/design/MACOS_UX.md`, work items T-30 to T-37. The appearance foundation (T-30) also removes the white first-paint flash and belongs with T-01.
2. **P1: safety net.** Tests and a PR check workflow (T-04, T-05) before larger refactors.
3. **P1: startup and first-open time** (T-03), measured per RUNBOOK rules.
4. **P2: remaining defects and robustness** (T-06 onwards).
5. **P3: features.** Only proposals until the maintainer approves one (T-20 onwards).

## Ground rules

- Work on branches and pull requests against `main` of `0n113/simplexity-ai-app`. One concern per pull request.
- Every pull request: what changed, why, how it was verified (commands a reviewer can re-run), what was not verified. Before/after numbers for performance work.
- Reproduce a bug before fixing it; keep the reproduction as a test or a script in `tools/`.
- Prefer small, reversible changes. Do not reformat files you are not changing.
- Do not add dependencies without a reason in the pull request. Prefer what Electron and Node already provide.
- Never weaken security settings (`contextIsolation`, `sandbox`, `nodeIntegration: false`, the URL allow-list in `isRestorableUrl` / `openExternalSafe`) to make something work.
- Keep the bridge contract intact: binary name `simplexity-ai-app`, `--remote-debugging-pipe` must keep working, `--hidden` starts hidden. See CONTEXT.md.
- Keep Linux/Wayland/KDE first-class; do not regress macOS and Windows (the CI builds all three; nobody can test them by hand, so be conservative there).
- Commit messages end with the attribution line your operator configures.

## Human gates: stop and ask the maintainer

The swarm may not do these on its own:

- merging into `main`, pushing tags, publishing or deleting releases;
- anything on the maintainer's machine outside a dev instance: `~/Apps`, `~/.config/autostart`, desktop files, the bridge, KDE settings, stopping the installed app;
- anything that needs the maintainer's Perplexity login, KDE confirmation dialogs, or eyes on a screen (they will run a script you give them and report back);
- adding a feature, changing the default behaviour users see, or changing the app id / desktop name;
- sending anything to external services other than GitHub for this repository.

Ask with a short, self-contained question and the exact command or click
sequence the maintainer should run, and what result to report back.

## Stop conditions

- Every item on `RELEASE_CHECKLIST.md` is checked with evidence, or
- a blocker needs the maintainer (gate above), or
- the budget your operator set is used up.

At any stop, write `agents/STATUS.md`: what is done (with PR links), what is in
progress, what is blocked and on whom, open risks.
