const { app, BrowserWindow, ipcMain, WebContentsView, Menu, MenuItem, globalShortcut, Tray, nativeImage, shell, net, Notification, clipboard, dialog, nativeTheme, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('electron-store');
const marked = require('marked');
const windowStateKeeper = require('electron-window-state');
const { isHttpUrl, isRestorableUrl } = require('./lib/urls');
const { compareVersions } = require('./lib/version');
const { acceleratorMatches } = require('./lib/accelerator');
const linuxAutostart = require('./lib/linux-autostart');
const accent = require('./lib/accent');
const shortcutFormat = require('./lib/shortcut-format');
const i18n = require('./lib/i18n');

// UI language: the first supported language in the system's preference list.
let uiLanguage = null;
let translate = null;
function t(key, vars) {
  if (!translate) {
    const preferred = typeof app.getPreferredSystemLanguages === 'function'
      ? app.getPreferredSystemLanguages() : [];
    uiLanguage = i18n.pickLanguage([...preferred, app.getLocale()]);
    translate = i18n.createTranslator(uiLanguage);
  }
  return translate(key, vars);
}

// Take the single-instance lock before anything touches the profile. It used
// to be requested inside whenReady(), after the settings store and the
// Chromium switches were already set up, so a second launch briefly ran a
// full second app against the same user-data directory.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// A stray exception in the main process must not take the whole app down
// (or pop Electron's modal error dialog in front of it). Log and carry on.
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception in main process:', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection in main process:', reason);
});

function openExternalSafe(url) {
  if (!isHttpUrl(url)) {
    console.error('Refusing to open non-http(s) URL externally:', url);
    return;
  }
  shell.openExternal(url).catch((err) => console.error('Failed to open external link:', err));
}

function sendToMainWindow(channel, ...args) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

// Appearance. Window and view backgrounds follow the system light/dark setting,
// so nothing flashes white under a dark interface (or the other way round)
// before the first paint. Values match src/css/theme.css.
const APPEARANCE = {
  light: { window: '#E6E1E7', content: '#FFFFFF', panel: '#ECECEC' },
  dark: { window: '#2D2B2D', content: '#1E1E1E', panel: '#1E1E1E' },
};
function appearance() {
  return nativeTheme.shouldUseDarkColors ? APPEARANCE.dark : APPEARANCE.light;
}

function windowChromeOptions() {
  if (CHROME.kind === 'mac') {
    return {
      titleBarStyle: 'hiddenInset',
      // Lights vertically centred in the 38 px bar, ~12 px from the edge.
      trafficLightPosition: { x: 12, y: 12 },
      vibrancy: 'sidebar',
      visualEffectState: 'followWindow',
    };
  }
  if (CHROME.kind === 'custom') {
    // Transparent so the page can round the window's corners (10 px, Sequoia);
    // KWin only rounds and shadows windows that it decorates itself.
    return { frame: false, transparent: true, backgroundColor: '#00000000' };
  }
  return { backgroundColor: appearance().window, autoHideMenuBar: true };
}

// Tell the sidebar page how to draw the window chrome right now.
function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  sendToMainWindow('window-state', {
    chrome: CHROME.kind,
    focused: mainWindow.isFocused(),
    maximized: mainWindow.isMaximized(),
    fullScreen: mainWindow.isFullScreen(),
  });
  // Round the page's corners only while the window itself has round corners.
  const view = views[activeTabId] || currentView;
  if (view && !view.webContents.isDestroyed() && CHROME.radius) {
    const square = mainWindow.isMaximized() || mainWindow.isFullScreen();
    view.setBorderRadius(square ? 0 : CHROME.radius);
  }
}

// The desktop's accent colour as "#RRGGBB", or null to keep the stylesheet's
// Sequoia blue.
function systemAccentColor() {
  try {
    if (isMac) return accent.fromMacAccent(systemPreferences.getAccentColor());
    if (isLinux) {
      const configHome = process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config');
      return accent.fromKdeGlobals(fs.readFileSync(path.join(configHome, 'kdeglobals'), 'utf8'));
    }
  } catch {}
  return null;
}

// Hand the accent colour to a local page (sidebar, settings, panels).
function applyAccent(contents) {
  if (!contents || contents.isDestroyed() || !contents.getURL().startsWith('file:')) return;
  const color = systemAccentColor();
  if (color) contents.insertCSS(`:root { --system-accent: ${color}; }`).catch(() => {});
}

app.on('browser-window-created', (_event, win) => {
  win.webContents.on('did-finish-load', () => applyAccent(win.webContents));
});

nativeTheme.on('updated', () => {
  const colors = appearance();
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    if (!(win === mainWindow && CHROME.kind !== 'system')) {
      win.setBackgroundColor(win === mainWindow ? colors.window : colors.panel);
    }
    applyAccent(win.webContents);
  }
  for (const view of Object.values(views)) {
    if (view && !view.webContents.isDestroyed()) view.setBackgroundColor(colors.content);
  }
});

// Migrate settings from older app versions if this is a fresh install
// Migration chain: perplexity-ai-app → simplexity-ai-app
(function migrateOldSettings() {
  try {
    const appDataBase = app.getPath('appData');
    const newAppDataDir = app.getPath('userData'); // .../simplexity-ai-app
    const newConfigPath = path.join(newAppDataDir, 'config.json');

    // Already has config — no migration needed
    if (fs.existsSync(newConfigPath)) return;

    // Try migrating from simplexity-ai-app first (most recent), then perplexity-ai-app (oldest)
    const oldDirs = [
      path.join(appDataBase, 'simplexity-ai-app'),
      path.join(appDataBase, 'perplexity-ai-app')
    ];

    for (const oldAppDataDir of oldDirs) {
      const oldConfigPath = path.join(oldAppDataDir, 'config.json');
      if (fs.existsSync(oldConfigPath)) {
        // Ensure new directory exists
        if (!fs.existsSync(newAppDataDir)) {
          fs.mkdirSync(newAppDataDir, { recursive: true });
        }

        // Copy config.json (settings)
        fs.copyFileSync(oldConfigPath, newConfigPath);
        console.log(`Migrated settings from ${path.basename(oldAppDataDir)}`);

        // Also copy window-state.json if it exists
        const oldWindowState = path.join(oldAppDataDir, 'window-state.json');
        const newWindowState = path.join(newAppDataDir, 'window-state.json');
        if (fs.existsSync(oldWindowState) && !fs.existsSync(newWindowState)) {
          fs.copyFileSync(oldWindowState, newWindowState);
          console.log(`Migrated window state from ${path.basename(oldAppDataDir)}`);
        }
        break; // Stop after first successful migration
      }
    }
  } catch (error) {
    console.error('Settings migration failed (non-fatal):', error.message);
  }
})();

const settings = new Store();
const NotificationManager = require('./notification-manager');
const SearchService = require('./search-service');

const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
const isLinux = process.platform === 'linux';

if (process.platform === 'win32') {
  app.setAppUserModelId("SimplexityAI");
}

let mainWindow;
let currentView;

// Two independent Perplexity workspaces. `views` is keyed by TAB ID, not by
// URL: keying by URL meant two tabs pointing at the same site collapsed onto a
// single cached BrowserView, so switching between them did nothing. Keying by
// tab identity gives each tab its own BrowserView, and therefore its own
// navigation history, scroll position and in-flight conversation.
// Both tabs use the default Electron session, so cookies and localStorage --
// and therefore the Perplexity login -- are shared between them.
const TABS = [
  // www. directly: the bare domain only redirects there, one extra round trip.
  { id: 'tab1', label: 'AI Search', home: 'https://www.perplexity.ai/' },
  { id: 'tab2', label: 'Second Tab', home: 'https://www.perplexity.ai/' }
];
const DEFAULT_TAB_ID = TABS[0].id;
const isTabId = (value) => TABS.some((tab) => tab.id === value);
const tabHome = (tabId) => (TABS.find((tab) => tab.id === tabId) || TABS[0]).home;

let views = {};
let activeTabId = DEFAULT_TAB_ID;

// Window chrome (MACOS_UX.md "Main window"). macOS: hidden-inset title bar
// with the system traffic lights over the sidebar. Linux: frameless window
// with app-drawn traffic lights (the maintainer's decision), unless the user
// turns on "Use system title bar". Windows keeps its native frame.
// The layout is fixed at window creation, so changing the setting needs a
// restart.
const CHROME = (() => {
  const linuxCustom = process.platform === 'linux' && settings.get('useSystemTitleBar', false) !== true;
  if (process.platform === 'darwin') return { kind: 'mac', sidebar: 76, titleBar: 38, radius: 0 };
  if (linuxCustom) return { kind: 'custom', sidebar: 76, titleBar: 38, radius: 10 };
  return { kind: 'system', sidebar: 60, titleBar: 0, radius: 0 };
})();

