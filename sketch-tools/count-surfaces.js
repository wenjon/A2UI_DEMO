/**
 * 数一下页面上同时存在几个车机画面：每推一次场景，画面是替换还是叠加。
 * 用法：node sketch-tools/count-surfaces.js [--cdp http://127.0.0.1:9241] [--console http://127.0.0.1:8787] [--pushes 2]
 */
const http = require('http');

const CDP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9241';
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const CONSOLE = flag('console', 'http://127.0.0.1:8787');
const PUSHES = Number(flag('pushes', 2));
const PAGE = `http://127.0.0.1:5173/?fit=1&live=1&console=${CONSOLE}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function httpRequest(url, method, body) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method,
        headers: payload ? {'content-type': 'application/json', 'content-length': Buffer.byteLength(payload)} : {},
      },
      res => {
        let text = '';
        res.on('data', chunk => (text += chunk));
        res.on('end', () => {
          try {
            resolve({status: res.statusCode, json: JSON.parse(text)});
          } catch {
            resolve({status: res.statusCode, json: null, text: text.slice(0, 160)});
          }
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const SNAPSHOT = `(() => {
  const stages = [...document.querySelectorAll('.hmi-stage')];
  return {
    stages: stages.length,
    firstAsset: stages.map(el => {
      const img = el.querySelector('img');
      const card = el.querySelector('.hmi-panel');
      return (img ? (img.getAttribute('src') ?? '').split('/').pop() : '?') + (card ? ' +卡' : '');
    }),
    chip: (document.querySelector('.live-chip') ?? {}).textContent?.trim() ?? null,
  };
})()`;

async function main() {
  const targets = await new Promise((resolve, reject) => {
    http.get(`${CDP}/json/list`, res => {
      let body = '';
      res.on('data', chunk => (body += chunk));
      res.on('end', () => resolve(JSON.parse(body)));
    }).on('error', reject);
  });
  const pages = targets.filter(t => t.type === 'page' && /^https?:/i.test(t.url ?? ''));
  const page = pages.find(t => t.url.startsWith('http://127.0.0.1:5173')) ?? pages[0];
  if (!page) throw new Error('CDP 里没有 5173 页面');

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
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, {resolve, reject});
      ws.send(JSON.stringify({id, method, params}));
    });
  const snapshot = async () => (await send('Runtime.evaluate', {expression: SNAPSHOT, returnByValue: true})).result.value;

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', {url: PAGE});
  await sleep(3500);
  console.log(`打开 ${PAGE}`);
  let state = await snapshot();
  console.log(`刚打开：画面 ${state.stages} 个  角标=${state.chip}  ${state.firstAsset.join(' | ')}`);

  const prompts = ['找附近的停车场，时速 60', '只听歌，音量 60', '空调调到 25 度，风量 2 档'];
  for (let index = 0; index < PUSHES; index += 1) {
    const prompt = prompts[index % prompts.length];
    const generated = await httpRequest(`${CONSOLE}/api/generate`, 'POST', {prompt, surfaceKind: 'hmi'});
    const pushed = await httpRequest(`${CONSOLE}/api/push`, 'POST', {
      messages: generated.json.messages,
      title: `车机 · ${generated.json.archetypeName}`,
      delayMs: 30,
    });
    await sleep(2200);
    state = await snapshot();
    console.log(
      `第 ${index + 1} 次推送 [${prompt}] provider=${generated.json.provider} clients=${pushed.json?.clients} → 画面 ${state.stages} 个  ${state.firstAsset.join(' | ')}`,
    );
  }

  ws.close();
  console.log(state.stages === 1 ? '\n结论：每次推送替换同一个画面' : '\n结论：画面在叠加（客户端把每次 createSurface 都当新画面）');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
