/**
 * 移植对账 + 自检：`node demo/server/resolver-parity.ts`
 *
 * 四件事：
 * 1. 消息合法性：export.screens 里每屏的已编译消息过一遍 demo 自己的 validate.ts（结构 + 几何闸）。
 * 2. 资源可渲染：消息里的素材名（`asset` 字段）能否在 hmi-registry.json 里落到 key。
 * 3. 检索对账：eval_cases.json（40+3 条）逐条跑 TS `resolveIntent`，和 Python `build/eval-lib.json` 比 screen / tier。
 * 4. 批次对账：249 张任务卡（name / desc 两种口径）逐条跑，和 Python `build/resolve-batch-*.json` 比 resolved / tier。
 *
 * 控制台只打 ASCII 摘要（Windows 控制台中文会乱码），中文明细写进 `resolver-parity.json`。
 */
import {readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  getResolverIndex,
  resolveIntent,
  resolverPath,
  retrieve,
  taskcardPath,
  taskcardRows,
} from './hmi-resolver.ts';
import {normalizeComponents, validateGeometry} from './validate.ts';
import {getHmiRegistry, hmiAsset, registryPath, resolveAssetKey} from './hmi-registry.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'resolver-parity.json');
const repoRoot = path.resolve(here, '../..');
const evalCasesPath = path.join(repoRoot, 'inventory/resolver/eval_cases.json');
const evalLibPath = path.join(repoRoot, 'inventory/resolver/build/eval-lib.json');
const batchPaths = {
  name: path.join(repoRoot, 'inventory/resolver/build/resolve-batch-name.json'),
  desc: path.join(repoRoot, 'inventory/resolver/build/resolve-batch-desc.json'),
};

