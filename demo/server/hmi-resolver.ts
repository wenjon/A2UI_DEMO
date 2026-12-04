/**
 * 三层意图解析器的 TypeScript 移植（参考库检索 → LLM 推理 → 兜底）。
 *
 * 边界（别越界）：
 * **布局 / 坐标 / 组件树只在 Python 侧（inventory/resolver）算一次**，
 * 结果落到 `demo/shared/hmi-resolver.json`（= `inventory/resolver/export.json` 的副本）。
 * TS 运行时只做四件事：检索打分 → 查表取已编译消息 → 替换文字 / 走 bind 版本 → 可选 LLM 填槽。
 * 这样两套代码不会各写一套几何，TS 也不可能产出越界坐标。
 *
 * 打分规则与 `inventory/resolver/resolve.py` 逐字等价（对账脚本 `resolver-parity.ts` 守这条），
 * 任何不一致都改这里、不改 Python。
 *
 * 与 Python 的唯一数据补丁：卡级条目（249 张任务卡的任务卡名称）不在 export.json 里，
 * 这里按 Python 的同一口径从 `inventory/taskcard-v3.0.json`（只读）补一份索引。
 */
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chatCompletion, type ChatMessage} from './llm.ts';
import {
  parseFollowup,
  composeFollowupText,
  windowBlock,
  contextTurns,
  type ContextTurn,
} from './hmi-context.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

/** export.json 副本（Python `export.py` 生成，只读）。 */
export const resolverPath =
  process.env.A2UI_HMI_RESOLVER ?? path.resolve(here, '../shared/hmi-resolver.json');
/** 任务卡原表（只读；用来补「卡片名」检索条目，Python 检索里也有这一层）。 */
export const taskcardPath =
  process.env.A2UI_TASKCARD ?? path.resolve(here, '../../inventory/taskcard-v3.0.json');

export type A2uiMessage = Record<string, any>;

export type Refs = {id: string; screen: string; desc: string};

export interface ScreenEntry {
  key: string;
  name: string;
  genre: string;
  layout: string | null;
  parkedOnly: boolean;
  implemented: boolean;
  cards: number;
  source: string;
  refs: Refs[];
  specWords: string[];
  famWords: string[];
  messages?: A2uiMessage[];
  data?: Record<string, any>;
  bind?: Record<string, string>;
  messagesBind?: A2uiMessage[];
}

export interface FallbackTemplate {
  messages: A2uiMessage[];
  patch: Record<string, string[]>;
}

export interface ResolverIndex {
  version: string;
  generated: string;
  canvas: [number, number];
  catalog: string;
  libHit: number;
  libStrong: number;
  zoneWords: Set<string>;
  drivingSafe: string[];
  nonUi: string[];
  genres: Record<string, string>;
  fallbackKeywords: [string, string][];
  fallbackTemplates: Record<string, FallbackTemplate>;
  prompt: string;
  screens: ScreenEntry[];
  byName: Map<string, ScreenEntry>;
}

export interface TaskcardRow {
  code: string | null;
  name: string;
  desc: string;
  screen: string | null;
}

type Entry = {
  kind: 'screen' | 'card';
  screen: ScreenEntry;
  name: string;
  grams: Set<string>;
};

export interface RetrievalRow {
  screen: ScreenEntry;
  score: number;
  lexical: number;
  evidence: string[];
}

export type Tier = 'library' | 'inference' | 'fallback';

export type ResolveEnv = {
  driving?: boolean;
  gear?: string;
  speed?: number;
  bind?: boolean;
  /** 打开第二层（LLM 推理）；默认关。 */
  llm?: boolean;
  /** 最近若干轮的场景窗口（由调用方的会话存储传入）；不传 = 单轮，行为与改动前一致。 */
  history?: ContextTurn[];
};

export interface Envelope {
  text: string;
  env: {driving: boolean; gear: string; speed: number};
  tier: Tier;
  screen: string | null;
  genre: string;
  confidence: number;
  degraded: boolean;
  ok: boolean;
  components: number;
  evidence: string[];
  reasons: string[];
  messages: A2uiMessage[];
  errors: string[];
  bindings?: Record<string, string>;
  /** 推理层模型自己编的屏名（只做锚定依据，不是结果）。 */
  inferred_name?: string;
  /** 本次请求的上下文解释结果（只在带 history / 命中指代时出现）。 */
  context?: {
    windowSize: number;
    followup?: {kind: 'ordinal' | 'next' | 'deictic'; picked: string; fromScreen: string | null};
  };
}

