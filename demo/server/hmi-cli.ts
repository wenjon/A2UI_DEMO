/**
 * 车机场景命令行入口：场景描述 → A2UI v0.9 消息。
 *
 * 用法：
 *   node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60"            # 确定性组装（不依赖模型）
 *   node demo/server/hmi-cli.ts --model --prompt "导航中，剩余 12 公里"       # 让本地模型写块，服务端编译纠偏
 *   node demo/server/hmi-cli.ts --prompt "空调调到 22 度" --script "CARD 座舱温度 主驾 22 副驾 24"
 *   node demo/server/hmi-cli.ts --prompt "2D 平面地图找车位" --pretty
 *   node demo/server/hmi-cli.ts --prompt "…" --channel free --model          # 指定自由通道（free/template，其它值=auto）
 *   node demo/server/hmi-cli.ts --resolver --prompt "空调调到 22 度"          # 参考库检索（Excel 真值屏，不编坐标）
 *   node demo/server/hmi-cli.ts --intent --prompt "小憩 30 分钟，14:30 唤醒"      # 意图层 → SceneSpec → 确定性编译
 *   node demo/server/hmi-cli.ts --intent --prompt "玩一局赛车，得分 1200" --spec-only
 *   node demo/server/hmi-cli.ts --scene-spec "{\"archetype\":\"parking\",...}"  # 外部系统直接下发 SceneSpec
 *   node demo/server/hmi-cli.ts --intent --prompt "找停车场" --facts "{\"speed\":63}" *
 * 模型地址：A2UI_LLM_BASE（默认 http://127.0.0.1:8000）/ A2UI_LLM_MODEL（默认 qwen3.5:4b）。
 * ollama 用 http://127.0.0.1:11434 即可。
 *
 * 输出 stdout：{"ok":true,"archetype":"parking","variant":"3d","componentCount":31,"messages":[...]}
 * 控制台后台（android-demo/server/a2ui_console_server.py）就是靠这个入口把车机场景推给 App。
 */
import {compileHmiBlocks, fallbackHmiComponents, parseHmiBlocks, variantFromRequest} from './hmi-blocks.ts';
import {archetypeFromRequest, ARCHETYPES, resolveArchetype} from './hmi-archetypes.ts';
import {
  applySimPatchInPlace,
  explicitFromBlocks,
  resolveSimPreset,
  SIM_PRESET_NAMES,
  simCardsFor,
  simMergeHmiData,
  simControl,
  simSnapshot,
} from './hmi-sim.ts';
import {generateUi} from './generate.ts';
import {llmConfig} from './llm.ts';
import {compileSceneSpec} from './scene-spec.ts';
import {intentSummary, parseIntent} from './intent.ts';
import {resolveIntent} from './hmi-resolver.ts';
import {turnFromEnvelope, type ContextTurn} from './hmi-context.ts';
import {normalizeComponents, toMessages, validateGeometry} from './validate.ts';
import {readFileSync} from 'node:fs';
import type {SimAction, SimExplicit, SimMerge, SimSnapshot} from './hmi-sim.ts';

const BLOCK_WORDS = [
  'SCREEN',
  'NAV',
  'ROUTE',
  'SPEED',
  'STATUS',
  'POI',
  'MAP',
  'CONTROL',
  'LABEL',
  'HIDE',
  'SHOW',
  'CARD',
  'ICON',
  'MODE',
  'CLIMATE',
  'MEDIA',
  '屏幕',
  '导航',
  '剩余',
  '时速',
  '隐藏',
  '显示',
  '卡片',
  '图标',
  '按钮',
  '文字',
  '空调',
  '温度',
  '音乐',
  '媒体',
];

