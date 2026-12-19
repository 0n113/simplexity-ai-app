// Compare dotted version strings: 1 if v1 > v2, -1 if v1 < v2, 0 if equal.
// Missing or non-numeric parts count as 0 ("5.3" equals "5.3.0").
function compareVersions(v1, v2) {
  const parts1 = String(v1).split('.').map((part) => Number.parseInt(part, 10) || 0);
  const parts2 = String(v2).split('.').map((part) => Number.parseInt(part, 10) || 0);

  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const part1 = parts1[i] || 0;
    const part2 = parts2[i] || 0;
    if (part1 > part2) return 1;
    if (part1 < part2) return -1;
  }
  return 0;
}

module.exports = { compareVersions };
