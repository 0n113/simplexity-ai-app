// Applies translations to elements marked in the HTML:
//   data-i18n="key"             -> textContent
//   data-i18n-title="key"       -> title
//   data-i18n-aria-label="key"  -> aria-label
//   data-i18n-placeholder="key" -> placeholder
// window.i18n comes from the preload (lib/i18n.js in the main process).
(() => {
  const i18n = window.i18n;
  if (!i18n) return;
  document.documentElement.lang = i18n.lang || 'en';
  const apply = (root = document) => {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = i18n.t(el.dataset.i18n);
    for (const [attr, data] of [['title', 'i18nTitle'], ['aria-label', 'i18nAriaLabel'], ['placeholder', 'i18nPlaceholder']]) {
      for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) el.setAttribute(attr, i18n.t(el.dataset[data]));
    }
  };
  window.applyI18n = apply;
  apply();
})();