// ---------------------------------------------------------------- 基础算子
// 这三件是「与 Python 逐字等价」的关键：round 用银行家舍入、切片按码点、bigram 按码点。

/** Python `round(x, n)`：round-half-to-even（JS 的 Math.round 是 half-up，不能直接用）。 */
export function pyRound(value: number, digits: number): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded: number;
  if (Math.abs(diff - 0.5) < 1e-9) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(scaled);
  }
  return rounded / factor;
}

/** Python 字符串切片（按 Unicode 码点，不是 UTF-16 单元）。 */
export function pySlice(text: string, end: number): string {
  return Array.from(text).slice(0, end).join('');
}

const BIGRAM_SEPARATORS = /[\s，。；：、,.!?！？()（）\/·\-]+/g;

/** `library.bigrams()`：小写 → 去掉分隔符 → 相邻二字集合；去空则退回单元素集合。 */
export function bigrams(text: string): Set<string> {
  const cleaned = text.toLowerCase().replace(BIGRAM_SEPARATORS, '');
  const chars = Array.from(cleaned);
  const grams = new Set<string>();
  for (let index = 0; index < chars.length - 1; index += 1) {
    grams.add(chars[index] + chars[index + 1]);
  }
  if (grams.size === 0) grams.add(cleaned);
  return grams;
}

// ---------------------------------------------------------------- 索引加载

