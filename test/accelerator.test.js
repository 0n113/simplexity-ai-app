const test = require('node:test');
const assert = require('node:assert/strict');
const { acceleratorMatches } = require('../lib/accelerator');

const key = (code, key, mods = {}) => ({ code, key, control: false, meta: false, alt: false, shift: false, ...mods });

test('Control+1 matches Ctrl+1 and nothing else', () => {
  assert.equal(acceleratorMatches('Control+1', key('Digit1', '1', { control: true }), 'linux'), true);
  assert.equal(acceleratorMatches('Control+1', key('Digit1', '1'), 'linux'), false);
  assert.equal(acceleratorMatches('Control+1', key('Digit1', '!', { control: true, shift: true }), 'linux'), false);
  assert.equal(acceleratorMatches('Control+1', key('Digit2', '2', { control: true }), 'linux'), false);
});

test('digits and letters match by physical key, so Shift does not change them', () => {
  assert.equal(acceleratorMatches('Control+Shift+1', key('Digit1', '!', { control: true, shift: true }), 'linux'), true);
  assert.equal(acceleratorMatches('Alt+Shift+W', key('KeyW', 'W', { alt: true, shift: true }), 'linux'), true);
  assert.equal(acceleratorMatches('Control+1', key('Numpad1', '1', { control: true }), 'linux'), true);
});

test('CommandOrControl is Ctrl on Linux and Cmd on macOS', () => {
  const ctrlW = key('KeyW', 'w', { control: true });
  const cmdW = key('KeyW', 'w', { meta: true });
  assert.equal(acceleratorMatches('CommandOrControl+W', ctrlW, 'linux'), true);
  assert.equal(acceleratorMatches('CommandOrControl+W', cmdW, 'linux'), false);
  assert.equal(acceleratorMatches('CmdOrCtrl+W', cmdW, 'darwin'), true);
  assert.equal(acceleratorMatches('CmdOrCtrl+W', ctrlW, 'darwin'), false);
});

test('named keys compare by key name, case-insensitive', () => {
  assert.equal(acceleratorMatches('Control+F5', key('F5', 'F5', { control: true }), 'linux'), true);
  assert.equal(acceleratorMatches('Escape', key('Escape', 'Escape'), 'linux'), true);
});
