// Evaluate an expression in the MAIN process of a dev instance (Node inspector).
//
//   node tools/main-eval.mjs '<expression>'            (port 9335, or INSPECT_PORT)
//   node tools/main-eval.mjs --file script.js
//
// The expression may be async and is awaited. Electron is reachable as
// process.mainModule.require('electron'). The result is printed as JSON.
// Example:
//   node tools/main-eval.mjs "require('electron').BrowserWindow.getAllWindows().map(w => w.isVisible())"
import { readFileSync } from 'node:fs';

const port = process.env.INSPECT_PORT || 9335;
const args = process.argv.slice(2);
const expr = args[0] === '--file' ? readFileSync(args[1], 'utf8') : args.join(' ');
if (!expr) { console.error('usage: node tools/main-eval.mjs <expression> | --file <script>'); process.exit(2); }

const [target] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
const reply = await new Promise((resolve) => {
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) resolve(d); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
    expression: expr, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true,
  } }));
});
ws.close();
const r = reply.result;
if (r.exceptionDetails) {
  console.error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  process.exit(1);
}
console.log(JSON.stringify(r.result.value, null, 1));