function readJson(filePath: string): any {
  return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

let cachedTaskcards: {cards: TaskcardRow[]; source: string; found: boolean} | null = null;

/**
 * 读任务卡原表，抽成和 Python `load_excel()` 一样的行（F=编号、G=任务卡名称、J=描述、R=车机界面）。
 * 表不存在时返回空表而不是抛错：demo 在没有 inventory 的环境里仍能跑（只是少一层卡片名检索）。
 */
export function taskcardRows(): {cards: TaskcardRow[]; source: string; found: boolean} {
  if (cachedTaskcards) return cachedTaskcards;
  try {
    const raw = readJson(taskcardPath);
    const sheets = raw.sheets ?? {};
    const sheetName = Object.keys(sheets).find(name => name.includes('任务卡'));
    const rows = sheetName ? (sheets[sheetName] as any[]).slice(1) : [];
    const cards = rows.map(row => ({
      code: typeof row.F === 'string' && row.F ? row.F : null,
      name: typeof row.G === 'string' ? row.G : '',
      desc: typeof row.J === 'string' ? row.J : '',
      screen: typeof row.R === 'string' ? row.R : null,
    }));
    cachedTaskcards = {cards, source: taskcardPath, found: true};
  } catch {
    cachedTaskcards = {cards: [], source: taskcardPath, found: false};
  }
  return cachedTaskcards;
}

let cachedIndex: ResolverIndex | null = null;

/** 懒加载 export.json + 卡片索引（首次调用约 30ms，之后走缓存）。 */
export function getResolverIndex(): ResolverIndex {
  if (cachedIndex) return cachedIndex;
  const raw = readJson(resolverPath);
  const screens = (raw.screens ?? []) as ScreenEntry[];
  if (!screens.length) {
    // 宁可 502 也不要"所有句子都掉兜底"：曾经因为进程启动早于导出文件生成，
    // 空索引被缓存下来，整台服务器看起来在跑、实际每条意图都走兜底。
    throw new Error(`resolver 索引为空：${resolverPath}`);
  }
  const byName = new Map(screens.map(screen => [screen.name, screen]));
  const index: ResolverIndex = {
    version: String(raw.version ?? 'resolver-index-v1'),
    generated: String(raw.generated ?? ''),
    canvas: (raw.canvas ?? [1920, 1200]) as [number, number],
    catalog: String(raw.catalog ?? ''),
    libHit: Number(raw.thresholds?.libHit ?? 0.4),
    libStrong: Number(raw.thresholds?.libStrong ?? 0.62),
    zoneWords: new Set<string>(raw.zoneWords ?? []),
    drivingSafe: (raw.drivingSafe ?? []) as string[],
    nonUi: (raw.nonUi ?? []) as string[],
    genres: (raw.genres ?? {}) as Record<string, string>,
    fallbackKeywords: (raw.fallbackKeywords ?? []) as [string, string][],
    fallbackTemplates: (raw.fallbackTemplates ?? {}) as Record<string, FallbackTemplate>,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : String(raw.prompt ?? ''),
    screens,
    byName,
  };
  // 和 Python Resolver.__init__ 一样：先放屏幕名，再按 Excel 顺序放卡片名。
  const entries: Entry[] = [];
  for (const screen of screens) {
    entries.push({kind: 'screen', screen, name: screen.name, grams: bigrams(screen.name)});
  }
  for (const card of taskcardRows().cards) {
    if (!card.screen) continue;
    const screen = byName.get(card.screen);
    if (!screen) continue;
    if (!card.name) continue;
    entries.push({kind: 'card', screen, name: card.name, grams: bigrams(card.name)});
  }
  (index as ResolverIndex & {entries: Entry[]}).entries = entries;
  cachedIndex = index;
  return index;
}

function entriesOf(index: ResolverIndex): Entry[] {
  return (index as ResolverIndex & {entries?: Entry[]}).entries ?? [];
}

// ---------------------------------------------------------------- 第一层：检索

function zoneOf(index: ResolverIndex): Set<string> {
  return index.zoneWords;
}

/**
 * 检索打分。返回按 Python 同一条 key 排序的前 k 条：
 * `(-score, -lexical, -关键词命中数, -cards, name)`。
 */
export function retrieve(text: string, k = 6): RetrievalRow[] {
  const index = getResolverIndex();
  const zone = zoneOf(index);
  const query = bigrams(text);
  const scored = new Map<string, RetrievalRow>();

  const bump = (screen: ScreenEntry, lex: number, evidence: string[]): RetrievalRow => {
    const spec = screen.specWords ?? [];
    const fam = screen.famWords ?? [];
    const specHits = spec.filter(word => text.includes(word));
    // 区域词（座椅/后排/主驾…）不能当某一屏的专属证据，否则「后排座椅按摩」会被空调屏抢走。
    const famHits = fam.filter(word => text.includes(word) && !zone.has(word));
    let sem = 0;
    if (specHits.length || famHits.length) {
      sem =
        0.25 +
        0.16 * Math.min(3, specHits.length) +
        0.15 * Math.min(3, famHits.length);
    }
    const score = pyRound(Math.max(lex, Math.min(0.95, sem)), 3);
    const row: RetrievalRow = {
      screen,
      score,
      lexical: pyRound(lex, 3),
      evidence: [...evidence, ...specHits.concat(famHits).slice(0, 4).map(word => `kw:${word}`)],
    };
    const prev = scored.get(screen.name);
    if (!prev || row.score > prev.score) {
      scored.set(screen.name, row);
    } else {
      for (const item of row.evidence) {
        if (!prev.evidence.includes(item)) prev.evidence.push(item);
      }
    }
    return row;
  };

  for (const entry of entriesOf(index)) {
    let inter = 0;
    for (const gram of entry.grams) {
      if (query.has(gram)) inter += 1;
    }
    let lex = 0;
    if (inter) lex = (2 * inter) / (query.size + entry.grams.size);
    if (entry.name && text.includes(entry.name)) {
      lex += entry.kind === 'screen' ? 0.45 : 0.35;
    }
    if (!inter && !lex) continue;
    bump(entry.screen, lex, [`${entry.kind}:${entry.name}`]);
  }

  // 口语和屏幕名可能一个字都不重：靠关键词也能进候选。
  let best = 0;
  for (const row of scored.values()) {
    if (row.score > best) best = row.score;
  }
  if (best < index.libHit) {
    for (const screen of index.screens) {
      const specHits = (screen.specWords ?? []).filter(word => text.includes(word)).length;
      const famHits = (screen.famWords ?? []).filter(word => text.includes(word)).length;
      if (specHits + famHits < 1) continue;
      bump(screen, 0, []);
    }
  }

  const ranked = [...scored.values()].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (a.lexical !== b.lexical) return b.lexical - a.lexical;
    const aKw = a.evidence.filter(item => item.startsWith('kw:')).length;
    const bKw = b.evidence.filter(item => item.startsWith('kw:')).length;
    if (aKw !== bKw) return bKw - aKw;
    if (a.screen.cards !== b.screen.cards) return b.screen.cards - a.screen.cards;
    return a.screen.name < b.screen.name ? -1 : a.screen.name > b.screen.name ? 1 : 0;
  });
  return ranked.slice(0, k);
}

