/**
 * Writes the shipped HMI examples under demo/public/examples/ from the same block
 * compiler the server and the CLI use, so the examples can never drift from the mechanism.
 * Run: node demo/server/gen-example-hmi.ts
 *
 * 默认产出「部件级组装」（assembly:"composed"）：界面由 HmiAsset / HmiText / HmiHotspot /
 * HmiPanel 拼出来，坐标全部来自 demo/shared/hmi-registry.json
 * （60 个原稿素材 + 74 个拆解部件 + 10 个带 capacity 的槽位）。
 * 最后一份用 `MODE 整块` 走原来的 8 个整块挂件（assembly:"panel"），作对照。
 */
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileHmiBlocks, parseHmiBlocks} from './hmi-blocks.ts';
import {ARCHETYPES, archetypeFromRequest} from './hmi-archetypes.ts';
import {normalizeComponents, toMessages} from './validate.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const examplesDir = path.resolve(here, '../public/examples');

type ExampleSpec = {
  /** 编号沿用既有规律：40/41 是「导航中」的 3D / 2D 部件级对照，42–45 是其余原型，46 是 `MODE 整块` 对照。 */
  file: string;
  surfaceId: string;
  name: string;
  description: string;
  /** 需求原话：原型（navigation/parking/media/climate/arrival）就是从这句话推断的。 */
  request: string;
  /** 期望原型，用来验证「需求文本 → 原型」这条推断没有跑偏。 */
  expectArchetype: string;
  /** 模型只需要写的语义块。 */
  script: string;
};