let findBarOpen = false;
let tray = null;
let trayContextMenu = null;
let settingsWindow = null;
let updateWindow = null;
let notificationManager;
let searchService;
let prefixSearchWindow = null; 
let launchedHidden = process.argv.includes('--hidden') || process.argv.includes('--start-minimized');
let layoutCheckInterval;

let autoStartEnabled = settings.get('autoStartEnabled', false);

let originalClipboardContent = '';

let lastUpdateCheck = 0;
let shortcutsRegistered = false;
const UPDATE_CHECK_INTERVAL = 12 * 60 * 60 * 1000; // Check twice per day (every 12 hours)

// app.setLoginItemSettings() is a no-op on Linux, so the Settings toggle never
// did anything there. Use an XDG autostart entry instead.
//
// An entry that already exists and was not written by the app is left alone
// when enabling: it may launch the app through a wrapper (for example a script
// that adds command-line flags), and overwriting it would silently change how
// the app starts. Disabling removes the entry either way, because that is what
// the user asked for.

function linuxAutoStartPath() {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config');
  return path.join(configHome, 'autostart', 'simplexity-ai-app.desktop');
}

function configureLinuxAutoStart(enable) {
  const file = linuxAutoStartPath();
  if (!enable) {
    fs.rmSync(file, { force: true });
    return;
  }
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, linuxAutostart.desktopEntry(process.env, process.execPath));
}

function configureAutoStart(enable) {
  try {
    if (isMac) {
      // macOS implementation
      app.setLoginItemSettings({
        openAtLogin: enable,
        openAsHidden: true  
      });
    } else if (isWindows) {
      // Windows implementation with hidden flag
      app.setLoginItemSettings({
        openAtLogin: enable,
        path: process.execPath,
        args: ['--hidden'] 
      });
    } else if (isLinux) {
      configureLinuxAutoStart(enable);
    }
    
    // Save the setting
    settings.set('autoStartEnabled', enable);
    autoStartEnabled = enable;
    
    console.log(`Autostart ${enable ? 'enabled' : 'disabled'} (in tray mode)`);
    return true;
  } catch (error) {
    console.error('Error configuring autostart:', error);
    return false;
  }
}

// Process command line arguments for searching
function processCommandLineArgs(argv) {
  const searchArg = argv.find(arg => 
    arg.startsWith('--search-text=') || 
    arg.startsWith('--explain=') || 
    arg.startsWith('--meaning=')
  );
  
  if (searchArg) {
    let searchText = '';
    let searchPrefix = '';
    let argType = '';
    
    if (searchArg.startsWith('--search-text=')) {
      argType = '--search-text=';
      searchText = searchArg.substring(argType.length);
    } else if (searchArg.startsWith('--explain=')) {
      argType = '--explain=';
      searchText = searchArg.substring(argType.length);
      searchPrefix = 'explain ';
    } else if (searchArg.startsWith('--meaning=')) {
      argType = '--meaning=';
      searchText = searchArg.substring(argType.length);
      searchPrefix = 'meaning of ';
    }
    
    searchText = searchText.trim();
    
    if (searchText.startsWith('"') && searchText.endsWith('"')) {
      searchText = searchText.slice(1, -1);
    }
    
    try {
      searchText = decodeURIComponent(searchText);
    } catch (e) {
      console.log('Error decoding URI component:', e);
    }
    
    console.log('Processed search text:', searchText);
    
    if (searchText) {
      return {
        formattedText: searchPrefix + searchText.trim(),
        searchUrl: `https://www.perplexity.ai/search?q=${encodeURIComponent(searchPrefix + searchText.trim())}`
      };
    }
  }
  
  return null;
}

const defaultShortcuts = isMac
  ? {
      perplexityAI: { key: 'Command+1', enabled: false },
      secondTab: { key: 'Command+2', enabled: false },
      sendToTray: { key: 'Command+Shift+W', enabled: false },
      restoreApp: { key: 'Command+Shift+T', enabled: false },
      quickSearch: { key: 'Command+Shift+P', enabled: false },
      customPrefixSearch: { key: 'Command+Shift+C', enabled: false }
    }
  : {
      perplexityAI: { key: 'Control+1', enabled: false },
      secondTab: { key: 'Control+2', enabled: false },
      sendToTray: { key: 'Alt+Shift+W', enabled: false },
      restoreApp: { key: 'Alt+Shift+Q', enabled: false },
      quickSearch: { key: 'Alt+Shift+X', enabled: false },
      customPrefixSearch: { key: 'Alt+Shift+D', enabled: false }
    };

let shortcuts = settings.get('shortcuts', defaultShortcuts);

function ensureShortcutsFormat() {
  let updated = false;
  for (const [key, value] of Object.entries(shortcuts)) {
    if (typeof value === 'string') {
      shortcuts[key] = {
        key: value,
        enabled: false 
      };
      updated = true;
    }
  }
  
  if (updated) {
    settings.set('shortcuts', shortcuts);
  }
  
  let hasAddedShortcuts = false;
  for (const [key, value] of Object.entries(defaultShortcuts)) {
    if (!shortcuts[key]) {
      shortcuts[key] = { ...value };
      hasAddedShortcuts = true;
    }
  }

  if (hasAddedShortcuts) {
    settings.set('shortcuts', shortcuts);
  }

  const validShortcutKeys = Object.keys(defaultShortcuts);
  let hasRemovedShortcuts = false;
  
  for (const key of Object.keys(shortcuts)) {
    if (!validShortcutKeys.includes(key)) {
      delete shortcuts[key];
      hasRemovedShortcuts = true;
    }
  }
  
  if (hasRemovedShortcuts) {
    settings.set('shortcuts', shortcuts);
  }
}

ensureShortcutsFormat();

// Shortcuts come in two kinds. restoreApp, quickSearch and customPrefixSearch
// exist to be pressed while another app has focus, so they are registered as
// global shortcuts (on Wayland through the desktop's GlobalShortcuts portal).
// The others act on the window itself and use plain keys like Ctrl+1 that other
// apps need, so they are handled as ordinary key presses inside the window
// (see handleWindowShortcut) and never registered globally. Toggling them on
// every focus change used to re-register with the portal each time.
const BACKGROUND_SHORTCUTS = new Set(['restoreApp', 'quickSearch', 'customPrefixSearch']);

const shortcutActions = {
  perplexityAI: () => switchView('tab1'),
  secondTab: () => switchView('tab2'),
  sendToTray: () => mainWindow.hide(),
  restoreApp: () => {
    // Also bring the window forward when it is open but behind other windows.
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    setTimeout(() => adjustViewBounds(), 100);
  },
  quickSearch: () => {
    if (searchService) {
      searchService.searchSelectedText();
    }
  },
  customPrefixSearch: () => {
    if (searchService) {
      showPrefixSearchWindow();
    }
  }
};

function shortcutEntries() {
  return Object.entries(shortcuts || {}).map(([name, data]) => ({
    name,
    key: typeof data === 'object' && data ? data.key : data,
    enabled: typeof data === 'object' && data ? data.enabled === true : false,
  })).filter((entry) => entry.enabled && entry.key && shortcutActions[entry.name]);
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  for (const entry of shortcutEntries()) {
    if (!BACKGROUND_SHORTCUTS.has(entry.name)) continue;
    try {
      if (!globalShortcut.register(entry.key, shortcutActions[entry.name])) {
        console.warn(`Shortcut ${entry.key} for ${entry.name} is taken by another app`);
      }
    } catch (error) {
      console.error(`Failed to register shortcut for ${entry.name}:`, error);
    }
  }
  shortcutsRegistered = true;
}

// While Settings is open the user may be recording a new key combination;
// a global shortcut firing in the middle of that would be confusing.
function suspendGlobalShortcuts() {
  globalShortcut.unregisterAll();
  shortcutsRegistered = false;
}

// Window-level shortcuts, checked from before-input-event of the sidebar and
// of every tab. Returns true when the key press was used.
function handleWindowShortcut(event, input) {
  if (input.type !== 'keyDown' || input.isAutoRepeat) return false;
  for (const entry of shortcutEntries()) {
    if (BACKGROUND_SHORTCUTS.has(entry.name)) continue;
    if (acceleratorMatches(entry.key, input)) {
      event.preventDefault();
      shortcutActions[entry.name]();
      return true;
    }
  }
  return false;
}

/**
 * Gets selected text directly from X11 selections
 * Uses xclip to access both primary (mouse) and clipboard selections
 * @returns {Promise<string>} The selected text or empty string if no selection
 */
function getX11SelectionText() {
  return new Promise((resolve) => {
    const { exec } = require('child_process');
    
    // Try primary selection first (mouse selection)
    exec('xclip -o -selection primary 2>/dev/null', { timeout: 1000 }, (primaryError, primaryText) => {
      if (!primaryError && primaryText && primaryText.trim()) {
        console.log('Got text from primary selection');
        resolve(primaryText.trim());
      } else {
        // Fall back to clipboard selection
        exec('xclip -o -selection clipboard 2>/dev/null', { timeout: 1000 }, (clipboardError, clipboardText) => {
          if (!clipboardError && clipboardText && clipboardText.trim()) {
            console.log('Got text from clipboard selection');
            resolve(clipboardText.trim());
          } else {
            // Last resort: Use the existing clipboard content
            const clipboardContent = clipboard.readText().trim();
            console.log('Using clipboard content as fallback', clipboardContent ? 'has content' : 'is empty');
            resolve(clipboardContent);
          }
        });
      }
    });
  });
}

