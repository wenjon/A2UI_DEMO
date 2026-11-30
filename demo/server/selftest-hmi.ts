/**
 * Offline self-test for the HMI block compiler, slot composer and validator.
 * Run: node demo/server/selftest-hmi.ts
 * No model, no browser: it proves the deterministic half of the HMI pipeline —
 * including that different scenes really compile into different component trees.
 */
import {compileHmiBlocks, fallbackHmiComponents, parseHmiBlocks, variantFromRequest} from './hmi-blocks.ts';
import {archetypeFromRequest} from './hmi-archetypes.ts';
import {
  applySimPatch,
  explicitFromBlocks,
  SIM_PRESET_NAMES,
  simControl,
  simMergeHmiData,
  simPresetList,
  simSnapshot,
} from './hmi-sim.ts';
import {getHmiRegistry, hmiAsset, hmiAssetsOfGroup, hmiSlot} from './hmi-registry.ts';
import {normalizeComponents, toMessages, validateGeometry} from './validate.ts';
import {compileSceneSpec, normalizeSceneSpec} from './scene-spec.ts';
import {factsToData, parseIntent} from './intent.ts';
import {readFileSync} from 'node:fs';

let failures = 0;

function check(label: string, condition: unknown, detail?: unknown) {
  if (condition) {
    console.log(`  ok   ${label}`);
    return;
  }
  failures += 1;
  console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
}

type Json = Record<string, unknown>;

function compile(script: string, request: string) {
  const parsed = parseHmiBlocks(script);
  const compiled = compileHmiBlocks(parsed.blocks, request);
  const normalized = normalizeComponents(compiled.components);
  const messages = toMessages(normalized.components, 'selftest');
  messages.push({version: 'v0.9', updateDataModel: {surfaceId: 'selftest', value: compiled.data}});
  return {parsed, compiled, normalized, messages};
}

const of = (result: {normalized: {components: Json[]}}, name: string) =>
  result.normalized.components.filter(component => component.component === name);

const rootOf = (result: {normalized: {components: Json[]}}) =>
  result.normalized.components.find(component => component.id === 'root');

const registry = getHmiRegistry();
console.log(`registry: ${registry.loaded ? 'demo/shared/hmi-registry.json' : '（缺失）'}`);

console.log('\n0. 注册表：素材 + 部件 + 槽位');
{
  check('注册表已加载', registry.loaded, registry.assets.length);
  check('素材总数 ≥ 120（原稿 52 + 拆解部件）', registry.assets.length >= 120, registry.assets.length);
  const parts = hmiAssetsOfGroup('parts');
  check('拆解部件 ≥ 60', parts.length >= 60, parts.length);
  check('3D 部件和 2D 部件都有', hmiAssetsOfGroup('parts', '3d').length > 0 && hmiAssetsOfGroup('parts', '2d').length > 0, {
    '3d': hmiAssetsOfGroup('parts', '3d').length,
    '2d': hmiAssetsOfGroup('parts', '2d').length,
  });
  check('槽位 10 个', Object.keys(registry.slots).length === 10, Object.keys(registry.slots));
  const unslotted = registry.assets.filter(asset => !asset.slot);
  check('只有整屏截图没有槽位', unslotted.length === 2 && unslotted.every(asset => asset.group === 'screens'), unslotted.map(a => a.key));
  const gauge = hmiSlot('gauge');
  check('gauge 槽位按描边出血算成 106×106', gauge?.rect.width === 106 && gauge?.rect.height === 106, gauge?.rect);
  check('每个槽位都有 capacity', Object.values(registry.slots).every(slot => typeof slot.capacity === 'number' && slot.capacity > 0), Object.keys(registry.slots));
}

console.log('\n1. 什么都不写（模型失败也要有车机画面）');
{
  const result = compile('', '车机导航中');
  const root = rootOf(result);
  const children = (root?.children as string[]) ?? [];
  check('校验通过', result.normalized.ok, result.normalized.errors);
  check('root 是 HmiScreen', root?.component === 'HmiScreen', root);
  check('默认是部件级组装', root?.assembly === 'composed', root?.assembly);
  check('槽位清单非空', Array.isArray(root?.slots) && (root?.slots as string[]).length >= 8, root?.slots);
  check('组装出来的部件比原来的 8 个挂件多', children.length > 8, children.length);
  check('变体默认 3d', root?.variant === '3d', root?.variant);
  check('数据模型带导航文案', Boolean((result.compiled.data.nav as Record<string, unknown>)?.road), result.compiled.data.nav);
  check('createSurface 用 HMI catalog', (result.messages[0] as Json).createSurface?.catalogId === registry.catalogId, result.messages[0]);
  check('surface 消息含 updateComponents', result.messages.length >= 2, result.messages.length);
  check('组件数不超过 120 上限', result.normalized.components.length <= 120, result.normalized.components.length);
}

console.log('\n2. 组装证据：不再用烧死的整块挂件');
{
  const result = compile('', '车机导航中');
  const assets = of(result, 'HmiAsset').map(component => component.asset as string);
  const baked = ['control-bar-3d', 'status-bar-3d', 'nav-instruction-card-3d', 'route-info-bar-3d'];
  check('没有画烧死文字的整块挂件', !assets.some(key => baked.includes(key)), assets.filter(key => baked.includes(key)));
  check('用了拆解部件', assets.some(key => key.startsWith('3d-')), assets.filter(key => key.startsWith('3d-')));
  const panels = of(result, 'HmiPanel');
  check('车控栏换成可组装面板底板', panels.length >= 1, panels.length);
  const hotspots = of(result, 'HmiHotspot');
  check('热区数量 ≥ 15（每个控件/按钮都能点）', hotspots.length >= 15, hotspots.length);
  const texts = of(result, 'HmiText');
  const bound = texts.filter(component => typeof component.text === 'object');
  check('文字是数据绑定（会随数据变）', bound.length >= 6, bound.map(component => component.text));
  const controls = assets.filter(key => ['defrost', 'heater', 'volume', 'music', 'phone', 'vehicle-model3'].includes(key));
  check('车控栏用独立控件素材', controls.length >= 5, controls);
}

