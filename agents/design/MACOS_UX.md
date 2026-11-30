# macOS UI/UX: audit and target

**Priority: P0, equal to the incident work.** The maintainer: "we must hit the
macOS UI/UX concept 100 %." This means two things, both required:

1. **On macOS** the app must behave and look like a well-made native Mac app
   (Apple Human Interface Guidelines, **macOS Sequoia 15**). Someone who uses Mac
   apps all day should not be able to tell it is a web wrapper from its chrome.
2. **On Linux** the maintainer runs a macOS-style KDE desktop: window buttons on
   the **left** in macOS order (`ButtonsOnLeft=XIA`: close, minimize, maximize),
   Aurorae themes "Lisa" / "WhiteSur", a dock (`kdockw`), Kvantum dark style,
   colour scheme "LisaDark". The app must fit that desktop just as well: same
   interaction model, same visual language, no Windows/Material leftovers.

**The target is macOS Sequoia, not Tahoe**: no "Liquid Glass", Sequoia corner
radii (windows 10 px). No Apple logos, images, fonts or sounds; an own design in
the style.

Screenshots of the current state (5.3.3, dev instance, captured from the app
itself) are in `agents/design/current/`.

## Reference: the maintainer's p16 desktop (`0n113/p16-setup`)

The maintainer's laptop "p16" is being rebuilt 1:1 as macOS Sequoia in the
repository `0n113/p16-setup` (local `~/Projekte/p16/p16-setup`). Simplexity must
match **that** desktop, so these files are the binding reference, read-only for
this swarm:

| File in p16-setup | Use |
|---|---|
| `docs/macos-masse.md` | **Binding measurement table** for every value you build (menu, popover, window, title bar, traffic lights, controls, switches, sheets, alerts, focus ring). Values are logical px = Mac pt. If you need a value that is not there, propose it to the maintainer instead of inventing one. |
| `docs/agenten-gedaechtnis.md` | Goals, what is live on the desktop, known limits |
| `docs/desktop.md`, section "Ampel in allen Programmen" | How every other app gets its traffic lights; Simplexity is listed there with the system frame |
| `dateien/kwin/aurorae/` | Lisa title bar (12 px lights, grey when inactive, centred title, 10 px corners, soft shadow, symbols only on the hovered button) |
| `dateien/gtk-4.0/ampel.css` | Traffic-light colours and states used for self-drawn buttons: `#FF5F57`, `#FEBC2E`, `#28C840`, 12 px circles, symbols on hover, grey in background windows |

Never change that repository, the maintainer's KWin/Plasma settings or anything
under `~/.config` / `~/.local` from this swarm. Suggestions for p16-setup go to
the maintainer.

Facts from p16 that change how Simplexity has to behave:

- **Keyboard**: physical Alt = ⌘ (sends Ctrl), Win = ⌥ (sends Alt), right Ctrl = ⌃ (Meta); Mac shortcuts arrive in apps as Ctrl+…. So on p16 `CmdOrCtrl` already lands on ⌘. Show shortcuts with Mac glyphs (`⌘1`, `⌥⇧Q`) when the xkb option `p16:mac` is active (or a setting says so), and as `Ctrl+1` on other Linux desktops.
- **Green button = full screen in its own Space** (p16 KWin "Vollbild wie macOS"), not maximize. The app-drawn green light must call `setFullScreen`, ⌥-click maximizes (zoom), like Sequoia.
- **Global menu bar**: p16 has a Mac menu bar with app menu and Help search (`dateien/plasmoids/de.lisa.*`). Find out whether Electron 45 can export its menu to it on Wayland (KDE appmenu / DBusMenu); if yes, the full Sequoia menu structure (see "Menus" below) applies on Linux too; if not, document it as a limit.
- **Notifications** appear as Mac banners and in the Notification Center on p16: use system notifications (Electron `Notification`) for in-app announcements instead of an own popup window where it fits.
- **Dock badge**: kdockw shows unread counts; set the unread announcement count as a launcher badge (`app.setBadgeCount` / Unity LauncherEntry) and verify it appears.
- **Sheets**: p16 renders portal dialogs as sheets (`dateien/kwin/sheets`). App dialogs (restart required, update) should look and behave like Sequoia sheets (attached under the title bar, top corners square, bottom radius 10 px).
- **Font**: the system font on p16 is "Adwaita Sans" 10 pt (13.33 px, ≈ Mac 13 px). Use `system-ui`; never ship Apple's SF fonts.
- **Scales**: eDP-1 at 1.6, HDMI at 0.95 (tests also at 1.25 and 1). Hairlines and the 12 px lights must stay crisp at fractional scales; check on both monitors.
- **Snappy**: animations ≤ 250 ms, nothing blocks the UI; the maintainer notices slowness immediately.
- **Testing on p16**: never screenshot the real screen. p16 has a nested KWin test bench (`dateien/kwin/vollbild/test/pruefen.sh`, private D-Bus, throw-away XDG); use the same approach or ask the maintainer for screenshots (gate).

