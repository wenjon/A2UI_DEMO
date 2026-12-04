/**
 * 端到端验证实时链路：控制台生成车机场景 → SSE 推送 → 浏览器/车机页面收到组装界面。
 * 用法：node sketch-tools/verify-live-composed.js [--cdp http://127.0.0.1:9241] [--console http://127.0.0.1:8789] [--prompt "找附近的停车场"]
 */
const http = require('http');

const CDP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9241';
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const CONSOLE = flag('console', 'http://127.0.0.1:8789');
const PROMPT = flag('prompt', '找附近的停车场，时速 60');
const PAGE = flag('page', 'http://127.0.0.1:5173/?fit=1&live=1');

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
            resolve({status: res.statusCode, json: null, text: text.slice(0, 200)});
          }
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cdpList() {
  return new Promise((resolve, reject) => {
    http.get(`${CDP}/json/list`, res => {
      let body = '';
      res.on('data', chunk => (body += chunk));
      res.on('end', () => resolve(JSON.parse(body)));
    }).on('error', reject);
  });
}

async function main() {
  const targets = await cdpList();
  const pages = targets.filter(t => t.type === 'page' && /^https?:/i.test(t.url ?? ''));
  const page = pages.find(t => t.url.startsWith(PAGE.split('?')[0])) ?? pages[0];
  if (!page) throw new Error(`CDP 里没有 http 页面（现有：${pages.map(t => t.url).join(', ') || '无'}）`);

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

  await send('Page.enable');
  await send('Runtime.enable');
  const liveUrl = `${PAGE}${PAGE.includes('?') ? '&' : '?'}live=1&console=${encodeURIComponent(CONSOLE)}`;
  console.log(`打开页面 ${liveUrl}`);
  await send('Page.navigate', {url: liveUrl});
  await sleep(3500);

  const health = await httpRequest(`${CONSOLE}/health`, 'GET');
  console.log(`控制台 /health → ${health.status} ${JSON.stringify(health.json)}`);

  const generated = await httpRequest(`${CONSOLE}/api/generate`, 'POST', {prompt: PROMPT, surfaceKind: 'hmi'});
  console.log(
    `生成 → ${generated.status} 原型=${generated.json?.archetype}/${generated.json?.archetypeName} 变体=${generated.json?.variant} ` +
      `组件=${generated.json?.componentCount} provider=${generated.json?.provider} 槽位=${(generated.json?.slots ?? []).join(',')}`,
  );
  const pushed = await httpRequest(`${CONSOLE}/api/push`, 'POST', {
    messages: generated.json.messages,
    title: `车机 · ${generated.json.archetypeName}`,
    delayMs: 30,
  });
  console.log(`推送 → ${pushed.status} ${JSON.stringify(pushed.json)}`);
  await sleep(3000);

  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue: true});
    return result.result.value;
  };

  const dom = await evaluate(`(() => {
    const stage = document.querySelector('.hmi-stage');
    const imgs = stage ? [...stage.querySelectorAll('img')] : [];
    const parts = imgs.filter(el => (el.getAttribute('src') ?? '').includes('/hmi/parts/'));
    const panels = stage ? [...stage.querySelectorAll('div')].filter(el => el.className.includes('hmi-block') || el.className.includes('hmi-panel')) : [];
    const hotspots = stage ? [...stage.querySelectorAll('.hmi-hotspot')] : [];
    const on = hotspots.filter(el => el.className.includes('hmi-hotspot--on'));
    const chip = document.querySelector('.live-chip');
    const texts = stage ? [...stage.querySelectorAll('.hmi-text, .hmi-label')].map(el => el.textContent.trim()).filter(Boolean) : [];
    return {
      hasStage: Boolean(stage),
      imgs: imgs.length,
      parts: parts.length,
      allSrcs: imgs.slice(0, 24).map(el => (el.getAttribute('src') ?? '').split('/hmi/').pop()),
      partSrcs: parts.slice(0, 10).map(el => (el.getAttribute('src') ?? '').split('/').pop()),
      panels: panels.length,
      hotspots: hotspots.length,
      hotspotsOn: on.length,
      chip: chip ? chip.textContent.trim() : null,
      texts: texts.slice(0, 14),
      surfaces: [...document.querySelectorAll('.a2ui-surface, [data-surface-id]')].length,
    };
  })()`);

  console.log('\n浏览器里的画面：');
  console.log(`  有 .hmi-stage：${dom.hasStage}  图层 img：${dom.imgs}  其中拆解部件：${dom.parts}`);
  console.log(`  部件举例：${dom.partSrcs.join(', ')}`);
  console.log(`  全部图层：${dom.allSrcs.join(', ')}`);
  console.log(`  面板 HmiPanel：${dom.panels}  热区：${dom.hotspots}  其中高亮：${dom.hotspotsOn}`);
  console.log(`  实时角标：${dom.chip}`);
  console.log(`  文字：${dom.texts.join(' / ')}`);

  const logs = await evaluate(`(window.__hmiLiveLog ?? []).slice(-6)`).catch(() => []);
  if (logs?.length) console.log(`  页面日志：${logs.join(' | ')}`);

  ws.close();

  const ok = dom.hasStage && dom.hotspots > 5 && dom.panels >= 1 && (dom.chip ?? '').includes('已连接') && dom.texts.length >= 2;
  console.log(`\n结论：${ok ? '后台推送的组装场景已在页面上生效' : '未生效，见上面的数据'}`);
  process.exit(ok ? 0 : 1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