console.log('\n3. 不同场景 → 不同界面（这是这次要证明的事）');
{
  const scenes = [
    {prompt: '导航中，剩余 12 公里 25 分钟', archetype: 'navigation'},
    {prompt: '找附近的停车场', archetype: 'parking'},
    {prompt: '只听歌，音量 60', archetype: 'media'},
    {prompt: '空调调到 22 度', archetype: 'climate'},
    {prompt: '即将到达终点', archetype: 'arrival'},
  ];
  const compiled = scenes.map(scene => ({...scene, result: compile('', scene.prompt)}));
  for (const item of compiled) {
    check(`校验通过：${item.prompt}`, item.result.normalized.ok, item.result.normalized.errors);
    check(`原型 ${item.archetype} 被识别`, archetypeFromRequest(item.prompt) === item.archetype, archetypeFromRequest(item.prompt));
  }
  const signatures = compiled.map(
    item => `${item.archetype}#${(rootOf(item.result)?.slots as string[])?.join('|')}#${item.result.normalized.components.length}`,
  );
  check('5 个场景的组件树结构互不相同', new Set(signatures).size === 5, signatures);

  const parking = compiled[1].result;
  const parkingRoot = rootOf(parking);
  check('找车位：地图只画停车场覆盖物', (parkingRoot?.mapAssets as string[])?.includes('poi-parking-3d'), parkingRoot?.mapAssets);
  check('找车位：有 HUD 卡片底板', of(parking, 'HmiPanel').length >= 1, of(parking, 'HmiPanel').length);
  check('找车位：没有导航引导卡槽位', !(parkingRoot?.slots as string[])?.includes('nav'), parkingRoot?.slots);
  const media = compiled[2].result;
  check('媒体：数据模型带媒体状态', Boolean((media.compiled.data.media as Record<string, unknown>)?.title), media.compiled.data.media);
  check('媒体：没有路线进度条槽位', !(rootOf(media)?.slots as string[])?.includes('progress'), rootOf(media)?.slots);
  const climate = compiled[3].result;
  check('空调：数据模型带温度', Boolean((climate.compiled.data.climate as Record<string, unknown>)?.driver), climate.compiled.data.climate);
  const arrival = compiled[4].result;
  check('到达：保留导航卡', (rootOf(arrival)?.slots as string[])?.includes('nav'), rootOf(arrival)?.slots);
  check('到达：不画地图按钮组/缩放', !(rootOf(arrival)?.slots as string[])?.includes('buttons'), rootOf(arrival)?.slots);
}

console.log('\n4. 常见写法：SPEED / NAV / POI / CONTROL / LABEL / STATUS');
{
  const script = [
    'SPEED 45',
    'NAV 1.2公里后 右转 中山北路',
    'ROUTE 8 22',
    'POI 停车场 poi-parking-3d',
    'POI 山河花园',
    'CONTROL 音量 volume_up 音量',
    'LABEL 前方施工 900 260 34',
    'STATUS 08:15',
  ].join('\n');
  const result = compile(script, '车机界面');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const speedText = of(result, 'HmiText').find(
    component => (component.text as Record<string, unknown>)?.path === '/speed',
  );
  check('时速数字走数据绑定', Boolean(speedText), of(result, 'HmiText').map(component => component.text));
  const navData = result.compiled.data.nav as Record<string, unknown>;
  check('NAV 距离解析成 1.2公里后', navData.distance === '1.2公里后', navData);
  check('NAV 动作 = 右转', navData.label === '右转', navData);
  check('NAV 路名 = 中山北路', navData.road === '中山北路', navData);
  const routeData = result.compiled.data.route as Record<string, unknown>;
  check('ROUTE 公里/分钟写进数据模型', routeData.distance === '8' && routeData.time === '22', routeData);
  const assets = of(result, 'HmiAsset').map(component => component.asset as string);
  check('两个 POI 素材都在地图覆盖物里', assets.includes('poi-parking-3d'), assets);
  const root = rootOf(result);
  check('POI 名字自动映射到素材 key', (root?.mapAssets as string[])?.includes('poi-garden-3d'), root?.mapAssets);
  check('STATUS 写进数据模型', (result.compiled.data.status as Record<string, unknown>)?.text === '08:15', result.compiled.data.status);
  const label = of(result, 'HmiText').find(component => component.text === '前方施工');
  check('LABEL 用了给定坐标', label?.x === 900 && label?.y === 260, [label?.x, label?.y]);
  check('LABEL 用了给定字号', label?.size === 34, label?.size);
  const controlHotspot = of(result, 'HmiHotspot').find(component => component.label === '音量');
  check('中文控件名映射到素材热区', Boolean(controlHotspot), of(result, 'HmiHotspot').map(component => component.label));
}

console.log('\n4b. CLIMATE / MEDIA：座舱与媒体状态真的进数据模型');
{
  const result = compile('CLIMATE 主驾 24 副驾 26 风量 3 档 内循环\nMEDIA 夜航 港口电台 · FM 92.1 音量 60', '只听歌');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const climate = result.compiled.data.climate as Record<string, unknown>;
  check('CLIMATE 写进 /climate', climate.driver === '24°' && climate.passenger === '26°' && climate.fan === '3 档' && climate.mode === '内循环', climate);
  const media = result.compiled.data.media as Record<string, unknown>;
  check('MEDIA 写进 /media', media.title === '夜航' && media.volume === 60, media);
  const hudCards = (result.compiled.data.cards as Json[]) ?? [];
  check('HUD 卡文字绑到 /cards/ 路径（一次 updateDataModel 就能换卡）', of(result, 'HmiText').some(component => JSON.stringify(component.text ?? '').includes('/cards/')), of(result, 'HmiText').map(component => component.text).slice(0, 4));
  check('MEDIA 卡用的是覆盖后的数据（不是原型默认值）', hudCards.some(card => String(card.body).includes('音量 60')), hudCards);
  const climateScene = compile('CLIMATE 主驾 24 副驾 26 风量 3 档 内循环', '空调界面');
  const climateCards = (climateScene.compiled.data.cards as Json[]) ?? [];
  check('CLIMATE 卡用的是覆盖后的数据', climateCards.some(card => String(card.body).includes('主驾 24°') && String(card.body).includes('3 档')), climateCards);
  check('CLIMATE 卡不再残留原型默认值', !climateCards.some(card => String(card.body).includes('主驾 22°')), climateCards);
  const junk = compile('CLIMATE 乱七八糟', '空调界面');
  const junkData = junk.compiled.data.climate as Record<string, unknown>;
  check('CLIMATE 读不出来只告警不崩', junk.normalized.ok && junk.compiled.warnings.length >= 1, junk.compiled.warnings);
  check('读不出来时保留原型默认座舱数据', junkData.driver === '22°' && junkData.fan === '2 档', junkData);
}

console.log('\n4c. 模型只写 CONTROL 数字时的服务端纠偏');
{
  const result = compile('CONTROL temp-driver set_temp_driver 26度\nCONTROL fan-level set_fan_level 1档', '空调界面');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const climate = result.compiled.data.climate as Record<string, unknown>;
  check('CONTROL temp-driver 26度 也写进 /climate', climate.driver === '26°', climate);
  check('CONTROL fan-level 1档 也写进 /climate', climate.fan === '1 档', climate);
  const seatCards = (result.compiled.data.cards as Json[]) ?? [];
  check('座舱卡显示纠偏后的 26°', seatCards.some(card => String(card.body).includes('主驾 26°')), seatCards);

  const volume = compile('CONTROL volume turn_volume 音量 70', '只听歌');
  const media = volume.compiled.data.media as Record<string, unknown>;
  check('CONTROL volume 音量 70 写进 /media', media.volume === 70, media);

  const clamped = compile('CONTROL temp-passenger set_temp 45度', '空调界面');
  const clampedClimate = clamped.compiled.data.climate as Record<string, unknown>;
  check('越界温度被收进 14–32 并告警', clampedClimate.passenger === '32°' && clamped.compiled.warnings.some(w => w.includes('超出')), clamped.compiled.warnings);

  const noNumber = compile('CONTROL volume volume_up 音量', '只听歌');
  const noNumberMedia = noNumber.compiled.data.media as Record<string, unknown>;
  check('CONTROL 没带数字就不改媒体数据', noNumberMedia.volume !== 0, noNumberMedia);
}

