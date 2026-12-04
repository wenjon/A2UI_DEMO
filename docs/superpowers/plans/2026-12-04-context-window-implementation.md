# 上下文滑动窗口与指代解析 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给车机生成链路加「最近 5 轮场景窗口 + 确定性指代解析」，让「我选第一个吧」这类追问解析到上一屏候选项，而不是随机猜屏。

**Architecture:** 新增无 LLM 依赖的 `demo/server/hmi-context.ts`（窗口 / 候选抽取 / 指代解析 / 合成句 / 提示词块 / 会话存储）。`resolveIntent` 增加 `history` 入参并在提示词里注入窗口；指代命中时先合成一句完整意图再走原解析。5173 的 Vite 插件与 8787 的 Python 控制台各自维护进程内会话窗口，node CLI 新增 `--history`。Python 侧 `resolve.py` 不接窗口，单句 parity 不变。

**Tech Stack:** TypeScript（node v25.7 直接运行 `.ts`，type-stripping）、Vite dev plugin、Python 3 标准库 `http.server`、A2UI v0.9 消息。

## Global Constraints

- 本仓库不是 git 仓库：**不要** 执行 `git commit`；每个任务末尾做「自测 + 记下改动文件」即可，收尾统一同步 `_publish/A2UI_DEMO`。
- 所有中文文案保持中文；代码注释用中文，风格与现有文件一致。
- 不传 `sandbox_permissions`（本会话审批被禁用）。
- 禁止 inline `node -e` / `python -c` 处理含中文/正则/引号的脚本：写到 `$env:TEMP\a2ui_*.js|.py|.mjs` 再运行，跑完删除。
- 默认窗口 5 轮（`A2UI_CONTEXT_TURNS`），`0` = 关闭上下文；TTL 默认 30 分钟（`A2UI_CONTEXT_TTL_MIN`）。
- `resolveIntent` 不传 `history` 时行为必须与改动前逐字一致（parity 73/73 为红线）。
- node 命令统一：`D:\nodejs\node.exe`；Python：`C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`。
- 跑 demo 相关命令的工作目录：`D:\Ai\A2UI\demo`；Python 控制台工作目录：`D:\Ai\A2UI`。

## 文件结构

| 文件 | 动作 | 职责 |
| --- | --- | --- |
| `demo/server/hmi-context.ts` | 新建 | 窗口类型、候选抽取、指代解析、合成句、提示词块、会话存储（无 LLM） |
| `demo/server/selftest-context.ts` | 新建 | 上述模块 + resolver 窗口链路的离线自测 |
| `demo/server/hmi-resolver.ts` | 修改 | `ResolveEnv.history`、`Envelope.context`、提示词注入、指代预处理 |
| `demo/server/hmi-cli.ts` | 修改 | `--history <json>`、payload 透传 `context` / `nextTurn` |
| `demo/server/plugin.ts` | 修改 | `/api/generate` 收 `sessionId`、进程内窗口、记录本轮 |
| `demo/src/App.tsx` | 修改 | sessionStorage sessionId、摘要栏上下文标签、类型 |
| `android-demo/server/a2ui_console_server.py` | 修改 | 进程内会话语义窗口、传 `--history`、记录本轮、`/api/generate` 与 `/api/hmi/scene` 接 sessionId |
| `android-demo/console/app.js` | 修改 | 请求体带 sessionId、右栏显示上下文解析结果 |
| `inventory/resolver/prompts/scene-spec.md` | 修改 | 新增「上下文（最近对话）」通用规则 |
| `demo/shared/hmi-resolver.json` | 重建 | `python export.py` 后复制 |

---

### Task 1: 上下文核心模块 + 离线自测

**Files:**
- Create: `demo/server/hmi-context.ts`
- Create: `demo/server/selftest-context.ts`
- Modify: `demo/package.json`（加 `selftest:context` script）

**Interfaces:**
- Produces:
  - `type ContextCandidate = {index: number; label: string; sub?: string}`
  - `type ContextTurn = {text: string; tier: string; screen: string | null; genre: string; candidates: ContextCandidate[]; picked?: {index: number; label: string}}`
  - `extractCandidates(messages: A2uiMessage[]): ContextCandidate[]`
  - `parseFollowup(text: string, window: ContextTurn[]): Followup | null`
  - `composeFollowupText(followup: Followup, window: ContextTurn[]): string`
  - `windowBlock(window: ContextTurn[], maxTurns?: number): string`
  - `recordTurn(window: ContextTurn[], turn: ContextTurn): ContextTurn[]`
  - `createSessionStore(opts?: {turns?: number; ttlMs?: number}): {get(id: string): ContextTurn[]; set(id: string, turns: ContextTurn[]): void; reset(id: string): void}`
  - `turnFromEnvelope(text, envelope): ContextTurn`
- Consumes: `A2uiMessage` type from `./hmi-resolver.ts`（`export type A2uiMessage = Record<string, any>`）。

