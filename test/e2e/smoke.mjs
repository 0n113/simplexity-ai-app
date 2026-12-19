// End-to-end smoke test: start the real app in an isolated profile, drive it
// through the main-process inspector, and check the basics.
//
//   npm run test:e2e            (needs a display; in CI: xvfb-run -a npm run test:e2e)
//
// Checks: main window and sidebar load, a Perplexity tab is attached, window
// shortcuts switch tabs, a crashed tab recovers, Settings opens and closes,
// the app quits cleanly. Network access to perplexity.ai is not required to
// pass: the tab is checked for existence and recovery, not for page content.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// The electron package exports the platform-specific binary path
// (Electron.app/Contents/MacOS/Electron on macOS, electron.exe on Windows).
const electron = createRequire(join(repo, 'package.json'))('electron');
const port = 9400 + Math.floor(Math.random() * 400);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cfg = mkdtempSync(join(tmpdir(), 'simplexity-smoke-'));
mkdirSync(join(cfg, 'SimplexityAI'), { recursive: true });
writeFileSync(join(cfg, 'SimplexityAI', 'config.json'), JSON.stringify({
  autoStartEnabled: false,
  dismissedNotifications: ['5', '6', '7', '8', '9'],
  shortcuts: {
    perplexityAI: { key: 'Control+1', enabled: true },
    secondTab: { key: 'Control+2', enabled: true },
  },
}));

const env = { ...process.env, XDG_CONFIG_HOME: cfg, APPDATA: cfg, ELECTRON_ENABLE_LOGGING: '0' };
const args = ['.', `--inspect=${port}`, '--hidden'];
if (process.platform === 'linux') args.push('--no-sandbox');
const app = spawn(electron, args, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
app.stdout.on('data', (d) => { log += d; });
app.stderr.on('data', (d) => { log += d; });
let exited = null;
app.on('exit', (code, signal) => { exited = { code, signal }; });

async function evalMain(expr) {
  const [t] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const reply = await new Promise((res) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) res(d); };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true } }));
  });
  ws.close();
  if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description || 'eval failed');
  return reply.result.result.value;
}

async function until(label, fn, timeoutMs = 30000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    if (exited) throw new Error(`app exited during "${label}": ${JSON.stringify(exited)}\n${log.slice(-2000)}`);
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(100);
  }
  throw new Error(`timeout: ${label} (last: ${JSON.stringify(last)})`);
}

const WIN = `process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html'))`;
const ACTIVE_ID = `(() => { const w = ${WIN}; const v = w && w.contentView.children.find(c => c.webContents); return v ? v.webContents.id : null; })()`;
const KEY = (id, code) => `(() => { const wc = process.mainModule.require('electron').webContents.fromId(${id}); wc.sendInputEvent({ type: 'keyDown', keyCode: '${code}', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: '${code}', modifiers: ['control'] }); return true; })()`;

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  results.push(`ok  ${name} (${Date.now() - t0} ms)`);
  console.log(results.at(-1));
}