console.log('\n4d. 原型没有的挂件但数据写了 → 自动加回');
{
  const result = compile('NAV 300米后 右转 停车场入口\nROUTE 3 12', '找附近的停车场，时速 60');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const root = rootOf(result);
  const slots = (root.slots as string[]) ?? [];
  check('parking 原型被自动补上导航卡与路线条槽位', slots.includes('nav') && slots.includes('route'), slots);
  check('补槽位有告警说明', result.compiled.warnings.some(w => w.includes('已自动加回')), result.compiled.warnings);
  const boundTexts = of(result, 'HmiText').map(component => component.text);
  const boundPaths = boundTexts.map(text => (text && typeof text === 'object' ? String((text as Record<string, unknown>).path) : String(text)));
  check('导航卡文字是 /nav/* 的数据绑定', boundPaths.includes('/nav/road') && boundPaths.includes('/nav/distance'), boundPaths);
  const data = (result.compiled.data ?? {}) as Record<string, Record<string, unknown>>;
  check('NAV 的数据真的进了数据模型', data.nav?.road === '停车场入口' && String(data.nav?.distance).startsWith('300'), data.nav);

  const hidden = compile('NAV 300米后 右转 停车场入口\nHIDE 导航卡', '找附近的停车场');
  const hiddenSlots = (rootOf(hidden).slots as string[]) ?? [];
  check('显式 HIDE 不被自动加回覆盖', !hiddenSlots.includes('nav'), hiddenSlots);
  check('但会告警说数据画不出来', hidden.compiled.warnings.some(w => w.includes('被 HIDE 摘掉')), hidden.compiled.warnings);
}

console.log('\n5. POI 换位置（HmiScreen 要撤掉原来那份素材）');
{
  const result = compile('POI 山河花园 poi-garden-3d 1200 300', '车机界面');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const moved = of(result, 'HmiAsset').find(component => component.asset === 'poi-garden-3d');
  check('POI 用了新的坐标', moved?.x === 1200 && moved?.y === 300, [moved?.x, moved?.y]);
  const root = rootOf(result);
  check(
    'root.hiddenAssets 撤掉原素材',
    Array.isArray(root?.hiddenAssets) && (root?.hiddenAssets as string[]).includes('poi-garden-3d'),
    root?.hiddenAssets,
  );
  check('换位置的素材不再进 mapAssets', !(root?.mapAssets as string[])?.includes('poi-garden-3d'), root?.mapAssets);
}

console.log('\n6. 槽位开关：HIDE / SHOW');
{
  const hidden = compile('HIDE 缩放\nHIDE 进度条', '导航中');
  check('校验通过', hidden.normalized.ok, hidden.normalized.errors);
  const slots = (rootOf(hidden)?.slots as string[]) ?? [];
  check('HIDE 把缩放槽位摘掉', !slots.includes('zoom'), slots);
  check('HIDE 后没有缩放控件素材', !of(hidden, 'HmiAsset').some(component => String(component.asset).startsWith('zoom-control')), of(hidden, 'HmiAsset').map(component => component.asset));
  check('HIDE 后没有缩放热区', !of(hidden, 'HmiHotspot').some(component => component.label === '放大'), of(hidden, 'HmiHotspot').map(component => component.label));

  const shown = compile('SCREEN parking\nSHOW 缩放', '找车位');
  const shownSlots = (rootOf(shown)?.slots as string[]) ?? [];
  check('SHOW 把槽位加回来', shownSlots.includes('zoom'), shownSlots);
  const unknown = compile('HIDE 时光机', '导航中');
  check('不认识的挂件名只告警不崩', unknown.normalized.ok && unknown.compiled.warnings.length >= 1, unknown.compiled.warnings);
}

console.log('\n7. CARD：在 HUD 区新加一张卡');
{
  const result = compile('CARD 附近停车场 中央商场 180 米', '找车位');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const panels = of(result, 'HmiPanel');
  check('卡片有底板面板', panels.length >= 1, panels.length);
  const cardTexts = of(result, 'HmiText').filter(component =>
    String(component.text ?? '').includes('附近停车场') || String((component.text as Record<string, unknown>)?.path ?? '').includes('cards'),
  );
  check('卡片把标题画成文字', cardTexts.length >= 1, of(result, 'HmiText').map(component => component.text));
  const cardHotspot = of(result, 'HmiHotspot').find(component => (component.action as Json)?.event?.name === 'select_card');
  check('卡片本身可点（select_card）', Boolean(cardHotspot), of(result, 'HmiHotspot').map(component => (component.action as Json)?.event?.name));
  const cards = result.compiled.data.cards as Record<string, unknown>[];
  check('数据模型里有卡片内容', cards?.[0]?.title === '附近停车场', cards);
  const hudSlot = hmiSlot('hud');
  const panel = panels[0];
  check('卡片落在 hud 槽位范围内', panel.x >= hudSlot?.rect.x && panel.y >= hudSlot?.rect.y, [panel?.x, panel?.y, hudSlot?.rect]);
}

console.log('\n8. 按需地图覆盖物');
{
  const result = compile('POI 停车场 poi-parking-3d', '找车位');
  const root = rootOf(result);
  const mapAssets = (root?.mapAssets as string[]) ?? [];
  const allMap = hmiAssetsOfGroup('map', '3d').length;
  check('只画点名的覆盖物', mapAssets.includes('poi-parking-3d') && mapAssets.length < allMap, [mapAssets, allMap]);
  check('覆盖物数量不超过槽位容量', mapAssets.length <= (hmiSlot('map')?.capacity ?? 0), [mapAssets.length, hmiSlot('map')?.capacity]);
  const navResult = compile('', '导航中');
  check('导航原型不点名覆盖物（照旧画全部）', rootOf(navResult)?.mapAssets === undefined, rootOf(navResult)?.mapAssets);
  const climateResult = compile('', '空调');
  check('空调原型只留定位光环', ((rootOf(climateResult)?.mapAssets as string[]) ?? []).join(',') === 'location-halo-3d', rootOf(climateResult)?.mapAssets);
}

console.log('\n9. 动态状态：热区有绑定、数据模型有初值');
{
  const result = compile('', '车机导航中');
  const hotspots = of(result, 'HmiHotspot').filter(component => component.bind);
  check('开关型热区都带 bind', hotspots.length >= 5, hotspots.map(component => component.label));
  const state = (result.compiled.data.state as Record<string, unknown>) ?? {};
  const paths = hotspots.map(component => String((component.bind as Record<string, unknown>).path).split('/').pop());
  check('每个 bind 路径都有初值', paths.every(path => path in state), [paths, state]);
  const defrost = hotspots.find(component => component.label === '除霜');
  check('除霜热区存在且可切换', Boolean(defrost?.bind), defrost);
  const messages = result.messages.filter(message => (message as Json).updateDataModel);
  check('数据模型用 updateDataModel 下发', messages.length >= 1, messages.length);
}

