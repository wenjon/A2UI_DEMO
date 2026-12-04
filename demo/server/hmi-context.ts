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
  '上一步', '下一步', '开始', '退出', '收起', '展开', '确定', '取消', '保存',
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

/** 聊天气泡是 [说话人, 内容]，候选应指「内容」，说话人放到副文本。 */
function bubblesFrom(value: unknown): ContextCandidate[] {
  if (!Array.isArray(value)) return [];
  const out: ContextCandidate[] = [];
  for (const row of value) {
    if (!Array.isArray(row)) continue;
    const label = cleanText(row[1]);
    const speaker = cleanText(row[0]);
    if (label) out.push({index: 0, label, ...(speaker ? {sub: speaker} : {})});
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
  take(bubblesFrom(value.bubbles).slice(-3));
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

/** 最近一个「列表类」轮次（供「换一个」用）：map/hero 上的按钮不算可选列表。 */
const LIST_GENRES = new Set(['grid', 'list', 'picker', 'control', 'settings']);

function recentListTurn(window: ContextTurn[], need = 2): ContextTurn | null {
  for (let i = window.length - 1; i >= 0; i -= 1) {
    const turn = window[i];
    if (turn.candidates.length >= need && LIST_GENRES.has(turn.genre)) return turn;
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
  // 「换一个 / 下一个」这类里也含「一个」，必须先于序号规则判断，否则会被当成「第一个」。
  if (
    /^(换|再来|再换|下|另外)(一个|一份|一家|个|条|种)?$/.test(normalized)
    || normalized.includes('换一个')
    || normalized.includes('下一个')
    || normalized.includes('再来一个')
    || normalized.includes('换一家')
  ) {
    const list = recentListTurn(window) ?? last;
    const baseIndex = list.picked?.index ?? 1;
    const nextIndex = baseIndex >= list.candidates.length ? 1 : baseIndex + 1;
    return withCandidate('next', list.candidates[nextIndex - 1]);
  }
  const ordinal = ordinalIndex(normalized);
  if (ordinal !== null) {
    if (ordinal > last.candidates.length) return null;
    return withCandidate('ordinal', last.candidates[ordinal - 1]);
  }
  if (
    normalized.includes('选它')
    || normalized.includes('就它')
    || normalized.includes('就要它')
    || normalized.includes('这个')
    || normalized.includes('那个')
    || normalized.includes('刚才那个')
  ) {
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