let failed = false;
try {
  await step('main window and sidebar load', async () => {
    await until('sidebar loaded', () => evalMain(`(() => { const w = ${WIN}; return !!w && !w.webContents.isLoading(); })()`));
  });

  let tab1;
  await step('a Perplexity tab is attached', async () => {
    tab1 = await until('tab attached', () => evalMain(ACTIVE_ID));
    // getURL() is empty until the first navigation commits.
    await until('tab navigates to perplexity.ai', async () => /perplexity\.ai/.test(await evalMain(`process.mainModule.require('electron').webContents.fromId(${tab1}).getURL()`)));
  });

  let tab2;
  await step('switching to the second tab and back (Ctrl+2/Ctrl+1 on Linux)', async () => {
    // Synthetic key events reach before-input-event of a hidden window on
    // Linux, but not on macOS and Windows; there the sidebar's own IPC path
    // is used instead (same switchView underneath).
    const go = (from, tab) => process.platform === 'linux'
      ? evalMain(KEY(from, tab.slice(-1)))
      : evalMain(`(() => { process.mainModule.require('electron').ipcMain.emit('switch-ai-tool', { sender: ${WIN}.webContents }, '${tab}'); return true; })()`);
    await go(tab1, 'tab2');
    tab2 = await until('tab 2 active', async () => { const id = await evalMain(ACTIVE_ID); return id && id !== tab1 ? id : null; });
    await go(tab2, 'tab1');
    await until('tab 1 active again', async () => (await evalMain(ACTIVE_ID)) === tab1);
  });

  await step('a crashed tab recovers', async () => {
    await evalMain(`(() => { const wc = process.mainModule.require('electron').webContents.fromId(${tab1}); globalThis.__smokeGone = false; globalThis.__smokeReloaded = false; wc.once('render-process-gone', () => { globalThis.__smokeGone = true; wc.once('did-finish-load', () => { globalThis.__smokeReloaded = true; }); }); wc.forcefullyCrashRenderer(); return true; })()`);
    await until('crash registered', () => evalMain('globalThis.__smokeGone === true'), 10000);
    await until('tab reloaded after the crash', () => evalMain('globalThis.__smokeReloaded === true'), 30000);
    await until('tab recovered', () => evalMain(`(() => { const wc = process.mainModule.require('electron').webContents.fromId(${tab1}); return !!wc && !wc.isCrashed() && /perplexity\\.ai/.test(wc.getURL()); })()`), 20000);
  });

  await step('Settings opens and closes', async () => {
    await evalMain(`(() => { const { ipcMain } = process.mainModule.require('electron'); ipcMain.emit('open-settings', { sender: ${WIN}.webContents }); return true; })()`);
    await until('settings visible', () => evalMain(`process.mainModule.require('electron').BrowserWindow.getAllWindows().some(w => w.webContents.getURL().endsWith('settings.html') && w.isVisible())`));
    await evalMain(`(() => { const { ipcMain } = process.mainModule.require('electron'); ipcMain.emit('close-settings', { sender: ${WIN}.webContents }); return true; })()`);
    await until('settings gone', async () => !(await evalMain(`process.mainModule.require('electron').BrowserWindow.getAllWindows().some(w => !w.isDestroyed() && w.webContents.getURL().endsWith('settings.html') && w.isVisible())`)));
  });

  if (process.platform === 'linux') {
    // On macOS these come from the global menu bar, which synthetic key events
    // do not reach; elsewhere the app handles them itself.
    await step('standard shortcuts: Ctrl+, Ctrl+R Ctrl+W', async () => {
      await evalMain(KEY(tab1, ','));
      await until('settings opened by Ctrl+,', () => evalMain(`process.mainModule.require('electron').BrowserWindow.getAllWindows().some(w => w.webContents.getURL().endsWith('settings.html') && w.isVisible())`));
      await evalMain(`(() => { const { ipcMain } = process.mainModule.require('electron'); ipcMain.emit('close-settings', { sender: ${WIN}.webContents }); return true; })()`);
      await until('settings closed', async () => !(await evalMain(`process.mainModule.require('electron').BrowserWindow.getAllWindows().some(w => !w.isDestroyed() && w.webContents.getURL().endsWith('settings.html') && w.isVisible())`)));

      await evalMain(`(() => { const wc = process.mainModule.require('electron').webContents.fromId(${tab1}); globalThis.__smokeReload = false; wc.once('did-start-navigation', () => { globalThis.__smokeReload = true; }); return true; })()`);
      await evalMain(KEY(tab1, 'r'));
      await until('Ctrl+R reloads the tab', () => evalMain('globalThis.__smokeReload === true'), 10000);

      await evalMain(`${WIN}.show()`);
      await until('window shown', () => evalMain(`${WIN}.isVisible()`));
      await evalMain(KEY(tab1, 'w'));
      await until('Ctrl+W hides the window (close to tray)', async () => !(await evalMain(`${WIN}.isVisible()`)), 10000);
    });
  }

  await step('the app quits cleanly', async () => {
    await evalMain(`(() => { const { app } = process.mainModule.require('electron'); app.isQuitting = true; setTimeout(() => app.quit(), 50); return true; })()`).catch(() => {});
    const start = Date.now();
    while (!exited && Date.now() - start < 15000) await sleep(100);
    assert.ok(exited, 'app did not exit within 15 s');
    assert.equal(exited.code, 0, `exit code ${exited.code}`);
  });
} catch (err) {
  failed = true;
  console.error(`FAIL ${err.message}`);
  console.error('--- app log (tail) ---\n' + log.slice(-3000));
} finally {
  if (!exited) app.kill('SIGKILL');
  rmSync(cfg, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