console.log('\n10. 模型写乱：未知块 / 未知素材（不能变成网页表单）');
{
  const script = ['HELLO WORLD', 'BUTTON 登录', 'MAP 不存在的素材', 'SPEED 快一点'].join('\n');
  const result = compile(script, '车机界面');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const root = rootOf(result);
  check('root 仍是 HmiScreen', root?.component === 'HmiScreen', root?.component);
  check('有告警提示模型', result.compiled.warnings.length >= 2, result.compiled.warnings);
  check('没有生成网页表单组件', !of(result, 'TextField').length && !of(result, 'Button').length, of(result, 'Button').length);
  const control = of(result, 'HmiHotspot').find(component =>
    String((component.action as Json)?.event?.name ?? '').startsWith('set_'),
  );
  check('BUTTON 登录 变成一个可点热区（不是网页按钮）', Boolean(control), of(result, 'HmiHotspot').map(component => (component.action as Json)?.event?.name));
  check('速度回落到默认值', result.compiled.data.speed === 63, result.compiled.data.speed);
}

console.log('\n11. 2D 平面地图');
{
  const result = compile('SCREEN 2d\nSPEED 42\nCONTROL 除霜 defrost_on 除霜', '2D 平面地图车机界面');
  check('variantFromRequest 认得 2D', variantFromRequest('2D 平面地图') === '2d');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const root = rootOf(result);
  check('root.variant = 2d', root?.variant === '2d', root?.variant);
  const assets = of(result, 'HmiAsset').map(component => component.asset as string);
  check('2D 用 2D 拆解部件', assets.some(key => key.startsWith('2d-')), assets.filter(key => key.startsWith('2d-')));
  // 按注册表的 variant 判，不按名字前缀判：status-bar-3d 这种后缀写法前缀检查是漏的。
  const leaked = [...assets, ...(root?.hiddenAssets as string[] ?? [])].filter(key => hmiAsset(key)?.variant !== '2d');
  check('2D 不画 3D 挂件（含 hiddenAssets）', leaked.length === 0, leaked);
  const explicit = compile(
    'SCREEN 2d\nMAP 状态栏 100 60\nMAP 路线\nMAP 进度条\nICON 微信\nPOI 停车场 800 400',
    '2D 平面地图车机界面',
  );
  const explicitRoot = rootOf(explicit);
  const explicitAssets = [...of(explicit, 'HmiAsset').map(component => component.asset as string),
    ...(explicitRoot?.hiddenAssets as string[] ?? [])];
  const explicitLeak = explicitAssets.filter(key => hmiAsset(key)?.variant !== '2d');
  check('显式 MAP/ICON/POI 块也不把 3D 素材带进 2D 屏', explicitLeak.length === 0, explicitLeak);
  check('显式块用的是各自的 2D 图层', ['status-bar-2d', 'route-path-2d', 'route-progress-2d', 'poi-parking-2d'].every(key => explicitAssets.includes(key)), explicitAssets);
  check('2D 语义 POI 有自己的徽章，不再折到通用图钉', !explicit.compiled.warnings.some(w => w.includes('变体替身')), explicit.compiled.warnings);
  const singleVariant = compile('SCREEN 2d\nMAP location-arrow-3d 900 400', '2D 平面地图车机界面');
  check('只有单变体的素材必须说不画了，而不是借过来', singleVariant.compiled.warnings.some(w => w.includes('只有 3D 素材')), singleVariant.compiled.warnings);
  check('跳过的素材不会被画出来', !of(singleVariant, 'HmiAsset').some(component => String(component.asset).includes('location-arrow')), of(singleVariant, 'HmiAsset').map(component => component.asset));
  const defrostHotspot = of(result, 'HmiHotspot').find(component => component.label === '除霜');
  check('除霜热区存在', Boolean(defrostHotspot), of(result, 'HmiHotspot').map(component => component.label));
}

console.log('\n12. MODE 整块：照原稿的整块挂件还在（可回退）');
{
  const result = compile('MODE 整块', '导航中');
  check('校验通过', result.normalized.ok, result.normalized.errors);
  const composites = result.normalized.components.filter(component =>
    ['HmiStatusBar', 'HmiNavInstruction', 'HmiRouteInfo', 'HmiSpeedometer', 'HmiMapButtons', 'HmiZoomControl', 'HmiRouteProgress', 'HmiControlBar'].includes(String(component.component)),
  );
  check('整块模式仍然给出 8 个原稿挂件', composites.length === 8, composites.map(component => component.component));
  check('整块模式下 root.assembly = panel', rootOf(result)?.assembly === 'panel', rootOf(result)?.assembly);
  const hidden = compile('MODE 整块\nHIDE 进度条', '导航中');
  check('整块模式也能按槽位摘挂件', hidden.normalized.components.filter(component => component.component === 'HmiRouteProgress').length === 0, hidden.normalized.components.map(component => component.component));
}

console.log('\n13. 回退路径（模型完全失败时）');
{
  const fallback = fallbackHmiComponents('车机界面');
  const normalized = normalizeComponents(fallback.components);
  check('回退界面校验通过', normalized.ok, normalized.errors);
  const note = normalized.components.find(component => component.id === 'fallbackNote');
  check('回退界面带说明文字', Boolean(note), note);
  const root = normalized.components.find(component => component.id === 'root');
  check('说明文字挂在 root 上', ((root?.children as string[]) ?? []).includes('fallbackNote'), root?.children);
  check('回退界面仍是车机组装（部件 > 20）', normalized.components.length > 20, normalized.components.length);
}

console.log('\n14. 模型复读 / 超长输出防护（小模型真实会这样）');
{
  const lines = ['SPEED 63', 'POI 停车场 poi-parking-3d'];
  lines.push(...Array.from({length: 30}, () => 'POI 万达广场 poi-mall-3d'));
  const spam = compile(lines.join('\n'), '车机界面');
  check('校验通过', spam.normalized.ok, spam.normalized.errors);
  check('重复块被去掉并如实告警', spam.parsed.warnings.some(w => w.includes('复读')), spam.parsed.warnings);
  const malls = of(spam, 'HmiAsset').filter(component => String(component.asset ?? '').includes('poi-mall'));
  check('复读没有把画面淹掉', malls.length <= 2, malls.map(component => component.asset));

  const many = compile(Array.from({length: 100}, (_, index) => `LABEL 标注${index} 200 ${200 + index}`).join('\n'), '车机界面');
  check('超长输出被截断', many.parsed.warnings.some(w => w.includes('截断')), many.parsed.warnings.filter(w => w.includes('截断')));
  check('截断后仍是完整车机画面', many.normalized.ok && of(many, 'HmiAsset').length >= 10 && of(many, 'HmiText').length >= 60, {
    组件: many.normalized.components.length,
    素材: of(many, 'HmiAsset').length,
    文字: of(many, 'HmiText').length,
  });
}