function showPrefixSearchWindow() {
  originalClipboardContent = clipboard.readText();
  
  if (isLinux) {
    getX11SelectionText().then((selectedText) => {
      if (!selectedText) {
        const notification = new Notification({
          title: 'No text selected',
          body: 'Please select text before searching or install xclip: sudo pacman -S xclip'
        });
        notification.show();
        
        clipboard.writeText(originalClipboardContent);
        return;
      }
      
      createPrefixSearchWindow(selectedText);
    });
    return;
  }
  
  clipboard.writeText('');
  
  searchService.copySelectedText().then(() => {
    setTimeout(() => {
      const selectedText = clipboard.readText().trim();
      
      if (!selectedText) {
        const notification = new Notification({
          title: 'No text selected',
          body: 'Please select text before searching.'
        });
        notification.show();
        
        clipboard.writeText(originalClipboardContent);
        return;
      }
      
      createPrefixSearchWindow(selectedText);
    }, 400);
  });
}

/**
 * Creates and displays the prefix search window with the selected text
 * Extracted to a separate function for better code organization
 * @param {string} selectedText - The text that was selected by the user
 */
function createPrefixSearchWindow(selectedText) {
  if (!prefixSearchWindow || prefixSearchWindow.isDestroyed()) {
    const windowPosition = calculatePrefixWindowPosition();
    
    prefixSearchWindow = new BrowserWindow({
      width: 560,
      height: 420,
      x: windowPosition.x,
      y: windowPosition.y,
      frame: false,
      resizable: false,
      transparent: false,
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'src', 'js', 'preload', 'preload_prefix.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false, 
        devTools: false, 
        offscreen: false,
        disableBlinkFeatures: 'Accelerated2dCanvas,AcceleratedSmil'
      }
    });
    
    prefixSearchWindow.loadFile('prefix-search.html', { cache: false });
    
    prefixSearchWindow.once('ready-to-show', () => {
      prefixSearchWindow.webContents.send('set-selected-text', selectedText);
      prefixSearchWindow.show();
      prefixSearchWindow.focus();
    });
    
    prefixSearchWindow.on('blur', () => {
      if (prefixSearchWindow && !prefixSearchWindow.isDestroyed()) {
        prefixSearchWindow.close();
        
        setTimeout(() => {
          clipboard.writeText(originalClipboardContent);
        }, 500);
      }
    });
    
    prefixSearchWindow.on('closed', () => {
      setTimeout(() => {
        if (clipboard.readText() !== originalClipboardContent) {
          clipboard.writeText(originalClipboardContent);
        }
      }, 200);
    });
  } else {
    prefixSearchWindow.webContents.send('set-selected-text', selectedText);
    prefixSearchWindow.show();
    prefixSearchWindow.focus();
  }
}

function calculatePrefixWindowPosition() {
  const screenBounds = require('electron').screen.getPrimaryDisplay().workAreaSize;
  const windowBounds = mainWindow ? mainWindow.getBounds() : { x: 0, y: 0, width: 800, height: 600 };
  
  return {
    x: Math.min(Math.max(windowBounds.x + windowBounds.width / 2 - 180, 0), screenBounds.width - 360),
    y: Math.min(Math.max(windowBounds.y + windowBounds.height / 2 - 230, 0), screenBounds.height - 460)
  };
}

function startLayoutChecks() {
  if (layoutCheckInterval) {
    clearInterval(layoutCheckInterval);
  }
  
  layoutCheckInterval = setInterval(() => {
    if (mainWindow && !mainWindow.isMinimized() && mainWindow.isVisible()) {
      adjustViewBounds();
    }
  }, 120000); // Once every 2 minutes instead of every minute for better performance
}

function configureAppForBetterPerformance() {
  const disableHardwareAcceleration = settings.get('disableHardwareAcceleration', false);
  
  if (disableHardwareAcceleration) {
    app.disableHardwareAcceleration();
  }

  // Deliberately no Chromium tuning switches any more. The old set did harm:
  //  - js-flags --max-old-space-size=256 capped every renderer's JS heap at
  //    256 MB. A long Perplexity thread outgrows that, and V8 then aborts the
  //    renderer with "JavaScript heap out of memory" -- the recurring crash.
  //  - disable-gpu-compositing together with enable-zero-copy and
  //    enable-gpu-memory-buffer-compositor-resources contradict each other and
  //    are a known source of GPU-process crashes on Linux/Wayland.
  //  - num-raster-threads=1, disable-smooth-scrolling, msaa=0 and custom tile
  //    sizes made scrolling and rendering slower, not faster.
  // Chromium's defaults are tuned per machine and are the stable choice.
}

// The application menu, laid out like a Sequoia app (MACOS_UX.md, "Menus").
// On macOS it is the global menu bar; on Linux the bar stays hidden, and the
// same shortcuts are handled from before-input-event (handleStandardShortcut),
// because menu accelerators do not reach the tab views there.
function activeView() {
  return views[activeTabId] || currentView || null;
}

function zoomActiveView(delta) {
  const view = activeView();
  if (!view || view.webContents.isDestroyed()) return;
  const contents = view.webContents;
  contents.setZoomLevel(delta === 0 ? 0 : contents.getZoomLevel() + delta);
}

// "Close Window" (⌘W): a Mac app keeps running without its window. With
// "Close to Tray" on that is exactly hiding; otherwise go through the normal
// close path, which quits.
function closeMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.close();
}

function newSearch() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.show();
  switchView(DEFAULT_TAB_ID);
  const view = activeView();
  if (view) loadInView(view, tabHome(DEFAULT_TAB_ID));
}

function toggleFindBar() {
  sendToMainWindow('toggle-find-bar');
}

function quitApp() {
  app.isQuitting = true;
  app.quit();
}

function buildAppMenu() {
  const appName = 'Simplexity AI';
  const template = [];
  if (isMac) {
    template.push({
      label: appName,
      submenu: [
        { role: 'about', label: t('menu.about') },
        { type: 'separator' },
        { label: t('menu.settings'), accelerator: 'Cmd+,', click: () => openSettingsWindow() },
        { type: 'separator' },
        { role: 'services', label: t('menu.services') },
        { type: 'separator' },
        { role: 'hide', label: t('menu.hide') },
        { role: 'hideOthers', label: t('menu.hideOthers') },
        { role: 'unhide', label: t('menu.showAll') },
        { type: 'separator' },
        { label: t('menu.quitApp'), accelerator: 'Cmd+Q', click: quitApp },
      ],
    });
  }
  template.push(
    {
      label: t('menu.file'),
      submenu: [
        { label: t('menu.newSearch'), accelerator: 'CmdOrCtrl+N', click: newSearch },
        { type: 'separator' },
        { label: t('menu.closeWindow'), accelerator: 'CmdOrCtrl+W', click: closeMainWindow },
        ...(isMac ? [] : [
          { type: 'separator' },
          { label: t('menu.settings'), accelerator: 'Ctrl+,', click: () => openSettingsWindow() },
          { type: 'separator' },
          { label: t('menu.quit'), accelerator: 'Ctrl+Q', click: quitApp },
        ]),
      ],
    },
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'undo', label: t('menu.undo') },
        { role: 'redo', label: t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: t('menu.cut') },
        { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') },
        ...(isMac ? [{ role: 'pasteAndMatchStyle', label: t('menu.pasteMatch') }] : []),
        { role: 'selectAll', label: t('menu.selectAll') },
        { type: 'separator' },
        { label: t('menu.find'), accelerator: 'CmdOrCtrl+F', click: toggleFindBar },
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        { label: t('menu.reload'), accelerator: 'CmdOrCtrl+R', click: () => switchView('refresh') },
        { type: 'separator' },
        { label: t('menu.actualSize'), accelerator: 'CmdOrCtrl+0', click: () => zoomActiveView(0) },
        { label: t('menu.zoomIn'), accelerator: 'CmdOrCtrl+=', click: () => zoomActiveView(0.5) },
        { label: t('menu.zoomOut'), accelerator: 'CmdOrCtrl+-', click: () => zoomActiveView(-0.5) },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('menu.fullScreen') },
      ],
    },
    {
      label: t('menu.window'),
      submenu: [
        { role: 'minimize', label: t('menu.minimize') },
        { role: 'zoom', label: t('menu.zoom') },
        { type: 'separator' },
        { label: t('menu.search'), accelerator: 'CmdOrCtrl+1', click: () => switchView('tab1') },
        { label: t('menu.secondTab'), accelerator: 'CmdOrCtrl+2', click: () => switchView('tab2') },
        ...(isMac ? [{ type: 'separator' }, { role: 'front', label: t('menu.front') }] : []),
      ],
    },
    {
      role: 'help',
      label: t('menu.help'),
      submenu: [
        { label: t('menu.github'), click: () => openExternalSafe(`https://github.com/${UPDATE_REPO}`) },
        { label: t('menu.releaseNotes'), click: () => openExternalSafe(`https://github.com/${UPDATE_REPO}/releases`) },
        { label: t('menu.reportIssue'), click: () => openExternalSafe(`https://github.com/${UPDATE_REPO}/issues`) },
        { type: 'separator' },
        { label: t('menu.supportOriginal'), click: () => openExternalSafe('https://donate.inulute.com') },
      ],
    },
  );
  return Menu.buildFromTemplate(template);
}