## Audit of 5.3.3

Severity: **B** blocks "100 %", **M** clearly visible, **m** polish.

### Window and chrome

| # | Finding | Where | Sev |
|---|---|---|---|
| W1 | Main window uses the platform frame plus a separate title bar above the dark sidebar; no unified title bar / full-height sidebar as in Mac apps (Mail, Notes, Finder, ChatGPT/Perplexity Mac apps). On macOS: no `titleBarStyle: 'hiddenInset'`, no traffic lights inset in the sidebar. | `main.js` `createWindow` | B |
| W2 | `backgroundColor: '#FFFFFF'` while the whole UI is dark: white flash on first paint and on resize; on a dark desktop this reads as a glitch. Must follow the system appearance. | `main.js` `createWindow` | B |
| W3 | No vibrancy / translucent sidebar material on macOS (`vibrancy: 'sidebar'`, `visualEffectState`). | `main.js`, `styles.css` | M |
| W4 | Secondary windows (Settings, Notifications, Update, Prefix search) are frameless with a home-made title row and an "X" glyph as close button on the **right**. Mac windows have traffic lights on the left; sheets/popovers have no close glyph at all. | `settings.html`, `notification-panel.html`, `update.html`, `prefix-search.html` | B |
| W5 | Settings is a **modal** window parented to the main window. macOS Settings is a separate, non-modal window, opened with **⌘,** from the app menu, titled with the selected pane, toolbar of panes at the top, not resizable, remembers its last pane. | `main.js` `openSettingsWindow` | B |
| W6 | Notifications open as a 500×600 frameless window. On macOS this is a **popover** anchored to the bell (or a sheet), dismissed by clicking outside / Esc. | `notification-manager.js` | M |
| W7 | Minimum window size, full-screen behaviour (green button = full screen on macOS, separate Space) and window restoration to the right display are not specified or tested. | `main.js` | M |

### Menus, keyboard, system integration