- [ ] **Step 1: 写失败测试 `demo/server/selftest-context.ts`**

```ts
/**
 * 上下文窗口 / 候选抽取 / 指代解析的离线自测。
 * Run: node demo/server/selftest-context.ts
 * 不调模型、不起服务：只用 demo/shared/hmi-resolver.json 里的真实屏做样例。
 */
import {readFileSync} from 'node:fs';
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

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-context.ts
```
Expected: `ERR_MODULE_NOT_FOUND`（`./hmi-context.ts` 还不存在）。

- [ ] **Step 3: 写 `demo/server/hmi-context.ts` 实现**

```ts
/**
 * 多轮上下文：最近 N 轮场景窗口、候选抽取、指代解析、合成句、会话存储。
 * 这层不调模型、不碰版面：候选从 A2UI 消息的 updateDataModel.value 结构化数据里取，
 * 取不到才用 HmiText 几何兜底，避免把屏头标题/底栏当成可选项。
 */
import type {A2uiMessage} from './hmi-resolver.ts';
export type {A2uiMessage};

export type ContextCandidate = {index: number; label: string; sub?: string};
export type ContextTurn = {
  text: string;
  tier: string;
  screen: string | null;
  genre: string;
  candidates: ContextCandidate[];
  picked?: {index: number; label: string};
};
export type FollowupKind = 'ordinal' | 'next' | 'deictic';
export type Followup = {
  kind: FollowupKind;
  candidate: ContextCandidate;
  previousScreen: string | null;
  previousGenre: string;
};

/** 屏 chrome 文字：这些即使出现在 HmiText 里也不当候选项。 */
const CHROME_WORDS = new Set([
  '关闭', '×', '车辆', '空调', '座椅', '媒体', '电话', '返回', '行车可用', '暂停',
  '上一步', '下一步', '开始', '暂停', '退出', '收起', '展开', '确定', '取消', '保存',
  '返回首页', '夜间模式', '白天模式', '声音', '静音',
]);

const NUMERALS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 两: 2,
};

export function contextTurns(): number {
  const raw = process.env.A2UI_CONTEXT_TURNS;
  if (raw === undefined || raw === '') return 5;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 5;
  return Math.min(10, Math.floor(n));
}

export function contextTtlMs(): number {
  const raw = process.env.A2UI_CONTEXT_TTL_MIN;
  const minutes = raw === undefined || raw === '' ? 30 : Number(raw);
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : 30;
  return Math.floor(safe * 60 * 1000);
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || CHROME_WORDS.has(text)) return null;
  return text;
}

function valueOf(messages: A2uiMessage[]): Record<string, any> {
  const message = messages.find(item => item?.updateDataModel)?.updateDataModel;
  const value = message?.value;
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function pairsFrom(value: unknown): ContextCandidate[] {
  if (!Array.isArray(value)) return [];
  const out: ContextCandidate[] = [];
  for (const row of value) {
    const label = Array.isArray(row) ? cleanText(row[0]) : cleanText(row);
    const sub = Array.isArray(row) ? cleanText(row[1]) : null;
    if (label) out.push({index: 0, label, ...(sub ? {sub} : {})});
  }
  return out;
}

/** HmiText 几何兜底：按 y/x 排序，同一行（y 差 ≤28）配对 label/sub。 */
function geometryCandidates(messages: A2uiMessage[]): ContextCandidate[] {
  const components = (messages.find(item => item?.updateComponents)?.updateComponents?.components ?? []) as any[];
  const texts = components
    .filter(item => item && item.component === 'HmiText' && typeof item.text === 'string')
    .map(item => ({x: Number(item.x) || 0, y: Number(item.y) || 0, text: String(item.text).trim()}))
    .filter(item => item.text && !CHROME_WORDS.has(item.text))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const groups: {y: number; items: {x: number; text: string}[]}[] = [];
  for (const item of texts) {
    const group = groups.find(existing => Math.abs(existing.y - item.y) <= 28);
    if (group) group.items.push({x: item.x, text: item.text});
    else groups.push({y: item.y, items: [{x: item.x, text: item.text}]});
  }
  const out: ContextCandidate[] = [];
  for (const group of groups) {
    group.items.sort((a, b) => a.x - b.x);
    const label = cleanText(group.items[0]?.text);
    if (!label) continue;
    const sub = cleanText(group.items[1]?.text);
    out.push({index: 0, label, ...(sub ? {sub} : {})});
  }
  return out;
}

export function extractCandidates(messages: A2uiMessage[], limit = 6): ContextCandidate[] {
  const value = valueOf(messages);
  const out: ContextCandidate[] = [];
  const seen = new Set<string>();
  const take = (items: ContextCandidate[]) => {
    for (const item of items) {
      if (out.length >= limit) return;
      if (seen.has(item.label)) continue;
      seen.add(item.label);
      out.push(item);
    }
  };
  // 数据模型优先：rows → options → pins → bubbles → actions；都没有才几何兜底。
  take(pairsFrom(value.rows));
  take(pairsFrom(value.options));
  take(pairsFrom(value.pins));
  take(pairsFrom(value.bubbles).slice(-3));
  take(pairsFrom(value.actions));
  if (out.length === 0) take(geometryCandidates(messages));
  return out.slice(0, limit).map((item, position) => ({...item, index: position + 1}));
}

function normalize(text: string): string {
  return text
    .replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[，。！？、；：,.!?;:]/g, ' ')
    .replace(/[吧呢啊呀嘛了哦]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function ordinalIndex(normalized: string): number | null {
  const match = /第?([一二三四五六七八九十两]+|[0-9]+)个(?:选项|方案|结果|地方|地点)?/.exec(normalized);
  if (!match) return null;
  const raw = match[1];
  if (/^[0-9]+$/.test(raw)) {
    const n = Number(raw);
    return n >= 1 ? n : null;
  }
  let value = 0;
  for (const char of raw) {
    if (char === '十') value = value === 0 ? 10 : value * 10;
    else if (NUMERALS[char]) value = value === 0 ? NUMERALS[char] : value + NUMERALS[char];
    else return null;
  }
  return value >= 1 ? value : null;
}

/** 找到最近一个还有 ≥N 个候选的轮次（供「换一个」用）。 */
function recentListTurn(window: ContextTurn[], need = 2): ContextTurn | null {
  for (let i = window.length - 1; i >= 0; i -= 1) {
    if (window[i].candidates.length >= need) return window[i];
  }
  return null;
}

export function parseFollowup(text: string, window: ContextTurn[]): Followup | null {
  const last = window[window.length - 1];
  if (!last || !last.candidates.length) return null;
  const normalized = normalize(text);
  const withCandidate = (kind: FollowupKind, candidate: ContextCandidate): Followup => ({
    kind,
    candidate,
    previousScreen: last.screen,
    previousGenre: last.genre,
  });
  const ordinal = ordinalIndex(normalized);
  if (ordinal !== null) {
    if (ordinal > last.candidates.length) return null;
    return withCandidate('ordinal', last.candidates[ordinal - 1]);
  }
  if (/^(换|再来|再换|下|另外)(一个|一份|一家|个|条|种)?$/.test(normalized) || normalized.includes('换一个') || normalized.includes('下一个') || normalized.includes('再来一个')) {
    const list = recentListTurn(window) ?? last;
    const baseIndex = list.picked?.index ?? 1;
    const nextIndex = baseIndex >= list.candidates.length ? 1 : baseIndex + 1;
    return withCandidate('next', list.candidates[nextIndex - 1]);
  }
  if (normalized.includes('选它') || normalized.includes('就它') || normalized.includes('就要它') || normalized.includes('这个') || normalized.includes('那个') || normalized.includes('刚才那个')) {
    return withCandidate('deictic', last.candidates[0]);
  }
  return null;
}

export function composeFollowupText(followup: Followup, window: ContextTurn[]): string {
  const label = followup.candidate.label;
  const genre = followup.previousGenre;
  const screen = followup.previousScreen ?? '上一屏';
  if (genre === 'map' || genre === 'grid' || genre === 'list') return `导航去「${label}」`;
  if (genre === 'picker' || genre === 'control' || genre === 'settings') return `把「${label}」设到「${screen}」`;
  if (genre === 'chat') return `用户回复「${label}」`;
  void window;
  return `「${label}」`;
}

export function windowBlock(window: ContextTurn[], maxTurns = contextTurns()): string {
  if (!window.length || maxTurns <= 0) return '';
  const recent = window.slice(-maxTurns);
  const lines = `最近 ${recent.length} 轮（最近在后）：`;
  const body = recent.map((turn, position) => {
    const tag = turn.screen ? ` → 屏「${turn.screen}」(${turn.genre})` : '';
    const candidates = turn.candidates.length
      ? '\n      候选：' + turn.candidates.slice(0, 6).map(item => `${item.index}. ${item.label}`).join(' ')
      : '';
    return `- [${position + 1}] 用户：${turn.text.replace(/\n/g, ' ')}${tag}${candidates}`;
  });
  return lines + '\n' + body.join('\n') + '\n规则：本次输入是对上一屏的回应吗？若是，请延续同一意图领域并填对应槽位。';
}

export function recordTurn(window: ContextTurn[], turn: ContextTurn, turns = contextTurns()): ContextTurn[] {
  if (turns <= 0) return [];
  return [...window, turn].slice(-turns);
}

export function createSessionStore(opts: {turns?: number; ttlMs?: number} = {}) {
  const turns = opts.turns ?? contextTurns();
  const ttlMs = opts.ttlMs ?? contextTtlMs();
  const entries = new Map<string, {turns: ContextTurn[]; at: number}>();
  const sweep = () => {
    const now = Date.now();
    for (const [id, entry] of entries) if (now - entry.at > ttlMs) entries.delete(id);
  };
  return {
    get(id: string): ContextTurn[] {
      sweep();
      return entries.get(id)?.turns ?? [];
    },
    set(id: string, value: ContextTurn[]) {
      entries.set(id, {turns: value.slice(-turns), at: Date.now()});
    },
    reset(id: string) {
      entries.delete(id);
    },
    size(): number {
      sweep();
      return entries.size;
    },
  };
}

/** 解析结果 → 要记进窗口的一轮。 */
export function turnFromEnvelope(
  text: string,
  envelope: {
    tier: string;
    screen: string | null;
    genre: string;
    messages?: A2uiMessage[];
    context?: {windowSize: number; followup?: {picked: string}};
  },
): ContextTurn {
  const candidates = extractCandidates(envelope.messages ?? []);
  const followup = envelope.context?.followup;
  const pickedIndex = followup ? candidates.findIndex(item => item.label === followup.picked) + 1 : 0;
  return {
    text,
    tier: envelope.tier,
    screen: envelope.screen,
    genre: envelope.genre,
    candidates,
    ...(pickedIndex > 0 ? {picked: {index: pickedIndex, label: followup!.picked}} : {}),
  };
}
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-context.ts
```
Expected: 全部 `ok`，末行 `全部通过`，exit 0。若有失败按提示修 `hmi-context.ts`（不要改测试断言去迁就实现，除非断言本身写错）。