const EXAMPLES: ExampleSpec[] = [
  {
    file: '40_hmi-navigation.json',
    surfaceId: 'hmi-navigation',
    name: 'HMI 导航中（部件组装·3D）',
    description:
      '导航中 3D：导航卡 / 路线条 / 时速表 / 状态栏 / 按钮组 / 缩放 / 进度条 / 车控栏全部由拆解部件 + 活文字 + 热区拼出；不点名覆盖物，地图层由渲染层按变体自铺。',
    request: '导航中：时速 45，268 米后进入世纪大道西辅路，剩余 8 公里 19 分钟，状态栏时钟 10:21',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 45',
      'NAV 268米后 进入 世纪大道西辅路',
      'ROUTE 8 19',
      'STATUS 10:21',
    ].join('\n'),
  },
  {
    file: '41_hmi-navigation-2d.json',
    surfaceId: 'hmi-navigation-2d',
    name: 'HMI 导航中（部件组装·2D）',
    description:
      '同一份需求的 2D 变体：部件、活文字与热区的签名和 3D 版一致（热区 20 个），不点名覆盖物，地图层由渲染层自铺 7 个 2D 覆盖物（含停车场 / 万达广场 / 山河花园三张徽章）。',
    request: '2D 平面 导航中：时速 45，268 米后进入世纪大道西辅路，剩余 8 公里 19 分钟，状态栏时钟 10:21',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 2d navigation',
      'SPEED 45',
      'NAV 268米后 进入 世纪大道西辅路',
      'ROUTE 8 19',
      'STATUS 10:21',
    ].join('\n'),
  },
  {
    file: '42_hmi-cockpit-assets.json',
    surfaceId: 'hmi-cockpit-assets',
    name: 'HMI 导航中（部件组装）',
    description:
      '默认组装版：导航卡/路线条/时速表/车控栏由拆解部件 + 活文字 + 热区拼出，地图只画点名的 POI。',
    request:
      '车机导航中：时速 45，1.2 公里后右转中山北路，地图上只标出这两个兴趣点，前方施工请减速自己写一行字',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 45',
      'NAV 1.2公里后 右转 中山北路',
      'ROUTE 8 19',
      'STATUS 10:21',
      'POI 停车场 poi-parking-3d',
      'POI 山河花园 poi-garden-3d',
      'LABEL 前方施工，请减速 720 250 34',
    ].join('\n'),
  },
  {
    file: '43_hmi-parking.json',
    surfaceId: 'hmi-parking',
    name: 'HMI 找车位（部件组装）',
    description:
      'parking 原型：没有导航卡/路线条，HUD 区用 CARD 出卡片，SHOW 缩放把槽位加回来，地图只画停车场覆盖物。',
    request:
      '找附近停车场：中央商场 180 米、老码头地下库 420 米，车速很慢，把地图缩放控件调出来方便选',
    expectArchetype: 'parking',
    script: [
      'SCREEN parking',
      'SPEED 12',
      'STATUS 18:42',
      'CARD 附近停车场 中央商场 · 180 米 · 有空位',
      'CARD 地下车位 老码头地下库 B2 · 420 米',
      'SHOW 缩放',
      'POI 停车场 poi-parking-3d',
    ].join('\n'),
  },
  {
    file: '44_hmi-media.json',
    surfaceId: 'hmi-media',
    name: 'HMI 媒体（部件组装）',
    description:
      'media 原型：去掉路线条/按钮组/进度条，只留状态栏 + HUD 卡片 + 时速表 + 车控栏，ICON 用中文别名放素材。',
    request: '路上只听歌：夜航，港口电台 FM 92.1，音量 42，顺便把沿途的商场也标在地图上',
    expectArchetype: 'media',
    script: [
      'SCREEN media',
      'SPEED 68',
      'STATUS 21:47',
      'CARD 正在播放 夜航 · 港口电台 FM 92.1 · 2:14 / 4:38',
      'CARD 音量 42 点车控栏右侧音量图标可循环',
      'ICON 商场',
    ].join('\n'),
  },
  {
    file: '45_hmi-climate.json',
    surfaceId: 'hmi-climate',
    name: 'HMI 空调（部件组装）',
    description:
      'climate 原型：HIDE 时速表摘掉 gauge 槽位，HUD 卡片写温度，车控栏除霜/加热是带绑定的热区（状态写回 dataModel）。',
    request: '空调：主驾 22 度副驾 24 度，内循环，2 档风，前挡除霜开着，时速表先藏起来',
    expectArchetype: 'climate',
    script: [
      'SCREEN climate',
      'HIDE 时速表',
      'STATUS 07:15',
      'CARD 座舱温度 主驾 22° · 副驾 24° · 内循环',
      'CARD 前挡除霜 已开启 · 风量 2 档',
      'LABEL 外循环已关 640 620 26',
    ].join('\n'),
  },
  {
    file: '46_hmi-navigation-panel.json',
    surfaceId: 'hmi-navigation-panel',
    name: 'HMI 导航（MODE 整块对照）',
    description:
      'MODE 整块对照版：同一套需求回退到原稿的 8 个整块挂件（assembly:"panel"），STATUS 用活字盖掉烘死的时钟。',
    request:
      '导航中：时速 45，268 米后进入世纪大道西辅路，状态栏时钟换成 10:21，音量和地图上的兴趣点要能点',
    expectArchetype: 'navigation',
    script: [
      'MODE 整块',
      'SPEED 45',
      'NAV 268米后 进入 世纪大道西辅路',
      'ROUTE 20 36',
      'STATUS 10:21',
      'CONTROL 音量 cycle_volume 音量',
      'POI 停车场 poi-parking-3d',
      'POI 山河花园 poi-garden-3d',
    ].join('\n'),
  },
  {
    file: '47_hmi-navigation-panel-tappable.json',
    surfaceId: 'hmi-navigation-panel-tappable',
    name: 'HMI 导航（MODE 整块 可点）',
    description:
      '整块挂件的对照版：外观仍是原稿的 8 个整块挂件（assembly:"panel"），但叠上了部件级热区（20 个，和部件级屏同一套动作/绑定），整屏 8 个挂件里能点的是导航卡/路线条/按钮组/缩放/进度条/车控栏，状态栏与时速表只有显示。',
    request:
      '导航中：时速 45，268 米后进入世纪大道西辅路，状态栏时钟换成 10:21，整块挂件也要能点',
    expectArchetype: 'navigation',
    script: [
      'MODE 整块 可点',
      'SPEED 45',
      'NAV 268米后 进入 世纪大道西辅路',
      'ROUTE 20 36',
      'STATUS 10:21',
      'POI 停车场 poi-parking-3d',
      'POI 山河花园 poi-garden-3d',
    ].join('\n'),
  },
  {
    file: '48_hmi-free-cards.json',
    surfaceId: 'hmi-free-cards',
    name: 'HMI 自由卡片（充电等待）',
    description: '自由通道成功例：模板骨架不变，卡片区由 FREE 块拼出 1 张充电卡（底板 + 标题 + 预计时长 + 开始充电热区）。',
    request: '充完电等 20 分钟，帮我设计一个充电等待的卡片',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 0',
      'ROUTE 0 0',
      'FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":360,"h":240,"fill":"#0B1220","radius":20},{"kind":"text","x":40,"y":40,"w":304,"text":"充电中","size":34},{"kind":"text","x":40,"y":96,"w":304,"text":"预计还需 20 分钟","size":26},{"kind":"hotspot","x":40,"y":168,"w":144,"h":48,"action":"custom:start_charging","label":"开始充电"}]}',
    ].join('\n'),
  },
  {
    file: '49_hmi-free-fallback.json',
    surfaceId: 'hmi-free-fallback',
    name: 'HMI 自由卡片（回退 + toast）',
    description: '自由通道失败例：动作没登记，回退到模板屏，root.notice 让端上弹出「没识别出这个场景」。',
    request: '充完电等 20 分钟，帮我做个没有现成样式的界面',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 45',
      'FREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":48,"h":48,"action":"hack_me","label":"越界"}]}',
    ].join('\n'),
  },
];