// Standard shortcuts that the menu cannot deliver on Linux (see above).
// Returns true when the key press was used. macOS gets them from the menu bar.
const STANDARD_SHORTCUTS = [
  ['CmdOrCtrl+,', () => openSettingsWindow()],
  ['CmdOrCtrl+N', newSearch],
  ['CmdOrCtrl+W', closeMainWindow],
  ['CmdOrCtrl+Q', quitApp],
  ['CmdOrCtrl+R', () => switchView('refresh')],
  ['F5', () => switchView('refresh')],
  ['F11', () => mainWindow && mainWindow.setFullScreen(!mainWindow.isFullScreen())],
];

function handleStandardShortcut(event, input) {
  if (isMac || input.type !== 'keyDown' || input.isAutoRepeat) return false;
  for (const [accelerator, action] of STANDARD_SHORTCUTS) {
    if (acceleratorMatches(accelerator, input)) {
      event.preventDefault();
      action();
      return true;
    }
  }
  return false;
}

function createWindow() {
  let mainWindowState = windowStateKeeper({
    defaultWidth: 1200,
    defaultHeight: 800
  });

  mainWindow = new BrowserWindow({
    x: mainWindowState.x,
    y: mainWindowState.y,
    width: mainWindowState.width,
    height: mainWindowState.height,
    show: !launchedHidden, // Don't show if launched with --hidden flag
    webPreferences: {
      preload: path.join(__dirname, 'src', 'js', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      disableBlinkFeatures: 'Accelerated2dCanvas,AcceleratedSmil',
      enableBlinkFeatures: 'PaintHolding',
      backgroundThrottling: true
    },
    minWidth: 640,
    minHeight: 480,
    ...windowChromeOptions(),
  });

  mainWindowState.manage(mainWindow);

  for (const event of ['focus', 'blur', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore']) {
    mainWindow.on(event, () => {
      sendWindowState();
      adjustViewBounds();
    });
  }

  // Application menu with Find and Zoom accelerators (menu bar hidden, accelerators still work)
  Menu.setApplicationMenu(buildAppMenu());
  mainWindow.setMenuBarVisibility(false);

  mainWindow.loadFile('index.html').catch(console.error);

  // Window shortcuts (Ctrl+1 and so on) also work while the sidebar has focus.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (handleWindowShortcut(event, input)) return;
    handleStandardShortcut(event, input);
  });

  let sidebarLoadedOnce = false;
  mainWindow.webContents.on('did-finish-load', () => {
    notificationManager.updateBadge();
    if (activeTabId) sendToMainWindow('active-tab', activeTabId);
    sendWindowState();

    // After a sidebar renderer crash index.html reloads; keep the tabs that
    // already exist instead of redoing the whole startup sequence.
    if (sidebarLoadedOnce) {
      switchView(views[activeTabId] ? activeTabId : DEFAULT_TAB_ID);
      return;
    }
    sidebarLoadedOnce = true;

    if (!launchedHidden) {
      mainWindow.show();
    }
    registerShortcuts();
    loadDefaultAI();
    checkForUpdates();

    notificationManager.checkForNotifications();

    configureAutoStart(autoStartEnabled);
  });

  let resizeTimeout = null;
  mainWindow.on('resize', () => {
    if (resizeTimeout) clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => adjustViewBounds(), 200);
  });

  mainWindow.on('focus', () => {
    setTimeout(() => adjustViewBounds(), 200);
  });

  mainWindow.on('restore', () => {
    setTimeout(() => adjustViewBounds(), 200);
  });

  mainWindow.on('show', () => {
    setTimeout(() => adjustViewBounds(), 200);
    startLayoutChecks();
    // Toggling the window from a hotkey is the case in #46: the app reappears
    // and the caret should be ready to type, not on the sidebar.
    if (!settingsWindow) setTimeout(focusComposer, 250);
  });

  mainWindow.on('close', (event) => {
    if (app.isQuitting) {
      return;
    }

    const closeToTray = settings.get('closeToTray', true);

    if (closeToTray) {
      event.preventDefault();
      mainWindow.hide();

      if (!settings.get('hasShownTrayNotification', false)) {
        const notification = new Notification({
          title: 'SimplexityAI',
          body: 'Application is now running in the system tray'
        });
        notification.show();
        settings.set('hasShownTrayNotification', true);
      }
    } else {
      app.isQuitting = true;
    }
  });
  
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('Sidebar renderer gone:', details.reason, details.exitCode);
    if (details.reason !== 'clean-exit' && !app.isQuitting && !mainWindow.isDestroyed()) {
      // index.html reloads, and its did-finish-load re-attaches the active view.
      setTimeout(() => {
        if (!mainWindow.isDestroyed()) mainWindow.webContents.reload();
      }, 1000);
    }
  });

  notificationManager = new NotificationManager(mainWindow);

  searchService = new SearchService(mainWindow, switchView);
}

app.on('before-quit', () => {
  app.isQuitting = true;
  if (layoutCheckInterval) {
    clearInterval(layoutCheckInterval);
  }
});

// `defaultAI` now stores a tab id rather than a URL. Older installs may hold a
// URL, including the dead labs.perplexity.ai destination (it 301s to
// playground.perplexity.ai and then to the generic www.perplexity.ai homepage),
// so map any legacy value onto a real tab and persist the migration.
function normalizeDefaultAI(value) {
  if (isTabId(value)) return value;

  if (typeof value === 'string' && value.includes('labs.perplexity.ai')) {
    settings.set('defaultAI', DEFAULT_TAB_ID);
    return DEFAULT_TAB_ID;
  }

  if (typeof value === 'string' && value.startsWith('http')) {
    settings.set('defaultAI', DEFAULT_TAB_ID);
    return DEFAULT_TAB_ID;
  }

  return DEFAULT_TAB_ID;
}

function loadDefaultAI() {
  switchView(normalizeDefaultAI(settings.get('defaultAI', DEFAULT_TAB_ID)));
}

function adjustViewBounds() {
  if (currentView && mainWindow) {
    const bounds = mainWindow.getContentBounds();
    const sidebarWidth = CHROME.sidebar;
    const titleBar = mainWindow.isFullScreen() ? 0 : CHROME.titleBar;
    const top = titleBar + (findBarOpen ? 36 : 0);

    const viewWidth = Math.max(bounds.width - sidebarWidth, 400);
    const viewHeight = Math.max(bounds.height - top, 300);

    currentView.setBounds({
      x: sidebarWidth,
      y: top,
      width: viewWidth,
      height: viewHeight,
    });

    if (process.platform === 'win32' && mainWindow.isVisible() && !mainWindow.isMinimized()) {
      mainWindow.webContents.invalidate();
    }
  }
}

// electron-store re-reads config.json from disk on every get(), and these are
// read on every tab switch, so keep them in memory and only write on change.
let storedTabUrls = settings.get('tabUrls', {});
if (!storedTabUrls || typeof storedTabUrls !== 'object') storedTabUrls = {};
let restoreLastSession = settings.get('restoreLastSession', true) === true;

// The page each open tab is on right now, updated on every navigation without
// the debounce that guards the disk write. Crash recovery and memory trimming
// reload this, so they return to the thread the user was reading even when
// "restore last session" is off or the last write is a moment behind.
const liveTabUrls = {};

function rememberTabUrl(tabId, url) {
  if (!isTabId(tabId) || !isRestorableUrl(url)) return;
  if (storedTabUrls[tabId] === url) return;
  storedTabUrls = { ...storedTabUrls, [tabId]: url };
  settings.set('tabUrls', storedTabUrls);
}

function restoredTabUrl(tabId) {
  if (!restoreLastSession) return tabHome(tabId);
  return isRestorableUrl(storedTabUrls[tabId]) ? storedTabUrls[tabId] : tabHome(tabId);
}

function recoveryTabUrl(tabId) {
  return isRestorableUrl(liveTabUrls[tabId]) ? liveTabUrls[tabId] : restoredTabUrl(tabId);
}