/** 中文场景描述里能直接抽出来的块（模型不在线时也能生成）。 */
function blocksFromPrompt(prompt: string): string[] {
  const lines: string[] = [];
  for (const rawLine of prompt.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const head = line.split(/\s+/)[0]?.toUpperCase();
    if (BLOCK_WORDS.includes(head) || BLOCK_WORDS.includes(line.split(/\s+/)[0])) lines.push(line);
  }

  const speed = prompt.match(/(?:时速|速度|车速)\D{0,3}(\d{1,3})/);
  if (speed) lines.push(`SPEED ${speed[1]}`);

  const remain = prompt.match(/剩余\D{0,3}(\d{1,4})\s*(?:公里|km|分钟)?\D{0,4}(\d{1,4})?/);
  if (remain) lines.push(`ROUTE ${remain[1]} ${remain[2] ?? ''}`.trim());

  const clock = prompt.match(/(?:时间|时钟)\D{0,2}(\d{1,2}[:：]\d{2})/);
  if (clock) lines.push(`STATUS ${clock[1]}`);

  for (const [name, key] of [
    ['停车场', 'poi-parking-3d'],
    ['万达广场', 'poi-mall-3d'],
    ['山河花园', 'poi-garden-3d'],
  ] as const) {
    if (prompt.includes(name)) lines.push(`POI ${name} ${key}`);
  }

  const driverTemp = prompt.match(/(?:主驾|驾驶员|左边)\D{0,4}(\d{1,2})\s*(?:度|°|℃)/);
  const passengerTemp = prompt.match(/(?:副驾|乘客|右边)\D{0,4}(\d{1,2})\s*(?:度|°|℃)/);
  const temp = driverTemp ?? passengerTemp ?? prompt.match(/(?:空调|温度|暖气|制冷|车内)\D{0,6}?(\d{1,2})\s*(?:度|°|℃)/);
  const fan = prompt.match(/(?:风量|风速)\D{0,3}?(\d{1,2})/);
  const climateBits: string[] = [];
  if (driverTemp) climateBits.push(`主驾 ${driverTemp[1]} 度`);
  if (passengerTemp) climateBits.push(`副驾 ${passengerTemp[1]} 度`);
  if (!driverTemp && !passengerTemp && temp) climateBits.push(`${temp[1]} 度`);
  if (fan) climateBits.push(`风量 ${fan[1]} 档`);
  if (/内循环/.test(prompt)) climateBits.push('内循环');
  if (/外循环/.test(prompt)) climateBits.push('外循环');
  if (climateBits.length) lines.push(`CLIMATE ${climateBits.join(' ')}`);

  const volume = prompt.match(/(?:音量|声音)\D{0,3}?(\d{1,3})/);
  const song = prompt.match(/(?:听|播放|放)\s*([^\s，。,]{2,12})/);
  const mediaBits = [song ? song[1] : '', volume ? `音量 ${volume[1]}` : ''].filter(Boolean);
  if (mediaBits.length) lines.push(`MEDIA ${mediaBits.join(' ')}`);

  if (/除霜|前挡|前窗/.test(prompt)) lines.push('CONTROL 除霜 toggle_defrost 除霜');
  if (/加热|座椅加热/.test(prompt)) lines.push('CONTROL 加热 toggle_heater 加热');
  if (/音量|声音/.test(prompt)) lines.push('CONTROL 音量 cycle_volume 音量');

  return lines;
}

/** 模型路径生成的消息里 surfaceId 是每次随机的（hmi-gen-xxx），统一成调用方要的那个，避免每推一次就多一个画面。 */
function pinSurfaceId(value: unknown, surfaceId: string): unknown {
  if (Array.isArray(value)) return value.map(item => pinSurfaceId(item, surfaceId));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = key === 'surfaceId' ? surfaceId : pinSurfaceId(item, surfaceId);
    }
    return out;
  }
  return value;
}

type SimRequest = {preset: string; at: number | null; seed: number | null; controls: SimAction[] | null};

