const test = require('node:test');
const assert = require('node:assert/strict');
const { MESSAGES, pickLanguage, createTranslator, format } = require('../lib/i18n');

test('every German key exists in English and vice versa', () => {
  const en = Object.keys(MESSAGES.en).filter((k) => k !== 'app.name');
  const de = Object.keys(MESSAGES.de);
  assert.deepEqual(de.filter((k) => !en.includes(k)), [], 'German keys without English source');
  assert.deepEqual(en.filter((k) => !de.includes(k)), [], 'English keys without German translation');
});

test('placeholders match between languages', () => {
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const [key, value] of Object.entries(MESSAGES.de)) {
    assert.equal(vars(value), vars(MESSAGES.en[key]), key);
  }
});

test('language choice follows the preference list', () => {
  assert.equal(pickLanguage(['de-DE', 'en-US']), 'de');
  assert.equal(pickLanguage(['fr-FR', 'de_AT']), 'de');
  assert.equal(pickLanguage(['fr-FR']), 'en');
  assert.equal(pickLanguage([]), 'en');
});

test('translator fills the app name and variables, falls back to English, then to the key', () => {
  const t = createTranslator('de');
  assert.equal(t('menu.quitApp'), 'Simplexity AI beenden');
  assert.equal(t('settings.version', { version: '6.0.0' }), 'Version 6.0.0');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(createTranslator('xx')('menu.file'), 'File');
  assert.equal(format('{a}-{b}', { a: 1 }), '1-{b}');
});
