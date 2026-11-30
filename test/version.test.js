const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions } = require('../lib/version');

test('compareVersions orders numerically, not lexically', () => {
  assert.equal(compareVersions('5.3.10', '5.3.9'), 1);
  assert.equal(compareVersions('5.3.2', '5.3.10'), -1);
  assert.equal(compareVersions('6.0.0', '5.99.99'), 1);
  assert.equal(compareVersions('5.3.3', '5.3.3'), 0);
});

test('compareVersions treats missing parts as zero', () => {
  assert.equal(compareVersions('5.3', '5.3.0'), 0);
  assert.equal(compareVersions('5.3.1', '5.3'), 1);
});

test('compareVersions tolerates junk without throwing', () => {
  assert.equal(compareVersions('5.3.x', '5.3.0'), 0);
  assert.equal(compareVersions(undefined, '0.0.1'), -1);
});
