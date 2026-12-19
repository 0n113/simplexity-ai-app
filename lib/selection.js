// Read the text the user has selected in another app (Linux).
//
// Wayland: wl-paste talks to the compositor's data-control protocol, so it
// works while Simplexity is in the background. xclip only sees XWayland's
// copy, which KWin keeps in sync but other compositors may not.
// X11: xclip. Primary selection (what is highlighted) first, then the
// clipboard. Commands run without a shell, with a 1 s timeout.

const { execFile } = require('child_process');

function defaultRun(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 1000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

function candidates(env) {
  const wayland = Boolean(env.WAYLAND_DISPLAY);
  const x = [
    ['xclip', ['-o', '-selection', 'primary']],
    ['xclip', ['-o', '-selection', 'clipboard']],
  ];
  if (!wayland) return x;
  return [
    ['wl-paste', ['--primary', '--no-newline', '--type', 'text']],
    ['wl-paste', ['--no-newline', '--type', 'text']],
    ...x,
  ];
}

async function readLinuxSelection(env = process.env, run = defaultRun) {
  for (const [cmd, args] of candidates(env)) {
    const text = (await run(cmd, args)).trim();
    if (text) return text;
  }
  return '';
}

module.exports = { readLinuxSelection, candidates };