- [ ] **Step 5: 加 npm script 并做 typecheck**

改 `demo/package.json` 的 `scripts`：
```json
"selftest:context": "node server/selftest-context.ts"
```
```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
```
Expected: rc=0（无输出或 `tsc` 正常退出）。

---

### Task 2: resolver 接入窗口 + CLI `--history`

**Files:**
- Modify: `demo/server/hmi-resolver.ts`（`ResolveEnv`、`Envelope`、`buildInferenceUser`、`callInference`、`inferWithRetry`、`resolveIntent`）
- Modify: `demo/server/hmi-cli.ts`（`--history`、payload `context`/`nextTurn`）
- Modify: `demo/server/selftest-context.ts`（加 resolver 链路断言）

**Interfaces:**
- Consumes: Task 1 的 `ContextTurn`、`parseFollowup`、`composeFollowupText`、`windowBlock`、`turnFromEnvelope`。
- Produces:
  - `ResolveEnv` 新字段 `history?: ContextTurn[]`
  - `Envelope` 新字段 `context?: {windowSize: number; followup?: {kind: 'ordinal'|'next'|'deictic'; picked: string; fromScreen: string | null}}`
  - CLI payload `resolver.context`、`resolver.nextTurn`
  - `node demo/server/hmi-cli.ts --resolver --prompt … --history <file>`（file 内容 `{"turns":[...]}`）

