// Measure how long the app takes to become usable, in two scenarios.
//
//   node tools/measure-startup.mjs cold [RUNS]
//   node tools/measure-startup.mjs show-from-hidden [RUNS] [SETTLE_SECONDS]
//
// cold              start a fresh isolated dev instance (visible) and time:
//                   inspector up, first Perplexity tab target, tab page loaded.
// show-from-hidden  start hidden (like the login autostart), let it sit for
//                   SETTLE_SECONDS (default 20), then launch the app a second
//                   time (like clicking the launcher) and time: window visible,
//                   and the first non-black frame of the active tab. It also
//                   reports how much of the tab's first captured frame was black,
//                   which is how a "black flash" shows up in numbers.
//
// Uses tools/dev-instance.sh (ports 9335 main inspector, 9334 DevTools). Not
// logged in, so page load times are for the public perplexity.ai page and
// include network time. Compare runs on the same machine and network only.
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const devInstance = join(repo, 'tools', 'dev-instance.sh');
const electron = join(repo, 'node_modules', 'electron', 'dist', 'electron');
const [mode = 'cold', runsArg = '3', settleArg = '20'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mainEval(expr) {
  const [t] = await (await fetch('http://127.0.0.1:9335/json/list')).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const reply = await new Promise((res) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) res(d); };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description);
  return reply.result.result.value;
}

async function waitFor(fn, timeoutMs = 60000, stepMs = 25) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch {}
    await sleep(stepMs);
  }
  return null;
}

// In the main process: the active tab is the WebContentsView attached to the window.
const ACTIVE_TAB = `(() => {
  const { BrowserWindow } = process.mainModule.require('electron');
  const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html'));
  if (!win) return null;
  const view = win.contentView.children.find(v => v.webContents && v.webContents.getURL().includes('perplexity.ai'));
  return { win, view };
})()`;

const BLACK_RATIO = `(async () => {
  const t = ${ACTIVE_TAB};
  if (!t || !t.view) return null;
  const img = await t.view.webContents.capturePage();
  if (img.isEmpty()) return 1;
  const bmp = img.toBitmap(); let black = 0; const px = bmp.length / 4;
  for (let i = 0; i < bmp.length; i += 4) if (bmp[i] < 16 && bmp[i + 1] < 16 && bmp[i + 2] < 16) black++;
  return black / px;
})()`;

function startInstance(visible) {
  execFileSync(devInstance, ['stop'], { stdio: 'ignore' });
  execFileSync(devInstance, visible ? ['start', '--visible'] : ['start'], { stdio: 'ignore' });
}

async function cold() {
  const t0 = Date.now();
  startInstance(true);
  const r = { inspector: Date.now() - t0 };
  r.tabCreated = (await waitFor(() => mainEval(`(${ACTIVE_TAB}) ? !!(${ACTIVE_TAB}).view : false`))) ? Date.now() - t0 : null;
  r.tabLoaded = (await waitFor(() => mainEval(`(() => { const t = ${ACTIVE_TAB}; return !!(t && t.view && !t.view.webContents.isLoading() && t.view.webContents.getURL().startsWith('https://')); })()`), 60000, 50)) ? Date.now() - t0 : null;
  r.windowVisible = await mainEval(`(${ACTIVE_TAB}).win.isVisible()`);
  return r;
}

async function showFromHidden(settleS) {
  startInstance(false);
  await waitFor(() => mainEval(`(() => { const t = ${ACTIVE_TAB}; return !!(t && t.view && !t.view.webContents.isLoading()); })()`), 60000, 100);
  await sleep(settleS * 1000);
  const t0 = Date.now();
  // Second launch, exactly what a launcher click does: the new process hands
  // over to the running one through the single-instance lock and exits.
  spawn(electron, ['.'], { cwd: repo, env: { ...process.env, XDG_CONFIG_HOME: execFileSync(devInstance, ['status']).toString().match(/config=(\S+)/)[1] }, stdio: 'ignore', detached: true }).unref();
  const r = {};
  r.windowVisible = (await waitFor(() => mainEval(`(${ACTIVE_TAB}).win.isVisible()`), 30000, 10)) ? Date.now() - t0 : null;
  r.firstFrameBlackRatio = await mainEval(BLACK_RATIO).catch(() => null);
  r.firstNonBlackFrame = (await waitFor(async () => { const b = await mainEval(BLACK_RATIO); return b !== null && b < 0.9; }, 30000, 50)) ? Date.now() - t0 : null;
  return r;
}

const runs = Number(runsArg) || 3;
const results = [];
for (let i = 0; i < runs; i++) {
  results.push(mode === 'show-from-hidden' ? await showFromHidden(Number(settleArg) || 20) : await cold());
  console.log(JSON.stringify({ run: i + 1, ...results[i] }));
}
execFileSync(devInstance, ['stop'], { stdio: 'ignore' });
const median = (k) => { const v = results.map((x) => x[k]).filter((x) => typeof x === 'number').sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const keys = Object.keys(results[0]).filter((k) => typeof results[0][k] === 'number');
console.log(JSON.stringify({ mode, runs, median: Object.fromEntries(keys.map((k) => [k, median(k)])) }));
