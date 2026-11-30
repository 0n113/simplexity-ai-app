// Show an Electron accelerator ("Control+Shift+1") the way the user's
// keyboard labels it.
//
// style 'mac'  (macOS):  Control=⌃ Alt=⌥ Shift=⇧ Command=⌘, Mac order ⌃⌥⇧⌘
// style 'p16'  (Linux with the xkb option p16:mac, the maintainer's desktop):
//               physical Alt sends Ctrl and is labelled ⌘, Win sends Alt (⌥),
//               right Ctrl sends Meta (⌃). Same glyphs and order as macOS.
// style 'pc'   (other Linux, Windows): "Ctrl+Shift+1"

const KEY_NAMES = {
  plus: '+', space: 'Space', escape: 'Esc', esc: 'Esc', return: '↩', enter: '↩',
  backspace: '⌫', delete: '⌦', tab: '⇥', up: '↑', down: '↓', left: '←', right: '→',
};

function splitAccelerator(accelerator) {
  const parts = String(accelerator || '').split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() || '';
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  return { key, mods };
}

function formatShortcut(accelerator, style) {
  const { key, mods } = splitAccelerator(accelerator);
  if (!key) return '';
  const has = (...names) => names.some((n) => mods.has(n));
  const cmdOrCtrl = has('commandorcontrol', 'cmdorctrl');
  const label = KEY_NAMES[key.toLowerCase()] || (key.length === 1 ? key.toUpperCase() : key);

  if (style === 'mac' || style === 'p16') {
    const control = style === 'p16' ? has('meta', 'super') : has('control', 'ctrl');
    const command = style === 'p16'
      ? has('control', 'ctrl') || cmdOrCtrl
      : has('command', 'cmd', 'meta', 'super') || cmdOrCtrl;
    return `${control ? '⌃' : ''}${has('alt', 'option', 'altgr') ? '⌥' : ''}${has('shift') ? '⇧' : ''}${command ? '⌘' : ''}${label}`;
  }

  const out = [];
  if (has('control', 'ctrl') || cmdOrCtrl) out.push('Ctrl');
  if (has('alt', 'option', 'altgr')) out.push('Alt');
  if (has('shift')) out.push('Shift');
  if (has('meta', 'super', 'command', 'cmd')) out.push('Super');
  out.push(label);
  return out.join('+');
}

// "p16:mac" in the KDE keyboard options means the p16 mapping is active.
function styleForLinux(kxkbrcText) {
  const m = /^Options\s*=\s*(.*)$/m.exec(String(kxkbrcText || ''));
  return m && m[1].split(',').map((s) => s.trim()).includes('p16:mac') ? 'p16' : 'pc';
}

module.exports = { formatShortcut, styleForLinux, splitAccelerator };
