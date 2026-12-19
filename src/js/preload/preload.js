// preload.js

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  switchAITool: (url) => ipcRenderer.send('switch-ai-tool', url),
  onPageLoading: (callback) => ipcRenderer.on('page-loading', (event, isLoading) => callback(isLoading)),
  onActiveTab: (callback) => ipcRenderer.on('active-tab', (event, tabId) => callback(tabId)),
  // Window chrome: app-drawn traffic lights and the title bar
  windowControl: (action) => ipcRenderer.send('window-control', action),
  onWindowState: (callback) => ipcRenderer.on('window-state', (event, state) => callback(state)),
  onPageTitle: (callback) => ipcRenderer.on('page-title', (event, title) => callback(title)),
  openSettings: () => ipcRenderer.send('open-settings'),
  getShortcuts: () => ipcRenderer.send('get-shortcuts'),
  onShortcutsReceived: (callback) => ipcRenderer.on('shortcuts', (event, shortcuts) => callback(shortcuts)),
  setShortcuts: (shortcuts) => ipcRenderer.send('set-shortcuts', shortcuts),
  closeSettings: () => ipcRenderer.send('close-settings'),
  getSettings: () => ipcRenderer.send('get-settings'),
  onSettingsReceived: (callback) => ipcRenderer.on('settings', (event, data) => callback(data)),
  setSettings: (data) => ipcRenderer.send('set-settings', data),  
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  formatShortcut: (accelerator) => ipcRenderer.invoke('format-shortcut', accelerator),
  platform: process.platform,
  
  openNotificationPanel: () => ipcRenderer.send('open-notification-panel'),
  onNotificationBadgeUpdate: (callback) => 
    ipcRenderer.on('notification-badge-update', (event, count) => callback(count)),
    
  performQuickSearch: (searchText) => ipcRenderer.send('perform-quick-search', searchText),
  installContextMenu: () => ipcRenderer.send('install-context-menu'),
  
  getShortcutInstructions: () => ipcRenderer.send('get-shortcut-instructions'),
  onShortcutInstructions: (callback) => 
    ipcRenderer.on('shortcut-instructions', (event, html) => callback(html)),
    
  openExternalLink: (url) => ipcRenderer.send('open-external-link', url),

  toggleAutostart: (enable) => ipcRenderer.send('toggle-autostart', enable),
  getAutostartStatus: () => ipcRenderer.invoke('get-autostart-status'),
  onAutostartStatus: (callback) => ipcRenderer.on('autostart-status', (_, data) => callback(data)),

  // Find bar
  findInPage: (text, options) => ipcRenderer.send('find-in-page', text, options),
  stopFindInPage: (action) => ipcRenderer.send('stop-find-in-page', action),
  onFindResult: (callback) => ipcRenderer.on('find-result', (event, result) => callback(result)),
  onToggleFindBar: (callback) => ipcRenderer.on('toggle-find-bar', () => callback()),
  findBarOpened: () => ipcRenderer.send('find-bar-opened'),
  findBarClosed: () => ipcRenderer.send('find-bar-closed')
});

// Translations (lib/i18n.js), fetched once from the main process.
const i18nData = (() => {
  try { return ipcRenderer.sendSync('i18n-messages'); } catch { return { lang: 'en', messages: {} }; }
})();
contextBridge.exposeInMainWorld('i18n', {
  lang: i18nData.lang,
  t: (key, vars = {}) => {
    const template = Object.prototype.hasOwnProperty.call(i18nData.messages, key) ? i18nData.messages[key] : key;
    const all = { app: i18nData.messages['app.name'] || 'Simplexity AI', ...vars };
    return String(template).replace(/\{(\w+)\}/g, (m, name) => (name in all ? String(all[name]) : m));
  },
});
