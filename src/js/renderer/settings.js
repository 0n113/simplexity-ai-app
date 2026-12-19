// Settings window (settings.html). Sequoia behaviour: no Save button, every
// change applies at once; panes in the toolbar; shortcut recorder like the
// macOS keyboard-shortcut field.
(() => {
  const api = window.electronAPI;
  const t = (key, vars) => (window.i18n ? window.i18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);

  const SHORTCUT_ROWS = {
    window: [
      ['perplexityAI', 'shortcut.showSearch'],
      ['secondTab', 'shortcut.showSecondTab'],
      ['sendToTray', 'shortcut.hideWindow'],
    ],
    global: [
      ['restoreApp', 'shortcut.showApp'],
      ['quickSearch', 'shortcut.searchSelection'],
      ['customPrefixSearch', 'shortcut.searchPrefix'],
    ],
  };

  let state = null;          // last settings from the main process
  let shortcuts = {};        // { name: { key, enabled } }
  let recording = null;      // name of the shortcut being recorded

  // ---- Panes ---------------------------------------------------------------

  function showPane(name) {
    for (const button of document.querySelectorAll('.pane-button')) {
      const selected = button.dataset.pane === name;
      button.setAttribute('aria-selected', String(selected));
      if (selected) $('pane-title').textContent = button.querySelector('span').textContent;
    }
    for (const pane of document.querySelectorAll('.pane')) {
      pane.hidden = pane.id !== `pane-${name}`;
    }
    try { localStorage.setItem('settings-pane', name); } catch {}
  }

  for (const button of document.querySelectorAll('.pane-button')) {
    button.addEventListener('click', () => showPane(button.dataset.pane));
  }

  // ---- Window ----------------------------------------------------------------

  function close() { api.closeSettings(); }
  $('close-light').addEventListener('click', close);

  if (api.onWindowState) {
    api.onWindowState((s) => {
      document.body.classList.remove('chrome-mac', 'chrome-custom', 'chrome-system');
      document.body.classList.add(`chrome-${s.chrome}`);
      document.body.classList.toggle('window-inactive', !s.focused);
    });
  }

  // ---- Shortcut rows ---------------------------------------------------------

  function buildShortcutRows() {
    for (const [group, rows] of Object.entries(SHORTCUT_ROWS)) {
      const container = $(`shortcuts-${group}`);
      container.textContent = '';
      for (const [name, labelKey] of rows) {
        const label = t(labelKey);
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `
          <label for="rec-${name}"></label>
          <div class="shortcut-controls">
            <button type="button" class="recorder" id="rec-${name}"></button>
            <input type="checkbox" class="switch" id="toggle-${name}" aria-label="">
          </div>`;
        row.querySelector('label').textContent = label;
        row.querySelector('.switch').setAttribute('aria-label', t('shortcut.enabled', { name: label }));
        container.appendChild(row);

        const recorder = row.querySelector('.recorder');
        const toggle = row.querySelector('.switch');
        recorder.addEventListener('click', () => startRecording(name));
        toggle.addEventListener('change', () => {
          shortcuts[name] = { ...(shortcuts[name] || {}), enabled: toggle.checked };
          refreshShortcuts();
          save();
        });
      }
    }
  }

  async function refreshShortcuts() {
    const used = new Map();
    for (const [name, data] of Object.entries(shortcuts)) {
      if (data && data.enabled && data.key) {
        const k = data.key.toLowerCase();
        used.set(k, (used.get(k) || 0) + 1);
      }
    }
    let conflict = false;
    for (const rows of Object.values(SHORTCUT_ROWS)) {
      for (const [name] of rows) {
        const data = shortcuts[name] || {};
        const recorder = $(`rec-${name}`);
        const toggle = $(`toggle-${name}`);
        if (!recorder) continue;
        toggle.checked = !!data.enabled;
        recorder.disabled = !data.enabled;
        const clash = data.enabled && data.key && used.get(data.key.toLowerCase()) > 1;
        recorder.classList.toggle('conflict', !!clash);
        conflict = conflict || !!clash;
        if (recording !== name) {
          recorder.textContent = data.key ? await api.formatShortcut(data.key) : t('shortcut.record');
        }
      }
    }
    $('shortcut-warning').textContent = conflict ? t('shortcut.conflict') : '';
    return !conflict;
  }

  function startRecording(name) {
    stopRecording();
    recording = name;
    const recorder = $(`rec-${name}`);
    recorder.classList.add('recording');
    recorder.textContent = t('shortcut.type');
    recorder.focus();
  }

  function stopRecording() {
    if (!recording) return;
    const recorder = $(`rec-${recording}`);
    if (recorder) recorder.classList.remove('recording');
    recording = null;
    refreshShortcuts();
  }

  // Build an Electron accelerator from a key event.
  function acceleratorFrom(event) {
    const mods = [];
    if (event.ctrlKey) mods.push('Control');
    if (event.altKey) mods.push('Alt');
    if (event.shiftKey) mods.push('Shift');
    if (event.metaKey) mods.push(api.platform === 'darwin' ? 'Command' : 'Super');
    let key;
    if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
    else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
    else if (/^Numpad[0-9]$/.test(event.code)) key = event.code.slice(6);
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) key = event.code;
    else if (event.key === ' ') key = 'Space';
    else if (event.key.length === 1) key = event.key === '+' ? 'Plus' : event.key;
    else key = event.key;
    const isFunctionKey = /^F\d+$/.test(key);
    if (!mods.length && !isFunctionKey) return null;
    return [...mods, key].join('+');
  }

  window.addEventListener('keydown', (event) => {
    if (recording) {
      event.preventDefault();
      if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock'].includes(event.key)) return;
      if (event.key === 'Escape') { stopRecording(); return; }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        shortcuts[recording] = { key: '', enabled: false };
        stopRecording();
        save();
        return;
      }
      const accelerator = acceleratorFrom(event);
      if (!accelerator) {
        $('shortcut-warning').textContent = t('shortcut.needsModifier');
        return;
      }
      shortcuts[recording] = { key: accelerator, enabled: true };
      stopRecording();
      save();
      return;
    }
    // ⌘W / Ctrl+W closes Settings, as in every Mac window.
    const mod = api.platform === 'darwin' ? event.metaKey : event.ctrlKey;
    if (mod && !event.shiftKey && !event.altKey && event.code === 'KeyW') {
      event.preventDefault();
      close();
    }
  });

  window.addEventListener('blur', stopRecording);

  $('restore-defaults').addEventListener('click', () => {
    shortcuts = JSON.parse(JSON.stringify((state && state.defaultShortcuts) || {}));
    refreshShortcuts().then(save);
  });

  // ---- Load and save ---------------------------------------------------------

  const SWITCHES = ['autostart', 'closeToTray', 'restoreLastSession', 'ctrlEnterToSend', 'useSystemTitleBar', 'hardwareAcceleration'];

  function collect() {
    const on = (id) => $(`toggle-${id}`).checked;
    return {
      defaultAI: $('defaultAI').value,
      autoStartEnabled: on('autostart'),
      closeToTray: on('closeToTray'),
      restoreLastSession: on('restoreLastSession'),
      ctrlEnterToSend: on('ctrlEnterToSend'),
      useSystemTitleBar: on('useSystemTitleBar'),
      disableHardwareAcceleration: !on('hardwareAcceleration'),
      sidebarShortcuts: [...document.querySelectorAll('.sidebar-shortcut')].filter((b) => b.checked).map((b) => b.value),
    };
  }

  async function save() {
    const data = collect();
    if (await refreshShortcuts()) data.shortcuts = shortcuts;
    api.setSettings(data);
  }

  api.onSettingsReceived(async (data) => {
    if (!data) return;
    state = data;
    shortcuts = {};
    for (const [name, value] of Object.entries(data.shortcuts || {})) {
      shortcuts[name] = typeof value === 'string' ? { key: value, enabled: false } : { ...value };
    }
    $('defaultAI').value = data.defaultAI || 'tab1';
    $('toggle-autostart').checked = !!data.autoStartEnabled;
    $('toggle-closeToTray').checked = data.closeToTray !== false;
    $('toggle-restoreLastSession').checked = data.restoreLastSession !== false;
    $('toggle-ctrlEnterToSend').checked = !!data.ctrlEnterToSend;
    $('toggle-useSystemTitleBar').checked = !!data.useSystemTitleBar;
    $('toggle-hardwareAcceleration').checked = !data.disableHardwareAcceleration;
    $('row-system-titlebar').hidden = api.platform !== 'linux';
    const chosen = Array.isArray(data.sidebarShortcuts) ? data.sidebarShortcuts : [];
    document.querySelectorAll('.sidebar-shortcut').forEach((box) => { box.checked = chosen.includes(box.value); });
    // The send key is labelled the way the keyboard is.
    $('send-key-label').textContent = t('settings.sendKey', { key: await api.formatShortcut('CmdOrCtrl+Return') });
    await refreshShortcuts();
  });

  for (const id of SWITCHES) {
    $(`toggle-${id}`).addEventListener('change', save);
  }
  $('defaultAI').addEventListener('change', save);
  document.querySelectorAll('.sidebar-shortcut').forEach((box) => box.addEventListener('change', save));

  for (const link of document.querySelectorAll('a.link')) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      api.openExternalLink(link.href);
    });
  }

  buildShortcutRows();
  let initial = 'general';
  try { initial = localStorage.getItem('settings-pane') || 'general'; } catch {}
  showPane(document.querySelector(`.pane-button[data-pane="${initial}"]`) ? initial : 'general');
  api.getAppVersion().then((v) => { $('app-version').textContent = t('settings.version', { version: v }); });
  api.getSettings();
})();