// Issue #46: every focus() call in this file targets mainWindow, which is the
// sidebar renderer, so opening the app parked the caret on the sidebar links
// and Tab could not reach the page. Focus the BrowserView and put the caret in
// the composer instead. Selectors are tried in order because Perplexity's
// markup changes; if none match we still leave focus on the page rather than
// the sidebar, which is already the improvement being asked for.
function focusComposer() {
  const view = views[activeTabId] || currentView;
  if (!view || view.webContents.isDestroyed()) return;

  view.webContents.focus();
  view.webContents.executeJavaScript(`
    (function focusComposer() {
      const selectors = [
        'textarea:not([readonly]):not([disabled])',
        'div[contenteditable="true"]',
        'input[type="search"]:not([readonly]):not([disabled])'
      ];
      for (const selector of selectors) {
        for (const el of document.querySelectorAll(selector)) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            el.focus();
            if (typeof el.setSelectionRange === 'function' && typeof el.value === 'string') {
              el.setSelectionRange(el.value.length, el.value.length);
            }
            return true;
          }
        }
      }
      return false;
    })();
  `).catch(() => {});
}

// electron-store re-reads and re-parses config.json from disk on every get().
// This is checked on every Enter keypress, so keep it in memory instead.
let ctrlEnterToSend = settings.get('ctrlEnterToSend', false);
// Whether a multi-line editor (textarea or contenteditable) has focus in a
// tab, keyed by webContents id. Set by preload_inject.js; used by the
// Ctrl+Enter to Send handler so it never touches Enter anywhere else.
const editorFocused = new Map();
ipcMain.on('editor-focus-changed', (event, focused) => {
  const id = event.sender.id;
  if (!editorFocused.has(id)) {
    event.sender.once('destroyed', () => editorFocused.delete(id));
  }
  editorFocused.set(id, focused === true);
});

function isCtrlEnterToSendEnabled() {
  return ctrlEnterToSend;
}

// Accepts a tab id ('tab1' / 'tab2'), 'refresh', 'search:<query>', or a plain
// URL. Tab ids switch between the persistent tabs; anything that navigates
// (quick search, the donate link) is loaded into whichever tab is active, the
// same way a browser opens a link in the current tab.
function switchView(target) {
  if (target === 'refresh') {
    const activeView = views[activeTabId] || currentView;
    if (activeView) {
      const home = tabHome(activeTabId);
      console.log(`Refreshing ${activeTabId} to base URL: ${home}`);
      loadInView(activeView, home);
    }
    return;
  }

  let tabId;
  let navigateTo = null;

  if (isTabId(target)) {
    tabId = target;
  } else if (typeof target === 'string' && target.startsWith('search:')) {
    const searchQuery = target.substring(7).trim();
    tabId = activeTabId;
    navigateTo = searchQuery
      ? `https://www.perplexity.ai/search?q=${encodeURIComponent(searchQuery)}`
      : tabHome(tabId);
  } else if (typeof target === 'string' && target.startsWith('http')) {
    tabId = activeTabId;
    navigateTo = target;
  } else {
    tabId = DEFAULT_TAB_ID;
  }

  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (currentView) {
    mainWindow.contentView.removeChildView(currentView);
  }

  // No eviction here any more. `views` holds exactly the fixed set of tabs, so
  // the old maxCachedViews sweep could only ever destroy a live tab.
  if (views[tabId]) {
    currentView = views[tabId];
    activeTabId = tabId;
    if (navigateTo) {
      loadInView(currentView, navigateTo);
    } else if (currentView.webContents.isCrashed()) {
      // Crash recovery gives up after repeated crashes; coming back to the
      // tab is a clear sign the user wants it again, so try once more.
      loadInView(currentView, recoveryTabUrl(tabId));
    }
  } else {
    // WebContentsView replaces the deprecated BrowserView API.
    currentView = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        preload: path.join(__dirname, 'src', 'js', 'preload', 'preload_inject.js'),
        backgroundThrottling: true,
        // The inject preload only needs ipcRenderer, which sandboxed preloads
        // still get. The sandbox keeps a misbehaving page contained.
        sandbox: true,
        spellcheck: true,
        enableWebSQL: false,
      },
    });
    currentView.setBackgroundColor(appearance().content);

    // The old no-op webRequest.onBeforeSendHeaders hook is gone: it passed
    // every single network request through the main process for nothing.

    loadInView(currentView, navigateTo || restoredTabUrl(tabId));
    views[tabId] = currentView;
    activeTabId = tabId;

    // Context menu with spell check, copy link, and standard editing
    const viewRef = currentView;

    // Track the URL of *this* view. This used to read the global currentView,
    // so a background tab finishing a navigation saved the other tab's URL.
    // Writes are debounced: Perplexity updates the URL in-page constantly and
    // every settings.set rewrites the whole config file synchronously.
    const trackedTabId = tabId;
    let trackTimer = null;
    const track = () => {
      if (!viewRef.webContents.isDestroyed()) {
        liveTabUrls[trackedTabId] = viewRef.webContents.getURL();
      }
      clearTimeout(trackTimer);
      trackTimer = setTimeout(() => {
        if (!viewRef.webContents.isDestroyed()) {
          rememberTabUrl(trackedTabId, viewRef.webContents.getURL());
        }
      }, 2000);
    };
    viewRef.webContents.on('did-navigate', track);
    viewRef.webContents.on('did-navigate-in-page', track);

    viewRef.webContents.setWindowOpenHandler(({ url }) => {
      openExternalSafe(url);
      return { action: 'deny' };
    });

    attachCrashRecovery(viewRef, trackedTabId);
    viewRef.webContents.on('context-menu', (event, params) => {
      const menuItems = [];

      // Spell check suggestions first (most actionable)
      if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
        for (const suggestion of params.dictionarySuggestions) {
          menuItems.push({
            label: suggestion,
            click: () => viewRef.webContents.replaceMisspelling(suggestion)
          });
        }
        menuItems.push({ type: 'separator' });
      }

      if (params.misspelledWord) {
        menuItems.push({
          label: t('context.addToDictionary'),
          click: () => viewRef.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
        });
        menuItems.push({ type: 'separator' });
      }

      // Only show editing options that are actually available
      if (params.editFlags.canCut) {
        menuItems.push({ label: t('menu.cut'), role: 'cut' });
      }
      if (params.selectionText.trim().length > 0) {
        menuItems.push({ label: t('menu.copy'), role: 'copy' });
      }
      if (params.editFlags.canPaste) {
        menuItems.push({ label: t('menu.paste'), role: 'paste' });
      }
      if (params.editFlags.canSelectAll) {
        menuItems.push({ label: t('menu.selectAll'), role: 'selectAll' });
      }

      // Copy Link (only visible when right-clicking a link)
      if (params.linkURL) {
        if (menuItems.length > 0) {
          menuItems.push({ type: 'separator' });
        }
        menuItems.push({
          label: t('context.copyLink'),
          click: () => clipboard.writeText(params.linkURL)
        });
      }

      if (menuItems.length > 0) {
        const menu = Menu.buildFromTemplate(menuItems);
        menu.popup(mainWindow);
      }
    });

    // Forward find-in-page results to the main window renderer
    viewRef.webContents.on('found-in-page', (event, result) => {
      sendToMainWindow('find-result', {
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches
      });
    });

    // Intercept keyboard shortcuts at the BrowserView level before the website can handle them
    let sendingEnter = false;
    viewRef.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (handleWindowShortcut(event, input)) return;
      if (handleStandardShortcut(event, input)) return;

      const key = input.key.toLowerCase();

      // Ctrl+Enter to Send. Only applies while a multi-line editor has focus
      // (reported by preload_inject.js) and no IME composition is running.
      // It used to swallow every plain Enter and then insert a newline only
      // into a <textarea>, so Enter did nothing in inputs, on buttons, in a
      // contenteditable composer, or when committing CJK input.
      if (key === 'enter' && isCtrlEnterToSendEnabled() && !sendingEnter
          && !input.isComposing && editorFocused.get(viewRef.webContents.id) === true) {
        const mod = process.platform === 'darwin' ? input.meta : input.control;
        if (input.shift) return; // Shift+Enter is already a newline

        event.preventDefault();
        // Synthetic events pass through this handler synchronously, so the
        // flag keeps them from being intercepted again. Ctrl/Cmd+Enter is
        // replayed as a plain Enter (submit); plain Enter as Shift+Enter
        // (newline), which every Perplexity editor already understands.
        const modifiers = mod ? [] : ['shift'];
        sendingEnter = true;
        try {
          viewRef.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers });
          viewRef.webContents.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
          viewRef.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers });
        } finally {
          sendingEnter = false;
        }
        return;
      }

      // Escape → close find bar if open
      if (key === 'escape' && findBarOpen) {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('toggle-find-bar');
        }
        return;
      }

      const mod = process.platform === 'darwin' ? input.meta : input.control;
      if (!mod) return;

      // Ctrl/Cmd+F → toggle find bar
      if (key === 'f' && !input.alt && !input.shift) {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('toggle-find-bar');
        }
        return;
      }

      // Ctrl/Cmd+= or Ctrl/Cmd+Shift+= → zoom in
      if (key === '=' || key === '+') {
        event.preventDefault();
        const current = viewRef.webContents.getZoomLevel();
        viewRef.webContents.setZoomLevel(current + 0.5);
        return;
      }

      // Ctrl/Cmd+- → zoom out
      if (key === '-') {
        event.preventDefault();
        const current = viewRef.webContents.getZoomLevel();
        viewRef.webContents.setZoomLevel(current - 0.5);
        return;
      }

      // Ctrl/Cmd+0 → reset zoom
      if (key === '0') {
        event.preventDefault();
        viewRef.webContents.setZoomLevel(0);
        return;
      }
    });

    viewRef.webContents.on('did-finish-load', () => {
      // The page owns focus from here; without this the sidebar keeps it.
      if (views[activeTabId] === viewRef) setTimeout(focusComposer, 150);

      viewRef.webContents.executeJavaScript(`
        (function removeNagScreens() {
          const nagScreenSelectors = [
            'div.max-w-\\\\[400px\\\\].rounded-xl',
            'div.rounded-lg.p-md.animate-in.fade-in',
            'div.flex.items-center.gap-sm',
          ];
          nagScreenSelectors.forEach((selector) => {
            document.querySelectorAll(selector).forEach((el) => el.remove());
          });

          // Add CSS to optimize rendering performance
          const style = document.createElement('style');
          style.textContent = 'img { will-change: auto !important; } .will-change-transform { will-change: auto !important; }';
          document.head.appendChild(style);
        })();
      `).catch(() => {});

    });

    viewRef.webContents.on('did-start-loading', () => {
      if (views[activeTabId] === viewRef) sendToMainWindow('page-loading', true);
    });

    viewRef.webContents.on('page-title-updated', (_event, title) => {
      if (views[activeTabId] === viewRef) sendToMainWindow('page-title', title);
    });

    viewRef.webContents.on('did-stop-loading', () => {
      if (views[activeTabId] === viewRef) sendToMainWindow('page-loading', false);
    });
  }

  mainWindow.contentView.addChildView(currentView);
  adjustViewBounds();
  sendToMainWindow('active-tab', activeTabId);
  sendWindowState();
  sendToMainWindow('page-title', currentView.webContents.getTitle());
  // Switching tabs should hand the caret to the page you switched to. A new
  // view has not loaded yet, so did-finish-load covers that case instead.
  if (!currentView.webContents.isLoading()) setTimeout(focusComposer, 50);
}

