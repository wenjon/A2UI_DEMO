/**
 * Offline self-test for the HMI block compiler, slot composer and validator.
 * Run: node demo/server/selftest-hmi.ts
 * No model, no browser: it proves the deterministic half of the HMI pipeline —
 * including that different scenes really compile into different component trees.
 */
import {compileHmiBlocks, fallbackHmiComponents, parseHmiBlocks, variantFromRequest} from './hmi-blocks.ts';
import {archetypeFromRequest, matchArchetype} from './hmi-archetypes.ts';
import {chooseChannel} from './hmi-channel.ts';
import {cardsZone, compileFreeform, isKnownAction, parseFreeElements, validateFreeElements} from './hmi-freeform.ts';
import {buildFreeSystemPrompt} from './prompt.ts';
import {
  applySimPatch,
  explicitFromBlocks,
  SIM_PRESET_NAMES,
  simActionToControls,
  simControl,
  simMergeHmiData,
  simPresetList,
  simSnapshot,
} from './hmi-sim.ts';
import {getHmiRegistry, hmiAsset, hmiAssetsOfGroup, hmiComponentSpecs, hmiSlot, promptAssetText, resolveAssetKey} from './hmi-registry.ts';
import {normalizeComponents, toMessages, validateGeometry} from './validate.ts';
import {compileSceneSpec, normalizeSceneSpec} from './scene-spec.ts';
import {factsToData, parseIntent} from './intent.ts';
import {readdirSync, readFileSync} from 'node:fs';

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

  // 提示词按变体给素材名：2D 要能看到 2D 控件名，否则 json 路线的模型只能瞎写。
  const prompt2d = promptAssetText('2d');
  check('2D 提示词带 2D 控件名', prompt2d.includes('2d-defrost') && prompt2d.includes('2d-temp-driver'), prompt2d);
  check('2D 提示词不再列 3D 素材', !prompt2d.includes('poi-parking-3d') && !prompt2d.includes('speedometer-3d-plate'), prompt2d);
  check('2D 提示词没有把整条车控底板当控件', !prompt2d.includes('2d-main-control-bar-light'), prompt2d);
  // 名字换变体：模型写 2D 名，3D 画面也要认。
  check('2d-defrost 在 3d 画面换回 3d-defrost', resolveAssetKey('2d-defrost', '3d').key === '3d-defrost', resolveAssetKey('2d-defrost', '3d'));
  check('2d-defrost 在 2d 画面就是它自己', resolveAssetKey('2d-defrost', '2d').key === '2d-defrost', resolveAssetKey('2d-defrost', '2d'));
  // 「地标」这类词走别名表：2D 有图钉，3D 没有对应素材就老实说未知（别乱指）。
  check('地标 在 2d 画面落到 poi-pin-2d', resolveAssetKey('地标', '2d').key === 'poi-pin-2d', resolveAssetKey('地标', '2d'));
  const pin3d = resolveAssetKey('地标', '3d');
  check('地标 在 3d 画面给未知素材而不是乱指', pin3d.key === null && String(pin3d.warning).includes('未知素材'), pin3d);
  // 原稿专名也进别名表：模型/用户写「万达广场」「山河花园」时能落到对应的语义 POI。
  check('万达广场 落到 poi-mall（两变体都有）', resolveAssetKey('万达广场', '2d').key === 'poi-mall-2d' && resolveAssetKey('万达广场', '3d').key === 'poi-mall-3d', [resolveAssetKey('万达广场', '2d'), resolveAssetKey('万达广场', '3d')]);
  check('山河花园 落到 poi-garden（两变体都有）', resolveAssetKey('山河花园', '2d').key === 'poi-garden-2d' && resolveAssetKey('山河花园', '3d').key === 'poi-garden-3d', [resolveAssetKey('山河花园', '2d'), resolveAssetKey('山河花园', '3d')]);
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

  // 两套中文提示会撞车：带「到达」的句子即使顺带提了停车场，也按到达排（先到先得，不是谁匹配得多）。
  check('「快到了，旁边是停车场」按到达处理', archetypeFromRequest('快到了，旁边是停车场') === 'arrival', archetypeFromRequest('快到了，旁边是停车场'));
  check('「到达了，找个地方停车」也按到达', archetypeFromRequest('到达了，找个地方停车') === 'arrival', archetypeFromRequest('到达了，找个地方停车'));
  const parkOnly = compile('', '附近有停车场吗');
  check('纯停车场句子仍按找车位', archetypeFromRequest('附近有停车场吗') === 'parking' && (rootOf(parkOnly)?.slots as string[])?.includes('hud'), archetypeFromRequest('附近有停车场吗'));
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

  // 槽位容量 6：多出来的卡不能悄悄消失，必须留一条说得清的告警（之前是 slice 掉静默）。
  const many = compile(Array.from({length: 8}, (_, index) => `CARD 卡 ${index + 1} 正文`).join('\n'), '找车位');
  const cardHotspots = of(many, 'HmiHotspot').filter(component => (component.action as Json)?.event?.name === 'select_card').length;
  check('8 张卡只画得下 6 张', cardHotspots === (hmiSlot('hud')?.capacity ?? 0), [cardHotspots, hmiSlot('hud')?.capacity]);
  check('超出的卡留了可断言的告警', many.compiled.warnings.some(warning => warning.includes('超过槽位容量')), many.compiled.warnings);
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