// ---------------------------------------------------------------- 模板填充

const SENTINEL_FULL = /^⟪([^⟫]+)⟫$/;
const EMBEDDED_SENTINEL = /⟪([^⟫]+)⟫/g;

function stripSentinel(key: string): string {
  return key.replace(/^⟪/, '').replace(/⟫$/, '');
}

function lookupPath(values: Record<string, any>, dotted: string): any {
  let current: any = values;
  for (const part of dotted.split('.')) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (typeof current !== 'object') return undefined;
    if (!(part in current)) return undefined;
    current = current[part];
  }
  return current;
}

function replaceSentinels(node: any, values: Record<string, any>): any {
  if (typeof node === 'string') {
    const match = node.match(SENTINEL_FULL);
    if (match) {
      const value = lookupPath(values, match[1]);
      return value === undefined || value === null ? '—' : value;
    }
    // 组合文案（如「⟪tiles.0.0⟫减」）：占位符只替换其中一段，整串不匹配 FULL，
    // 以前会原样漏到端上。内嵌替换时缺值就消掉占位符，保留「减/加」这类可读后缀。
    if (!node.includes('⟪')) return node;
    return node.replace(EMBEDDED_SENTINEL, (_, key: string) => {
      const value = lookupPath(values, key);
      return value === undefined || value === null ? '' : String(value);
    }).replace(/⟪|⟫/g, '');
  }
  if (Array.isArray(node)) return node.map(item => replaceSentinels(item, values));
  if (node && typeof node === 'object') {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(node)) out[key] = replaceSentinels(value, values);
    return out;
  }
  return node;
}

/**
 * 把哨兵模板消息变成具体消息：
 * 1. `patch` 里每个 `⟪路径⟫ → [组件 id]` 改 `updateComponents.components[i].text`；
 * 2. `updateDataModel.value` 里残留的哨兵也按同一份值表替换（取不到 → "—"）。
 * 路径按 `.` 分段（`⟪stats.0.1⟫` → values.stats[0][1]）。
 */
export function applyTemplate(
  template: FallbackTemplate | undefined,
  values: Record<string, any>,
): A2uiMessage[] {
  if (!template || !Array.isArray(template.messages)) return [];
  const messages = JSON.parse(JSON.stringify(template.messages)) as A2uiMessage[];
  const components =
    (messages.find(message => message.updateComponents)?.updateComponents?.components ??
      []) as Record<string, any>[];
  const byId = new Map(components.map(component => [component.id, component]));
  // 热区 label 里的参数前缀是给无障碍用的名字（「⟪tiles.0.0⟫减」），但 label 会被端上画出来；
  // 展开参数会和卡片标题重复（「温度减」叠在 − 按钮上）。这里统一把 label 内的占位符去掉，只留后缀。
  for (const component of components) {
    if (typeof component.label === 'string') {
      component.label = component.label.replace(/⟪[^⟫]+⟫/g, '');
    }
  }
  for (const [rawKey, ids] of Object.entries(template.patch ?? {})) {
    const value = lookupPath(values, stripSentinel(rawKey));
    const text = value === undefined || value === null ? '—' : String(value);
    for (const id of ids) {
      const component = byId.get(id);
      if (component) component.text = text;
    }
  }
  // 模板里的热区按钮也带哨兵：`label`（按钮文案）和 `action.event.name`（动作名）不在 patch 的 id 表里，
  // 只按 patch 改 text 会漏掉，端上会看到「⟪actions.0.0⟫」这种原始占位符。整棵消息树再走一遍哨兵替换。
  const replaced = replaceSentinels(messages, values) as A2uiMessage[];
  return replaced;
}

function componentCount(messages: A2uiMessage[]): number {
  if (!Array.isArray(messages)) return 0;
  for (const message of messages) {
    const components = message?.updateComponents?.components;
    if (Array.isArray(components)) return components.length;
  }
  return 0;
}

// ---------------------------------------------------------------- 第二层：LLM 推理

type Inferred = {
  genre: string;
  title: string;
  subtitle: string;
  slots: Record<string, any>;
  confidence: number;
  reason: string;
  screen_guess: string;
};

