// preload_notification_panel.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('notificationPanelAPI', {
  onNotificationsList: (callback) => 
    ipcRenderer.on('notifications-list', (event, data) => callback(data)),
  
getNotificationContent: (id) => 
  ipcRenderer.invoke('get-notification-content', id, true),

  markAsRead: (id) => 
    ipcRenderer.send('mark-notification-read', id),
  
  deleteNotification: (id) => 
    ipcRenderer.send('delete-notification', id),
  
  markAllAsRead: () => 
    ipcRenderer.send('mark-all-notifications-read'),
  
  clearAllNotifications: () => 
    ipcRenderer.send('clear-all-notifications'),
  
  closePanel: () => 
    ipcRenderer.send('close-notification-panel'),
    
  openExternalLink: (url) => 
    ipcRenderer.send('open-external-link', url)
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