console.log('\n15. 车辆模拟器：同一 (preset, simSec, seed) 算出同一份快照');
{
  const names = SIM_PRESET_NAMES as string[];
  check(
    '预设 8 个、名字和控制台下拉框一致',
    names.join(',') === 'city-cruise,jam,highway-acc,parking-search,charging,arrival,rain-night,fuel-city',
    names,
  );
  check('--list 给得出预设摘要', simPresetList().length === 8 && simPresetList().every(item => Boolean(item.label && item.note)), simPresetList()[0]);

  const a = JSON.stringify(simSnapshot('jam', 2520));
  const b = JSON.stringify(simSnapshot('jam', 2520));
  const c = JSON.stringify(simSnapshot('jam', 2521));
  check('同 preset 同 simSec 完全一致（可复现）', a === b);
  check('simSec 变了读数就变（画面会随时间走）', a !== c);

  const charge = [0, 600, 1200, 1800].map(at => simSnapshot('charging', at));
  check('充电时 SOC 只升', charge.every((item, index) => index === 0 || item.energy.soc! >= charge[index - 1].energy.soc!), charge.map(item => item.energy.soc));
  check('预计充满时间只降', charge.every((item, index) => index === 0 || item.charging!.minutesToFull <= charge[index - 1].charging!.minutesToFull), charge.map(item => item.charging?.minutesToFull));
  check('充电时续航只升', charge.every((item, index) => index === 0 || item.energy.rangeKm >= charge[index - 1].energy.rangeKm), charge.map(item => item.energy.rangeKm));
  check('充电功率落在 45–140 kW', charge.every(item => item.charging!.powerKw >= 45 && item.charging!.powerKw <= 140), charge.map(item => item.charging?.powerKw));

  const jam = simSnapshot('jam', 2520);
  check('拥堵场景车速 ≤ 25', jam.vehicle.speed <= 25, jam.vehicle.speed);
  check('剩余时间不短于「按限速跑完」', jam.nav.remainingMin >= Math.round((jam.nav.remainingKm / jam.geo.speedLimit) * 60), [jam.nav.remainingMin, jam.nav.remainingKm]);

  const timeline = [0, 300, 900, 1800, 3600].map(at => simSnapshot('city-cruise', at));
  check('剩余里程只减不增', timeline.every((item, index) => index === 0 || item.nav.remainingKm <= timeline[index - 1].nav.remainingKm), timeline.map(item => item.nav.remainingKm));
  check('里程表只增', timeline.every((item, index) => index === 0 || item.vehicle.odometerKm >= timeline[index - 1].vehicle.odometerKm), timeline.map(item => item.vehicle.odometerKm));
  check('电量下降时续航同步下降', timeline.every((item, index) => index === 0 || item.energy.rangeKm <= timeline[index - 1].energy.rangeKm), timeline.map(item => [item.energy.soc, item.energy.rangeKm]));

  const tracksOk = names.every(name =>
    [0, 120, 400, 1500, 5000].every(at => {
      const media = simSnapshot(name, at).media;
      return media.positionSec >= 0 && media.positionSec <= media.durationSec;
    }),
  );
  check('曲目进度永远落在这一首的长度里', tracksOk);

  const fuel = simSnapshot('fuel-city', 1500);
  check(
    '燃油场景给出油量 / 水温 / 转速 / 瞬时油耗',
    fuel.energy.kind === 'combustion' && (fuel.energy.fuelLevelPct ?? 0) > 0 && (fuel.energy.coolantC ?? 0) >= 88 && (fuel.energy.rpm ?? 0) > 700 && (fuel.energy.fuelL100 ?? 0) >= 6,
    fuel.energy,
  );
  check('纯电场景不给油量', simSnapshot('city-cruise', 600).energy.fuelLevelPct === null, simSnapshot('city-cruise', 600).energy);
  const arrival = simSnapshot('arrival', 900);
  check('即将到达场景剩余 < 800 米且车速在降', arrival.nav.remainingKm <= 0.8 && arrival.vehicle.speed < 34, [arrival.nav.remainingKm, arrival.vehicle.speed]);
  const rainy = simSnapshot('rain-night', 1200);
  check('雨夜场景给出雾灯 / 雨刮 / 除霜 / 方向盘加热', rainy.vehicle.lights.includes('雾灯') && rainy.vehicle.wiper === '间歇' && rainy.climate.defrost && rainy.climate.steeringWheelHeat, {
    灯光: rainy.vehicle.lights,
    雨刮: rainy.vehicle.wiper,
    除霜: rainy.climate.defrost,
  });
}

console.log('\n16. 模拟读数并进场景：块写过的一个都不动');
{
  const snapshot = simSnapshot('city-cruise', 900);
  const script = 'SPEED 90\nROUTE 12 30\nSTATUS 07:15\nCLIMATE 主驾 26 度\nMEDIA 音量 55';
  const parsed = parseHmiBlocks(script);
  const explicit = explicitFromBlocks(parsed.blocks);
  const base = compileHmiBlocks(parsed.blocks, '市区巡航');
  const merged = simMergeHmiData(base.data, snapshot, explicit, {archetype: 'navigation'});
  const data = applySimPatch(base.data, merged.patch);
  check('SPEED 块写过的车速不被模拟覆盖', data.speed === 90, [data.speed, snapshot.vehicle.speed]);
  check('ROUTE 块写过的剩余不被覆盖', (data.route as Json).distance === '12' && (data.route as Json).time === '30', data.route);
  check('STATUS 块写过的时钟不被覆盖', (data.status as Json).text === '07:15', data.status);
  check('主驾温度保留、副驾由模拟补齐', (data.climate as Json).driver === '26°' && String((data.climate as Json).passenger).endsWith('°'), data.climate);
  check('MEDIA 块写过的音量保留', (data.media as Json).volume === 55, data.media);
  check('没写过的媒体进度由模拟补齐', Boolean((data.media as Json).position), data.media);

  const song = simMergeHmiData(base.data, snapshot, explicitFromBlocks(parseHmiBlocks('MEDIA 夜航').blocks), {archetype: 'media'});
  check('用户点名歌曲时不硬塞模拟进度', song.patch.media === undefined || !('position' in (song.patch.media as Json)), song.patch.media);
  check('媒体卡改用音量，不拿模拟曲目的时长冒充', !song.cards.some(card => /\d:\d\d/.test(card.body)), song.cards.map(card => card.body));

  check('模拟卡最多 2 张', merged.cards.length <= 2, merged.cards.map(card => card.title));
  check('卡标题不带空格（可直接当 CARD 行标题）', merged.cards.every(card => !/\s/.test(card.title)), merged.cards.map(card => card.title));
  check('卡正文不太长（HUD 一行放得下）', merged.cards.every(card => card.body.length <= 30), merged.cards.map(card => card.body.length));
  const allCards = ['city-cruise', 'jam', 'highway-acc', 'parking-search', 'charging', 'arrival', 'rain-night', 'fuel-city'].flatMap(name =>
    simMergeHmiData({}, simSnapshot(name, 600), {}, {archetype: archetypeFromRequest(name)}).cards.map(card => `${name}:${card.title}`),
  );
  check('每个预设都能给出卡', ['city-cruise', 'jam', 'highway-acc', 'parking-search', 'charging', 'arrival', 'rain-night', 'fuel-city'].every(name => allCards.some(item => item.startsWith(`${name}:`))), allCards);

  const withUserCard = compile('CARD 车辆状态 用户自己写的正文', '市区巡航');
  const merged2 = simMergeHmiData(withUserCard.compiled.data, snapshot, explicitFromBlocks(withUserCard.parsed.blocks), {archetype: 'navigation'});
  const total = [ ...((withUserCard.compiled.data.cards as Json[]) ?? []), ...merged2.cards ];
  check('用户卡 + 模拟卡总共 ≤ 3', total.length <= 3, total.map(card => card.title));
  check('用户写过的同名卡不重复加', !merged2.cards.some(card => card.title === '车辆状态'), merged2.cards.map(card => card.title));

  const injected = compile(['SPEED 18', 'CARD 路况·限速 模拟正文'].join('\n'), '市区拥堵');
  const hudAssets = of(injected, 'HmiText').filter(component => JSON.stringify(component).includes('/cards/'));
  check('注入的 CARD 真的开出了 HUD 绑定', hudAssets.length >= 2, hudAssets.length);
}