/** --sim / --sim-at / --seed：不传就跟以前一样走默认读数，输出逐字节不变。 */
function readSimRequest(readFlag: (name: string) => string | undefined): SimRequest | null {
  const raw = readFlag('sim');
  if (!raw || !raw.trim()) return null;
  const preset = resolveSimPreset(raw);
  if (!preset) {
    process.stderr.write(`hmi-cli: 没有模拟预设 “${raw}”：可用 ${SIM_PRESET_NAMES.join(' / ')}（node demo/server/hmi-sim.ts --list）\n`);
    process.exit(1);
  }
  const number = (name: string): number | null => {
    const value = readFlag(name);
    if (value === undefined || !value.trim()) return null;
    if (!/^-?\d+$/.test(value.trim())) {
      process.stderr.write(`hmi-cli: --${name} 要的是整数秒，收到 “${value}”\n`);
      process.exit(1);
    }
    return Number(value.trim());
  };
  let controls: SimAction[] | null = null;
  const controlRaw = readFlag('sim-control');
  if (controlRaw !== undefined && controlRaw.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(controlRaw);
    } catch (error) {
      process.stderr.write(`hmi-cli: --sim-control 的 JSON 读不了：${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    }
    if (!Array.isArray(parsed)) {
      process.stderr.write('hmi-cli: --sim-control 要的是数组，例如 [{"domain":"climate","key":"defrost","value":true}]\n');
      process.exit(1);
    }
    controls = parsed as SimAction[];
  }
  return {preset, at: number('sim-at'), seed: number('seed'), controls};
}

/** --sim 的快照：带 --sim-control 就先套控制指令，控制没生效时把原因退回给调用方（不吞）。 */
function snapshotForSim(sim: SimRequest): {snapshot: SimSnapshot; warnings: string[]} {
  if (!sim.controls?.length) return {snapshot: simSnapshot(sim.preset, sim.at, sim.seed), warnings: []};
  const controlled = simControl(sim.preset, sim.at, sim.controls, sim.seed);
  const warnings = controlled.errors.length
    ? [`模拟车控没有全部生效：${controlled.errors.join('；')}`]
    : [`模拟车控已生效 ${controlled.applied.length} 条：${controlled.applied.join('；')}`];
  return {snapshot: controlled.snapshot, warnings};
}

/** SCREEN 块点名了原型就用它，否则按场景文字猜：跟 compileHmiBlocks 的判断保持一致。 */
function archetypeForBlocks(blocks: {kind: string; args: string[]}[], request: string): string {
  for (const block of blocks) {
    if (block.kind !== 'SCREEN') continue;
    for (const arg of block.args ?? []) {
      const resolved = resolveArchetype(arg);
      if (!resolved.warning && ARCHETYPES[resolved.key]) return resolved.key;
    }
  }
  return archetypeFromRequest(request);
}

/** 模拟卡注入成 CARD 行（编译期就在，HUD 槽位才会被打开）。 */
function simCardLines(
  data: Record<string, unknown>,
  snapshot: SimSnapshot,
  explicit: SimExplicit,
  archetypeKey: string,
): string[] {
  return simCardsFor(data, snapshot, {archetype: archetypeKey, explicit}).map(card => `CARD ${card.title} ${card.body}`);
}

/**
 * 编译结果里是不是真的「自由层落树了」：只看有没有 free 组件，不看 fallback。
 * 自由层成功 → free 组件在 → 跳过 HUD 骨架卡写回，避免把模板卡塞回自由屏。
 * 自由层失败回退模板 → 没有 free 组件 → 照常合并 sim 卡，刷新成合并后的最终读数。
 */
function isFreeformScreen(source?: {components?: Record<string, unknown>[]}): boolean {
  if (!source) return false;
  return (source.components ?? []).some(component => String(component.id ?? '').startsWith('free'));
}

/**
 * 模拟读数并进场景数据模型：块写过的键一个都不动，
 * 注入过的模拟卡正文换成「块优先之后的最终读数」，卡片数字和卡正文不会打架。
 * 编译结果已经是自由屏时不写回 cards（sim 的其它字段照旧合并）。
 */
function mergeSimIntoData(
  data: Record<string, unknown>,
  snapshot: SimSnapshot,
  explicit: SimExplicit,
  archetypeKey: string,
  injectedCardCount: number,
  source?: {components?: Record<string, unknown>[]},
): SimMerge {
  const merged = simMergeHmiData(data, snapshot, explicit, {archetype: archetypeKey});
  applySimPatchInPlace(data, merged.patch);

  const freeformScreen = isFreeformScreen(source);
  const cards = Array.isArray(data.cards) ? (data.cards as Record<string, unknown>[]) : [];
  const finalCards = simCardsFor(data, snapshot, {archetype: archetypeKey, explicit});
  if (!freeformScreen) {
    const keep = Math.max(0, cards.length - injectedCardCount);
    data.cards = [...cards.slice(0, keep), ...finalCards];
  }

  return {
    patch: merged.patch,
    cards: freeformScreen ? [] : finalCards,
    summary: {...merged.summary, cardsAdded: freeformScreen ? 0 : finalCards.length},
  };
}

/** --scene-spec / --scene-spec-file / --facts 都接受内联 JSON 或文件路径。 */
function readJsonArg(value: string | undefined): unknown {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (!text) return undefined;
  if (text.startsWith('{') || text.startsWith('[')) return JSON.parse(text);
  return JSON.parse(readFileSync(text, 'utf8'));
}

/**
 * 意图 / SceneSpec 路径：不经过模型。
 * 输入 → parseIntent → SceneSpec → compileSceneSpec（原型 / 槽位 / 组件树）→ 校验 + 几何。
 */
function runSceneSpec(options: {
  request: string;
  rawSpec: unknown;
  intentMode: boolean;
  facts?: Record<string, unknown>;
  pretty: boolean;
  surfaceId: string;
  sim: SimRequest | null;
  specOnly: boolean;
}) {
  const warnings: string[] = [];
  const intent = options.intentMode ? parseIntent(options.request, {facts: options.facts}) : null;
  if (intent) warnings.push(...intent.warnings);
  const rawSpec = options.rawSpec ?? intent?.spec;
  if (!rawSpec) {
    process.stderr.write('hmi-cli: --scene-spec / --intent 至少要有一个才能走意图编译\n');
    process.exit(1);
  }

  if (options.specOnly) {
    const payload = intent
      ? {sceneSpec: intent.spec, intent: intentSummary(intent)}
      : {sceneSpec: rawSpec};
    process.stdout.write(JSON.stringify(payload, null, options.pretty ? 2 : 0) + '\n');
    return;
  }

  const compiled = compileSceneSpec(rawSpec);
  warnings.push(...compiled.warnings);
  for (const issue of compiled.issues) {
    warnings.push(`${issue.severity === 'error' ? '[错误]' : '[提示]'} ${issue.path}: ${issue.message}`);
  }

  const normalized = normalizeComponents(compiled.components);
  warnings.push(...normalized.warnings);

  const data = compiled.data;
  let simSummary: SimMerge['summary'] | null = null;
  if (options.sim) {
    const planned = snapshotForSim(options.sim);
    const snapshot = planned.snapshot;
    warnings.push(...planned.warnings);
    const explicit: SimExplicit = {};
    const merged = mergeSimIntoData(data, snapshot, explicit, compiled.spec.archetype, 0, compiled);
    simSummary = merged.summary;
    warnings.push(`模拟预设 ${options.sim.preset}（simSec ${merged.summary.simSec}）：并入 ${merged.summary.cardsAdded} 张 HUD 卡`);
  }

  const geometry = validateGeometry(normalized.components, {canvas: compiled.spec.canvas});
  warnings.push(...geometry.warnings);
  if (!geometry.ok) {
    warnings.push(`几何校验未通过 ${geometry.errors.length} 项：${geometry.errors.slice(0, 3).join('；')}`);
  }

  const first = normalized.components[0] ?? {};
  const payload = {
    ok: normalized.ok && compiled.ok,
    provider: intent ? 'intent-compiler' : 'scene-spec-compiler',
    surfaceId: options.surfaceId,
    archetype: compiled.spec.archetype,
    archetypeName: ARCHETYPES[compiled.spec.archetype]?.name ?? compiled.spec.archetype,
    variant: compiled.variant,
    componentCount: normalized.components.length,
    slots: (first.slots as string[] | undefined) ?? [],
    mapAssets: (first.mapAssets as string[] | undefined) ?? null,
    sceneSpec: compiled.spec,
    intent: intent ? intentSummary(intent) : undefined,
    sceneIssues: compiled.issues,
    geometry,
    warnings,
    sim: simSummary ?? undefined,
    messages: [
      ...toMessages(normalized.components, options.surfaceId),
      {version: 'v0.9', updateDataModel: {surfaceId: options.surfaceId, value: data}},
    ],
  };
  process.stdout.write(JSON.stringify(payload, null, options.pretty ? 2 : 0) + '\n');
}
/** 让模型写块：模型只写「这次要变什么」，服务端 compileHmiBlocks 负责纠偏成完整车机画面。 */
async function runWithModel(
  prompt: string,
  pretty: boolean,
  surfaceId: string,
  sim: SimRequest | null,
  channel: 'auto' | 'template' | 'free' = 'auto',
) {
  const generated = await generateUi(prompt, {channel});
  const archetypeKey = archetypeFromRequest(prompt);
  let rawMessages: unknown[] = generated.messages;
  let components = generated.components;
  const warnings = [...(generated.warnings ?? [])];
  let simSummary: SimMerge['summary'] | null = null;

  if (sim) {
    const planned = snapshotForSim(sim);
    const snapshot = planned.snapshot;
    warnings.push(...planned.warnings);
    const modelParsed = parseHmiBlocks(String(generated.script ?? ''));
    const explicit = explicitFromBlocks(modelParsed.blocks);
    const simArchetype = archetypeForBlocks(modelParsed.blocks, prompt);

    if (generated.ok && modelParsed.blocks.length) {
      // 模型的块 + 模拟卡块一起重新编译：卡必须在编译期就存在，HUD 槽位才会开。
      const cardLines = simCardLines(generated.data ?? {}, snapshot, explicit, simArchetype);
      const cardBlocks = parseHmiBlocks(cardLines.join('\n')).blocks;
      const recompiled = compileHmiBlocks([...modelParsed.blocks, ...cardBlocks], prompt);
      const normalized = normalizeComponents(recompiled.components);
      const merged = mergeSimIntoData(recompiled.data, snapshot, explicit, simArchetype, cardLines.length, recompiled);
      simSummary = merged.summary;
      components = normalized.components;
      rawMessages = [
        ...toMessages(normalized.components, surfaceId),
        {version: 'v0.9', updateDataModel: {surfaceId, value: recompiled.data}},
      ];
      warnings.push(...normalized.warnings, ...recompiled.warnings);
    } else {
      const merged = mergeSimIntoData(generated.data ?? {}, snapshot, explicit, simArchetype, 0, generated);
      simSummary = merged.summary;
    }
    warnings.push(`模拟预设 ${sim.preset}（simSec ${simSummary?.simSec}）：并入 ${simSummary?.cardsAdded ?? 0} 张 HUD 卡`);
  }

  const resultMessages = pinSurfaceId(rawMessages, surfaceId);
  const first = components[0] ?? {};
  const payload = {
    ok: generated.ok,
    provider: generated.ok ? `model:${generated.model}` : 'model→fallback',
    model: generated.model,
    llmBase: llmConfig.baseUrl,
    surfaceId,
    archetype: archetypeKey,
    archetypeName: ARCHETYPES[archetypeKey]?.name ?? archetypeKey,
    variant: variantFromRequest(prompt),
    componentCount: components.length,
    slots: (first.slots as string[] | undefined) ?? [],
    mapAssets: (first.mapAssets as string[] | undefined) ?? null,
    modelScript: generated.script,
    attempts: generated.attempts,
    usage: generated.usage,
    totalMs: generated.totalMs,
    warnings,
    sim: simSummary ?? undefined,
    errors: generated.errors,
    messages: resultMessages,
  };
  process.stdout.write(JSON.stringify(payload, null, pretty ? 2 : 0) + '\n');
}

/**
 * 参考库检索路径（三层里的第一层；`--resolver-llm` 才开第二层推理，第三层兜底也在里面）。
 *
 * 版面 / 坐标 / 组件树全部在 Python 侧预编译（inventory/resolver → demo/shared/hmi-resolver.json），
 * 这里只做「检索 + 查表 + surfaceId 统一」，跟 `/api/hmi/compose` 用的是同一份 `resolveIntent`。
 */
async function runResolve(
  prompt: string,
  options: {pretty: boolean; surfaceId: string; llm: boolean; gear?: string; speed?: number; history?: ContextTurn[]},
) {
  const askedSpeed = (() => {
    const match = /(?:时速|车速|速度)\s*(?:约|大概是?)?\s*(\d+)/.exec(prompt)
      ?? /(\d+)\s*(?:km\/h|公里\/小时|码)/.exec(prompt);
    return match ? Number(match[1]) : undefined;
  })();
  // 提示词里写了「行车中 / 行驶中 / 高速」也算行车环境：深度控制面板该走降级摘要卡，
  // 不能因为没抓到数字就当驻车。
  const drivingHint = /(行车中|行驶中|开车中|开车时|驾驶中|在高速|高速上|巡航|在路上)/.test(prompt);
  const gear = (options.gear ?? '').trim()
    || (drivingHint || (askedSpeed !== undefined && askedSpeed > 0) ? 'D' : 'P');
  const speed = options.speed !== undefined && Number.isFinite(options.speed)
    ? options.speed
    : (askedSpeed ?? (drivingHint ? 60 : 0));
  const envelope = await resolveIntent(prompt, {
    gear,
    speed,
    driving: gear !== 'P' || speed > 0,
    llm: options.llm,
    history: options.history,
  });
  const messages = pinSurfaceId(envelope.messages ?? [], options.surfaceId) as Record<string, any>[];
  const components = (messages.find(message => message.updateComponents)?.updateComponents?.components
    ?? []) as Record<string, any>[];
  const root = components[0] ?? {};
  const payload = {
    ok: envelope.ok,
    provider: 'resolver',
    surfaceId: options.surfaceId,
    archetype: envelope.genre,
    archetypeName: envelope.screen ?? '临时版面',
    variant: String(root.variant ?? ''),
    componentCount: envelope.components,
    slots: (root.slots as string[] | undefined) ?? [],
    mapAssets: (root.mapAssets as string[] | undefined) ?? null,
    resolver: {
      tier: envelope.tier,
      screen: envelope.screen,
      genre: envelope.genre,
      confidence: envelope.confidence,
      degraded: envelope.degraded,
      evidence: envelope.evidence,
      reasons: envelope.reasons,
      components: envelope.components,
      env: envelope.env,
      // 上下文：窗口轮数 + 指代解析结果 + 要记进窗口的下一轮（控制台原样存）。
      context: envelope.context,
      nextTurn: turnFromEnvelope(prompt, {
        tier: envelope.tier,
        screen: envelope.screen,
        genre: envelope.genre,
        messages,
        context: envelope.context,
      }),
    },
    warnings: [...envelope.reasons],
    errors: envelope.errors,
    messages,
  };
  process.stdout.write(JSON.stringify(payload, null, options.pretty ? 2 : 0) + '\n');
}

/** --help 文本：`--channel` 只认 free / template，其它值（含拼错）按 auto 处理，跟 main() 的解析一致。 */
const HELP_TEXT = `车机场景 CLI（demo/server/hmi-cli.ts）

用法：
  node demo/server/hmi-cli.ts --prompt "导航中，剩余 12 公里"            确定性块组装（不调模型）
  node demo/server/hmi-cli.ts --prompt "…" --model                       模型写块 + 服务端纠偏
  node demo/server/hmi-cli.ts --prompt "…" --script "FREE {...}"        外部下发块脚本（含自由层）
  node demo/server/hmi-cli.ts --prompt "…" --channel free --model        指定自由通道（free / template）
  node demo/server/hmi-cli.ts --intent --prompt "小憩 30 分钟"            意图 → SceneSpec → 确定性编译
  node demo/server/hmi-cli.ts --resolver --prompt "空调调到 22 度"        参考库检索（Excel 真值屏）

参数：
  --prompt <text>     场景描述（中文）
  --resolver          参考库检索：版面来自 inventory/resolver 预编译，不做坐标生成
  --resolver-llm      参考库没命中时打开第二层（调本地模型选骨架 + 槽位，坐标仍由预编译版面给）
  --gear <P|D|R>      --resolver 用的档位（默认按提示词里的「时速/车速」推断，没提到就是 P）
  --speed <n>         --resolver 用的车速（默认同上）
  --history <file>    --resolver 用的上下文窗口（JSON：{"turns":[...]}；控制台按 sessionId 维护）
  --channel <mode>    生成通道偏好：free（自由拼装）/ template（原型模板）；缺省或其它值 = auto 自动判定
                      （只在 --model 分支生效；--script 由 FREE 行自己决定走不走自由层）
  --script <blocks>   直接下发的块脚本（FREE 行写自由组件）
  --model             让本地模型写块（A2UI_LLM_BASE / A2UI_LLM_MODEL）
  --pretty            输出缩进 JSON
  --surface <id>      指定 surfaceId（默认 hmi）
  --intent / --scene-spec / --scene-spec-file / --facts   意图与 SceneSpec 路径
  --sim <preset>      --sim-at / --seed / --sim-control    模拟车况并入
  --help, -h          显示本帮助
`;

function main() {
  const argv = process.argv.slice(2);
  const readFlag = (name: string): string | undefined => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP_TEXT);
    return;
  }
  const pretty = argv.includes('--pretty');
  const prompt = readFlag('prompt') ?? '';
  const script = readFlag('script') ?? '';
  const surfaceId = readFlag('surface') ?? 'hmi';
  // --channel 只认 free / template；不传、拼错、或传了 auto 都落到 auto（交给 chooseChannel 判定）。
  const channelRaw = readFlag('channel');
  const channel = channelRaw === 'free' || channelRaw === 'template' ? channelRaw : 'auto';

  // 参考库检索：版面来自 inventory/resolver 预编译（Excel 真值屏），不生成坐标。
  // --resolver 优先于 --intent / --scene-spec：两者同传时以参考库结果为准。
  if (argv.includes('--resolver')) {
    const speedRaw = readFlag('speed');
    const historyFile = readFlag('history');
    let history: ContextTurn[] | undefined;
    if (historyFile) {
      try {
        const parsed = JSON.parse(readFileSync(historyFile, 'utf8')) as {turns?: ContextTurn[]};
        history = Array.isArray(parsed?.turns) ? parsed.turns : [];
      } catch (error) {
        process.stderr.write(`hmi-cli: 读不懂 --history：${error instanceof Error ? error.message : String(error)}\n`);
        process.exit(1);
      }
    }
    void runResolve(prompt, {
      pretty,
      surfaceId,
      llm: argv.includes('--resolver-llm'),
      gear: readFlag('gear'),
      speed: speedRaw !== undefined && /^-?\d+(\.\d+)?$/.test(speedRaw.trim()) ? Number(speedRaw.trim()) : undefined,
      history,
    });
    return;
  }

  const sceneSpecArg = readFlag('scene-spec');
  const sceneSpecFile = readFlag('scene-spec-file');
  const intentMode = argv.includes('--intent') || (sceneSpecArg === undefined && sceneSpecFile === undefined);
  if (argv.includes('--intent') || sceneSpecArg !== undefined || sceneSpecFile !== undefined) {
    let rawSpec: unknown;
    try {
      rawSpec = readJsonArg(sceneSpecFile ?? sceneSpecArg);
    } catch (error) {
      process.stderr.write(`hmi-cli: 读不懂 SceneSpec：${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    }
    const factsRaw = readJsonArg(readFlag('facts'));
    if (factsRaw !== undefined && (typeof factsRaw !== 'object' || factsRaw === null || Array.isArray(factsRaw))) {
      process.stderr.write('hmi-cli: --facts 必须是 JSON 对象\n');
      process.exit(1);
    }
    runSceneSpec({
      request: prompt,
      rawSpec,
      intentMode,
      facts: factsRaw as Record<string, unknown> | undefined,
      pretty,
      surfaceId,
      sim: readSimRequest(readFlag),
      specOnly: argv.includes('--spec-only'),
    });
    return;
  }

  // --model / --hmi-model 都走模型分支（后台与文档都用后者）。
  if (argv.includes('--model') || argv.includes('--hmi-model')) {
    void runWithModel(prompt, pretty, surfaceId, readSimRequest(readFlag), channel);
    return;
  }

  const lines = [...blocksFromPrompt(prompt)];
  if (script) lines.push(...script.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
  const request = prompt || lines.join('\n');

  const ownParsed = parseHmiBlocks(lines.join('\n'));
  const sim = readSimRequest(readFlag);
  let snapshot: SimSnapshot | null = null;
  const simControlsWarnings: string[] = [];
  let explicit: SimExplicit = {};
  let injectedCardCount = 0;
  if (sim) {
    const planned = snapshotForSim(sim);
    snapshot = planned.snapshot;
    simControlsWarnings.push(...planned.warnings);
    explicit = explicitFromBlocks(ownParsed.blocks);
    const simArchetype = archetypeForBlocks(ownParsed.blocks, request);
    const baseData = (ARCHETYPES[simArchetype]?.data ?? (() => ({})))();
    const cardLines = simCardLines(baseData, snapshot, explicit, simArchetype);
    lines.push(...cardLines);
    injectedCardCount = cardLines.length;
  }

  const withDataModel = (messages: unknown[], data: unknown) => [
    ...messages,
    {version: 'v0.9', updateDataModel: {surfaceId, value: data}},
  ];

  const parsed = parseHmiBlocks(lines.join('\n'));
  const compiled = compileHmiBlocks(parsed.blocks, request);
  const normalized = normalizeComponents(compiled.components);

  const archetypeKey = archetypeFromRequest(request);
  let simSummary: SimMerge['summary'] | null = null;
  if (snapshot) {
    simSummary = mergeSimIntoData(compiled.data, snapshot, explicit, archetypeKey, injectedCardCount, compiled).summary;
  }

  let messages = withDataModel(toMessages(normalized.components, surfaceId), compiled.data);
  let warnings = [...parsed.warnings, ...compiled.warnings, ...simControlsWarnings];
  if (simSummary) {
    warnings.push(`模拟预设 ${simSummary.preset}（simSec ${simSummary.simSec}）：并入 ${simSummary.cardsAdded} 张 HUD 卡`);
  }

  if (!normalized.ok) {
    const fallback = fallbackHmiComponents(prompt);
    messages = withDataModel(toMessages(normalizeComponents(fallback.components).components, surfaceId), fallback.data);
    warnings.push('组件校验失败，已用车机默认界面');
  }

  const payload = {
    ok: normalized.ok,
    archetype: archetypeKey,
    archetypeName: ARCHETYPES[archetypeKey]?.name ?? archetypeKey,
    variant: compiled.variant,
    componentCount: normalized.components.length,
    slots: (normalized.components[0]?.slots as string[] | undefined) ?? [],
    mapAssets: (normalized.components[0]?.mapAssets as string[] | undefined) ?? null,
    warnings,
    sim: simSummary ?? undefined,
    messages,
  };

  process.stdout.write(JSON.stringify(payload, null, pretty ? 2 : 0) + '\n');
}

main();
