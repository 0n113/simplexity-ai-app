// Matching Electron accelerator strings ("Control+1", "CommandOrControl+Shift+W")
// against the input object of webContents' before-input-event.

function acceleratorMatches(accelerator, input, platform = process.platform) {
  const isMac = platform === 'darwin';
  const parts = String(accelerator).split('+').map((part) => part.trim().toLowerCase());
  const key = parts.pop();
  const has = (...names) => names.some((name) => parts.includes(name));
  const cmdOrCtrl = has('commandorcontrol', 'cmdorctrl');
  const want = {
    control: has('control', 'ctrl') || (cmdOrCtrl && !isMac),
    meta: has('command', 'cmd', 'super', 'meta') || (cmdOrCtrl && isMac),
    alt: has('alt', 'option', 'altgr'),
    shift: has('shift'),
  };
  if (want.control !== Boolean(input.control) || want.meta !== Boolean(input.meta)
      || want.alt !== Boolean(input.alt) || want.shift !== Boolean(input.shift)) {
    return false;
  }
  // Shift changes input.key ("1" becomes "!"), so letters and digits are
  // compared by physical key code instead.
  if (/^[a-z]$/.test(key)) return input.code === `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return input.code === `Digit${key}` || input.code === `Numpad${key}`;
  return String(input.key).toLowerCase() === key;
}

module.exports = { acceleratorMatches };
