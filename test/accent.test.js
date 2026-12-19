const test = require('node:test');
const assert = require('node:assert/strict');
const { fromMacAccent, fromKdeGlobals } = require('../lib/accent');

test('macOS accent RRGGBBAA becomes #RRGGBB', () => {
  assert.equal(fromMacAccent('0a84ffff'), '#0A84FF');
  assert.equal(fromMacAccent('007AFF'), '#007AFF');
  assert.equal(fromMacAccent(''), null);
  assert.equal(fromMacAccent('nonsense'), null);
});

test('KDE AccentColor is read from [General] only', () => {
  const text = '[Colors:Selection]\nAccentColor=1,2,3\n\n[General]\nColorScheme=LisaDark\nAccentColor=10,132,255\n';
  assert.equal(fromKdeGlobals(text), '#0A84FF');
  assert.equal(fromKdeGlobals('[General]\nColorScheme=Breeze\n'), null);
  assert.equal(fromKdeGlobals('[General]\nAccentColor=300,0,0\n'), null);
  assert.equal(fromKdeGlobals(''), null);
});