type InferenceError = Error & {kind?: 'unavailable' | 'invalid'};

function inferenceError(kind: 'unavailable' | 'invalid', message: string): InferenceError {
  const error = new Error(message) as InferenceError;
  error.kind = kind;
  return error;
}

/** 把 `prompts/scene-spec.md` 原文拆成 system（`## system` 段）。 */
export function promptSystem(prompt: string): string {
  if (!prompt.includes('## system')) return prompt.trim();
  const afterSystem = prompt.split('## system')[1] ?? '';
  const system = afterSystem.split('## user（模板）')[0];
  return (system ?? '').trim();
}

/** 从模板 patch 键推导每个 genre 的槽位结构：标量根 + 二维表的列数/行数。 */
export function genreSlotKeys(
  templates: Record<string, FallbackTemplate>,
): {genre: string; shape: string[]}[] {
  return Object.keys(templates).map(genre => {
    const patch = Object.keys(templates[genre]?.patch ?? {});
    const rows = new Map<string, {rowCount: number; colCount: number}>();
    const scalar: string[] = [];
    for (const raw of patch) {
      const parts = stripSentinel(raw).split('.');
      if (parts.length === 1) {
        scalar.push(parts[0]);
        continue;
      }
      const [root, rowText, colText] = parts;
      const row = Number(rowText);
      const col = Number(colText);
      const entry = rows.get(root) ?? {rowCount: 0, colCount: 0};
      entry.rowCount = Math.max(entry.rowCount, row + 1);
      entry.colCount = Math.max(entry.colCount, col + 1);
      rows.set(root, entry);
    }
    const shape: string[] = [];
    for (const [root, {rowCount, colCount}] of rows) {
      shape.push(`${root}: ${rowCount}×[${Array.from({length: colCount}, (_, i) => i === 0 ? '名称' : i === 1 ? '主值' : '单位/副标题').join(', ')}]`);
    }
    shape.push(...scalar);
    return {genre, shape};
  });
}

export function buildInferenceUser(
  text: string,
  env: Envelope['env'],
  candidates: ScreenEntry[],
  history: ContextTurn[] = [],
  slotKeys: {genre: string; shape: string[]}[] = [],
): string {
  const envLine = `${env.gear} 挡 · ${env.speed} km/h · ${env.driving ? '行车中' : '驻车'}`;
  const lines: string[] = [];
  for (const [position, candidate] of candidates.slice(0, 3).entries()) {
    const first = (candidate.refs ?? [])[0];
    const refText = first ? `${first.screen}：${first.desc}` : '（图库暂无截图）';
    lines.push(
      `${position + 1}. ${candidate.name} | genre=${candidate.genre} | 参考截图：${refText}`,
    );
  }
  const schema = slotKeys.length
    ? '\n\n每个 genre 的 slots 结构（选了哪个 genre 就按那个结构输出，用嵌套数组，不要用点号扁平键；' +
      '缺的值给空串）：\n' +
      slotKeys.map(item => `- ${item.genre}: ${item.shape.join('；')}`).join('\n') +
      '\n二维表的列含义：名称、主值、单位/副标题；数值只能来自用户原话或环境，没给就写「—」；' +
      '`hero_icon` 用一个符号或 emoji（如 ❄🔥🎵），不要写英文单词。'
    : '';
  const block = windowBlock(history);
  return (
    `用户意图：${text}\n环境：${envLine}\n` +
    (block ? block + '\n\n' : '') +
    '参考图库里最接近的 3 个屏幕（只看风格，不要改 genre 闭集）：\n' +
    lines.join('\n') +
    schema +
    '\n\n请输出 scene-spec JSON。'
  );
}

function parseSceneSpec(raw: string): Record<string, any> {
  let body = raw.trim();
  const fenced = body.match(/```(?:json|jsonl)?\s*([\s\S]*?)```/i);
  if (fenced) body = fenced[1].trim();
  if (!body.startsWith('{')) {
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start >= 0 && end > start) body = body.slice(start, end + 1);
  }
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('不是 JSON 对象');
    }
    return parsed as Record<string, any>;
  } catch (error) {
    throw inferenceError('invalid', `无法解析 scene-spec JSON：${(error as Error).message}`);
  }
}