- [ ] **Step 1: 加测试（先失败）**

在 `selftest-context.ts` 末尾（`全部通过` 之前）插入：

```ts
// ---- resolver 链路：context + 指代 ----
import {resolveIntent} from './hmi-resolver.ts';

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
```
注意：该文件顶部是普通 `import`/`const`，最后这几行含顶层 `await`，node 以 module 运行支持顶层 await；把 `import {resolveIntent}` 挪到文件顶部 import 区，`nav` 变量在顶部已定义，测试插在结尾。

- [ ] **Step 2: 跑测试确认失败**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-context.ts
```
Expected: `context` 为 undefined 的断言失败（`FAIL 指代命中后 …`）。

- [ ] **Step 3: 改 `hmi-resolver.ts`**

a) 顶部加导入与类型：
```ts
import {
  parseFollowup,
  composeFollowupText,
  windowBlock,
  contextTurns,
  type ContextTurn,
  type Followup,
} from './hmi-context.ts';
```
b) `ResolveEnv` 加字段：
```ts
export type ResolveEnv = {
  driving?: boolean;
  gear?: string;
  speed?: number;
  bind?: boolean;
  llm?: boolean;
  /** 最近若干轮的场景窗口（由调用方的会话存储传入）；不传 = 单轮，行为与改动前一致。 */
  history?: ContextTurn[];
};
```
c) `Envelope` 加字段：
```ts
  /** 本次请求的上下文解释结果（只在带 history / 命中指代时出现）。 */
  context?: {
    windowSize: number;
    followup?: {kind: 'ordinal' | 'next' | 'deictic'; picked: string; fromScreen: string | null};
  };