// loadURL rejects on every aborted navigation (redirects, a newer loadURL, a
// user clicking away). Unhandled, each of those became a rejected promise.
function loadInView(view, url) {
  if (!view || view.webContents.isDestroyed()) return;
  view.webContents.loadURL(url).catch((err) => {
    if (err && err.code !== 'ERR_ABORTED') {
      console.error(`Failed to load ${url}:`, err.message || err);
    }
  });
}

// A crashed or killed page used to leave a blank, dead tab until the app was
// restarted. Reload it instead, but back off if it keeps dying so a page that
// crashes on load cannot spin in a tight reload loop.
function attachCrashRecovery(view, tabId) {
  const crashTimes = [];

  view.webContents.on('render-process-gone', (event, details) => {
    console.error(`Tab ${tabId} renderer gone: ${details.reason} (exit code ${details.exitCode})`);
    if (details.reason === 'clean-exit' || app.isQuitting) return;

    const now = Date.now();
    crashTimes.push(now);
    while (crashTimes.length && now - crashTimes[0] > 5 * 60 * 1000) crashTimes.shift();

    if (crashTimes.length > 3) {
      console.error(`Tab ${tabId} crashed ${crashTimes.length} times in 5 minutes; not reloading automatically.`);
      sendToMainWindow('page-loading', false);
      return;
    }

    const delay = 1000 * crashTimes.length;
    setTimeout(() => {
      if (view.webContents.isDestroyed()) return;
      // Reload the last good URL rather than whatever was mid-flight.
      loadInView(view, recoveryTabUrl(tabId));
    }, delay);
  });

  view.webContents.on('unresponsive', () => {
    console.warn(`Tab ${tabId} became unresponsive`);
  });
  view.webContents.on('responsive', () => {
    console.warn(`Tab ${tabId} is responsive again`);
  });
}

// Perplexity's page keeps growing over a long session (the app often lives in
// the tray for many hours). Now that the artificial heap cap is gone a tab can
// no longer hit an early OOM, but it can still push the system into swap.
// Every 10 minutes, reload any tab whose renderer has grown past the limit --
// but only while the user cannot see it (other tab active, or window hidden or
// minimised) and it is not mid-load, so nobody loses what they are looking at.
// Both can be overridden from the environment for testing or tuning.
const TAB_MEMORY_LIMIT_KB = (Number(process.env.SIMPLEXITY_TAB_MEMORY_LIMIT_MB) || 2048) * 1024;
const MEMORY_CHECK_INTERVAL = (Number(process.env.SIMPLEXITY_MEMORY_CHECK_SECONDS) || 600) * 1000;

function trimIdleTabs() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const windowVisible = mainWindow.isVisible() && !mainWindow.isMinimized();
  const memoryByPid = new Map(
    app.getAppMetrics().map((metric) => [metric.pid, metric.memory.workingSetSize])
  );

  for (const [tabId, view] of Object.entries(views)) {
    const contents = view && view.webContents;
    if (!contents || contents.isDestroyed() || contents.isLoading()) continue;
    if (windowVisible && tabId === activeTabId) continue;

    const usedKb = memoryByPid.get(contents.getOSProcessId());
    if (usedKb && usedKb > TAB_MEMORY_LIMIT_KB) {
      console.warn(`Tab ${tabId} uses ${Math.round(usedKb / 1024)} MB while hidden; reloading to free memory`);
      loadInView(view, recoveryTabUrl(tabId));
    }
  }
}

app.whenReady().then(() => {
  setInterval(trimIdleTabs, MEMORY_CHECK_INTERVAL);
  // macOS "About Simplexity AI" panel (the version used to sit in the sidebar).
  app.setAboutPanelOptions({
    applicationName: 'Simplexity AI',
    applicationVersion: app.getVersion(),
    copyright: 'Unofficial Perplexity desktop app. GPL-3.0. Fork of inulute/simplexity-ai-app.',
    website: 'https://github.com/0n113/simplexity-ai-app',
  });
});

app.on('child-process-gone', (event, details) => {
  if (details.reason !== 'clean-exit') {
    console.error(`Child process gone: ${details.type} ${details.reason} (exit code ${details.exitCode})`);
  }
});

function linuxTrayIcon() {
  const shade = nativeTheme.shouldUseDarkColors ? 'white' : 'black';
  const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icons', 'tray', `mono-${shade}-64.png`));
  return image.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'icons', 'png', 'favicon.png')).resize({ width: 64, height: 64 }) : image;
}

nativeTheme.on('updated', () => {
  if (isLinux && tray && !tray.isDestroyed()) tray.setImage(linuxTrayIcon());
});

function createTray() {
  let iconPath;

  if (isWindows) {
    iconPath = path.join(__dirname, 'assets', 'icons', 'win', 'icon.ico');
  } else {
    // favicon.icns only carries an "ic10" (1024px) representation, which
    // nativeImage cannot decode -- it returns an empty image and `new Tray()`
    // throws, leaving macOS with no tray icon at all. Use the PNG instead.
    iconPath = path.join(__dirname, 'assets', 'icons', 'png', 'favicon.png');
  }

  if (!fs.existsSync(iconPath)) {
    console.error(`Tray icon not found at path: ${iconPath}`);
    return;
  }

  try {
    let trayIcon = iconPath;
    if (isMac) {
      // Menu bar extra: a monochrome template image (black + alpha, 16 pt with
      // an @2x file next to it). macOS tints it for light and dark menu bars.
      trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icons', 'tray', 'trayTemplate.png'));
      trayIcon.setTemplateImage(true);
    } else if (isLinux) {
      // A monochrome, symbolic icon like the rest of the panel/menu bar, light
      // on a dark panel and dark on a light one. 64 px stays sharp at the
      // fractional scales of the maintainer's screens (1.6 and 0.95) and costs
      // nothing like the 1058 px PNG did (~240 MB, see release notes 5.3.0).
      trayIcon = linuxTrayIcon();
    }
    tray = new Tray(trayIcon);
    tray.setToolTip('SimplexityAI');

    // The labels "Show App", "Quick Search" and "Quit" are part of the bridge
    // contract: the maintainer's ai-dev-tray finds these items by label over
    // the StatusNotifierItem menu (agents/CONTEXT.md). Keep them as they are.
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show App',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
            setTimeout(() => adjustViewBounds(), 100);
          }
        }
      },
      {
        label: 'Quick Search',
        click: () => {
          if (searchService) {
            searchService.searchSelectedText();
          }
        }
      },
      { type: 'separator' },
      { label: 'Settings…', click: () => openSettingsWindow() },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          app.isQuitting = true;
          app.quit();
        }
      }
    ]);

    trayContextMenu = contextMenu;
    tray.setContextMenu(contextMenu);
    
    tray.on('click', () => {
      if (mainWindow && (mainWindow.isMinimized() || !mainWindow.isVisible())) {
        mainWindow.show();
        setTimeout(() => adjustViewBounds(), 100);
      }
      mainWindow?.focus();
    });

  } catch (error) {
    console.error('Failed to create tray:', error);
  }
}

