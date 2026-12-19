const test = require('node:test');
const assert = require('node:assert/strict');
const { readLinuxSelection, candidates } = require('../lib/selection');

const fake = (answers) => {
  const calls = [];
  const run = async (cmd, args) => { calls.push(`${cmd} ${args.join(' ')}`); return answers[`${cmd} ${args.join(' ')}`] || ''; };
  return { run, calls };
};

test('Wayland: wl-paste primary first', async () => {
  const { run, calls } = fake({ 'wl-paste --primary --no-newline --type text': '  hello  ' });
  assert.equal(await readLinuxSelection({ WAYLAND_DISPLAY: 'wayland-0' }, run), 'hello');
  assert.equal(calls.length, 1);
});

test('Wayland: falls back to the clipboard, then to xclip', async () => {
  const { run, calls } = fake({ 'xclip -o -selection primary': 'from xwayland' });
  assert.equal(await readLinuxSelection({ WAYLAND_DISPLAY: 'wayland-0' }, run), 'from xwayland');
  assert.deepEqual(calls, [
    'wl-paste --primary --no-newline --type text',
    'wl-paste --no-newline --type text',
    'xclip -o -selection primary',
  ]);
});

test('X11: only xclip, empty when nothing is selected', async () => {
  const { run, calls } = fake({});
  assert.equal(await readLinuxSelection({ DISPLAY: ':0' }, run), '');
  assert.equal(calls.every((c) => c.startsWith('xclip')), true);
  assert.equal(candidates({}).length, 2);
});
