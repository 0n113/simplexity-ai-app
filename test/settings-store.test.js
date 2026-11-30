const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openSettingsStore, SettingsStore } = require('../lib/settings-store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'store-test-'));

test('reads an existing electron-store file unchanged', () => {
  const dir = tmp();
  const file = path.join(dir, 'config.json');
  const original = { shortcuts: { restoreApp: { key: 'Alt+Shift+Q', enabled: true } }, closeToTray: false, tabUrls: { tab1: 'https://www.perplexity.ai/x' } };
  fs.writeFileSync(file, JSON.stringify(original, null, '\t'));
  const store = new SettingsStore(file);
  assert.deepEqual(store.get('shortcuts'), original.shortcuts);
  assert.equal(store.get('closeToTray', true), false);
  assert.equal(store.get('missing', 42), 42);
});

test('set writes tab-indented JSON atomically and keeps other keys', () => {
  const dir = tmp();
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ a: 1 }));
  const store = new SettingsStore(file);
  store.set('b', { c: true });
  const text = fs.readFileSync(file, 'utf8');
  assert.deepEqual(JSON.parse(text), { a: 1, b: { c: true } });
  assert.match(text, /\n\t"b"/);
  assert.deepEqual(fs.readdirSync(dir), ['config.json'], 'no temp file left behind');
});

test('set(undefined) removes a key, set(object) merges', () => {
  const store = new SettingsStore(path.join(tmp(), 'config.json'));
  store.set({ x: 1, y: 2 });
  store.set('x', undefined);
  assert.deepEqual(store.data, { y: 2 });
});

test('one instance per file, so two users of the file never go stale', () => {
  const file = path.join(tmp(), 'config.json');
  const a = openSettingsStore(file);
  const b = openSettingsStore(file);
  assert.equal(a, b);
  a.set('k', 'v');
  assert.equal(b.get('k'), 'v');
});

test('a corrupt file is moved aside and defaults are used', () => {
  const dir = tmp();
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, '{ not json');
  const store = new SettingsStore(file);
  assert.deepEqual(store.data, {});
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('config.json.corrupt-')));
});

test('a missing folder is created on first write', () => {
  const file = path.join(tmp(), 'deep', 'er', 'config.json');
  const store = new SettingsStore(file);
  store.set('a', 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { a: 1 });
});
