const test = require('node:test');
const assert = require('node:assert/strict');
const { MARKER, quoteExecArgument, launchCommand, desktopEntry } = require('../lib/linux-autostart');

// Reverse of the desktop-entry rules, as a launcher would apply them:
// string-level unescape (\\ -> \), then inside the quoted argument \x -> x, %% -> %.
function unquote(execValue) {
  const m = /^"(.*)"(?: (.*))?$/.exec(execValue);
  assert.ok(m, `not a quoted argument: ${execValue}`);
  const arg = m[1].replace(/\\\\/g, '\\').replace(/\\(["`$\\])/g, '$1').replace(/%%/g, '%');
  return { arg, rest: m[2] };
}

test('plain paths are quoted and --hidden is appended', () => {
  assert.equal(launchCommand({}, '/opt/app/simplexity'), '"/opt/app/simplexity" --hidden');
});

test('APPIMAGE wins over execPath', () => {
  assert.equal(launchCommand({ APPIMAGE: '/home/u/Apps/S.AppImage' }, '/tmp/.mount_x/app'), '"/home/u/Apps/S.AppImage" --hidden');
});

test('special characters survive a round trip through the Exec rules', () => {
  for (const p of ['/home/u/my "odd" $dir/S.AppImage', '/a/100%/b', '/a/back\\slash/c', '/a/`tick`/b']) {
    const { arg, rest } = unquote(launchCommand({ APPIMAGE: p }, '/x'));
    assert.equal(arg, p);
    assert.equal(rest, '--hidden');
  }
  assert.ok(!/(^|[^%])%[^%]/.test(quoteExecArgument('/a/100%/b')), 'lone % would be a field code');
});

test('desktop entry carries the marker and the Exec line', () => {
  const entry = desktopEntry({}, '/opt/app/simplexity');
  assert.match(entry, /^\[Desktop Entry\]\n/);
  assert.ok(entry.includes(`\n${MARKER}\n`));
  assert.ok(entry.includes('\nExec="/opt/app/simplexity" --hidden\n'));
});
