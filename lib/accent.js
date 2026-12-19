// The system accent colour, so app chrome uses the same colour as the desktop.
//
// macOS: systemPreferences.getAccentColor() returns "RRGGBBAA".
// KDE:   kdeglobals [General] AccentColor=r,g,b (set when the user picks an
//        accent colour or the colour scheme defines one).
// Anything else: null, and the stylesheet falls back to the Sequoia blue.

const HEX = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i;

function fromMacAccent(value) {
  const m = HEX.exec(String(value || '').trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

// Returns "#RRGGBB" from the text of a kdeglobals file, or null.
function fromKdeGlobals(text) {
  let section = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[(.+)\]$/.exec(line);
    if (header) { section = header[1]; continue; }
    if (section !== 'General') continue;
    const m = /^AccentColor\s*=\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(line);
    if (!m) continue;
    const parts = m.slice(1, 4).map(Number);
    if (parts.some((n) => n > 255)) return null;
    return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }
  return null;
}

module.exports = { fromMacAccent, fromKdeGlobals };
