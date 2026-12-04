/**
 * 上下文窗口 / 候选抽取 / 指代解析的离线自测。
 * Run: node demo/server/selftest-context.ts
 * 不调模型、不起服务：用 demo/shared/hmi-resolver.json 里的真实屏做样例。
 */
import {readFileSync} from 'node:fs';
import {resolveIntent} from './hmi-resolver.ts';
import {
  extractCandidates,
  parseFollowup,
  composeFollowupText,
  recordTurn,
  windowBlock,
  createSessionStore,
  type ContextTurn,
} from './hmi-context.ts';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log('ok   ' + name);
    return;
  }
  failures += 1;
  console.log('FAIL ' + name + (detail === undefined ? '' : ' → ' + JSON.stringify(detail)));
}

const index = JSON.parse(readFileSync(new URL('../shared/hmi-resolver.json', import.meta.url), 'utf8'));
const screenNamed = (name: string) => index.screens.find((s: any) => s.name === name);
const messagesOf = (name: string) => screenNamed(name).messages;

// ---- 候选抽取：rows / options / actions / bubbles 四类 + 停止词与去重 ----
const nav = extractCandidates(messagesOf('导航-语音搜索'));
check('导航-语音搜索 抽到 5 个候选（rows）', nav.length === 5, nav);
check('导航-语音搜索 第 1 项 = 人民广场', nav[0]?.label === '人民广场', nav[0]);
check('导航-语音搜索 顺序 人民公园 第二', nav[1]?.label === '人民公园', nav[1]);
check('导航-语音搜索 副文本 = 最近 · 12.4 km', nav[0]?.sub === '最近 · 12.4 km', nav[0]);

const wheel = extractCandidates(messagesOf('氛围灯-色轮'));
check('氛围灯-色轮 抽到 6 个候选（options）', wheel.length === 6, wheel);
check('氛围灯-色轮 第 1 项 = 暮光紫', wheel[0]?.label === '暮光紫', wheel[0]);

const seat = extractCandidates(messagesOf('座椅-调节'));
check('座椅-调节 抽到按钮候选（actions）', seat.length >= 1, seat);
check('座椅-调节 第 1 项 = 一键复位', seat[0]?.label === '一键复位', seat[0]);

const chat = extractCandidates(messagesOf('语音-对话'));
check('语音-对话 抽到气泡/按钮候选', chat.length >= 1, chat);
check('语音-对话 不含屏头标题', chat.every(item => item.label !== '语音-对话' && item.label !== '对话'), chat);

const hero = extractCandidates(messagesOf('导航-主界面'));
check('无列表屏为空或仅按钮（不抛异常）', Array.isArray(hero), hero);

// ---- 指代解析 ----
const windowOf = (labels: string[]): ContextTurn[] => [
  {
    text: '找附近有停车场的餐厅',
    tier: 'library',
    screen: '导航-语音搜索',
    genre: 'grid',
    candidates: labels.map((label, i) => ({index: i + 1, label})),
  },
];
const base = windowOf(['中央商场', '人民公园', '老码头', '世纪大道', '滨江公园', '城东']);
check('「我选第一个吧」→ ordinal 1', parseFollowup('我选第一个吧', base)?.candidate.label === '中央商场', parseFollowup('我选第一个吧', base));
check('「第 2 个」→ ordinal 2', parseFollowup('第 2 个', base)?.candidate.label === '人民公园');
check('「第二个」→ ordinal 2', parseFollowup('第二个', base)?.candidate.label === '人民公园');
check('「就它」→ deictic 1', parseFollowup('就它', base)?.candidate.label === '中央商场');
check('「换一个」→ next 2', parseFollowup('换一个', base)?.candidate.label === '人民公园');
// 选完餐厅到了 map 详情，「换一个」应回到上一张列表换下一家，而不是点 map 上的按钮。
const afterPick = [...base, {
  text: '我选第一个吧',
  tier: 'library',
  screen: '导航-主界面',
  genre: 'map',
  candidates: [{index: 1, label: '路线'}, {index: 2, label: '图层'}],
}];
check('「换一个」跳过 map 按钮，回到列表第 2 项', parseFollowup('换一个', afterPick)?.candidate.label === '人民公园', parseFollowup('换一个', afterPick));
check('越界「第 9 个」不解析', parseFollowup('第 9 个', base) === null);
check('无候选窗口不解析', parseFollowup('第一个', [{...base[0], candidates: []}]) === null);
check('无关句不误判', parseFollowup('空调调到 22 度', base) === null);

// ---- 合成句 ----
const f = parseFollowup('我选第一个吧', base)!;
check('grid 合成「导航去」', composeFollowupText(f, base) === '导航去「中央商场」', composeFollowupText(f, base));
const pickerWindow = windowOf(['暮光紫', '破晓橙']);
const pf = parseFollowup('选第一个', pickerWindow)!;
check('picker 合成设值句', composeFollowupText(pf, pickerWindow).includes('暮光紫'), composeFollowupText(pf, pickerWindow));

// ---- 滑窗 FIFO ----
let w: ContextTurn[] = [];
for (let i = 1; i <= 7; i += 1) {
  w = recordTurn(w, {text: '第' + i + '轮', tier: 'library', screen: '屏' + i, genre: 'grid', candidates: [{index: 1, label: 'x' + i}]});
}
check('7 轮进窗口只留 5', w.length === 5, w.length);
check('窗口是最近 5 轮（第3..7）', w[0].text === '第3轮' && w[4].text === '第7轮', w.map(t => t.text));
check('提示词块包含候选编号', windowBlock(w).includes('[5]') && windowBlock(w).includes('第7轮'), windowBlock(w));
check('空窗口提示词块为空串', windowBlock([]) === '', windowBlock([]));

// ---- 会话存储 + TTL ----
const store = createSessionStore({turns: 5, ttlMs: 30});
store.set('s1', base);
check('同会话读回窗口', store.get('s1').length === 1);
store.set('s2', []);
store.reset('s1');
check('reset 后为空', store.get('s1').length === 0);

// ---- resolver 链路：context + 指代 ----
const history: ContextTurn[] = [
  {
    text: '找附近有停车场的餐厅',
    tier: 'library',
    screen: '导航-语音搜索',
    genre: 'grid',
    candidates: nav,
  },
];
const follow = await resolveIntent('我选第一个吧', {history, llm: false, driving: false, gear: 'P', speed: 0});
check('指代命中后 context.followup.picked = 人民广场', follow.context?.followup?.picked === '人民广场', follow.context);
check('指代命中后 context.windowSize = 1', follow.context?.windowSize === 1, follow.context);
check('envelope.text 保留用户原话', follow.text === '我选第一个吧', follow.text);
check('无 history 时不产生 context.followup', (await resolveIntent('我选第一个吧', {llm: false})).context?.followup === undefined);

const direct = await resolveIntent('空调调到 22 度', {history, llm: false, driving: false, gear: 'P', speed: 0});
check('普通句带 history 仍正常解析', direct.ok === true, direct.tier);

// 回滚开关：A2UI_CONTEXT_TURNS=0 时指代不解析、窗口不进提示词。
process.env.A2UI_CONTEXT_TURNS = '0';
const off = await resolveIntent('我选第一个吧', {history, llm: false, driving: false, gear: 'P', speed: 0});
delete process.env.A2UI_CONTEXT_TURNS;
check('A2UI_CONTEXT_TURNS=0 时不解析指代', off.context?.followup === undefined, off.context);
check('A2UI_CONTEXT_TURNS=0 时无窗口', (off.context?.windowSize ?? 0) === 0, off.context);

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