function readJson(filePath: string): any {
  return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function topScreens(text: string, k = 3): string {
  return retrieve(text, k)
    .map(row => `${row.screen.name}:${row.score}`)
    .join(', ');
}

// ---------------------------------------------------------------- 1) 消息合法性
type MessageReport = {
  screens: number;
  ok: number;
  failed: number;
  errors: string[];
  warnings: number;
  componentsRaw: number;
  componentsNormalized: number;
  geometryRaw: {ok: number; failed: number};
  failures: {screen: string; errors: string[]}[];
  note: string;
};

function checkMessages(): MessageReport {
  const index = getResolverIndex();
  const report: MessageReport = {
    screens: 0,
    ok: 0,
    failed: 0,
    errors: [],
    warnings: 0,
    componentsRaw: 0,
    componentsNormalized: 0,
    geometryRaw: {ok: 0, failed: 0},
    failures: [],
    note: '',
  };
  for (const screen of index.screens) {
    const messages = screen.messages ?? [];
    if (!messages.length) continue;
    report.screens += 1;
    const raw = ((messages.find(message => message.updateComponents)?.updateComponents
      ?.components ?? []) as unknown[]) as Record<string, any>[];
    report.componentsRaw += raw.length;
    // a) demo 的完整校验链（结构归一化 + 环/引用/必填 + 几何）
    const normalized = normalizeComponents({messages});
    const geometry = validateGeometry(normalized.components);
    report.componentsNormalized += normalized.components.length;
    // b) 补一条：直接用原始坐标跑几何闸，绕开 id 归一化，免得归一化把组件全丢了还算「通过」
    const rawGeometry = validateGeometry(raw);
    if (rawGeometry.ok) report.geometryRaw.ok += 1;
    else report.geometryRaw.failed += 1;
    const errors = [...normalized.errors, ...geometry.errors];
    report.warnings += normalized.warnings.length + geometry.warnings.length;
    if (errors.length === 0) {
      report.ok += 1;
      continue;
    }
    report.failed += 1;
    report.errors.push(...errors);
    report.failures.push({screen: screen.name, errors: errors.slice(0, 6)});
  }
  report.note =
    'Python 编译出的组件 id 含中文与「/」（如 lib-导航-主界面-1），demo 的 normalizeComponents 会把 id 归一成 ASCII，' +
    '于是 root.children 里的原 id 全被认为不可达而移除（warning，不是 error）。所以这里除了 demo 校验链，' +
    '还额外用原始组件跑了一遍几何闸（geometryRaw），两条都 0 error 才算这张屏真的能渲染。';
  return report;
}

// ---------------------------------------------------------------- 2) 资源可渲染
type AssetReport = {
  registryLoaded: boolean;
  registryPath: string;
  checked: number;
  ok: number;
  missing: string[];
  missingDetail: {screen: string; component: string; asset: string}[];
  note: string;
};

function checkAssets(): AssetReport {
  const index = getResolverIndex();
  const registry = getHmiRegistry();
  const report: AssetReport = {
    registryLoaded: registry.loaded,
    registryPath,
    checked: 0,
    ok: 0,
    missing: [],
    missingDetail: [],
    note: '',
  };
  for (const screen of index.screens) {
    for (const message of screen.messages ?? []) {
      const components = (message.updateComponents?.components ?? []) as Record<string, any>[];
      for (const component of components) {
        const raw = component?.asset;
        if (typeof raw !== 'string' || !raw) continue;
        report.checked += 1;
        const variant = component.variant === '2d' ? '2d' : '3d';
        const direct = hmiAsset(raw);
        const resolved = direct ? null : resolveAssetKey(raw, variant);
        const key = direct?.key ?? resolved?.key ?? null;
        if (key) {
          report.ok += 1;
          continue;
        }
        if (!report.missing.includes(raw)) report.missing.push(raw);
        report.missingDetail.push({
          screen: screen.name,
          component: String(component.component),
          asset: raw,
        });
      }
    }
  }
  report.note = report.checked
    ? `checked ${report.checked} asset reference(s) in ${index.screens.filter(screen => (screen.messages ?? []).length > 0).length} screens`
    : 'export 里的消息没有 asset 字段（现版 Python 编译器只用 HmiScreen/HmiPanel/HmiText/HmiHotspot），此基线为「无可校验项」';
  return report;
}

// ---------------------------------------------------------------- 3) 检索对账
type EvalRow = {
  text: string;
  expect: string | null;
  python: {got: string | null; tier: string};
  ts: {screen: string | null; tier: string; top3: string};
  screenMatch: boolean;
  tierMatch: boolean;
  semantic: boolean;
};

type EvalReport = {total: number; screen: number; tier: number; both: number; rows: EvalRow[]};

async function checkEval(): Promise<EvalReport> {
  const cases = readJson(evalCasesPath).cases as {text: string; screen?: string; semantic?: boolean}[];
  const lib = readJson(evalLibPath).rows as {text: string; got: string | null; tier: string}[];
  const report: EvalReport = {total: 0, screen: 0, tier: 0, both: 0, rows: []};
  for (let position = 0; position < cases.length; position += 1) {
    const pythonRow = lib[position];
    if (!pythonRow) continue;
    const envelope = await resolveIntent(cases[position].text, {});
    const screenMatch = envelope.screen === pythonRow.got;
    const tierMatch = envelope.tier === pythonRow.tier;
    report.total += 1;
    if (screenMatch) report.screen += 1;
    if (tierMatch) report.tier += 1;
    if (screenMatch && tierMatch) report.both += 1;
    report.rows.push({
      text: cases[position].text,
      expect: cases[position].screen ?? null,
      python: {got: pythonRow.got, tier: pythonRow.tier},
      ts: {screen: envelope.screen, tier: envelope.tier, top3: topScreens(cases[position].text)},
      screenMatch,
      tierMatch,
      semantic: cases[position].semantic === true,
    });
  }
  return report;
}

// ---------------------------------------------------------------- 3b) 推理行对账
type InferenceSource = {
  file: string;
  mtime: string;
  postFix: boolean;
  inferenceRows: number;
};

type InferenceRowReport = {
  text: string;
  python: {screen: string | null; genre: string | null; tier: string; reasons: string[]};
  anchoredInLibrary: boolean;
  anchoredGenreMatches: boolean;
  live?: {
    tier: string;
    screen: string | null;
    genre: string;
    inferred_name: string;
    anchoredInLibrary: boolean;
    anchoredGenreMatches: boolean;
    match: boolean;
  };
};

type InferenceReport = {
  available: boolean;
  primary: string;
  postFix: boolean;
  sources: InferenceSource[];
  total: number;
  anchored: number;
  genreMatched: number;
  violations: number;
  liveRan: number;
  liveMatch: number;
  note: string;
  rows: InferenceRowReport[];
};

/**
 * 推理行（tier="inference"）对账，分两段：
 * - 结构不变量（硬）：Python 行的 screen 必须是 76 屏里的真名，且 genre 与那屏的 genre 一致
 *   —— 锚定修复要防的就是模型编的「座舱舒适」「空调舒适」直接当 screen。
 * - 实跑对账（默认关，`A2UI_PARITY_LLM=1` 打开）：拿同一个模型再跑 TS，比 tier / screen。
 *   模型在 temperature=0 下仍会给出不同的 screen_guess/title/subtitle，锚定可能换屏，
 *   所以这一段是「可观测」而不是硬门槛。
 *
 * 基准文件会在 Python 侧被反复重写：优先用 `eval.json`（最新一次 eval），
 * 里面没有 inference 行时退回最新的 `eval-llm*.json`（可能早于锚定修复，postFix=false）。
 */
async function checkInferenceRows(enableLive: boolean): Promise<InferenceReport> {
  const buildDir = path.join(repoRoot, 'inventory/resolver/build');
  const report: InferenceReport = {
    available: false,
    primary: '',
    postFix: false,
    sources: [],
    total: 0,
    anchored: 0,
    genreMatched: 0,
    violations: 0,
    liveRan: 0,
    liveMatch: 0,
    note: '',
    rows: [],
  };
  const candidates: {file: string; path: string; mtime: string; rows: any[]}[] = [];
  const pushCandidate = (file: string) => {
    const full = path.join(buildDir, file);
    try {
      const text = readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
      const rows = (JSON.parse(text).rows ?? []) as any[];
      candidates.push({file, path: full, mtime: statSync(full).mtime.toISOString(), rows});
    } catch {
      // 文件不存在就跳过
    }
  };
  pushCandidate('eval.json');
  for (const file of ['eval-llm.json', 'eval-llm-1.json', 'eval-llm-2.json']) pushCandidate(file);

  if (!candidates.length) {
    report.note = '没有 eval 基准文件（Python 侧还没跑 --eval），推理行对账跳过';
    return report;
  }
  report.available = true;
  for (const candidate of candidates) {
    report.sources.push({
      file: candidate.file,
      mtime: candidate.mtime,
      postFix: candidate.file === 'eval.json',
      inferenceRows: candidate.rows.filter(row => row.tier === 'inference').length,
    });
  }
  const withRows = candidates.filter(
    candidate => candidate.rows.filter(row => row.tier === 'inference').length > 0,
  );
  const primary =
    withRows.find(candidate => candidate.file === 'eval.json') ??
    withRows.sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0))[0];
  if (!primary) {
    report.note = '当前基准里没有 inference 行（Python 最近一次 eval 是不带 --llm 的版本），只做结构检查';
    return report;
  }
  report.primary = primary.file;
  report.postFix = primary.file === 'eval.json';
  const index = getResolverIndex();
  const inferenceRows = primary.rows.filter(row => row.tier === 'inference');
  report.total = inferenceRows.length;
  for (const pythonRow of inferenceRows) {
    const screen = typeof pythonRow.got === 'string' ? pythonRow.got : null;
    const genre = typeof pythonRow.genre === 'string' ? pythonRow.genre : null;
    const entry = screen ? index.byName.get(screen) : undefined;
    const anchoredInLibrary = Boolean(entry);
    const anchoredGenreMatches = Boolean(entry && genre && entry.genre === genre);
    if (anchoredInLibrary) report.anchored += 1;
    if (anchoredGenreMatches) report.genreMatched += 1;
    if (!anchoredInLibrary || !anchoredGenreMatches) report.violations += 1;
    const item: InferenceRowReport = {
      text: String(pythonRow.text ?? ''),
      python: {screen, genre, tier: String(pythonRow.tier), reasons: pythonRow.reasons ?? []},
      anchoredInLibrary,
      anchoredGenreMatches,
    };
    if (enableLive) {
      const envelope = await resolveIntent(item.text, {llm: true});
      const liveEntry = envelope.screen ? index.byName.get(envelope.screen) : undefined;
      const liveAnchored = Boolean(liveEntry);
      const liveGenreMatched = Boolean(liveEntry && liveEntry.genre === envelope.genre);
      item.live = {
        tier: envelope.tier,
        screen: envelope.screen,
        genre: envelope.genre,
        inferred_name: envelope.inferred_name ?? '',
        anchoredInLibrary: liveAnchored,
        anchoredGenreMatches: liveGenreMatched,
        match: envelope.tier === pythonRow.tier && envelope.screen === screen,
      };
      report.liveRan += 1;
      if (item.live.match) report.liveMatch += 1;
    }
    report.rows.push(item);
  }
  report.note =
    'python.screen 必须是 76 屏里的真名且 genre 一致；postFix=false 表示基准取自锚定修复前的 eval-llm*.json，' +
    '那时 Python 也在直接写模型自由屏名，出现 violations 是历史现象，不是 TS 的错。' +
    'live 段默认关（A2UI_PARITY_LLM=1 打开）：模型 screen_guess/title/subtitle 每跑一次都可能不同，锚定换屏属已知非确定性。';
  return report;
}

