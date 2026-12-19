// preload_update.js

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onLatestVersion: (callback) => ipcRenderer.on('latest-version', (event, version) => callback(version)),
  closeUpdateWindow: () => ipcRenderer.send('close-update-window'),
  downloadUpdate: () => ipcRenderer.send('download-update'),
  remindTomorrow: () => ipcRenderer.send('remind-tomorrow-update'),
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