```
d) `buildInferenceUser` 签名加 `history: ContextTurn[] = []`，在「参考图库里最接近的 3 个屏幕」之前插入窗口块：
```ts
export function buildInferenceUser(
  text: string,
  env: Envelope['env'],
  candidates: ScreenEntry[],
  history: ContextTurn[] = [],
): string {
  const envLine = `${env.gear} 挡 · ${env.speed} km/h · ${env.driving ? '行车中' : '驻车'}`;
  const lines: string[] = [];
  for (const [position, candidate] of candidates.slice(0, 3).entries()) {
    const first = (candidate.refs ?? [])[0];
    const refText = first ? `${first.screen}：${first.desc}` : '（图库暂无截图）';
    lines.push(`${position + 1}. ${candidate.name} | genre=${candidate.genre} | 参考截图：${refText}`);
  }
  const block = windowBlock(history);
  return (
    `用户意图：${text}\n环境：${envLine}\n` +
    (block ? block + '\n\n' : '') +
    '参考图库里最接近的 3 个屏幕（只看风格，不要改 genre 闭集）：\n' +
    lines.join('\n') +
    '\n\n请输出 scene-spec JSON。'
  );
}
```
e) `callInference` / `inferWithRetry` 加 `history` 透传：
```ts
async function callInference(
  text: string,
  env: Envelope['env'],
  candidates: ScreenEntry[],
  index: ResolverIndex,
  extraUserMessage?: string,
  history: ContextTurn[] = [],
): Promise<Inferred> {
  const messages: ChatMessage[] = [
    {role: 'system', content: promptSystem(index.prompt)},
    {role: 'user', content: buildInferenceUser(text, env, candidates, history)},
  ];
  ...
}
```
`inferWithRetry` 签名加 `history: ContextTurn[] = []` 并传给 `callInference(text, env, candidates, index, retryMsg, history)`。
f) `resolveIntent` 入口加指代预处理，并让所有返回分支带上 `context`：
```ts
export async function resolveIntent(text: string, env: ResolveEnv = {}): Promise<Envelope> {
  const index = getResolverIndex();
  const history = env.history ?? [];
  const windowSize = history.length;
  const followup = parseFollowup(text, history);
  if (followup) {
    const composed = composeFollowupText(followup, history);
    // 合成句只用于内部解析；对外的 text / 屏名仍是用户原话 + 解析结果。
    const envelope = await resolveIntent(composed, {...env, history, _composed: true});
    envelope.text = text;
    envelope.context = {
      windowSize,
      followup: {kind: followup.kind, picked: followup.candidate.label, fromScreen: followup.previousScreen},
    };
    if (envelope.reasons) envelope.reasons.push(`上下文选择：${followup.candidate.label}（上一屏「${followup.previousScreen ?? '—'}」）`);
    return envelope;
  }
  const envelope = emptyEnvelope(text, env);
  if (history.length) envelope.context = {windowSize};
  ...
```
在第二层调用处把 history 传进去：
```ts
const inferred = await inferWithRetry(text, envelope.env, hit, index, history);
```
在 return 前补：
```ts
if (history.length && envelope.context === undefined) envelope.context = {windowSize};
```
`ResolveEnv` 不要暴露 `_composed`（内部用）→ 改用局部变量：
```ts
export async function resolveIntent(
  text: string,
  env: ResolveEnv = {},
  internals: {composed?: boolean} = {},
): Promise<Envelope> {
  ...
  if (followup && !internals.composed) {
    const envelope = await resolveIntent(composed, {...env, history}, {composed: true});
```
（`resolveIntent` 的其他调用点只传 2 个参数，不受影响。）

- [ ] **Step 4: 跑测试确认通过**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-context.ts
& "D:\nodejs\npm.cmd" run typecheck
```
Expected: 全部通过 + typecheck rc=0。

- [ ] **Step 5: CLI `--history` 与输出字段**

`runResolve` 的 `options` 加 `history?: ContextTurn[]`，调用 `resolveIntent` 时传 `{..., history: options.history}`；payload 的 `resolver` 加：
```ts
context: envelope.context,
nextTurn: turnFromEnvelope(prompt, {
  tier: envelope.tier,
  screen: envelope.screen,
  genre: envelope.genre,
  messages,
  context: envelope.context,
}),
```
`main()` 读文件：
```ts
const historyRaw = readFlag('history');
let history: ContextTurn[] | undefined;
if (historyRaw) {
  if (!argv.includes('--resolver')) {
    process.stderr.write('hmi-cli: --history 只对 --resolver 路径生效\n');
  } else {
    const parsed = JSON.parse(readFileSync(historyRaw, 'utf8')) as {turns?: ContextTurn[]};
    history = Array.isArray(parsed?.turns) ? parsed.turns : [];
  }
}
```
`runResolve` 调用处加 `history`。`HELP_TEXT` 参数区加一行：
```
  --history <file>    --resolver 用的上下文窗口（JSON：{"turns":[...]}）
```
导入 `turnFromEnvelope`、`type ContextTurn`。

- [ ] **Step 6: 手工验证 CLI**

```powershell
Set-Location D:\Ai\A2UI
'{"turns":[{"text":"找附近有停车场的餐厅","tier":"library","screen":"导航-语音搜索","genre":"grid","candidates":[{"index":1,"label":"人民广场"},{"index":2,"label":"人民公园"}]}]}' | Set-Content -Encoding utf8 "$env:TEMP\a2ui_history.json"
& "D:\nodejs\node.exe" demo\server\hmi-cli.ts --resolver --prompt "我选第一个吧" --history "$env:TEMP\a2ui_history.json" --pretty | Select-Object -First 30
Remove-Item "$env:TEMP\a2ui_history.json" -Force
```
Expected: `resolver.context.followup.picked=人民广场`，`resolver.nextTurn.candidates[0].label=人民广场`；不带 `--history` 时该字段无 `followup`。

---

### Task 3: 5173 面板（Vite plugin + App.tsx）

**Files:**
- Modify: `demo/server/plugin.ts`
- Modify: `demo/src/App.tsx`

**Interfaces:**
- Consumes: `resolveIntent(..., {history})`、`turnFromEnvelope`、`createSessionStore`。
- Produces: `/api/generate` 接受 `sessionId?: string`，响应新增 `sessionId`、`resolver.context`、`resolver.nextTurn`。

- [ ] **Step 1: plugin 接会话**

`plugin.ts` 顶部导入：
```ts
import {randomUUID} from 'node:crypto';
import {createSessionStore, recordTurn, turnFromEnvelope} from './hmi-context.ts';
```
模块级：
```ts
const resolverSessions = createSessionStore();
```
`resolverGenerate(prompt, started, sessionId: string)` 内部：
```ts
const history = resolverSessions.get(sessionId);
envelope = await resolveIntent(prompt, {driving: false, gear: 'P', speed: 0, llm: true, history});
...
const turn = turnFromEnvelope(prompt, envelope);
resolverSessions.set(sessionId, recordTurn(history, turn));
```
（`recordTurn` 从 `./hmi-context.ts` 导入；`resolverGenerate` 返回里加 `sessionId`。）
`/api/generate` 处理器：
```ts
const body = JSON.parse(await readBody(request)) as {prompt?: unknown; sessionId?: unknown};
...
const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim()
  ? body.sessionId.trim().slice(0, 64)
  : crypto.randomUUID();
const resolved = await resolverGenerate(body.prompt, started, sessionId);
```
`crypto.randomUUID` 来自 `node:crypto` 的 `randomUUID`（不是 default 导出），用：
```ts
import {randomUUID} from 'node:crypto';
```
响应里 `sessionId` 已由 resolverGenerate 带回；非 resolver 路径的旧 generateUi 返回也补 `sessionId`（fallback 分支）：
```ts
const result = await generateUi(body.prompt);
sendJson(response, 200, {...result, sessionId});
return;
```

- [ ] **Step 2: App.tsx 带 sessionId + 摘要标签**

`ResolverMeta` 加：
```ts
  context?: {
    windowSize: number;
    followup?: {kind: string; picked: string; fromScreen: string | null};
  };
```
`GenerateResult` 加 `sessionId?: string;`
`App.tsx` 顶部（模块区）加：
```ts
const SESSION_KEY = 'a2ui-session';
function sessionId(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}
function rememberSession(id: string) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    /* 隐私模式禁用 storage 就不记，服务端每次新建会话也能用 */
  }
}
```
`generate()`：
```ts
const known = sessionId();
const res = await fetch('/api/generate', {
  method: 'POST',
  headers: {'Content-Type': 'application/json; charset=utf-8'},
  body: JSON.stringify({prompt: text, mode, ...(known ? {sessionId: known} : {})}),
});
...
if (typeof (payload as {sessionId?: unknown}).sessionId === 'string') {
  rememberSession((payload as {sessionId: string}).sessionId);
}
```
摘要栏在「第二层 · 推理锚定」pill 之后加：
```tsx
{generated.resolver.context ? (
  <span className="pill" title={generated.resolver.context.followup
    ? `已解析「${generated.resolver.context.followup.picked}」← 上一屏「${generated.resolver.context.followup.fromScreen ?? '—'}」`
    : '本句结合了最近对话'}>
    上下文 {generated.resolver.context.windowSize} 轮
    {generated.resolver.context.followup ? ` · 已解析「${generated.resolver.context.followup.picked}」` : ''}
  </span>
) : null}
```

- [ ] **Step 3: 手测（服务已起时）**

```powershell
Set-Location D:\Ai\A2UI
node $env:TEMP\two_turn.mjs   # 见下方脚本
```
脚本内容（写入 `$env:TEMP\two_turn.mjs`）：
```js
const base = 'http://127.0.0.1:5173/api/generate';
async function turn(prompt, sessionId) {
  const t0 = Date.now();
  const r = await fetch(base, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({prompt, sessionId})});
  const j = await r.json();
  return {prompt, status: r.status, sessionId: j.sessionId, tier: j.resolver?.tier, screen: j.resolver?.screen, genre: j.resolver?.genre, ms: Date.now() - t0, ctx: j.resolver?.context, comps: j.components?.length};
}
const first = await turn('找附近有停车场的餐厅', undefined);
console.log(first);
const second = await turn('我选第一个吧', first.sessionId);
console.log(second);
```
Expected: 第二轮 `ctx.followup.picked` = 第一轮屏的候选 1 文本，`screen` 不是「座椅-调节」。

- [ ] **Step 4: typecheck**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
```
Expected: rc=0。

---

### Task 4: 8787 控制台（Python + console app）

**Files:**
- Modify: `android-demo/server/a2ui_console_server.py`
- Modify: `android-demo/console/app.js`

**Interfaces:**
- Consumes: `hmi-cli --history <file>`、`resolver.context`、`resolver.nextTurn`。
- Produces: `/api/generate` body `sessionId`；`/api/hmi/scene?session=…`；响应 `resolver.context`；右栏上下文提示。

- [ ] **Step 1: Python 会话存储**

模块顶部（`HMI_TIMEOUT` 附近）加：
```python
CONTEXT_TURNS = max(0, min(10, int(os.environ.get("A2UI_CONTEXT_TURNS", "5") or 5)))
CONTEXT_TTL_SEC = 30 * 60
try:
    CONTEXT_TTL_SEC = int(float(os.environ.get("A2UI_CONTEXT_TTL_MIN", "30") or 30) * 60)
except ValueError:
    pass
SESSION_WINDOWS = {}
SESSION_LOCK = threading.Lock()


def session_turns(session_id):
    if not session_id or CONTEXT_TURNS <= 0:
        return []
    now = time.time()
    with SESSION_LOCK:
        stale = [key for key, value in SESSION_WINDOWS.items() if now - value["at"] > CONTEXT_TTL_SEC]
        for key in stale:
            SESSION_WINDOWS.pop(key, None)
        entry = SESSION_WINDOWS.get(session_id)
        return list(entry["turns"]) if entry else []


def record_session_turn(session_id, turn):
    if not session_id or CONTEXT_TURNS <= 0 or not isinstance(turn, dict):
        return
    with SESSION_LOCK:
        entry = SESSION_WINDOWS.get(session_id) or {"turns": [], "at": time.time()}
        turns = entry["turns"] + [turn]
        entry["turns"] = turns[-CONTEXT_TURNS:]
        entry["at"] = time.time()
        SESSION_WINDOWS[session_id] = entry
```
顶部需确认已 `import time/threading/os`（文件已有）。

- [ ] **Step 2: run_hmi_cli 传 --history**

签名加 `history=None`：
```python
def run_hmi_cli(prompt, ..., allow_empty=False, history=None):
```
在 resolver 分支：
```python
    if resolver and history:
        history_path = os.path.join(tempfile.gettempdir(), "a2ui-history-" + uuid.uuid4().hex + ".json")
        with open(history_path, "w", encoding="utf-8") as handle:
            json.dump({"turns": history}, handle, ensure_ascii=False)
        argv += ["--history", history_path]
```
进程结束后 `finally` 里删除文件（`try/finally` 包住 subprocess.run 段），保证异常也清。顶部 import 区补两行（若已存在同名 import 就不重复）：
```python
import tempfile
import uuid
```

- [ ] **Step 3: hmi_scene 接 session_id**

签名加 `session_id=None`；resolver 调用处：
```python
history = session_turns(session_id)
resolved = run_hmi_cli(prompt, resolver=True, resolver_llm=resolver_llm_ready(), allow_empty=True, history=history)
```
成功后记录：
```python
    if isinstance(payload.get("resolver"), dict) and payload["resolver"].get("nextTurn"):
        record_session_turn(session_id, payload["resolver"]["nextTurn"])
```
返回 data 不新增字段（`resolver` 已原样透传 context/nextTurn）。

- [ ] **Step 4: 路由接 session**

`/api/generate`：
```python
session_id = str(payload.get("sessionId") or "").strip()[:64] or None
data = hmi_scene(..., channel=channel, session_id=session_id)
```
`/api/hmi/scene`：`session_id = (query.get("session") or [""])[0].strip()[:64] or None`，同样传入。

- [ ] **Step 5: console app.js**

`state` 加 `sessionId: ''`（第 48 行附近）；`buildGenerateBody`：
```js
  if (!state.sessionId) {
    try {
      state.sessionId = window.localStorage.getItem('a2ui-console-session') || '';
    } catch (error) { state.sessionId = ''; }
    if (!state.sessionId) {
      state.sessionId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    }
    try { window.localStorage.setItem('a2ui-console-session', state.sessionId); } catch (error) { /* 忽略 */ }
  }
  body.sessionId = state.sessionId;
```
`renderHmiIntent` 的 resolver 分支（`if (ui.hmiIntentEvidence)` 里）追加一行：
```js
      if (isObj(meta.context)) {
        var followup = isObj(meta.context.followup) ? meta.context.followup : null;
        ui.hmiIntentEvidence.appendChild(make('div', 'hmi-intent-line',
          '上下文 ' + (meta.context.windowSize || 0) + ' 轮'
          + (followup ? ' · 已解析「' + followup.picked + '」← 上一屏「' + (followup.fromScreen || '—') + '」' : '')
        ));
      }
```
（放在 evidence 列表渲染之前/之后都可，必须在 `hmiIntentInfo.hidden = false` 之前。）

- [ ] **Step 6: 语法检查 + 两轮手测**

```powershell
Set-Location D:\Ai\A2UI
& "C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" -m py_compile android-demo\server\a2ui_console_server.py
& "D:\nodejs\node.exe" --check android-demo\console\app.js
```
Expected: 都 rc=0。重启 8787 控制台后 POST 两轮（脚本同上，换成 `http://127.0.0.1:8787/api/generate`；第二轮带第一轮返回的 `sessionId`）：
Expected: 第二轮 `resolver.context.followup.picked` = 第一轮候选 1，屏不是「座椅-调节」。

---

### Task 5: 提示词规则 + 重建参考库 JSON

**Files:**
- Modify: `inventory/resolver/prompts/scene-spec.md`
- Rebuild: `inventory/resolver/export.json` → `demo/shared/hmi-resolver.json`

- [ ] **Step 1: 在 `scene-spec.md` 末尾加「## 上下文（最近对话）」段**（原文照抄设计 §7.1 四条规则）。

- [ ] **Step 2: 重建并复制**

```powershell
Set-Location D:\Ai\A2UI\inventory\resolver
& "C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" export.py
Copy-Item export.json D:\Ai\A2UI\demo\shared\hmi-resolver.json -Force
```
Expected: export.json 生成时间更新；`demo/shared/hmi-resolver.json` 大小变化不大（新增 ~200 字提示词）。

- [ ] **Step 3: 跑 parity 确认单句路径未变**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\resolver-parity.ts
```
Expected: 73/73 + 43/43 + 3/3、diffs 0（与改动前一致）。

---

### Task 6: 全套门禁 + 文档 + 发布镜像

**Files:**
- Modify: `demo/README.md`（上下文小节）
- Modify: `_publish/A2UI_DEMO`（同步）
- 截图：`inventory/resolver/shots/app-ctx-two-turn.png`（5173 两轮对话面板）

- [ ] **Step 1: 跑全部门禁**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
& "D:\nodejs\node.exe" server\selftest-hmi.ts
& "D:\nodejs\node.exe" server\selftest-context.ts
& "D:\nodejs\node.exe" server\resolver-parity.ts
Set-Location D:\Ai\A2UI
& "D:\nodejs\node.exe" --check android-demo\console\app.js
& "C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" -m py_compile android-demo\server\a2ui_console_server.py
```
Expected: typecheck rc=0；selftest-hmi「全部通过」；selftest-context「全部通过」；parity 73/73、43/43、3/3、diffs 0；node --check rc=0；py_compile rc=0。

- [ ] **Step 2: 起服务做端到端回放**

重启 5173（`npm run dev`）与 8787（`python android-demo/server/a2ui_console_server.py`），跑 Task 3/4 的两轮脚本；再连发 6 轮验证窗口只剩 5（检查第 7 次响应 `context.windowSize` 恒为 5）。用 App/浏览器截图存 `inventory/resolver/shots/app-ctx-two-turn.png`。

- [ ] **Step 3: 文档**

`demo/README.md` 加一节（放在生成面板说明之后）：
```
### 多轮上下文（最近 5 轮）
- 5173 面板与控制台都按 sessionId 维护最近 5 轮窗口（A2UI_CONTEXT_TURNS，0=关闭；A2UI_CONTEXT_TTL_MIN 默认 30 分钟）。
- 「第 N 个 / 就它 / 换一个 / 刚才那个」由 hmi-context.ts 确定性解析到上一屏候选，再合成一句完整意图走原解析。
- 换轮最多保留 6 个候选；摘要栏显示「上下文 N 轮 · 已解析…」。
```

- [ ] **Step 4: 同步发布镜像**

```powershell
Set-Location D:\Ai\A2UI
& "D:\nodejs\node.exe" "$env:TEMP\a2ui_sync_publish.js"
```
（继承现有同步脚本；若不存在则用 `_publish/A2UI_DEMO` 目录的既有同步脚本；同步后抽查 hash：hmi-context.ts、hmi-resolver.ts、plugin.ts、App.tsx、console py/js、prompts、hmi-resolver.json。）

---

## 自检（写完后跑一遍）

- [ ] Spec 覆盖：§3 数据模型→Task1；§4 候选抽取→Task1（含四类+兜底）；§5 指代→Task1；§6 合成句→Task1；§7 提示词→Task2+Task5；§8 接入→Task2/3/4；§9 配置→Task1/2；§10 测试→Task1/2/3/4/6；§11/§12 边界回滚→Task1（env 开关）。
- [ ] 类型一致：`ContextTurn`/`ContextCandidate`/`Followup` 名称在 Task1 定义，Task2/3/4 只用不重定义；`turnFromEnvelope` 只出现在 Task1 定义、Task2/3 引用。
- [ ] 无占位符：每个 Task 的代码/命令均可直接执行。