// ---------------------------------------------------------------- 4) 批次对账
type BatchDiff = {
  index: number;
  code: string | null;
  name: string;
  text: string;
  python: {resolved: string | null; tier: string};
  ts: {screen: string | null; tier: string; top3: string};
};

type BatchReport = {total: number; match: number; diffs: BatchDiff[]};

/** 与 Python `batch()` 同一口径：name=卡片名+描述前 50 字，desc=只用描述。 */
function batchText(card: {name: string; desc: string}, source: 'name' | 'desc'): string {
  if (source === 'desc') return card.desc.trim();
  return `${card.name}。${Array.from(card.desc).slice(0, 50).join('')}`;
}

async function checkBatch(source: 'name' | 'desc'): Promise<BatchReport> {
  const cards = taskcardRows();
  const pythonRows = readJson(batchPaths[source]).rows as {
    code: string | null;
    name: string;
    tier: string;
    resolved: string | null;
  }[];
  const report: BatchReport = {total: 0, match: 0, diffs: []};
  if (pythonRows.length !== cards.cards.length) {
    report.diffs.push({
      index: -1,
      code: null,
      name: '<row-count-mismatch>',
      text: `python=${pythonRows.length} cards=${cards.cards.length}`,
      python: {resolved: null, tier: ''},
      ts: {screen: null, tier: '', top3: ''},
    });
  }
  const count = Math.min(pythonRows.length, cards.cards.length);
  for (let position = 0; position < count; position += 1) {
    const text = batchText(cards.cards[position], source);
    const envelope = await resolveIntent(text, {});
    report.total += 1;
    const same =
      envelope.screen === pythonRows[position].resolved &&
      envelope.tier === pythonRows[position].tier;
    if (same) {
      report.match += 1;
      continue;
    }
    report.diffs.push({
      index: position,
      code: pythonRows[position].code,
      name: pythonRows[position].name,
      text,
      python: {resolved: pythonRows[position].resolved, tier: pythonRows[position].tier},
      ts: {screen: envelope.screen, tier: envelope.tier, top3: topScreens(text)},
    });
  }
  return report;
}

