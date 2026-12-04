// Capture one element from a running Vite page through the Chrome DevTools Protocol.
// Usage: node cdp-shot.js <page-url> <output.png> [selector] [width] [height]
const fs = require('fs');

const [url, out, selector = '.hmi-stage', width = '2400', height = '1400'] = process.argv.slice(2);
const ENDPOINT = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9223';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const targets = await (await fetch(`${ENDPOINT}/json/list`)).json();
  const page =
    targets.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5173')) ??
    targets.find(t => t.type === 'page' && t.url === 'about:blank') ??
    targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  let loaded = false;

  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Page.loadEventFired') loaded = true;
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

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: Number(width),
    height: Number(height),
    deviceScaleFactor: 1,
    mobile: false,
  });
  // Pass "current" as the url to shoot whatever is already on screen.
  if (url && url !== 'current') await send('Page.navigate', {url});

  for (let i = 0; i < 120 && !loaded; i++) await sleep(100);

  // Wait until the A2UI surface (and its images) has actually rendered.
  let rect = null;
  for (let i = 0; i < 100; i++) {
    const result = await send('Runtime.evaluate', {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (r.width < 10) return null;
        const imgs = [...el.querySelectorAll('img')];
        if (imgs.some(img => !img.complete)) return null;
        return {x: r.x, y: r.y, width: r.width, height: r.height};
      })()`,
      returnByValue: true,
    });
    rect = result.result.value;
    if (rect) break;
    await sleep(100);
  }
  if (!rect) throw new Error(`selector not ready: ${selector}`);

  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    clip: {...rect, scale: 1},
    captureBeyondViewport: true,
  });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(JSON.stringify({out, rect}, null, 2));
  ws.close();
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
