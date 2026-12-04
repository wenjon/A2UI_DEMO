// Evaluate an expression in the first page target. Usage: node cdp-eval.js <expression>
const ENDPOINT = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9223';

async function main() {
  const expression = process.argv[2];
  const targets = await (await fetch(`${ENDPOINT}/json/list`)).json();
  const page =
    targets.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5173')) ??
    targets.find(t => t.type === 'page' && t.url === 'about:blank') ??
    targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, {once: true});
    ws.addEventListener('error', reject, {once: true});
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, {resolve, reject});
    ws.send(JSON.stringify({id, method, params}));
  });
  await send('Runtime.enable');
  const result = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
  console.log(JSON.stringify(result.result.value ?? result.result.description, null, 2));
  ws.close();
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