// ---------------------------------------------------------------- 主流程

const started = Date.now();
const index = getResolverIndex();
const cards = taskcardRows();
const messagesOk = checkMessages();
const assetMissing = checkAssets();
const evalMatch = await checkEval();
const inferenceRows = await checkInferenceRows(process.env.A2UI_PARITY_LLM === '1');
const batchMatch = {name: await checkBatch('name'), desc: await checkBatch('desc')};

const diffCount =
  evalMatch.rows.filter(row => !(row.screenMatch && row.tierMatch)).length +
  batchMatch.name.diffs.length +
  batchMatch.desc.diffs.length;

const payload = {
  generatedAt: new Date().toISOString(),
  elapsedMs: Date.now() - started,
  inputs: {
    resolver: resolverPath,
    taskcard: taskcardPath,
    registry: registryPath,
    evalCases: evalCasesPath,
    evalLib: evalLibPath,
    batch: batchPaths,
    index: {
      version: index.version,
      generated: index.generated,
      screens: index.screens.length,
      screensWithMessages: index.screens.filter(screen => (screen.messages ?? []).length > 0).length,
      withBind: index.screens.filter(screen => (screen.messagesBind ?? []).length > 0).length,
      cardIndex: cards.found ? cards.cards.length : 0,
      cardIndexSource: cards.found ? cards.source : 'missing',
    },
  },
  messagesOk,
  assetMissing,
  evalMatch,
  inferenceRows,
  batchMatch,
  summary: {
    messagesOk: messagesOk.failed === 0 && messagesOk.geometryRaw.failed === 0,
    assetMissingCount: assetMissing.missing.length,
    evalMatch: `${evalMatch.both}/${evalMatch.total}`,
    inferenceRows: {
      total: inferenceRows.total,
      violations: inferenceRows.violations,
      liveMatch: inferenceRows.liveRan ? `${inferenceRows.liveMatch}/${inferenceRows.liveRan}` : null,
    },
    batchMatch: {
      name: `${batchMatch.name.match}/${batchMatch.name.total}`,
      desc: `${batchMatch.desc.match}/${batchMatch.desc.total}`,
    },
    diffs: diffCount,
  },
};
writeFileSync(OUT, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');

// 控制台只打 ASCII（Windows 控制台中文会乱码）；中文的全量明细在 OUT 里。
const consoleDiffs = [
  ...evalMatch.rows
    .map((row, position) => ({row, position}))
    .filter(({row}) => !row.screenMatch || !row.tierMatch)
    .map(({row, position}) => ({
      kind: 'eval',
      index: position,
      pyTier: row.python.tier,
      tsTier: row.ts.tier,
      screenMatch: row.screenMatch,
      tierMatch: row.tierMatch,
    })),
  ...batchMatch.name.diffs.slice(0, 20).map(diff => ({
    kind: 'batch-name',
    index: diff.index,
    pyTier: diff.python.tier,
    tsTier: diff.ts.tier,
    screenMatch: diff.python.resolved === diff.ts.screen,
    tierMatch: diff.python.tier === diff.ts.tier,
  })),
  ...batchMatch.desc.diffs.slice(0, 20).map(diff => ({
    kind: 'batch-desc',
    index: diff.index,
    pyTier: diff.python.tier,
    tsTier: diff.ts.tier,
    screenMatch: diff.python.resolved === diff.ts.screen,
    tierMatch: diff.python.tier === diff.ts.tier,
  })),
];
const summary = {
  messagesOk: {
    screens: messagesOk.screens,
    ok: messagesOk.ok,
    failed: messagesOk.failed,
    errors: messagesOk.errors.length,
    warnings: messagesOk.warnings,
    componentsRaw: messagesOk.componentsRaw,
    componentsNormalized: messagesOk.componentsNormalized,
    geometryRaw: messagesOk.geometryRaw,
  },
  assetMissing: {
    checked: assetMissing.checked,
    missing: assetMissing.missing.length,
    registryLoaded: assetMissing.registryLoaded,
  },
  evalMatch: `${evalMatch.both}/${evalMatch.total}`,
  inferenceRows: {
    available: inferenceRows.available,
    primary: inferenceRows.primary || null,
    postFix: inferenceRows.postFix,
    total: inferenceRows.total,
    anchored: inferenceRows.anchored,
    genreMatched: inferenceRows.genreMatched,
    violations: inferenceRows.violations,
    liveRan: inferenceRows.liveRan,
    liveMatch: inferenceRows.liveMatch,
    liveAnchored: inferenceRows.rows.filter(row => row.live && row.live.anchoredInLibrary).length,
    liveGenreMatched: inferenceRows.rows.filter(row => row.live && row.live.anchoredGenreMatches).length,
  },
  batchMatch: {
    name: `${batchMatch.name.match}/${batchMatch.name.total}`,
    desc: `${batchMatch.desc.match}/${batchMatch.desc.total}`,
  },
  diffs: consoleDiffs,
  inferenceLiveDiffs: inferenceRows.rows
    .filter(row => row.live && !row.live.match)
    .map(row => ({
      pyTier: row.python.tier,
      tsTier: row.live ? row.live.tier : null,
      pyScreenGenre: `${row.python.genre}`,
      tsScreenGenre: row.live ? row.live.genre : null,
      screenMatch: row.live ? row.live.screen === row.python.screen : null,
    })),
  output: OUT,
  elapsedMs: payload.elapsedMs,
};
process.stdout.write(`${JSON.stringify(summary, null, 1)}\n`);
