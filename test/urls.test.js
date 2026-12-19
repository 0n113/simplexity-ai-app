const test = require('node:test');
const assert = require('node:assert/strict');
const { isHttpUrl, isRestorableUrl } = require('../lib/urls');

test('isHttpUrl accepts only http and https', () => {
  assert.equal(isHttpUrl('https://example.com/a?b=c'), true);
  assert.equal(isHttpUrl('http://example.com'), true);
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'mailto:a@b.c', 'ftp://x', 'not a url', '', null, undefined, 42]) {
    assert.equal(isHttpUrl(bad), false, String(bad));
  }
});

test('isRestorableUrl accepts only https perplexity.ai and its subdomains', () => {
  assert.equal(isRestorableUrl('https://www.perplexity.ai/search?q=x'), true);
  assert.equal(isRestorableUrl('https://perplexity.ai/'), true);
  assert.equal(isRestorableUrl('https://labs.perplexity.ai/'), true);
  assert.equal(isRestorableUrl('https://WWW.PERPLEXITY.AI/'), true);
  for (const bad of [
    'http://www.perplexity.ai/',            // not https
    'https://perplexity.ai.evil.com/',      // suffix trick
    'https://evilperplexity.ai/',           // not a subdomain
    'https://perplexity.ai@evil.com/',      // userinfo trick: host is evil.com
    'file:///home/user',
    'garbage',
    null,
  ]) {
    assert.equal(isRestorableUrl(bad), false, String(bad));
  }
});