console.log('\n17b. 端上热区动作 → 模拟车控：两套词表的翻译，换算不到控制域要说明原因');
{
  const base = simSnapshot('city-cruise', 300);
  const raise = simActionToControls({name: 'raise_temp', context: {side: 'driver', delta: 1}}, base);
  check('raise_temp 按当前值 +1（24° → 25°）', raise.controls.length === 1 && raise.controls[0].key === 'driverSetC' && raise.controls[0].value === 25, raise.controls);
  check('提示语就是画面上会变的那句', raise.note === '主驾温度 25°', raise.note);

  // 温度上限与端上一致（16–30）：已经 30° 就停在 30°，不下发越界值。
  const capped = simActionToControls({name: 'raise_temp', context: {side: 'passenger', delta: 1}}, simSnapshot('city-cruise', 300));
  const hot = simActionToControls({name: 'raise_temp', context: {side: 'driver', delta: 1}}, {...base});
  check('副驾走 passengerSetC，不碰主驾', capped.controls[0].key === 'passengerSetC' && capped.controls[0].value === 23, capped.controls);

  const defrost = simActionToControls({name: 'toggle_defrost'}, base);
  check('toggle_defrost 翻成 climate.defrost 的绝对值', defrost.controls.length === 1 && defrost.controls[0].key === 'defrost' && defrost.controls[0].value === !base.climate.defrost, defrost.controls);

  const seat = simActionToControls({name: 'toggle_seat_heat', context: {side: 'passenger'}}, base);
  check('座椅加热按边选 seatHeatPassenger 且从 0 变 1 档', seat.controls[0].key === 'seatHeatPassenger' && seat.controls[0].value === 1, seat.controls);

  const fan = simActionToControls({name: 'cycle_fan_level', context: {max: 4}}, base);
  check('风量按 4 档循环（2 → 3）', fan.controls[0].key === 'fanLevel' && fan.controls[0].value === 3, fan.controls);

  const volume = simActionToControls({name: 'cycle_volume', context: {max: 100}}, base);
  check('音量每步 +10（32 → 42）', volume.controls[0].key === 'volume' && volume.controls[0].value === 42, volume.controls);

  const play = simActionToControls({name: 'toggle_play'}, base);
  check('播放/暂停翻成 media.playback 枚举', play.controls[0].key === 'playback' && /暂停|播放中/.test(String(play.controls[0].value)), play.controls);

  const zoom = simActionToControls({name: 'zoom_in'}, base);
  check('没有对应控制域的动作给 skipped 而不是乱下发', zoom.controls.length === 0 && typeof zoom.skipped === 'string' && zoom.skipped.includes('控制域'), zoom);
  const unknown = simActionToControls({name: 'make_me_a_coffee'}, base);
  check('没见过的动作也带名字说明', unknown.controls.length === 0 && String(unknown.skipped).includes('make_me_a_coffee'), unknown.skipped);

  // 翻译出来的值必须能过白名单（否则 /api/sim/action 会 502）：直接拿 simControl 跑一遍。
  const applied = simControl('city-cruise', 300, [raise.controls[0], defrost.controls[0], volume.controls[0], play.controls[0]]);
  check('翻译出的指令全部能被 simControl 接受', applied.errors.length === 0 && applied.applied.length === 4, applied);
  check('跑完之后画面读数真的变了（25° / 除霜开 / 音量 42）', applied.snapshot.climate.driverSetC === 25 && applied.snapshot.climate.defrost === true && applied.snapshot.media.volume === 42, [applied.snapshot.climate.driverSetC, applied.snapshot.climate.defrost, applied.snapshot.media.volume]);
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

  // 「MODE 整块 可点」：整块外观，但热区借部件级那套（47 号示例就是这条）。
  const tappable = compile('MODE 整块 可点\nSCREEN 3d navigation\nSPEED 45\nNAV 268米后 进入 世纪大道西辅路\nROUTE 20 36\nSTATUS 10:21', '导航中：时速 45，整块挂件也要能点');
  const panelsOf = (r: {normalized: {components: Json[]}}) => of(r, 'HmiStatusBar').length + of(r, 'HmiNavInstruction').length
    + of(r, 'HmiRouteInfo').length + of(r, 'HmiSpeedometer').length + of(r, 'HmiMapButtons').length
    + of(r, 'HmiZoomControl').length + of(r, 'HmiRouteProgress').length + of(r, 'HmiControlBar').length;
  check('MODE 整块 可点：8 个整块挂件还在（没有退回部件级）', panelsOf(tappable) === 8, {panels: panelsOf(tappable)});
  check('MODE 整块 可点：热区和部件级同款（≥15 个）', of(tappable, 'HmiHotspot').length >= 15, of(tappable, 'HmiHotspot').length);
  check('MODE 整块 可点：点下去会开的子界面照样登记', ((tappable.normalized.components.find(c => c.id === 'root')?.childScenes ?? []) as ChildScene[]).length >= 3, {
    children: ((tappable.normalized.components.find(c => c.id === 'root')?.childScenes ?? []) as ChildScene[]).length,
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
    ['47_hmi-navigation-panel-tappable.json', 5],
    ['48_hmi-free-cards.json', 5],
    ['49_hmi-free-fallback.json', 5],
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

console.log('\n21. 自由通道：通道决策 / FREE 块 / 回退与 notice');
{
  const cases: [string, 'auto' | 'template' | 'free' | undefined, string][] = [
    ['导航中，剩余 12 公里 25 分钟，车速 88', 'auto', 'template'],
    ['空调调到 26 度，风量 2 档', 'auto', 'template'],
    ['自定义一个充电等待界面', 'auto', 'free'],
    ['充完电等 20 分钟', 'auto', 'free'],
    ['导航中', 'free', 'free'],
    ['随便什么', 'template', 'template'],
  ];
  for (const [request, explicit, want] of cases) {
    check(`通道决策 ${explicit ?? 'auto'} / ${request.slice(0, 12)}`, chooseChannel(request, explicit).channel === want, chooseChannel(request, explicit));
  }
  check('matchArchetype 能区分没命中', matchArchetype('充完电等 20 分钟').matched === false && matchArchetype('导航中').matched === true, {
    miss: matchArchetype('充完电等 20 分钟'),
    hit: matchArchetype('导航中'),
  });
  check('cardsZone 与注册表一致', JSON.stringify(cardsZone()) === JSON.stringify({x: 600, y: 140, w: 1060, h: 420}), cardsZone());
  const goodFree = parseFreeElements(JSON.stringify({elements: [
    {kind: 'panel', x: 16, y: 16, w: 320, h: 160},
    {kind: 'text', x: 32, y: 80, w: 200, text: '充电中', size: 30},
    {kind: 'hotspot', x: 240, y: 104, w: 72, h: 48, action: 'custom:start_charging', label: '开始充电'},
  ]}));
  check('parseFreeElements 读出 3 个元素', goodFree.elements.length === 3 && goodFree.warnings.length === 0, goodFree);
  check('坏的 JSON 只告警不抛', parseFreeElements('{oops').warnings[0]?.includes('free_bad_json') === true, parseFreeElements('{oops'));
  check('校验能报 free_bad_json', parseFreeElements('{oops').warnings.some(w => w.includes('free_bad_json')));
  const bads: [string, unknown][] = [
    ['free_out_of_zone', {elements: [{kind: 'panel', x: 900, y: 16, w: 320, h: 100}]}],
    ['free_overlap', {elements: [
      {kind: 'panel', x: 16, y: 16, w: 320, h: 160},
      {kind: 'panel', x: 32, y: 32, w: 320, h: 160},
    ]}],
    ['free_unknown_asset', {elements: [{kind: 'asset', x: 16, y: 16, w: 64, h: 64, asset: '3d-nope'}]}],
    ['free_bad_action', {elements: [{kind: 'hotspot', x: 16, y: 16, w: 72, h: 48, action: 'hack'}]}],
    ['free_too_many', {elements: new Array(9).fill(null).map((_, i) => ({kind: 'panel', x: 24 + i * 104, y: 24, w: 80, h: 24}))}],
    ['free_bad_size', {elements: [{kind: 'hotspot', x: 16, y: 16, w: 30, h: 30, action: 'custom:go'}]}],
  ];
  for (const [code, payload] of bads) {
    const parsed = parseFreeElements(JSON.stringify(payload));
    const issues = validateFreeElements(parsed.elements, {variant: '3d'});
    check(`校验能报 ${code}`, issues.some(issue => issue.code === code), {issues, warnings: parsed.warnings});
  }
  const goodIssues = validateFreeElements(goodFree.elements, {variant: '3d'});
  check('合法样本校验零 issue（panel 与内部内容不算重叠）', goodIssues.length === 0, goodIssues);
  const tooMany = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: new Array(9).fill(null).map((_, i) => ({kind: 'panel', x: 24 + i * 104, y: 24, w: 80, h: 24}))})).elements,
    {variant: '3d'},
  );
  check('free_too_many 只报一条（9 个互不重叠的小元素）', tooMany.length === 1, tooMany);
  const bindBad = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'hotspot', x: 16, y: 16, w: 72, h: 48, action: 'open_media', bind: 'state/x'}]})).elements,
    {variant: '3d'},
  );
  check('bind 不是 /state/ 报 free_bad_action', bindBad.some(issue => issue.code === 'free_bad_action'), bindBad);
  const bindEmpty = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'hotspot', x: 16, y: 16, w: 72, h: 48, action: 'open_media', bind: ''}]})).elements,
    {variant: '3d'},
  );
  check('bind 空串也报 free_bad_action', bindEmpty.some(issue => issue.code === 'free_bad_action'), bindEmpty);
  const wrongVariant = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'asset', x: 16, y: 16, w: 64, h: 64, asset: '3d-music'}]})).elements,
    {variant: '2d'},
  );
  check('asset 变体不符报 free_unknown_asset', wrongVariant.some(issue => issue.code === 'free_unknown_asset'), wrongVariant);
  for (const size of [12, 80]) {
    const fontBad = validateFreeElements(
      parseFreeElements(JSON.stringify({elements: [{kind: 'text', x: 16, y: 16, w: 200, text: 'x', size}]})).elements,
      {variant: '3d'},
    );
    check(`text size ${size} 报 free_bad_size`, fontBad.some(issue => issue.code === 'free_bad_size'), fontBad);
  }
  const zeroWidth = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'panel', x: 16, y: 16, w: 0, h: 100}]})).elements,
    {variant: '3d'},
  );
  check('panel w=0 报 free_bad_size', zeroWidth.some(issue => issue.code === 'free_bad_size'), zeroWidth);
  const snapZero = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'panel', x: 16, y: 16, w: 1, h: 100}]})).elements,
    {variant: '3d'},
  );
  check('panel w=1 吸附后变 0 报 free_bad_size', snapZero.some(issue => issue.code === 'free_bad_size'), snapZero);
  const zeroHotspot = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'hotspot', x: 16, y: 16, w: 1, h: 1, action: 'hack'}]})).elements,
    {variant: '3d'},
  );
  check('0 尺寸元素不早退：仍报 free_bad_action', zeroHotspot.some(issue => issue.code === 'free_bad_size') && zeroHotspot.some(issue => issue.code === 'free_bad_action'), zeroHotspot);
  const textPair = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [
      {kind: 'text', x: 16, y: 16, w: 200, text: 'a', size: 30},
      {kind: 'text', x: 16, y: 16, w: 200, text: 'b', size: 30},
    ]})).elements,
    {variant: '3d'},
  );
  check('text 用 1.3 倍字号高度参与重叠', textPair.some(issue => issue.code === 'free_overlap'), textPair);
  const unequal = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [
      {kind: 'panel', x: 16, y: 16, w: 400, h: 100},
      {kind: 'panel', x: 266, y: 16, w: 100, h: 100},
    ]})).elements,
    {variant: '3d'},
  );
  check('重叠比例按较小面积算（交集 / 较小面积）', unequal.some(issue => issue.code === 'free_overlap'), unequal);
  const multiCode = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'hotspot', x: 16, y: 16, w: 30, h: 30, action: 'hack'}]})).elements,
    {variant: '3d'},
  );
  check('同元素多码：尺寸 + 动作', multiCode.some(issue => issue.code === 'free_bad_size') && multiCode.some(issue => issue.code === 'free_bad_action'), multiCode);
  const textWithH = [5, 400].map(h => validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'text', x: 32, y: 32, w: 200, size: 28, h, text: 'x'}]})).elements,
    {variant: '3d'},
  ));
  check('text 高度不读元素 h（h:5 与 h:400 都零 issue）', textWithH.every(issues => issues.length === 0), textWithH);
  const orderedIssues = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [
      {kind: 'panel', x: 900, y: 16, w: 320, h: 100},
      {kind: 'panel', x: 16, y: 16, w: 160, h: 160},
      {kind: 'panel', x: 32, y: 32, w: 160, h: 160},
      {kind: 'asset', x: 16, y: 200, w: 64, h: 64, asset: '3d-nope'},
      {kind: 'hotspot', x: 16, y: 280, w: 30, h: 30, action: 'hack'},
    ]})).elements,
    {variant: '3d'},
  );
  const firstOrder = orderedIssues.map(issue => issue.code).filter((code, i, all) => all.indexOf(code) === i);
  check(
    '码首次出现顺序：区域 → 尺寸 → 重叠 → 素材 → 动作',
    JSON.stringify(firstOrder) === JSON.stringify(['free_out_of_zone', 'free_bad_size', 'free_overlap', 'free_unknown_asset', 'free_bad_action']),
    orderedIssues,
  );
  check(
    'isKnownAction：补登记动作在册，lower_temp 未登记',
    ['toggle_heater', 'cycle_fan_level', 'raise_temp', 'select_card', 'select_poi', 'custom:start_charging'].every(name => isKnownAction(name))
      && !isKnownAction('lower_temp'),
  );
  let freeId = 0;
  const compiledFree = compileFreeform(goodFree.elements, {variant: '3d', nextId: prefix => `${prefix}-${++freeId}`});
  check('自由元素编译成 3 个组件', compiledFree.components.length === 3 && compiledFree.issues.length === 0, compiledFree.issues);
  check('nextId 唯一：3 个组件 id 不重复', new Set(compiledFree.components.map(component => component.id)).size === 3, compiledFree.components.map(component => component.id));
  const [panel, label, hotspot] = compiledFree.components as Record<string, unknown>[];
  const hotspotAction = hotspot?.action as {event?: {name?: unknown; context?: unknown}} | undefined;
  const hotspotContext = hotspotAction?.event?.context;
  check('坐标 = 区域偏移 600/140 + 吸附（16 → 16）', panel?.x === 616 && panel?.y === 156 && panel?.width === 320 && panel?.height === 160, panel);
  check(
    '文字不输出 catalog 没有的 height、热区动作原样',
    label?.size === 30 && label?.x === 632 && label?.y === 220 && !label?.hasOwnProperty('height')
      && hotspot?.width === 72 && hotspot?.height === 48
      && hotspotAction?.event?.name === 'custom:start_charging'
      && typeof hotspotContext === 'object' && hotspotContext !== null,
    {label, hotspot},
  );
  const freeBadZone = compileFreeform(
    parseFreeElements(JSON.stringify({elements: [{kind: 'panel', x: 900, y: 16, w: 320, h: 100}]})).elements,
    {variant: '3d', nextId: prefix => `${prefix}-bad`},
  );
  check('失败路径：越界元素不编译、回传 free_out_of_zone', freeBadZone.components.length === 0 && freeBadZone.issues.some(issue => issue.code === 'free_out_of_zone'), freeBadZone);
  const textPathBad = validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'text', x: 32, y: 32, w: 200, size: 28, path: 'heater'}]})).elements,
    {variant: '3d'},
  );
  check('text path 不是绝对数据路径报 free_bad_action', textPathBad.some(issue => issue.code === 'free_bad_action'), textPathBad);
  const textPaths = ['/charging/eta', '/nav/distance'];
  const pathIssues = textPaths.map(path => validateFreeElements(
    parseFreeElements(JSON.stringify({elements: [{kind: 'text', x: 32, y: 32, w: 200, size: 28, path}]})).elements,
    {variant: '3d'},
  ));
  let pathId = 0;
  const pathCompiled = compileFreeform(
    parseFreeElements(JSON.stringify({elements: [
      {kind: 'text', x: 32, y: 32, w: 200, size: 28, path: '/charging/eta'},
      {kind: 'text', x: 240, y: 32, w: 200, size: 28, path: '/nav/distance'},
    ]})).elements,
    {variant: '3d', nextId: prefix => `${prefix}-${++pathId}`},
  );
  check(
    'text path 接受 /charging/eta 与 /nav/distance，编译成数据绑定',
    pathIssues.every(issues => issues.length === 0)
      && pathCompiled.components.length === 2 && pathCompiled.issues.length === 0
      && (pathCompiled.components[0]?.text as {path?: unknown} | undefined)?.path === '/charging/eta'
      && (pathCompiled.components[1]?.text as {path?: unknown} | undefined)?.path === '/nav/distance',
    {pathIssues, components: pathCompiled.components},
  );
  const freeBind = compile('FREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":72,"h":48,"action":"custom:start_charging","bind":"/state/charging"}]}', '小憩 30 分钟');
  check(
    '自由热区 bind 在 data.state 里补了 false 初值',
    (freeBind.compiled.data.state as Record<string, unknown> | undefined)?.charging === false,
    freeBind.compiled.data.state,
  );
  let orderCounter = 0;
  const panelLater = compileFreeform(
    parseFreeElements(JSON.stringify({elements: [
      {kind: 'text', x: 32, y: 32, w: 200, text: '充电中', size: 28},
      {kind: 'panel', x: 16, y: 16, w: 320, h: 160},
    ]})).elements,
    {variant: '3d', nextId: prefix => `${prefix}-${orderCounter += 1}`},
  );
  check(
    'panel 编译期前置：声明在后的 panel 也先输出，且零 issue',
    panelLater.issues.length === 0 && panelLater.components[0]?.component === 'HmiPanel' && panelLater.components[1]?.component === 'HmiText',
    panelLater.components.map(component => [component.id, component.component]),
  );
  const screenSpec = hmiComponentSpecs().get('HmiScreen');
  check('HmiScreen 登记了 notice / fallback', screenSpec?.allowedProps.has('notice') === true && screenSpec?.allowedProps.has('fallback') === true, {
    notice: screenSpec?.allowedProps.has('notice'),
    fallback: screenSpec?.allowedProps.has('fallback'),
  });
  const freeOk = compile('MODE 组装\nFREE {"elements":[{"kind":"panel","x":16,"y":16,"w":320,"h":160},{"kind":"text","x":32,"y":80,"w":200,"text":"充电中","size":30}]}\nSPEED 45', '小憩 30 分钟');
  check('FREE 块进了组件树', freeOk.compiled.components.some(c => c.component === 'HmiPanel' && String(c.id).startsWith('free')) && freeOk.compiled.fallback === undefined && freeOk.compiled.data.cards === undefined && freeOk.normalized.components.some(c => /^free\d+$/.test(String(c.id))), freeOk.compiled.fallback);
  const freeBad = compile('FREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":30,"h":30,"action":"nope"}]}', '小憩 30 分钟');
  const badRoot = freeBad.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  const badCodes = (badRoot.fallback as {codes?: string[]} | undefined)?.codes ?? [];
  check('坏的自由层回退模板并写 notice/fallback', (badRoot.notice as {text: string})?.text === '没识别出这个场景，已用最接近的模板（小憩）' && badCodes.includes('free_bad_size'), {notice: badRoot.notice, fallback: badRoot.fallback});
  check('失败时卡片区回退给骨架卡（小憩原型有卡）', Array.isArray((freeBad.compiled.data as Record<string, unknown>).cards), (freeBad.compiled.data as Record<string, unknown>).cards);
  const goodFreeRoot = freeOk.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  check('成功路径没有 notice/fallback', goodFreeRoot.notice === undefined && goodFreeRoot.fallback === undefined, goodFreeRoot.notice);
  const freeWithCard = compile('FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":320,"h":160},{"kind":"text","x":32,"y":80,"w":200,"text":"充电中","size":30}]}\nCARD 附近停车场 3 处', '导航中');
  const freeWithCardRoot = freeWithCard.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  const freeWithCardSlots = (freeWithCardRoot.slots as string[] | undefined) ?? [];
  check(
    '自由成功 + 显式 CARD：hud 槽不加回、无假告警、有「未画出」说明、data.cards 为空',
    !freeWithCardSlots.includes('hud')
      && !freeWithCard.compiled.warnings.some(w => w.includes('已自动加回'))
      && freeWithCard.compiled.warnings.some(w => w.includes('未画出'))
      && (freeWithCard.compiled.data as Record<string, unknown>).cards === undefined,
    {slots: freeWithCardSlots, warnings: freeWithCard.compiled.warnings, cards: (freeWithCard.compiled.data as Record<string, unknown>).cards},
  );
  const normalizedNotice = compileSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d', slots: {}, data: {},
    freeform: {zone: 'cards', elements: [{kind: 'hotspot', x: 16, y: 16, w: 30, h: 30, action: 'custom:ok'}]},
  });
  check('scene-spec 的自由层失败也带 notice', ((normalizedNotice.components.find(c => c.id === 'root') as Record<string, unknown>)?.notice as {text: string} | undefined)?.text.includes('没识别出') === true, normalizedNotice.issues);
  const freeMessages = toMessages(freeBad.normalized.components, 'selftest');
  check('notice 在 messages 里（因此 /api/push 能带过去）', JSON.stringify(freeMessages).includes('没识别出这个场景') === true);
  const freePartial = compile('FREE {"elements":[{"kind":"button"},{"kind":"panel","x":16,"y":16,"w":320,"h":160}]}', '小憩 30 分钟');
  const partialRoot = freePartial.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  const partialCodes = (partialRoot.fallback as {codes?: string[]} | undefined)?.codes ?? [];
  check('非法元素不再假成功：整行作废、回退骨架卡并写 notice', !freePartial.compiled.components.some(c => /^free\d+$/.test(String(c.id))) && (partialRoot.notice as {text: string} | undefined) !== undefined && partialCodes.includes('free_bad_json') && Array.isArray((freePartial.compiled.data as Record<string, unknown>).cards), {notice: partialRoot.notice, fallback: partialRoot.fallback, cards: (freePartial.compiled.data as Record<string, unknown>).cards});
  const freeDedup = compile('FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":0,"h":160},{"kind":"panel","x":500,"y":16,"w":0,"h":160}]}', '小憩 30 分钟');
  const dedupRoot = freeDedup.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  const dedupCodes = (dedupRoot.fallback as {codes?: string[]} | undefined)?.codes ?? [];
  check('同码重复只留一条（两个 w:0 panel → [free_bad_size]）', dedupCodes.length === 1 && dedupCodes[0] === 'free_bad_size' && JSON.stringify([...new Set(dedupCodes)]) === JSON.stringify(dedupCodes), dedupCodes);
  const freeBare = compile('FREE', '小憩 30 分钟');
  const bareRoot = freeBare.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  const bareCodes = (bareRoot.fallback as {codes?: string[]} | undefined)?.codes ?? [];
  check('裸 FREE 保留到编译层：free_bad_json 回退 + notice，无自由组件', (bareRoot.notice as {text: string})?.text === '没识别出这个场景，已用最接近的模板（小憩）' && bareCodes.includes('free_bad_json') && !freeBare.compiled.components.some(c => /^free\d+$/.test(String(c.id))), {notice: bareRoot.notice, fallback: bareRoot.fallback, components: freeBare.compiled.components.map(c => c.id)});
  const freeMix = compile('FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":320,"h":160}]}\nFREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":30,"h":30,"action":"nope"}]}', '小憩 30 分钟');
  const mixRoot = freeMix.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  check('多 FREE 一好一坏：整片丢弃、骨架卡回来、root 有 notice', !freeMix.compiled.components.some(c => /^free\d+$/.test(String(c.id))) && Array.isArray((freeMix.compiled.data as Record<string, unknown>).cards) && (mixRoot.notice as {text: string} | undefined) !== undefined, {notice: mixRoot.notice, cards: (freeMix.compiled.data as Record<string, unknown>).cards, ids: freeMix.compiled.components.map(c => c.id)});
  const freeSpec = normalizeSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d',
    slots: {},
    data: {speed: 0},
    freeform: {zone: 'cards', elements: [{kind: 'panel', x: 16, y: 16, w: 320, h: 160}]},
  });
  check('SceneSpec 收下 freeform', freeSpec.spec?.freeform?.elements.length === 1 && freeSpec.issues.length === 0, freeSpec.issues);
  const freeCompiled = compileSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d',
    slots: {}, data: {},
    freeform: {zone: 'cards', elements: [{kind: 'panel', x: 16, y: 16, w: 320, h: 160}]},
  });
  check('compileSceneSpec 把 freeform 编进组件树', freeCompiled.components.some(c => c.component === 'HmiPanel' && String(c.id).startsWith('free')) === true, freeCompiled.issues);
  const freeBadSpec = normalizeSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d',
    slots: {}, data: {speed: 0},
    freeform: {zone: 'cards', elements: [{kind: 'button'}, {kind: 'panel', x: 16, y: 16, w: 320, h: 160}]},
  });
  check('SceneSpec 原样收下含非法 kind 的 elements', freeBadSpec.spec?.freeform?.elements.length === 2, freeBadSpec.spec?.freeform);
  const freeBadCompiled = compileSceneSpec(freeBadSpec.spec);
  const freeBadRoot = freeBadCompiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  check(
    '坏元素的 SceneSpec 编到编译层回退：无 free 组件 + notice + free_bad_json',
    !freeBadCompiled.components.some(c => c.component === 'HmiPanel' && String(c.id).startsWith('free'))
      && (freeBadRoot.notice as {text?: string} | undefined)?.text !== undefined
      && ((freeBadRoot.fallback as {codes?: string[]} | undefined)?.codes ?? []).includes('free_bad_json'),
    {notice: freeBadRoot.notice, fallback: freeBadRoot.fallback},
  );
  const freePrompt = buildFreeSystemPrompt('3d');
  check(
    'free prompt 含规则与 JSON 行',
    freePrompt.includes('FREE {') && freePrompt.includes('8 的倍数') && freePrompt.includes(String(cardsZone().w)),
    freePrompt.slice(0, 120),
  );
  check(
    'free prompt 带动作白名单',
    freePrompt.includes('custom:') && freePrompt.includes('recenter_map'),
    freePrompt.length,
  );
  check(
    'free prompt 写清安全区与文字占高',
    freePrompt.includes('1.3×size') && freePrompt.includes(String(cardsZone().w - 16)) && freePrompt.includes(String(cardsZone().h - 16)),
    freePrompt.length,
  );
  check(
    'free prompt 不含 path 绑定示例（text 只写字面量）',
    [
      !buildFreeSystemPrompt('3d').includes('"path"') && !buildFreeSystemPrompt('2d').includes('"path"'),
      buildFreeSystemPrompt('3d').includes('text 只写字面量，不要写 path'),
    ].every(Boolean),
    buildFreeSystemPrompt('3d').split('\n').filter(line => line.includes('path')),
  );
  // 回归护栏：prompt 里的完整示例必须是一整块合法 FREE，两变体都不能有 issue。
  for (const variant of ['3d', '2d'] as const) {
    const freeExample = buildFreeSystemPrompt(variant)
      .split('\n')
      .filter(line => line.startsWith('FREE {'))
      .map(line => parseFreeElements(line.slice('FREE '.length)))
      .find(parsed => parsed.elements.length > 0);
    const elements = freeExample?.elements ?? [];
    let exampleCounter = 0;
    const exampleCompiled = compileFreeform(elements, {
      variant,
      nextId: prefix => `${prefix}-${(exampleCounter += 1)}`,
    });
    const exampleIssues = validateFreeElements(elements, {variant});
    check(
      `free prompt 完整示例零 issue（${variant}）`,
      elements.length === 5 && exampleIssues.length === 0 && exampleCompiled.components.length === 5,
      {elements: elements.length, issues: exampleIssues, components: exampleCompiled.components.length},
    );
  }
  const freeFallback = fallbackHmiComponents('充完电等 20 分钟', {text: '没识别出这个场景，已用最接近的模板（导航中）'});
  const freeFallbackRoot = freeFallback.components[0] as Record<string, unknown>;
  check(
    'free 兜底 notice 逐字、无时间戳',
    (freeFallbackRoot.notice as {text?: string} | undefined)?.text === '没识别出这个场景，已用最接近的模板（导航中）'
      && Object.keys((freeFallbackRoot.notice as Json | undefined) ?? {}).length === 1
      && Object.keys((freeFallbackRoot.notice as Json | undefined) ?? {})[0] === 'text',
    freeFallbackRoot.notice,
  );

  // 48/49 号示例是自由通道的两支落盘样本：48 成功接管卡片区，49 失败整屏回退。
  const exampleDir = new URL('../public/examples/', import.meta.url);
  const expectedExampleFiles = [
    '40_hmi-navigation.json',
    '41_hmi-navigation-2d.json',
    '42_hmi-cockpit-assets.json',
    '43_hmi-parking.json',
    '44_hmi-media.json',
    '45_hmi-climate.json',
    '46_hmi-navigation-panel.json',
    '47_hmi-navigation-panel-tappable.json',
    '48_hmi-free-cards.json',
    '49_hmi-free-fallback.json',
  ];
  const expectedComponentCounts = [56, 56, 59, 48, 41, 38, 13, 32, 60, 56];
  const readExample = (file: string) => JSON.parse(readFileSync(new URL(file, exampleDir), 'utf8')) as {
    componentCount?: number;
    name?: string;
    description?: string;
    request?: string;
    script?: string;
    messages?: Json[];
  };
  const diskExample = (file: string) => {
    const payload = readExample(file);
    const update = (payload.messages ?? [])
      .map(message => message.updateComponents as Json | undefined)
      .find(item => item && Array.isArray(item.components));
    const components = ((update?.components ?? []) as Json[]);
    return {payload, components, root: components.find(component => component.id === 'root') as Json | undefined};
  };
  const freeCards = diskExample('48_hmi-free-cards.json');
  const freeFallbackExample = diskExample('49_hmi-free-fallback.json');
  const freeCardsCompiled = compile(freeCards.payload.script ?? '', freeCards.payload.request ?? '');
  const freeFallbackCompiled = compile(freeFallbackExample.payload.script ?? '', freeFallbackExample.payload.request ?? '');
  const freeIdsOf = (components: Json[]) => components.filter(component => /^free\d+$/.test(String(component.id)));
  const actionNameOf = (component: Json | undefined) =>
    (component?.action as {event?: {name?: string}} | undefined)?.event?.name;
  const codesAre = (actual: unknown, expected: string[]) => {
    const list = Array.isArray(actual) ? actual.map(String) : [];
    const got = new Set(list);
    const want = new Set(expected);
    return got.size === want.size && [...want].every(code => got.has(code));
  };
  // 落盘与重编译必须逐字段一致（含 free 组件的 x/y/w/h/fill/radius/size/text/action），脚本或产物任何一边漂移都会红。
  check(
    '示例 48/49 落盘组件与重编译结果逐字段一致（脚本 / 落盘不漂移）',
    JSON.stringify(freeCards.components) === JSON.stringify(freeCardsCompiled.normalized.components)
      && JSON.stringify(freeFallbackExample.components) === JSON.stringify(freeFallbackCompiled.normalized.components),
    {
      freeCardsEqual: JSON.stringify(freeCards.components) === JSON.stringify(freeCardsCompiled.normalized.components),
      freeFallbackEqual: JSON.stringify(freeFallbackExample.components) === JSON.stringify(freeFallbackCompiled.normalized.components),
    },
  );
  check(
    '示例 48/49 的 componentCount 与消息组件数、重编译结果一致（60 / 56）',
    freeCards.payload.componentCount === 60 && freeCards.components.length === 60
      && freeFallbackExample.payload.componentCount === 56 && freeFallbackExample.components.length === 56
      && freeCardsCompiled.normalized.components.length === 60 && freeFallbackCompiled.normalized.components.length === 56
      && freeCardsCompiled.normalized.ok && freeFallbackCompiled.normalized.ok,
    {
      declared: [freeCards.payload.componentCount, freeFallbackExample.payload.componentCount],
      messages: [freeCards.components.length, freeFallbackExample.components.length],
      recompiled: [freeCardsCompiled.normalized.components.length, freeFallbackCompiled.normalized.components.length],
    },
  );
  // 48 的 4 个自由组件逐个点名：类型、绝对坐标（卡片区 600/140 偏移 + 8px 吸附）与动作都要钉死。
  const freeCardsFree = freeIdsOf(freeCards.components);
  const freeById = new Map(freeCardsFree.map(component => [String(component.id), component]));
  const freePanel = freeById.get('free1');
  const freeTitle = freeById.get('free2');
  const freeEta = freeById.get('free3');
  const freeStart = freeById.get('free4');
  check(
    '示例 48 的 free1..free4：类型 / 坐标 / 尺寸 / 文案 / 动作都对，且都在 root.children 里',
    freeCardsFree.map(component => component.id).join(',') === 'free1,free2,free3,free4'
      && freePanel?.component === 'HmiPanel' && freePanel.x === 616 && freePanel.y === 156
      && freePanel.width === 360 && freePanel.height === 240
      && freePanel.fill === '#0B1220' && freePanel.radius === 20
      && freeTitle?.component === 'HmiText' && freeTitle.text === '充电中'
      && freeTitle.x === 640 && freeTitle.y === 180 && freeTitle.width === 304 && freeTitle.size === 34
      && freeEta?.component === 'HmiText' && freeEta.text === '预计还需 20 分钟'
      && freeEta.x === 640 && freeEta.y === 236 && freeEta.width === 304 && freeEta.size === 26
      && freeStart?.component === 'HmiHotspot'
      && freeStart.x === 640 && freeStart.y === 308 && freeStart.width === 144 && freeStart.height === 48
      && actionNameOf(freeStart) === 'custom:start_charging' && freeStart.label === '开始充电'
      && freeCardsFree.every(component => ((freeCards.root?.children as unknown[] | undefined) ?? []).includes(String(component.id))),
    {
      free: freeCardsFree.map(component => [component.id, component.component, component.x, component.y, component.width, component.height]),
      action: actionNameOf(freeStart),
    },
  );
  check(
    '示例 48：FREE 成功接管卡片区（4 个自由组件、零 warning、无 notice/fallback）',
    freeCardsFree.length === 4
      && freeCardsCompiled.parsed.warnings.length === 0 && freeCardsCompiled.compiled.warnings.length === 0
      && freeCardsCompiled.compiled.fallback === undefined
      && freeCards.root?.notice === undefined && freeCards.root?.fallback === undefined,
    {
      freeComponents: freeCardsFree.map(component => [component.id, component.component]),
      warnings: [...freeCardsCompiled.parsed.warnings, ...freeCardsCompiled.compiled.warnings],
      notice: freeCards.root?.notice,
      fallback: freeCards.root?.fallback,
    },
  );
  const freeFallbackNotice = freeFallbackExample.root?.notice as Json | undefined;
  check(
    '示例 49：FREE 失败整屏回退（0 自由组件、notice 只有 text、codes 集合 = {free_bad_action}）',
    freeIdsOf(freeFallbackExample.components).length === 0
      && freeFallbackNotice?.text === '没识别出这个场景，已用最接近的模板（导航中）'
      && Object.keys(freeFallbackNotice ?? {}).length === 1 && Object.keys(freeFallbackNotice ?? {})[0] === 'text'
      && codesAre((freeFallbackExample.root?.fallback as {codes?: string[]} | undefined)?.codes, ['free_bad_action'])
      && codesAre(freeFallbackCompiled.compiled.fallback?.codes, ['free_bad_action']),
    {
      freeComponents: freeIdsOf(freeFallbackExample.components).map(component => component.id),
      noticeKeys: Object.keys(freeFallbackNotice ?? {}),
      fallback: freeFallbackExample.root?.fallback,
      compiledFallback: freeFallbackCompiled.compiled.fallback,
    },
  );
  check(
    '示例 49 的 warning 只有一条 free_bad_action，且 parsed 层零 warning',
    freeFallbackCompiled.parsed.warnings.length === 0
      && freeFallbackCompiled.compiled.warnings.length === 1
      && freeFallbackCompiled.compiled.warnings[0].startsWith('自由层校验：free_bad_action'),
    freeFallbackCompiled.compiled.warnings,
  );
  const hmiExampleFiles = readdirSync(exampleDir)
    .map(String)
    .filter(file => /^4[0-9]_hmi/.test(file))
    .sort();
  const exampleTotals = expectedExampleFiles.map(file => readExample(file).componentCount ?? 0);
  check(
    '示例目录 40–49 逐份组件数 = [56,56,59,48,41,38,13,32,60,56]，文件名顺序 40→49',
    JSON.stringify(hmiExampleFiles) === JSON.stringify(expectedExampleFiles)
      && JSON.stringify(exampleTotals) === JSON.stringify(expectedComponentCounts),
    {files: hmiExampleFiles, counts: exampleTotals},
  );
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', exampleDir), 'utf8')) as {
    file: string;
    name: string;
    description: string;
  }[];
  const manifest40s = manifest.filter(item => /^4[0-9]_hmi/.test(item.file));
  const entry48 = manifest.find(item => item.file === '48_hmi-free-cards.json');
  const entry49 = manifest.find(item => item.file === '49_hmi-free-fallback.json');
  check(
    'manifest 只剩车机 10 条、无重复、40→49 顺序，且 48/49 的 name/description 与 JSON 一致',
    manifest.length === 10
      && new Set(manifest.map(item => item.file)).size === manifest.length
      && JSON.stringify(manifest40s.map(item => item.file)) === JSON.stringify(expectedExampleFiles)
      && entry48?.name === freeCards.payload.name && entry48.description === freeCards.payload.description
      && entry49?.name === freeFallbackExample.payload.name && entry49.description === freeFallbackExample.payload.description,
    {
      manifest: manifest.length,
      duplicates: manifest.length - new Set(manifest.map(item => item.file)).size,
      order: manifest40s.map(item => item.file),
      entry48,
      entry49,
    },
  );
}

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
