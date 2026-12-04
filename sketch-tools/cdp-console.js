// Navigate a page through CDP and report console output plus a DOM snapshot.
// Usage: node cdp-console.js <page-url> [selectorToCheck...]
const [url, ...selectors] = process.argv.slice(2);
const ENDPOINT = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9223';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const targets = await (await fetch(`${ENDPOINT}/json/list`)).json();
  const page =
    targets.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5173')) ??
    targets.find(t => t.type === 'page') ??
    targets[0];
  if (!page) throw new Error('no page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const logs = [];
  let nextId = 0;

  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.consoleAPICalled') {
      logs.push(
        `${message.params.type}: ` +
          message.params.args.map(a => a.value ?? a.description ?? a.type).join(' '),
      );
    }
    if (message.method === 'Log.entryAdded') {
      logs.push(`${message.params.level} [${message.params.source}] ${message.params.text}`);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      logs.push(`exception: ${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
    }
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

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, {resolve, reject});
      ws.send(JSON.stringify({id, method, params}));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', {url});
  await sleep(6000);

  const snapshot = await send('Runtime.evaluate', {
    expression: `(() => {
      const out = {};
      ${JSON.stringify(selectors.length ? selectors : ['.hmi-stage'])}.forEach(sel => {
        const el = document.querySelector(sel);
        out[sel] = el ? {count: document.querySelectorAll(sel).length, rect: el.getBoundingClientRect().toJSON()} : null;
      });
      out.errors = [...document.querySelectorAll('.error')].map(node => node.textContent);
      out.title = document.querySelector('.title')?.textContent ?? null;
      out.subtitle = document.querySelector('.subtitle')?.textContent ?? null;
      out.pills = [...document.querySelectorAll('.pill')].map(node => node.textContent);
      out.imgs = [...document.querySelectorAll('.hmi-stage img')].map(img => ({src: img.getAttribute('src'), complete: img.complete, w: img.getBoundingClientRect().width}));
      out.bodyEnd = document.body.innerText.slice(-600);
      return out;
    })()`,
    returnByValue: true,
  });

  console.log(JSON.stringify(snapshot.result.value, null, 2));
  console.log('--- console ---');
  console.log(logs.slice(0, 60).join('\n'));
  ws.close();
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