function validateSceneSpec(parsed: Record<string, any>, index: ResolverIndex, driving: boolean): Inferred {
  const genre = typeof parsed.genre === 'string' ? parsed.genre.trim() : '';
  if (!genre) throw inferenceError('invalid', '缺少 genre');
  if (!(genre in index.genres)) {
    throw inferenceError('invalid', `genre「${genre}」不在闭集里（${Object.keys(index.genres).join('/')}）`);
  }
  const forbidden = ['control', 'picker', 'imm', 'camera'];
  if (driving && forbidden.includes(genre)) {
    throw inferenceError('invalid', `行车态不能出「${genre}」类深度操作界面`);
  }
  const confidenceRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceRaw)
    ? Math.min(1, Math.max(0, confidenceRaw))
    : 0.6;
  const slots =
    parsed.slots && typeof parsed.slots === 'object' && !Array.isArray(parsed.slots)
      ? (parsed.slots as Record<string, any>)
      : {};
  return {
    genre,
    title: typeof parsed.title === 'string' ? parsed.title : '',
    subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : '',
    slots,
    confidence,
    reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    screen_guess: typeof parsed.screen_guess === 'string' ? parsed.screen_guess : '',
  };
}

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
    {
      role: 'user',
      content: buildInferenceUser(
        text,
        env,
        candidates,
        history,
        genreSlotKeys(index.fallbackTemplates),
      ),
    },
  ];
  if (extraUserMessage) messages.push({role: 'user', content: extraUserMessage});
  let content = '';
  try {
    const result = await chatCompletion(messages, {temperature: 0, maxTokens: 1200});
    content = result.content;
  } catch (error) {
    throw inferenceError('unavailable', (error as Error).message);
  }
  return validateSceneSpec(parseSceneSpec(content), index, env.driving);
}

/**
 * 推理层不能直接用模型编出来的屏名（「座舱舒适」「空调舒适」都不在 76 屏里），
 * 否则下游按名字查版面会落空。这里把模型的选择「锚定」回参考库里的真实屏幕
 * （与 Python `Resolver._anchor_screen` 逐字等价）：
 * 池 = 检索候选里 genre 相同的屏幕，候选里没有就用全部同 genre 屏幕；
 * 锚定串 = `guess title subtitle`，按 (specWords 命中*3 + famWords 命中 + 名字 bigram 交集*2, cards) 降序、name 升序取第一。
 */
function anchorInferenceScreen(
  index: ResolverIndex,
  genre: string,
  inferred: Inferred,
  hit: RetrievalRow[],
): ScreenEntry {
  const pool = hit
    .map(row => row.screen)
    .filter(screen => screen.genre === genre);
  const candidates = pool.length ? pool : index.screens.filter(screen => screen.genre === genre);
  if (!candidates.length) {
    throw inferenceError('invalid', `genre=${genre} 在参考库里没有可用屏幕`);
  }
  const anchor = [inferred.screen_guess || '', inferred.title || '', inferred.subtitle || ''].join(' ');
  const zone = zoneOf(index);
  const anchorGrams = anchor ? bigrams(anchor) : new Set<string>();
  const scored = candidates.map(screen => {
    const specHits = (screen.specWords ?? []).filter(word => word && anchor.includes(word)).length;
    const famHits = (screen.famWords ?? []).filter(
      word => word && !zone.has(word) && anchor.includes(word),
    ).length;
    let overlap = 0;
    for (const gram of bigrams(screen.name)) {
      if (anchorGrams.has(gram)) overlap += 1;
    }
    return {screen, index: specHits * 3 + famHits + overlap * 2, cards: screen.cards ?? 0};
  });
  scored.sort(
    (a, b) =>
      b.index - a.index ||
      b.cards - a.cards ||
      (a.screen.name < b.screen.name ? -1 : a.screen.name > b.screen.name ? 1 : 0),
  );
  return scored[0].screen;
}

/**
 * 第二层：一次失败把错误当新的 user 消息再要一次；仍失败就把错误交给调用方去走兜底层。
 */