console.log('\n17. 模拟车控：派生数跟着重算，非法指令给明确错误');
{
  const controlled = simControl('city-cruise', 300, [
    {domain: 'climate', key: 'driverSetC', value: 28},
    {domain: 'climate', key: 'recirc', value: '外循环'},
    {domain: 'media', key: 'volume', value: 70},
    {domain: 'adas', key: 'acc', value: true},
    {domain: 'vehicle', key: 'lights', value: '近光+雾灯'},
    {domain: 'energy', key: 'soc', value: 30},
  ]);
  check('合法指令全部生效', controlled.errors.length === 0 && controlled.applied.length === 6, [controlled.applied, controlled.errors]);
  check('主驾温度改到 28°', controlled.snapshot.climate.driverSetC === 28, controlled.snapshot.climate.driverSetC);
  check('循环模式改到外循环', controlled.snapshot.climate.recirc === '外循环', controlled.snapshot.climate.recirc);
  check('音量改到 70', controlled.snapshot.media.volume === 70, controlled.snapshot.media.volume);
  check('ACC 打开后跟车距离有值', controlled.snapshot.adas.acc && controlled.snapshot.adas.accGapSteps != null, controlled.snapshot.adas);
  check('灯光指令生效', controlled.snapshot.vehicle.lights === '近光+雾灯', controlled.snapshot.vehicle.lights);
  check('SOC 改到 30% 后续航同步缩水', controlled.snapshot.energy.soc === 30 && controlled.snapshot.energy.rangeKm < simSnapshot('city-cruise', 300).energy.rangeKm, [controlled.snapshot.energy.soc, controlled.snapshot.energy.rangeKm]);
  check('生效的指令记在快照 controls 里', Object.keys(controlled.snapshot.controls).length === 6, controlled.snapshot.controls);

  const bad = simControl('jam', 600, [
    {domain: 'brake', key: 'pressure', value: 1},
    {domain: 'climate', key: 'seatTemp', value: 2},
    {domain: 'climate', key: 'driverSetC', value: 128},
    {domain: 'media', key: 'volume', value: '很大'},
  ]);
  check('非法指令逐条报错', bad.errors.length === 4, bad.errors);
  check('报错说清是哪一条', bad.errors.some(item => item.includes('brake')) && bad.errors.some(item => item.includes('seatTemp')) && bad.errors.some(item => item.includes('128')), bad.errors);
  check('非法指令没有偷偷改读数', bad.snapshot.climate.driverSetC === simSnapshot('jam', 600).climate.driverSetC, bad.snapshot.climate.driverSetC);

  const fuelSoc = simControl('fuel-city', 300, [{domain: 'energy', key: 'soc', value: 40}]);
  check('给油车发 SOC 指令会被挡下并说明', fuelSoc.errors.length === 1 && fuelSoc.errors[0].includes('fuel-city'), fuelSoc.errors);
}

