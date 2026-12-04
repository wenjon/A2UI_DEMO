/**
 * 在真实浏览器里验证控制台的「交给 Agent」收件箱控件：
 * 车机模式下出现、通用模式下不出现、点一下真的往 /api/agent/request 里塞了一条。
 * 用法：node sketch-tools/check-console-agent-ui.js [--cdp http://127.0.0.1:9241] [--text "场景描述"]
 */
const http = require('http');

const CDP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9241';
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const TEXT = flag('text', '现在市区堵车，快没电了，就近找停车场充电，空调调低一档');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function getJson(path) {
  return new Promise((resolve, reject) => {
    http
      .get(`${CDP}${path}`, res => {
        let body = '';
        res.on('data', chunk => (body += chunk));
        res.on('end', () => resolve(JSON.parse(body)));
      })
      .on('error', reject);
  });
}

const CHECK = text => `(() => {
  const visible = id => {
    const el = document.getElementById(id);
    if (!el) return {found: false};
    return {found: true, hidden: el.hidden === true, shown: el.offsetParent !== null, text: (el.textContent ?? '').trim().slice(0, 160)};
  };
  const out = {mode: ${JSON.stringify(text)}};
  for (const id of ['agentBox', 'agentRequest', 'agentCount', 'agentList', 'hmiModelRow', 'hmiBar']) out[id] = visible(id);
  return out;
})()`;

async function main() {
  const targets = await getJson('/json/list');
  const page = targets.find(t => t.type === 'page' && t.url === 'http://127.0.0.1:8787/');
  if (!page) throw new Error('9241 里没有 http://127.0.0.1:8787/ 这个页面');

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
  const evalJs = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue: true});
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', {url: 'http://127.0.0.1:8787/'});
  await sleep(2500);

  const basic = await evalJs(CHECK('通用模式'));
  console.log(`通用模式：agentBox found=${basic.agentBox.found} hidden=${basic.agentBox.hidden} shown=${basic.agentBox.shown}`);
  console.log(`  → 通用模式下收件箱应当不可见：${!basic.agentBox.shown ? 'OK' : '不对'}`);

  await evalJs(`document.getElementById('surfaceHmi').click(); 'ok'`);
  await sleep(700);
  const hmi = await evalJs(CHECK('车机模式'));
  console.log(`\n车机模式：agentBox shown=${hmi.agentBox.shown} 按钮=「${hmi.agentRequest.text}」 计数=「${hmi.agentCount.text}」`);
  console.log(`  列表当前内容：${hmi.agentList.text}`);
  console.log(`  → 车机模式下收件箱可见：${hmi.agentBox.shown ? 'OK' : '不对'}`);

  await evalJs(`(() => { const el = document.getElementById('prompt'); el.value = ${JSON.stringify(TEXT)}; el.dispatchEvent(new Event('input', {bubbles: true})); return el.value.length; })()`);
  await evalJs(`document.getElementById('agentRequest').click(); 'ok'`);
  await sleep(1600);

  const after = await evalJs(CHECK('点过之后'));
  console.log(`\n点「交给 Agent」之后：计数=「${after.agentCount.text}」`);
  console.log(`  列表：${after.agentList.text.replace(/\s+/g, ' ').slice(0, 220)}`);

  const list = await evalJs(`fetch('/api/agent/pending').then(r => r.json())`);
  console.log(`\n/api/agent/pending → ${list.count} 条`);
  (list.items ?? []).forEach(item => console.log(`  · ${item.id} [${item.status}] ${item.text}`));

  const status = await evalJs(`fetch('/api/status').then(r => r.json())`);
  console.log(`\n/api/status.agent → pending=${status.agent?.pending} working=${status.agent?.working} total=${status.agent?.total}`);
  console.log(`  原有字段还在：${['ok', 'server', 'model', 'lastScene', 'lastPush'].every(key => key in status) ? 'OK' : '少了'}`);

  await evalJs(`document.getElementById('surfaceBasic').click(); 'ok'`);
  await sleep(600);
  const back = await evalJs(CHECK('切回通用'));
  console.log(`\n切回通用模式：agentBox shown=${back.agentBox.shown} → ${!back.agentBox.shown ? 'OK' : '没收起来'}`);

  ws.close();
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