| # | Finding | Where | Sev |
|---|---|---|---|
| K1 | The application menu template starts with **Edit**. On macOS the first menu becomes the app menu, so the app menu shows Undo/Cut/Paste and there is **no About, Settings… ⌘,, Hide ⌘H, Hide Others, Quit ⌘Q**. No File, Window, Help menus. Use `role`-based standard menus (`appMenu`, `fileMenu`, `editMenu`, `viewMenu`, `windowMenu`, `help`). | `main.js` `Menu.buildFromTemplate` | B |
| K2 | `autoHideMenuBar: true` / hidden menu bar on Linux; fine for Linux, but on macOS the global menu bar must be complete (see K1). On KDE consider exporting the menu to the global menu (appmenu) if the desktop has one. | `main.js` | M |
| K3 | No **⌘,** for Settings, no **⌘W** (close window = hide to tray/dock), **⌘N**/**⌘T** semantics for a new tab, **⌘1/⌘2** only if enabled in settings (default off). Standard Mac shortcuts should work without configuration. | `main.js` shortcuts | B |
| K4 | Tray icon: full-colour PNG. On macOS a menu bar extra must be a **template image** (monochrome, 16 pt / 32 px @2x, `nativeImage.setTemplateImage(true)`) that adapts to light/dark menu bars. On KDE a monochrome symbolic icon matches the panel. | `main.js` `createTray` | M |
| K5 | Dock behaviour on macOS: closing the last window should keep the app in the Dock, clicking the Dock icon reopens it (`activate`), Dock menu with "New Search". Check `closeToTray` semantics against this. | `main.js` | M |
| K6 | No About panel (`app.setAboutPanelOptions`); version number sits at the bottom of the sidebar instead. | `index.html` | m |
| K7 | Context menus are custom-built; check order and wording against macOS ("Look Up", "Copy Link", "Services" where applicable) and use standard roles. | `main.js` context-menu | m |

### Visual language

| # | Finding | Where | Sev |
|---|---|---|---|
| V1 | **No light appearance** and no `prefers-color-scheme` anywhere. macOS and the maintainer's desktop switch appearance; the app must follow `nativeTheme` live. | all HTML/CSS | B |
| V2 | Fonts: `'Segoe UI', Tahoma`, `Arial`, `Inter` mixed. Must be the system font: `system-ui, -apple-system, BlinkMacSystemFont` (SF Pro on macOS, the KDE UI font on Linux), Mac type scale (body 13 pt, headline 13 pt semibold, title 15–17 pt). | `styles.css`, `settings.html`, `notification-panel.html` | B |
| V3 | Hard-coded colours (`#2B2C2D`, `#5BEBFF` cyan, teal switches `#1f5c63`-ish). Must use the system accent colour (`systemPreferences.getAccentColor()` on macOS; on KDE read the accent from the colour scheme or match LisaDark) and semantic colours (label, secondary label, separator, control background, selected content). | CSS | B |
| V4 | Settings controls: oversized toggles, labels with trailing colons ("Autostart:"), checkbox tiles, shortcut fields as dark slabs. macOS Settings uses a grouped form (rounded inset groups, rows with label left, control right, small switches, help text in secondary colour, no colons). | `settings.html` | B |
| V5 | Sidebar icons are a mix of custom glyphs (Perplexity logo, "A◇", refresh, donate, sliders) with no selected state, hover state or tooltip. Mac sidebars use SF Symbols-like monochrome icons, a rounded accent/selection highlight for the active item, tooltips, and generous hit targets (≥ 28 pt). | `index.html`, `styles.css` | M |
| V6 | Donate button and version label in the main sidebar. On macOS these belong in the app/Help menu and the About panel. | `index.html` | m |
| V7 | Spacing and corner radii are inconsistent between windows (`border-radius` 0–12 px, mixed paddings). Use one scale (macOS: 6 px controls, 10 px groups, 8 pt grid). | all CSS | M |
| V8 | Motion: no transitions on hover/selection; panels appear without animation. macOS uses short ease-out transitions (≈ 150–250 ms) and respects "Reduce motion" (`prefers-reduced-motion`). | CSS | m |

### Language and accessibility

| # | Finding | Sev |
|---|---|---|
| A1 | UI is English only; the maintainer works in German. macOS apps follow the system language. Add i18n (de, en) for all app chrome. | M |
| A2 | Sidebar icons lack accessible names (`aria-label`), focus rings are not visible, keyboard navigation through the sidebar and settings is incomplete. macOS VoiceOver and Full Keyboard Access must work. | M |
| A3 | Respect "Increase contrast" (`prefers-contrast`) and "Reduce transparency" for the vibrancy material. | m |

## Target design

### Main window

- **macOS:** `titleBarStyle: 'hiddenInset'`, traffic lights inset at the top of a full-height sidebar with `vibrancy: 'sidebar'`; the Perplexity view fills the rest; a drag region across the top 52 pt (`-webkit-app-region: drag`, buttons `no-drag`).
- **Linux: decided by the maintainer on 2026-11-30: frameless window with app-drawn traffic lights** (option b), so the sidebar runs to the top edge exactly as on macOS. Requirements:
  - Traffic lights top-left inside the sidebar: close, minimize, green in that order (matches `ButtonsOnLeft=XIA`). Values from `p16-setup/docs/macos-masse.md` and `dateien/gtk-4.0/ampel.css`: Ø 12 px, centre-to-centre 20 px (gap 8 px), first circle ≈ 8 px from the window edge, vertically centred in the 52 px unified title area (centre y ≈ 26); colours `#FF5F57`, `#FEBC2E`, `#28C840`; symbols appear on hover over the button group; inactive window: grey lights. The Lisa Aurorae theme (`p16-setup/dateien/kwin/aurorae/`) is the visual reference for symbols and states, not a source of shipped assets.
  - Green light = **full screen in its own Space** (as Sequoia and as p16's KWin), ⌥-click = zoom (maximize/restore).
  - Title area: 52 px tall drag region (`-webkit-app-region: drag`), double-click maximizes/restores (follow KDE's titlebar double-click setting if readable, else maximize), right-click is not required.
  - Resize: frameless windows on Wayland must still resize from all edges and corners; verify on KWin Wayland and X11. Window snapping/tiling (Meta+arrows, drag to edge) must keep working.
  - Shadow and corners: on p16 the 10 px corners and the soft shadow come from the Lisa **window decoration**; a KWin rounded-corners plugin is only prepared, not built (p16 `docs/desktop.md`). So a frameless window gets **neither** and must provide them itself: window radius 10 px; shadow active ≈ y 22 px, blur 70 px, 50–55 % plus a 1 px contour at ≈ 20 %, inactive ≈ y 10 px, blur 30 px, 30 % (macos-masse.md). That needs a transparent window with an inset content area; measure the CPU/GPU cost (T-03, T-07) and the first-paint behaviour (T-01) before and after.
  - Consistency note: p16's convention so far is the opposite: every other Electron app (Claude Desktop, Notesnook, ChatGPT, Chrome) is forced onto the KWin frame (p16 `docs/desktop.md`, "Ampel in allen Programmen", which lists Simplexity with the system frame). Simplexity becomes the deliberate exception (confirmed by the maintainer on 2026-11-30 after this trade-off was explained: no further discussion needed); its lights must therefore be pixel-identical to the Lisa ones, side by side with a KWin-framed window, in light and dark, active and inactive, on both monitors (scales 1.6 and 0.95). Hand the maintainer a suggested update for that table in p16-setup.
  - Keep `StartupWMClass`/app id (`com.inulute.simplexityai`) so the dock and task manager still match the window.
  - Fallback setting "Use system title bar" (default off on Linux) for other desktops where the custom buttons would look foreign.
- `backgroundColor` from `nativeTheme.shouldUseDarkColors`; no white or black flash at any time (verify frame by frame, see T-01).
- Accent colour: system accent; fallback Sequoia blue `#007AFF` (light) / `#0A84FF` (dark).
- Sidebar: 52–60 pt wide, items: Search (tab 1), Second tab, Reload, then spacer, Notifications (bell with badge), Settings. Selected item: rounded rectangle in accent colour at ~20 % opacity, icon in accent; hover: neutral highlight; tooltips with the shortcut (e.g. "Search  ⌘1").

### Settings

- Separate window "Settings" (macOS) / "Einstellungen" (de), non-modal, not resizable, toolbar panes: **General**, **Shortcuts**, **Perplexity**, **Advanced** (hardware acceleration), **About**.
- Grouped form rows: label left (no colon), control right; help text below in secondary label colour. Controls per macos-masse.md: switch knob Ø 18 px with 2 px inset, on = green `#34C759` in Settings, off `#E3E3E3` (light) / ≈ `#3A3A3C` (dark); checkbox 14 px radius 4; popup button 22 px high, radius 5, accent arrow field; focus ring in accent colour at 50–60 %.
- Shortcut recorder looks like the macOS keyboard shortcut field: shows `⌥⇧Q` glyphs on macOS and on Linux with the p16 keyboard mapping (Ctrl shown as ⌘, Alt as ⌥, Meta as ⌃), `Alt+Shift+Q` on other Linux desktops; click to record, Esc to cancel, ⌫ to clear.
- Changes apply immediately (Mac convention: no Save button), as today.

### Notifications

- Popover anchored to the bell (NSPopover per macos-masse.md: radius ≈ 10 px, arrow ≈ 13 × 8 px, menu-like material and a larger shadow); list with unread dot, relative dates, "Mark All as Read" as a text button in the header; Esc or outside click closes. New announcements additionally as a system notification (p16 Mitteilungen) and as a dock badge.

### Menus (macOS)

```
Simplexity AI   About Simplexity AI | Settings… ⌘, | Services | Hide ⌘H, Hide Others ⌥⌘H, Show All | Quit ⌘Q
File            New Search ⌘N | Close Window ⌘W
Edit            standard (role: editMenu) + Find ⌘F, Find Next ⌘G
View            Reload ⌘R | Actual Size ⌘0, Zoom In ⌘+, Zoom Out ⌘- | Enter Full Screen ⌃⌘F
Window          standard (role: windowMenu) | Search ⌘1, Second Tab ⌘2
Help            Simplexity AI Help (release page) | Report an Issue | Support the Project
```

### Menu bar extra / tray

Monochrome template icon; menu: "Show Simplexity AI", "Quick Search ⌥⇧X" (shows the configured key), separator, "Settings…", "Quit".

## Acceptance (added to RELEASE_CHECKLIST.md)

- Every **B** item above resolved; every **M** item resolved or explicitly deferred by the maintainer.
- Side-by-side screenshots, before/after, of every window in light and dark appearance, macOS (CI runner screenshot) and the maintainer's Linux desktop (maintainer captures; gate), stored in `agents/design/after/`.
- Maintainer review of the screenshots and of a live session on their desktop: explicit "passt zu 100 %" or a list of deviations, which become backlog items.
- Keyboard-only walkthrough (sidebar, settings, notifications) and a VoiceOver/Orca pass documented.
- No regression of T-01 (no flash), startup time, or the bridge contract.