console.log('\n18. 局部按钮的子界面：每个会开界面的热区都预生成，且只有一层');
{
  // 五个原型各来一场：每场都该有子界面清单，而且清单里的每一张界面都要能独立编译出来。
  const scenes: [string, string, string][] = [
    ['导航（3D）', '3D 立体 导航中，剩余 12 公里 25 分钟', 'SCREEN 3d navigation\nSPEED 45\nNAV 268米后 进入 世纪大道西辅路\nROUTE 8 19\nSTATUS 10:21'],
    ['导航（2D）', '2D 平面 导航中，剩余 12 公里 25 分钟', 'SCREEN 2d navigation\nSPEED 45\nNAV 268米后 进入 世纪大道西辅路\nROUTE 8 19'],
    ['找车位', '2D 平面 找附近的停车场，时速 45', 'SCREEN 2d parking\nSPEED 12\nCARD 附近停车场 中央商场 · 180 米 · 有空位\nCARD 地下车位 老码头地下库 B2 · 420 米'],
    ['空调', '空调调到 22 度，除霜打开', 'SCREEN 3d climate\nSTATUS 07:15\nCARD 座舱温度 主驾 22° · 副驾 24° · 内循环'],
    ['媒体', '放一首歌，音量 40', 'SCREEN 3d media\nMEDIA 夜航 港口电台 音量 40\nCARD 正在播放 夜航 · 港口电台'],
  ];

  type ChildScene = {key: string; label: string; hotspots: string[]; actions: string[]; prompt: string; script: string};
  const infos = scenes.map(([label, request, script]) => {
    const result = compile(script, request);
    const root = result.normalized.components.find(component => component.id === 'root');
    const children = (root?.childScenes ?? []) as ChildScene[];
    return {label, result, root, children};
  });

  check('每场都带子界面清单（root.childScenes 是数组）', infos.every(info => Array.isArray(info.root?.childScenes)), infos.map(info => info.children.length));
  check('每场子界面 ≥ 3 张', infos.every(info => info.children.length >= 3), infos.map(info => [info.label, info.children.length]));
  check('子界面 key 在同一场里不重复', infos.every(info => new Set(info.children.map(child => child.key)).size === info.children.length), infos.map(info => info.children.map(child => child.key)));
  check(
    '每条子界面都有 key / label / prompt / script / 触发热区',
    infos.every(info =>
      info.children.every(
        child =>
          Boolean(child.key) &&
          Boolean(child.label) &&
          Boolean(child.prompt) &&
          typeof child.script === 'string' &&
          child.script.includes('SCREEN ') &&
          Array.isArray(child.hotspots) &&
          child.hotspots.length > 0,
      ),
    ),
  );
  check(
    '子界面继承父场景变体（2D 屏的子界面也是 2D）',
    infos.every(info =>
      info.children.every(child => {
        const expected = info.result.normalized.components[0].variant as string;
        return child.script.includes(`SCREEN ${expected} `);
      }),
    ),
  );

  // 覆盖性：任何「会打开界面」的热区都必须在清单里出现过，否则点了就没新界面。
  const opens = new Set(['open_media', 'open_phone', 'open_vehicle_menu', 'select_card', 'focus_route', 'exit_navigation']);
  const uncovered: string[] = [];
  const unknown: string[] = [];
  for (const info of infos) {
    const covered = new Set(info.children.flatMap(child => child.hotspots));
    for (const hotspot of of(info.result, 'HmiHotspot')) {
      const name = ((hotspot.action as {event?: {name?: string}} | undefined)?.event?.name ?? '') as string;
      if (!name) continue;
      if (opens.has(name)) {
        if (!covered.has(String(hotspot.id))) uncovered.push(`${info.label}:${String(hotspot.id)}:${name}`);
        continue;
      }
      const inPlace =
        name.startsWith('toggle_') ||
        ['next_instruction', 'toggle_route_pause', 'toggle_compass', 'toggle_layers', 'cycle_fan_level', 'cycle_volume', 'raise_temp', 'zoom_in', 'zoom_out', 'recenter_map', 'select_poi', 'navigate_back'].includes(name);
      if (!inPlace) unknown.push(`${info.label}:${name}`);
    }
  }
  check('会开界面的热区 100% 有预生成子界面', uncovered.length === 0, uncovered);
  check('没有既不属于「开界面」也不属于「就地改读数」的动作', unknown.length === 0, unknown);

  // 深度是**两层**：子界面里的「开界面」动作只能是
  //   ① 主界面已有一级界面的同级切换（tab 栏观感）；
  //   ② 它自己 HUD 卡对应的卡片详情（第二层，key 只能是 `card-<下标>`）。
  // 二级界面里的清单端上不再下钻（策略在 `demo/src/App.tsx` 的 `startPrefetch`：只把一级清单里没有的 key 排进队列）。
  const nested: string[] = [];
  const childCompileFail: string[] = [];
  const level2: string[] = [];
  const cardMissing: string[] = [];
  for (const info of infos) {
    const parentActions = new Set(info.children.flatMap(child => child.actions));
    const parentKeys = new Set(info.children.map(child => child.key));
    for (const child of info.children) {
      const childResult = compile(child.script, child.prompt);
      if (!childResult.normalized.ok) childCompileFail.push(`${info.label}:${child.key}`);
      const childRoot = childResult.normalized.components.find(component => component.id === 'root');
      const grand = (childRoot?.childScenes ?? []) as ChildScene[];
      for (const hotspot of of(childResult, 'HmiHotspot')) {
        const name = ((hotspot.action as {event?: {name?: string}} | undefined)?.event?.name ?? '') as string;
        if (!opens.has(name)) continue;
        // ① 主界面已经有这张同级界面：切过去就行
        if (parentActions.has(name)) continue;
        // ② 子界面自己的清单里，这个热区对应的是卡片详情（第二层）
        const detail = grand.find(entry => entry.hotspots.includes(String(hotspot.id)));
        if (name === 'select_card' && detail && detail.key.startsWith('card-')) {
          level2.push(`${info.label}:${child.key}:${detail.key}`);
          continue;
        }
        nested.push(`${info.label}:${child.key}:${hotspot.id}:${name}`);
      }
      // 子界面自己的清单里只允许「一级已有的 key」和「card-<下标>」；出现别的 key 就是冒出了第三层。
      for (const entry of grand) {
        if (parentKeys.has(entry.key) || entry.key.startsWith('card-')) continue;
        nested.push(`${info.label}:${child.key}:清单里的怪 key ${entry.key}`);
      }
      if (of(childResult, 'HmiHotspot').some(hotspot => ((hotspot.action as {event?: {name?: string}} | undefined)?.event?.name ?? '') === 'select_card') && !grand.some(entry => entry.key.startsWith('card-'))) {
        cardMissing.push(`${info.label}:${child.key}`);
      }
      // 子界面本身也要是一张完整车机画面，不能只剩几个字
      if (of(childResult, 'HmiAsset').length < 8 || of(childResult, 'HmiText').length < 6) {
        childCompileFail.push(`${info.label}:${child.key}:太薄`);
      }
    }
  }
  check('每张子界面都能独立编译成完整车机画面', childCompileFail.length === 0, childCompileFail);
  check('子界面里再点「开界面」：兄弟动作切同级、卡片动作进第二层（不会冒出第三层）', nested.length === 0, nested);
  check('子界面上的卡片各有一张自己的详情（第二层 key 是 card-<下标>）', cardMissing.length === 0 && level2.length > 0, {
    level2: level2.slice(0, 6),
    missing: cardMissing,
  });

  // 卡片是按卡片各开一张：两张卡不应该共用同一张详情界面。
  const parking = infos.find(info => info.label === '找车位');
  const cardChildren = parking?.children.filter(child => child.key.startsWith('card-')) ?? [];
  check('两张卡片各有一张详情子界面', cardChildren.length === 2, cardChildren.map(child => [child.key, child.label]));

  // 整块对照模式（MODE 整块）只有 1 个热区（音量），是就地动作 → 不生成子界面也说得通。
  const panel = compile('MODE 整块\nSCREEN 3d navigation\nSTATUS 10:21', '导航中');
  const panelRoot = panel.normalized.components.find(component => component.id === 'root');
  const panelChildren = (panelRoot?.childScenes ?? []) as ChildScene[];
  check('MODE 整块：没有会开界面的热区就不硬塞子界面', panelChildren.length === 0 && of(panel, 'HmiHotspot').length <= 2, {
    children: panelChildren.length,
    hotspots: of(panel, 'HmiHotspot').length,
  });

  // 落盘的示例产物也要对得上：`childScenes` 是组件属性，被 normalizeComponents 剥掉过一次，
  // 这个回归必须守在产物层面（编译出来的清单对、文件里的清单也得在）。
  const expectedChildren: [string, number][] = [
    ['40_hmi-navigation.json', 5],
    ['41_hmi-navigation-2d.json', 5],
    ['42_hmi-cockpit-assets.json', 5],
    ['43_hmi-parking.json', 5],
    ['44_hmi-media.json', 5],
    ['45_hmi-climate.json', 5],
    ['46_hmi-navigation-panel.json', 0],
  ];
  const onDisk = expectedChildren.map(([file, want]) => {
    let root: Json | undefined;
    try {
      const payload = JSON.parse(readFileSync(new URL(`../public/examples/${file}`, import.meta.url), 'utf8')) as {
        messages?: Json[];
      };
      const components = (payload.messages ?? [])
        .map(message => message.updateComponents as Json | undefined)
        .find(update => update && Array.isArray(update.components));
      root = ((components?.components ?? []) as Json[]).find(component => component.id === 'root');
    } catch {
      root = undefined;
    }
    return {file, want, root, children: (root?.childScenes ?? []) as ChildScene[] };
  });
  check(
    '示例产物里 root.childScenes 数量与编译器一致（没被 normalize 剥掉）',
    onDisk.every(item => item.root !== undefined && item.children.length === item.want),
    onDisk.map(item => [item.file, item.children.length, item.want]),
  );
  check(
    '示例里的子界面不塞 surfaceId（id 由端上按 <主>#<key> 派生）',
    onDisk.every(item => item.children.every(child => !('surfaceId' in child))),
  );
  check(
    '示例里每条子界面都带 prompt 与 SCREEN 脚本（端上只按这两样去取）',
    onDisk.every(item => item.children.every(child => child.prompt.length > 0 && child.script.includes('SCREEN '))),
  );
}