ipcMain.on('remind-tomorrow-update', () => {
  const almostOneDayAgo = Date.now() - (23 * 60 * 60 * 1000);
  lastUpdateCheck = almostOneDayAgo;
  settings.set('lastUpdateCheck', lastUpdateCheck);
  
  console.log('Update reminder scheduled for tomorrow');
  
  if (updateWindow) {
    updateWindow.close();
    updateWindow = null;
  }
});

// Updates come from this fork, not from inulute/simplexity-ai-app: an upstream
// release would offer a build without the fork's stability fixes. The link
// goes to the releases list because the fork may not have published one yet.
const UPDATE_REPO = '0n113/simplexity-ai-app';

ipcMain.on('download-update', () => {
  const downloadUrl = `https://github.com/${UPDATE_REPO}/releases`;
  
  shell.openExternal(downloadUrl);
  
  // Close the update window
  if (updateWindow) {
    updateWindow.close();
    updateWindow = null;
  }
});

function checkForUpdates() {
  const currentTime = Date.now();
  
  if (lastUpdateCheck !== 0 && (currentTime - lastUpdateCheck < UPDATE_CHECK_INTERVAL)) {
    console.log('Skipping update check - checked recently');
    return;
  }
  
  const currentVersion = app.getVersion();
  console.log(`Checking for updates. Current version: ${currentVersion}`);
  
  const randomDelay = Math.floor(Math.random() * 5000); 
  setTimeout(() => performUpdateCheck(currentVersion, 0), randomDelay);
}

function performUpdateCheck(currentVersion, retryCount) {
  const maxRetries = 3;
  
  const timestamp = Date.now();
  const url = `https://raw.githubusercontent.com/${UPDATE_REPO}/main/package.json?_=${timestamp}`;
  
  const request = net.request({
    url: url,
    method: 'GET'
  });
  
  request.setHeader('User-Agent', `SimplexityAIDesktop/${currentVersion}`);
  
  let timeoutId = setTimeout(() => {
    console.error('Update check timed out');
    request.abort();
    
    if (retryCount < maxRetries) {
      const backoffTime = Math.pow(2, retryCount) * 3000; 
      console.log(`Retrying update check after ${backoffTime}ms (attempt ${retryCount + 1}/${maxRetries})`);
      setTimeout(() => performUpdateCheck(currentVersion, retryCount + 1), backoffTime);
    }
  }, 15000); 
  request.on('response', (response) => {
    clearTimeout(timeoutId);
    
    if (response.statusCode === 429) {
      console.log('Rate limited while checking for updates. Will try again later.');
      return;
    }
    
    if (response.statusCode !== 200) {
      console.error(`Failed to check for updates: HTTP ${response.statusCode}`);
      
      if (retryCount < maxRetries) {
        const backoffTime = Math.pow(2, retryCount) * 3000; // Exponential backoff
        console.log(`Retrying update check after ${backoffTime}ms (attempt ${retryCount + 1}/${maxRetries})`);
        setTimeout(() => performUpdateCheck(currentVersion, retryCount + 1), backoffTime);
      }
      return;
    }
    
    let body = '';
    response.on('data', (chunk) => (body += chunk));
    response.on('end', () => {
      try {
        const data = JSON.parse(body);
        const latestVersion = data.version;
        console.log(`Latest version: ${latestVersion}, Current version: ${currentVersion}`);

        lastUpdateCheck = Date.now();
        
        settings.set('lastUpdateCheck', lastUpdateCheck);

        if (compareVersions(latestVersion, currentVersion) === 1) {
          showUpdateWindow(latestVersion);
        }
      } catch (error) {
        console.error('Error parsing latest version:', error);
      }
    });
  });
  
  request.on('error', (error) => {
    clearTimeout(timeoutId);
    console.error('Error checking for updates:', error);
    
    if (retryCount < maxRetries) {
      const backoffTime = Math.pow(2, retryCount) * 3000; // Exponential backoff
      console.log(`Retrying update check after ${backoffTime}ms (attempt ${retryCount + 1}/${maxRetries})`);
      setTimeout(() => performUpdateCheck(currentVersion, retryCount + 1), backoffTime);
    }
  });
  
  request.end();
}


function showUpdateWindow(latestVersion) {
  if (updateWindow) return;

  updateWindow = new BrowserWindow({
    width: 550,
    height: 520,
    parent: mainWindow,
    modal: true,
    show: false,
    frame: false,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'src', 'js', 'preload', 'preload_update.js'),
      contextIsolation: true,
      nodeIntegration: false,
      disableBlinkFeatures: 'Accelerated2dCanvas'
    },
  });

  updateWindow.loadFile('update.html');

  updateWindow.once('ready-to-show', () => {
    updateWindow.webContents.send('latest-version', latestVersion);
    updateWindow.show();
  });

  updateWindow.on('closed', () => {
    updateWindow = null;
  });
}

// Called when Settings closes: register again if Settings suspended the
// shortcuts or changed them. Each registration goes through the desktop portal
// on Wayland, so it is skipped when nothing changed.
function reattachShortcuts() {
  if (!settingsWindow && !shortcutsRegistered) registerShortcuts();
}

app.on('second-instance', (event, commandLine, workingDirectory) => {
  console.log('Second instance detected with args:', commandLine);
  
  const searchInfo = processCommandLineArgs(commandLine);
  
  if (searchInfo) {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      
      setTimeout(() => adjustViewBounds(), 100);
    }
    
    setTimeout(() => {
      switchView(searchInfo.searchUrl);
    }, 100);
  } else {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      
      setTimeout(() => adjustViewBounds(), 100);
    }
  }
});

// App-drawn traffic lights (Linux). Green = full screen in its own Space, as
// in Sequoia and in the p16 KWin; Option/Alt+click on green = zoom.
ipcMain.on('window-control', (event, action) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  if (action === 'close') mainWindow.close();
  else if (action === 'minimize') mainWindow.minimize();
  else if (action === 'fullscreen') mainWindow.setFullScreen(!mainWindow.isFullScreen());
  else if (action === 'zoom') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
});

ipcMain.on('get-shortcuts', (event) => {
  event.sender.send('shortcuts', shortcuts);
});

ipcMain.on('set-shortcuts', (event, newShortcuts) => {
  shortcuts = newShortcuts;
  settings.set('shortcuts', shortcuts);
  // Re-register right away unless Settings is open; closing it does that.
  if (settingsWindow) shortcutsRegistered = false;
  else registerShortcuts();
});

ipcMain.on('open-settings', () => {
  openSettingsWindow();
});

ipcMain.on('close-settings', () => {
  if (settingsWindow) {
    settingsWindow.hide();
    
    const windowToClose = settingsWindow;
    settingsWindow = null;
    
    setTimeout(() => {
      if (!windowToClose.isDestroyed()) {
        windowToClose.close();
      }
      reattachShortcuts();
    }, 100);
  }
});

ipcMain.on('switch-ai-tool', (event, target) => {
  if (typeof target !== 'string') return;
  if (isTabId(target) || target.startsWith('http') || target === 'refresh' || target.startsWith('search:')) {
    switchView(target);
  }
});

ipcMain.on('set-settings', (event, data) => {
  if (data.shortcuts) {
    shortcuts = data.shortcuts;
    settings.set('shortcuts', shortcuts);
  }
  
  if (data.defaultAI) {
    settings.set('defaultAI', data.defaultAI);
  }
  
  if (data.useSystemTitleBar !== undefined) {
    settings.set('useSystemTitleBar', data.useSystemTitleBar === true);
  }

  if (data.disableHardwareAcceleration !== undefined) {
    // The tray no longer carries this switch; it lives in Settings > Advanced.
    settings.set('disableHardwareAcceleration', data.disableHardwareAcceleration === true);
  }
  
  if (data.autoStartEnabled !== undefined) {
    configureAutoStart(data.autoStartEnabled);
  }

  if (data.restoreLastSession !== undefined) {
    settings.set('restoreLastSession', data.restoreLastSession);
    restoreLastSession = data.restoreLastSession === true;
  }

  if (Array.isArray(data.sidebarShortcuts)) {
    settings.set('sidebarShortcuts', data.sidebarShortcuts);
    broadcastSidebarShortcuts();
  }

  if (data.closeToTray !== undefined) {
    settings.set('closeToTray', data.closeToTray);
  }

  if (data.ctrlEnterToSend !== undefined) {
    settings.set('ctrlEnterToSend', data.ctrlEnterToSend);
    ctrlEnterToSend = data.ctrlEnterToSend === true;
  }

  reattachShortcuts();
});

