// Evaluate an expression in every PAGE of a dev instance whose URL contains a filter.
//
//   node tools/cdp-eval.mjs <url-filter> '<expression>'     (port 9334, or CDP_PORT)
//
// Examples:
//   node tools/cdp-eval.mjs perplexity.ai 'document.visibilityState'
//   node tools/cdp-eval.mjs index.html 'document.title'
// The expression may return a promise; results are printed per page as JSON.
const port = process.env.CDP_PORT || 9334;
const [filter, ...rest] = process.argv.slice(2);
const expr = rest.join(' ');
if (!filter || !expr) { console.error('usage: node tools/cdp-eval.mjs <url-filter> <expression>'); process.exit(2); }

const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
  .filter((t) => t.type === 'page' && t.url.includes(filter));
if (!targets.length) { console.error(`no page matches "${filter}"`); process.exit(1); }

for (const t of targets) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const reply = await new Promise((resolve) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) resolve(d); };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
      expression: expr, awaitPromise: true, returnByValue: true,
    } }));
  });
  ws.close();
  const r = reply.result;
  const value = r.exceptionDetails ? `EXCEPTION ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}` : r.result.value;
  console.log(`${t.url.slice(0, 70)} => ${JSON.stringify(value)}`);
}