async function inferWithRetry(
  text: string,
  env: Envelope['env'],
  hit: RetrievalRow[],
  index: ResolverIndex,
  history: ContextTurn[] = [],
): Promise<Inferred> {
  const candidates = (hit.length ? hit.map(row => row.screen) : index.screens.slice(0, 3)).slice(
    0,
    3,
  );
  let lastError: InferenceError | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await callInference(
        text,
        env,
        candidates,
        index,
        lastError
          ? `上一次输出不合法：${lastError.message}。请重新只输出一个 scene-spec JSON。`
          : undefined,
        history,
      );
    } catch (error) {
      lastError = error as InferenceError;
      // 模型服务不可用时重试也没有意义（Python 里也是直接落兜底）。
      if (lastError.kind === 'unavailable' && attempt > 0) break;
    }
  }
  throw lastError ?? inferenceError('invalid', '模型没有返回可用结果');
}

// ---------------------------------------------------------------- 第三层：兜底

function pickFallbackGenre(text: string, index: ResolverIndex): string {
  for (const [pattern, genre] of index.fallbackKeywords) {
    try {
      if (new RegExp(pattern).test(text)) return genre;
    } catch {
      // 正则写错就跳过这条，别让兜底层再抛异常。
    }
  }
  return 'hero';
}

// ---------------------------------------------------------------- 主入口

function emptyEnvelope(text: string, env: ResolveEnv): Envelope {
  const driving = env.driving === true;
  const gear = typeof env.gear === 'string' && env.gear ? env.gear : driving ? 'R' : 'P';
  const speed =
    typeof env.speed === 'number' && Number.isFinite(env.speed) ? env.speed : driving ? 30 : 0;
  return {
    text,
    env: {driving, gear, speed},
    tier: 'fallback',
    screen: null,
    genre: '',
    confidence: 0,
    degraded: false,
    ok: true,
    components: 0,
    evidence: [],
    reasons: [],
    messages: [],
    errors: [],
  };
}

/**
 * 一句话意图 → A2UI 三条消息 + 可解释的元数据。
 *
 * 注意：第二层要调模型，所以这里是 async；关掉 `env.llm` 时内核全是同步的。
 */
