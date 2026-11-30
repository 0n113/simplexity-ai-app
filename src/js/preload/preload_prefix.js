const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onSelectedText: (callback) => ipcRenderer.on('set-selected-text', (event, text) => callback(text)),
  performPrefixSearch: (data) => ipcRenderer.send('perform-prefix-search', data),
  closePrefixSearch: () => ipcRenderer.send('close-prefix-search')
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