// The sidebar injector in preload_inject.js asks for this on every page load.
ipcMain.handle('get-sidebar-shortcuts', () => settings.get('sidebarShortcuts', []));

function broadcastSidebarShortcuts() {
  const ids = settings.get('sidebarShortcuts', []);
  Object.values(views).forEach((view) => {
    if (view && view.webContents && !view.webContents.isDestroyed()) {
      view.webContents.send('sidebar-shortcuts-changed', ids);
    }
  });
}

// How the user's keyboard labels shortcuts: Mac glyphs on macOS and on the
// maintainer's p16 layout (xkb option p16:mac), words elsewhere.
const SHORTCUT_STYLE = (() => {
  if (isMac) return 'mac';
  if (!isLinux) return 'pc';
  try {
    const configHome = process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config');
    return shortcutFormat.styleForLinux(fs.readFileSync(path.join(configHome, 'kxkbrc'), 'utf8'));
  } catch {
    return 'pc';
  }
})();

ipcMain.handle('format-shortcut', (_event, accelerator) => shortcutFormat.formatShortcut(accelerator, SHORTCUT_STYLE));

// Translations for the local pages (sync: the preload needs them before the
// page script runs).
ipcMain.on('i18n-messages', (event) => {
  t('app.name');
  event.returnValue = { lang: uiLanguage, messages: i18n.messagesFor(uiLanguage) };
});

ipcMain.on('get-settings', (event) => {
  const data = {
    shortcuts,
    defaultAI: normalizeDefaultAI(settings.get('defaultAI', DEFAULT_TAB_ID)),
    disableHardwareAcceleration: settings.get('disableHardwareAcceleration', false),
    autoStartEnabled: autoStartEnabled,
    closeToTray: settings.get('closeToTray', true),
    restoreLastSession: restoreLastSession,
    sidebarShortcuts: settings.get('sidebarShortcuts', []),
    defaultShortcuts,
    ctrlEnterToSend: settings.get('ctrlEnterToSend', false),
    useSystemTitleBar: settings.get('useSystemTitleBar', false) === true,
  };
  event.sender.send('settings', data);
});

ipcMain.on('toggle-autostart', (event, enable) => {
  const success = configureAutoStart(enable);
  event.sender.send('autostart-status', { enabled: enable, success });
});

ipcMain.handle('get-autostart-status', () => {
  return autoStartEnabled;
});

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.on('open-external', (event, url) => {
  openExternalSafe(url);
});

ipcMain.on('open-external-link', (event, url) => {
  openExternalSafe(url);
});

ipcMain.on('close-update-window', () => {
  if (updateWindow) {
    updateWindow.close();
    updateWindow = null;
  }
});

ipcMain.on('perform-prefix-search', (event, data) => {
  if (prefixSearchWindow && !prefixSearchWindow.isDestroyed()) {
    prefixSearchWindow.close();
  }
  
  if (searchService) {
    const { text, prefix } = data;
    searchService.performSearch(text, prefix);
    
    if (mainWindow && (mainWindow.isMinimized() || !mainWindow.isVisible())) {
      mainWindow.show();
      mainWindow.focus();
      setTimeout(() => adjustViewBounds(), 100);
    }
    
    setTimeout(() => {
      clipboard.writeText(originalClipboardContent);
    }, 1000);
  }
});

ipcMain.on('close-prefix-search', () => {
  if (prefixSearchWindow && !prefixSearchWindow.isDestroyed()) {
    prefixSearchWindow.close();
    
    setTimeout(() => {
      clipboard.writeText(originalClipboardContent);
    }, 500);
  }
});

ipcMain.on('mark-notification-read', (event, id) => {
  notificationManager.markAsRead(id);
  // Marking read from the pop-up also dismisses it (this used to be done by
  // a per-window ipcMain.once listener in notification-manager.js).
  const popup = notificationManager.notificationWindow;
  if (popup && !popup.isDestroyed() && event.sender === popup.webContents) {
    notificationManager.closeNotificationWindow();
  }
});

ipcMain.on('delete-notification', (event, id) => {
  notificationManager.deleteNotification(id);
});

ipcMain.on('mark-all-notifications-read', () => {
  notificationManager.markAllAsRead();
});

ipcMain.on('open-notification-panel', () => {
  notificationManager.showNotificationPanel();
});

ipcMain.on('close-notification-panel', () => {
  if (notificationManager.panelWindow) {
    notificationManager.closePanelWindow();
  }
});

ipcMain.on('close-notification', () => {
  if (notificationManager.notificationWindow) {
    notificationManager.closeNotificationWindow();
  }
});


ipcMain.handle('get-notification-content', async (event, id, fromPanel = false) => {
  if (notificationManager) {
    if (fromPanel) {
      return await notificationManager.getRealTimeContent(id);
    } else {
      return await notificationManager.getNotificationContent(id);
    }
  }
  return null;
});

ipcMain.on('perform-quick-search', (event, searchText) => {
  if (searchService) {
    searchService.performSearch(searchText);
  }
});

// Find bar state management
ipcMain.on('find-bar-opened', () => {
  findBarOpen = true;
  adjustViewBounds();
});

ipcMain.on('find-bar-closed', () => {
  findBarOpen = false;
  adjustViewBounds();
});

// Find in page
ipcMain.on('find-in-page', (event, text, options) => {
  if (currentView && text) {
    currentView.webContents.findInPage(text, {
      forward: options.forward !== false,
      matchCase: false
    });
  }
});

ipcMain.on('stop-find-in-page', (event, action) => {
  if (currentView) {
    currentView.webContents.stopFindInPage(action || 'clearSelection');
  }
});

ipcMain.on('get-shortcut-instructions', (event) => {
  try {
    const instructionsPath = path.join(__dirname, 'shortcut-instructions.md');
    if (fs.existsSync(instructionsPath)) {
      const markdown = fs.readFileSync(instructionsPath, 'utf8');
      const html = marked.parse(markdown);
      event.sender.send('shortcut-instructions', html);
    } else {
      event.sender.send('shortcut-instructions', 'Instructions file not found.');
    }
  } catch (error) {
    console.error('Error getting shortcut instructions:', error);
    event.sender.send('shortcut-instructions', 'Error loading instructions.');
  }
});

function openSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }

  // Global shortcuts pause while Settings is open (recording a new key must
  // not trigger the old one); they are registered again when it closes.
  suspendGlobalShortcuts();

  // Sequoia Settings: its own window, not modal, fixed size, only the close
  // light active. Same chrome rules as the main window (see CHROME).
  const chromeOptions = CHROME.kind === 'mac'
    ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 12, y: 13 } }
    : CHROME.kind === 'custom'
      ? { frame: false, transparent: true, backgroundColor: '#00000000' }
      : { frame: true, autoHideMenuBar: true, backgroundColor: appearance().panel };

  settingsWindow = new BrowserWindow({
    width: 600,
    height: 560,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: t('settings.title'),
    webPreferences: {
      preload: path.join(__dirname, 'src', 'js', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      disableBlinkFeatures: 'Accelerated2dCanvas'
    },
    show: false,
    paintWhenInitiallyHidden: true,
    ...chromeOptions,
  });
  settingsWindow.setMenuBarVisibility(false);

  const sendSettingsWindowState = (win) => {
    if (win.isDestroyed()) return;
    win.webContents.send('window-state', { chrome: CHROME.kind, focused: win.isFocused(), maximized: false, fullScreen: false });
  };
  {
    const win = settingsWindow;
    win.on('focus', () => sendSettingsWindowState(win));
    win.on('blur', () => sendSettingsWindowState(win));
    win.webContents.on('did-finish-load', () => sendSettingsWindowState(win));
  }

  settingsWindow.loadFile('settings.html')
    .then(() => {
      if (settingsWindow) settingsWindow.show();
    })
    .catch(console.error);

  // close-settings clears settingsWindow at once and closes the window 100 ms
  // later. If Settings is reopened in between, this 'closed' event belongs to
  // the old window and must not clear the reference to the new one.
  const thisWindow = settingsWindow;
  thisWindow.on('closed', () => {
    if (settingsWindow === thisWindow) settingsWindow = null;
    reattachShortcuts();
  });
}

// (A second, conflicting 'close-settings' handler used to live here; the one
// above is the only one now.)

configureAppForBetterPerformance();

app.whenReady().then(() => {
  lastUpdateCheck = settings.get('lastUpdateCheck', 0);

  const searchInfo = processCommandLineArgs(process.argv);

  createWindow();
  createTray();

  startLayoutChecks();

  if (searchInfo) {
    setTimeout(() => {
      switchView(searchInfo.searchUrl);
    }, 500);
  }

  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      setTimeout(() => adjustViewBounds(), 100);
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll(); // Unregister all shortcuts
});
