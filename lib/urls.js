// URL checks shared by the main process. Pure functions, unit-tested in test/.

// Only http(s) may be handed to the operating system's browser.
function isHttpUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

// Each tab remembers the page it was last on, so reopening the app puts you
// back where you left off. Only perplexity.ai pages are restored, so a stale or
// hostile stored value cannot send a tab somewhere unexpected.
function isRestorableUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'perplexity.ai' || host.endsWith('.perplexity.ai');
  } catch {
    return false;
  }
}

module.exports = { isHttpUrl, isRestorableUrl };
