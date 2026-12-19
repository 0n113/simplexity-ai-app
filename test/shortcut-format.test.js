const test = require('node:test');
const assert = require('node:assert/strict');
const { formatShortcut, styleForLinux } = require('../lib/shortcut-format');

test('macOS glyphs in Mac order', () => {
  assert.equal(formatShortcut('Command+1', 'mac'), '⌘1');
  assert.equal(formatShortcut('Command+Shift+T', 'mac'), '⇧⌘T');
  assert.equal(formatShortcut('Control+Alt+Shift+Command+K', 'mac'), '⌃⌥⇧⌘K');
  assert.equal(formatShortcut('CmdOrCtrl+,', 'mac'), '⌘,');
});

test('p16: Ctrl is labelled ⌘, Alt ⌥, Meta ⌃', () => {
  assert.equal(formatShortcut('Control+1', 'p16'), '⌘1');
  assert.equal(formatShortcut('Alt+Shift+Q', 'p16'), '⌥⇧Q');
  assert.equal(formatShortcut('Meta+Control+F', 'p16'), '⌃⌘F');
});

test('PC style keeps words', () => {
  assert.equal(formatShortcut('Control+1', 'pc'), 'Ctrl+1');
  assert.equal(formatShortcut('Alt+Shift+Q', 'pc'), 'Alt+Shift+Q');
  assert.equal(formatShortcut('CmdOrCtrl+Plus', 'pc'), 'Ctrl++');
});

test('empty and odd input', () => {
  assert.equal(formatShortcut('', 'mac'), '');
  assert.equal(formatShortcut(undefined, 'pc'), '');
  assert.equal(formatShortcut('Control+Return', 'p16'), '⌘↩');
});

test('p16 detection from kxkbrc', () => {
  assert.equal(styleForLinux('[Layout]\nLayoutList=de\nOptions=p16:mac\n'), 'p16');
  assert.equal(styleForLinux('[Layout]\nOptions=caps:escape,p16:mac\n'), 'p16');
  assert.equal(styleForLinux('[Layout]\nOptions=caps:escape\n'), 'pc');
  assert.equal(styleForLinux(''), 'pc');
});