console.log('\n19. 音乐播放器：整屏播放器原型（player 槽）');
{
  const music = compile('', '我要听音乐');
  const comps = music.normalized.components;
  const root = rootOf(music);
  check('「我要听音乐」按 music 原型路由', archetypeFromRequest('我要听音乐') === 'music', archetypeFromRequest('我要听音乐'));
  check(
    '播放器用 player 槽，不带 hud',
    Array.isArray(root?.slots) && (root.slots as string[]).includes('player') && !(root.slots as string[]).includes('hud'),
    root?.slots,
  );
  check(
    '整屏底板盖住地图（1920x1200 不透明面板打底）',
    comps.some(c => c.component === 'HmiPanel' && c.x === 0 && c.y === 0 && c.width === 1920 && c.height === 1200),
    comps.filter(c => c.component === 'HmiPanel').slice(0, 3),
  );
  check('封面画着音符', comps.some(c => c.component === 'HmiText' && c.text === '♪'));
  check(
    '曲名 / 歌手 / 进度绑到 /media',
    ['/media/title', '/media/artist', '/media/position'].every(path =>
      comps.some(c => c.component === 'HmiText' && JSON.stringify(c.text ?? '').includes(path)),
    ),
    of(music, 'HmiText').map(c => c.text).slice(0, 4),
  );
  check(
    '播放列表三行都绑到数组路径',
    [0, 1, 2].every(index =>
      comps.some(c => c.component === 'HmiText' && JSON.stringify(c.text ?? '').includes(`/media/playlist/${index}/title`)),
    ),
  );
  check(
    '播放控制是就地读数热区（不换界面）',
    ['toggle_play', 'prev_track', 'next_track'].every(name =>
      comps.some(component => component.component === 'HmiHotspot' && (component.action as Json)?.event?.name === name),
    ),
    of(music, 'HmiHotspot').map(c => (c.action as Json)?.event),
  );
  check('播放器的数据里带三首歌', ((music.compiled.data.media as Json).playlist as unknown[]).length === 3);
  const generic = compile('MEDIA 音乐 音量 40', '我要听音乐');
  const genericMedia = generic.compiled.data.media as Json;
  const pick = genericMedia.playlist as Json[];
  check(
    '「音乐」这种泛化词不会当成歌名（改成随机挑一首热歌，曲目/歌手/时长一致）',
    typeof genericMedia.title === 'string' && ['夜航', '城市灯火', '晚风情报'].includes(genericMedia.title as string)
      && pick.some(row => row.title === genericMedia.title && row.duration === genericMedia.duration),
    {title: genericMedia.title, duration: genericMedia.duration},
  );
  check('泛化词进来的那次请求也带完整歌单', (pick ?? []).length === 3 && genericMedia.playlistId !== undefined);
  const twoD = compile('SCREEN 2d music', '我要听音乐');
  check(
    '2D 请求也是播放器（2D 变体 + player 槽）',
    twoD.compiled.variant === '2d' && (twoD.normalized.components.find(c => c.id === 'root')?.slots as string[])?.includes('player'),
    {variant: twoD.compiled.variant},
  );
  check('「电台 / 媒体」这类请求还是媒体卡原型', archetypeFromRequest('电台节目') === 'media', archetypeFromRequest('电台节目'));
  const kids = ((root?.childScenes ?? []) as Json[]).map(child => String(child.key));
  check(
    '播放器车控栏的按钮仍有预生成子界面，且播放器没有卡片子界面',
    kids.length >= 3 && !kids.some(key => key.startsWith('card-')),
    kids,
  );
}

console.log('\n20. 意图层 / SceneSpec / 几何闸');
{
  const scenes: [string, string][] = [
    ['导航去世纪大道，剩余 20 公里 36 分钟，时速 63', 'navigation'],
    ['找附近的停车场，最近 180 米', 'parking'],
    ['空调主驾 22 度副驾 24 度', 'climate'],
    ['听音乐', 'music'],
    ['玩一局赛车游戏，得分 1200', 'game'],
    ['小憩 30 分钟，14:30 唤醒', 'rest'],
    ['仪表盘，D 挡，时速 88', 'cluster'],
    ['自适应巡航跟车 2 格', 'adas'],
  ];
  for (const [request, want] of scenes) {
    const intent = parseIntent(request);
    check('「' + request + '」→ ' + want, intent.spec.archetype === want, intent.spec.archetype);
    const compiled = compileSceneSpec(intent.spec);
    const normalized = normalizeComponents(compiled.components);
    const geometry = validateGeometry(normalized.components);
    check('  ' + want + ' 编译通过', normalized.ok && compiled.ok, {errors: normalized.errors, issues: compiled.issues});
    check('  ' + want + ' 几何通过', geometry.ok, geometry.errors);
  }

  const spec = parseIntent('找附近的停车场，最近 180 米，时速 0').spec;
  const a = compileSceneSpec(spec);
  const b = compileSceneSpec(JSON.parse(JSON.stringify(spec)));
  check(
    '同一 SceneSpec 两次编译组件树一致（确定性）',
    JSON.stringify(a.components) === JSON.stringify(b.components),
    {a: a.components.length, b: b.components.length},
  );
  check('SceneSpec 的槽位是权威的：只留 map/status/dash', (() => {
    const onlyMap = compileSceneSpec({...spec, slots: {map: '3d', status: 'status', dash: 'vehicle-controls'}});
    const root = onlyMap.components.find(component => component.id === 'root');
    const slots = (root?.slots as string[]) ?? [];
    return slots.every(slot => ['status', 'dash'].includes(slot));
  })(), 'slots');
  check('SceneSpec data 支持 JSON Pointer 写法', (() => {
    const compiled = compileSceneSpec({...spec, slots: {}, data: {'/route/time': '18', '/speed': 42}});
    return compiled.data.route?.time === '18' && compiled.data.speed === 42;
  })());
  check('SceneSpec 不认识的槽位只告警不崩', (() => {
    const result = normalizeSceneSpec({...spec, slots: {map: '3d', bogus: true}});
    return result.spec !== null && result.issues.some(issue => issue.path.includes('bogus'));
  })());
  const confidence = parseIntent('小憩 30 分钟').spec.source?.confidence ?? 0;
  check('confidence 是两位小数', Math.abs(confidence * 100 - Math.round(confidence * 100)) < 1e-9, confidence);

  const facts = factsToData({speed: {value: 500, unit: 'km/h', source: 'obd'}, 'climate.driverTemp': {value: 22, unit: '°C'}});
  check('外部数据：车速 500 夹到 300 并告警', facts.data.speed === 300 && facts.warnings.length === 1, facts);
  check('外部数据：主驾温度变成 22°', facts.data.climate?.driver === '22°', facts.data.climate);
  const intentWithFacts = parseIntent('找附近的停车场', {facts: {speed: 12}});
  check('外部数据并进意图：车速 12 覆盖默认', intentWithFacts.spec.data.speed === 12, intentWithFacts.spec.data.speed);

  const bad = normalizeComponents([{id: 'root', component: 'HmiScreen', children: ['hot']}, {
    id: 'hot', component: 'HmiHotspot', x: 2000, y: 10, width: 40, height: 40,
    action: {event: {name: 'tap'}},
  }]);
  const badGeometry = validateGeometry(bad.components);
  check('几何闸抓越界', badGeometry.errors.some(error => error.includes('越界')), badGeometry.errors);
  check('几何闸抓过小热区', badGeometry.errors.some(error => error.includes('44×44')), badGeometry.errors);
}

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