export async function resolveIntent(
  text: string,
  env: ResolveEnv = {},
  internals: {composed?: boolean} = {},
): Promise<Envelope> {
  const index = getResolverIndex();
  // A2UI_CONTEXT_TURNS=0 时整条上下文链路关掉（指代不解析、提示词不加窗口），回到单句行为。
  const turnsLimit = contextTurns();
  const history = turnsLimit > 0 ? (env.history ?? []).slice(-turnsLimit) : [];
  const windowSize = history.length;

  // 指代/选择类输入：先合成一句完整意图，再走原解析；对外仍是用户原话 + 解析结果。
  const followup = internals.composed ? null : parseFollowup(text, history);
  if (followup) {
    const composed = composeFollowupText(followup, history);
    const envelope = await resolveIntent(composed, {...env, history}, {composed: true});
    envelope.text = text;
    envelope.context = {
      windowSize,
      followup: {kind: followup.kind, picked: followup.candidate.label, fromScreen: followup.previousScreen},
    };
    envelope.reasons = [
      ...envelope.reasons,
      `上下文选择：${followup.candidate.label}（上一屏「${followup.previousScreen ?? '—'}」）`,
    ];
    return envelope;
  }

  const envelope = emptyEnvelope(text, env);
  if (windowSize) envelope.context = {windowSize};
  const {driving, gear, speed} = envelope.env;
  const bind = env.bind === true;

  const hit = retrieve(text);
  const top = hit[0];

  // ---- 第一层：参考库命中 ----
  if (top && top.score >= index.libHit) {
    const screen = top.screen;
    envelope.tier = 'library';
    envelope.screen = screen.name;
    envelope.genre = screen.genre;
    envelope.confidence = pyRound(Math.min(0.99, 0.62 + top.score * 0.38), 2);
    envelope.evidence = top.evidence.slice(0, 4);

    if (screen.genre === 'none') {
      // Excel 里标了「无车机界面」：直接说清楚，不要硬拼一屏。
      envelope.ok = false;
      envelope.degraded = false;
      envelope.components = 0;
      envelope.messages = [];
      envelope.reasons = ['Excel 标为无车机界面（手机 App / 纯物理操作）'];
      return envelope;
    }

    if (driving && screen.parkedOnly) {
      // 行车中不能开深度控制面板：降级成 hero 摘要卡，并显式说明原因。
      const template = index.fallbackTemplates.hero;
      envelope.degraded = true;
      envelope.genre = 'hero';
      envelope.confidence = pyRound(envelope.confidence * 0.8, 2);
      envelope.messages = applyTemplate(template, {
        title: screen.name,
        subtitle: '行车中 · 靠边停车后可调节',
        hero_value: '—',
        tag: '行车中',
        hero_caption: '行车中不展开深度控制',
      });
      envelope.components = componentCount(envelope.messages);
      envelope.ok = envelope.messages.length > 0;
      envelope.reasons = [
        ...envelope.reasons,
        `${screen.name} 是驻车深度操作，行车中降级为摘要卡`,
      ];
      return envelope;
    }

    const useBind = bind && Array.isArray(screen.messagesBind) && screen.messagesBind.length > 0;
    envelope.messages = (useBind ? screen.messagesBind : screen.messages) ?? [];
    envelope.components = componentCount(envelope.messages);
    envelope.ok = envelope.messages.length > 0;
    if (screen.layout === null) {
      envelope.reasons = ['该屏幕今天还没有已交付版面，用通用骨架拼装'];
    }
    if (useBind && screen.bind) envelope.bindings = screen.bind;
    return envelope;
  }

  // ---- 第二层：LLM 推理（默认关） ----
  if (env.llm === true) {
    try {
      const inferred = await inferWithRetry(text, envelope.env, hit, index, history);
      const template = index.fallbackTemplates[inferred.genre];
      if (!template) throw inferenceError('invalid', `没有「${inferred.genre}」骨架模板`);
      // 版面来源是 fallbackTemplates[genre]，但 screen/genre 必须是「库里的真实屏名 + 模型选的 genre」：
      // 模型自由编的屏名只用来锚定，不当结果。
      const anchor = anchorInferenceScreen(index, inferred.genre, inferred, hit);
      envelope.tier = 'inference';
      envelope.screen = anchor.name;
      envelope.genre = inferred.genre;
      envelope.confidence = pyRound(Math.min(0.85, inferred.confidence), 2);
      envelope.evidence = [`llm:${inferred.reason}`];
      envelope.inferred_name = inferred.screen_guess || '';
      envelope.messages = applyTemplate(template, {
        tag: driving ? '行车可用' : '驻车',
        ...inferred.slots,
        title: inferred.title,
        subtitle: inferred.subtitle,
      });
      envelope.components = componentCount(envelope.messages);
      envelope.ok = envelope.messages.length > 0;
      envelope.reasons = [
        `参考库里没有足够相似的屏幕（最高 ${top ? top.score : 0}），由推理层选骨架 ${inferred.genre}`,
        `锚定到参考库代表屏：${anchor.name}`,
      ];
      return envelope;
    } catch (error) {
      const failure = error as InferenceError;
      const prefix = failure.kind === 'unavailable' ? '推理层不可用' : '推理层输出不合法';
      envelope.reasons.push(`${prefix}：${failure.message}`);
    }
  }

  // ---- 第三层：兜底 ----
  const why =
    envelope.reasons.join('；') ||
    `参考库最高相似度 ${top ? top.score : 0} 低于阈值`;
  let genre = pickFallbackGenre(text, index);
  if (driving && !index.drivingSafe.includes(genre)) genre = 'map';
  const template = index.fallbackTemplates[genre];
  envelope.tier = 'fallback';
  envelope.screen = '临时版面';
  envelope.genre = genre;
  envelope.confidence = 0.3;
  envelope.degraded = true;
  envelope.messages = applyTemplate(template, {
    title: '临时版面',
    subtitle: pySlice(text, 18),
    tag: driving ? '行车可用' : '驻车',
  });
  envelope.components = componentCount(envelope.messages);
  envelope.ok = envelope.messages.length > 0;
  envelope.errors = [];
  envelope.reasons = [...envelope.reasons, why];
  return envelope;
}

/** 给 `/api/health` 之类的地方用的自描述信息。 */
export function resolverInfo(): Record<string, unknown> {
  const index = getResolverIndex();
  const cards = taskcardRows();
  return {
    resolverPath,
    taskcardPath,
    version: index.version,
    generated: index.generated,
    canvas: index.canvas,
    screens: index.screens.length,
    screensWithMessages: index.screens.filter(screen => (screen.messages ?? []).length > 0).length,
    genres: Object.keys(index.genres).length,
    libHit: index.libHit,
    cardIndex: cards.found ? cards.cards.length : 0,
    cardIndexSource: cards.found ? 'taskcard' : 'missing',
  };
}