const PANEL_COMPOSITES = [
  'HmiStatusBar',
  'HmiNavInstruction',
  'HmiRouteInfo',
  'HmiSpeedometer',
  'HmiMapButtons',
  'HmiZoomControl',
  'HmiRouteProgress',
  'HmiControlBar',
];

function count(components: Record<string, unknown>[], name: string): number {
  return components.filter(component => component.component === name).length;
}

function build(spec: ExampleSpec) {
  const parsed = parseHmiBlocks(spec.script);
  const compiled = compileHmiBlocks(parsed.blocks, spec.request);
  const normalized = normalizeComponents(compiled.components);

  if (!normalized.ok) {
    console.error(`${spec.file} 编译失败：`, normalized.errors);
    process.exit(1);
  }

  const archetypeKey = archetypeFromRequest(spec.request);
  if (archetypeKey !== spec.expectArchetype) {
    console.error(
      `${spec.file} 原型推断跑偏：需求推成 ${archetypeKey}，脚本按 ${spec.expectArchetype} 写`,
    );
    process.exit(1);
  }

  const messages = toMessages(normalized.components, spec.surfaceId);
  messages.push({version: 'v0.9', updateDataModel: {surfaceId: spec.surfaceId, value: compiled.data}});

  const root = normalized.components.find(component => component.id === 'root') ?? {};
  const payload = {
    name: spec.name,
    description: spec.description,
    request: spec.request,
    script: spec.script,
    archetype: archetypeKey,
    archetypeName: ARCHETYPES[archetypeKey]?.name ?? archetypeKey,
    assembly: root.assembly,
    slots: root.slots,
    componentCount: normalized.components.length,
    messages,
  };

  const outFile = path.join(examplesDir, spec.file);
  writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  const components = normalized.components;
  const warnings = [...parsed.warnings, ...compiled.warnings];
  const mapAssets = Array.isArray(root.mapAssets) ? (root.mapAssets as string[]).join(',') : '全部（照旧）';
  const slots = Array.isArray(root.slots) ? (root.slots as string[]).join(',') : '（bare）';

  console.log(`\n${spec.file}`);
  console.log(`  ${spec.name}  surface=${spec.surfaceId}`);
  console.log(
    `  archetype=${archetypeKey}(${payload.archetypeName})  variant=${compiled.variant}  assembly=${root.assembly ?? '-'}`,
  );
  console.log(`  componentCount=${normalized.components.length}  slots=${slots}  mapAssets=${mapAssets}`);
  console.log(
    `  部件 HmiAsset=${count(components, 'HmiAsset')} HmiText=${count(components, 'HmiText')} ` +
      `HmiHotspot=${count(components, 'HmiHotspot')} HmiPanel=${count(components, 'HmiPanel')} ` +
      `整块挂件=${components.filter(c => PANEL_COMPOSITES.includes(String(c.component))).length}`,
  );
  console.log(
    `  消息 ${messages.length} 条：createSurface / updateComponents / updateDataModel` +
      `（dataModel 键：${Object.keys(compiled.data).join(', ')}）`,
  );
  if (warnings.length) console.log(`  warnings: ${warnings.join(' | ')}`);

  return {spec, messages: messages.length, components: normalized.components.length, warnings};
}

function updateManifest() {
  const manifestFile = path.join(examplesDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
    file: string;
    name: string;
    description: string;
  }[];

  for (const spec of EXAMPLES) {
    const entry = {file: spec.file, name: spec.name, description: spec.description};
    const index = manifest.findIndex(item => item.file === spec.file);
    if (index >= 0) manifest[index] = entry;
    else manifest.push(entry);
  }
  manifest.sort((a, b) => a.file.localeCompare(b.file, 'en'));
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifestFile;
}

console.log('用同一台块编译器生成车机示例（默认部件级组装）：');
const results = EXAMPLES.map(build);
const manifestFile = updateManifest();

const totalComponents = results.reduce((sum, item) => sum + item.components, 0);
const totalWarnings = results.reduce((sum, item) => sum + item.warnings.length, 0);
console.log(
  `\n共 ${results.length} 份示例 / ${totalComponents} 个组件 / ${totalWarnings} 条 warning；` +
    `清单已更新：${manifestFile}`,
);
