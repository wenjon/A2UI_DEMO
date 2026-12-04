// 素材接线改动后的行为核对（只读）。改 composer / 注册表 / 别名表之后 MUST 重跑。
import {existsSync} from 'node:fs';
import {parseHmiBlocks, compileHmiBlocks} from '../demo/server/hmi-blocks.ts';
import {hmiAsset, glyphAsset, resolveAssetKey, MAP_VARIANT_SUBSTITUTE} from '../demo/server/hmi-registry.ts';
import {mapOverlayKey} from '../demo/server/hmi-archetypes.ts';
import {part} from '../demo/server/hmi-composer.ts';

let fails = 0;
const check = (label, cond, detail = '') => {
  console.log(`${cond ? '  ok ' : ' FAIL '} ${label}${detail ? ' — ' + detail : ''}`);
  if (!cond) fails += 1;
};

function compile(text) {
  const {blocks, warnings: parseWarnings} = parseHmiBlocks(text);
  const res = compileHmiBlocks(blocks, text);
  return {
    variant: res.variant,
    components: res.components,
    warnings: [...parseWarnings, ...res.warnings],
    root: res.components.find(c => c.component === 'HmiRoot' || c.id === 'root'),
  };
}
const assetsOf = (text) => compile(text).components;
const assetKeys = (comps) => comps.filter(c => c.asset).map(c => c.asset);
const publicFile = (key) => {
  const src = hmiAsset(key)?.src;
  return src ? existsSync(new URL(`../demo/public${src}`, import.meta.url)) : false;
};

console.log('== glyph 表（注册表算出来的，并核对磁盘上有这个 SVG）==');
const glyphed = [];
for (const key of ['defrost', 'heater', 'seat-driver', 'seat-passenger', 'temp-driver', 'temp-passenger', 'fan-level', 'music', 'phone', 'volume', 'vehicle-model3', 'lock', 'bluetooth', 'cell-signal', 'wechat', 'clock']) {
  const e = hmiAsset(key);
  glyphed.push(key);
  const ok = !!e?.glyph && publicFile(e.glyph['2d']) && publicFile(e.glyph['3d'] ?? e.key);
  check(`glyph ${key}`, ok, `${JSON.stringify(e?.glyph ?? null)} 磁盘=${publicFile(e?.glyph?.['2d'] ?? e?.key)}`);
}
check(
  'glyph 的 3D 侧必须就是它自己（3D 画面不受影响）',
  glyphed.every(k => hmiAsset(k)?.glyph?.['3d'] === k),
  glyphed.filter(k => hmiAsset(k)?.glyph?.['3d'] !== k).join(','),
);
check(
  '字形落点必须还在同一语义（2D 字形是 icon/text 部件，不是地图图层）',
  glyphed.every(k => {
    const g = hmiAsset(hmiAsset(k).glyph['2d']);
    return !g || g.group === 'parts' || g.group === 'status-glyphs' || g.group === 'status-icons';
  }),
  glyphed.map(k => `${k}→${hmiAsset(k).glyph['2d']}(${hmiAsset(hmiAsset(k).glyph['2d'])?.group})`).filter(s => s.includes('(map)')).join(',') || '无一落到 map 组',
);

console.log('== 3D 画面：素材必须还是原来那批 ==');
const c3 = compile('导航中，剩余 12 公里 25 分钟');
const drawn3 = assetKeys(c3.components);
check('3D 状态图标 = 3D 语义素材', ['wechat', 'lock', 'bluetooth', 'cell-signal'].every(k => drawn3.includes(k)), '');
check('3D 车控字形 = 语义控件本身', ['defrost', 'heater', 'vehicle-model3', 'seat-driver', 'music', 'phone', 'volume'].every(k => drawn3.includes(k)), '');
check('3D 没有混进 2D 素材', drawn3.every(k => hmiAsset(k)?.variant === '3d'), drawn3.filter(k => hmiAsset(k)?.variant !== '3d').join(','));
check('3D mapAssets 不被改写', !c3.root?.mapAssets || c3.root.mapAssets.every(k => hmiAsset(k)?.variant === '3d'), JSON.stringify(c3.root?.mapAssets ?? null));

console.log('== 跨变体污染：2D 画面（含显式 MAP/POI/CONTROL/ICON 块）不得出现 3D 素材 ==');
const crossCases = [
  ['原型默认', '2D 找附近的停车场'],
  ['原型默认·导航', '2D 导航中'],
  ['MAP 别名 进度条', '2D 导航中\nMAP 进度条'],
  ['MAP 别名 状态栏', '2D 导航中\nMAP 状态栏 100 60'],
  ['MAP 别名 路线', '2D 导航中\nMAP 路线'],
  ['MAP 直接点名 3D key', '2D 找附近的停车场\nMAP poi-parking-3d 800 400'],
  ['CONTROL 中文名', '2D 导航中\nCONTROL 除霜'],
  ['ICON 中文名', '2D 导航中\nICON 微信'],
  ['POI 中文名带坐标', '2D 找附近的停车场\nPOI 停车场 800 400'],
];
for (const [label, text] of crossCases) {
  const r = compile(text);
  const leaked = assetKeys(r.components).filter(k => hmiAsset(k)?.variant !== r.variant);
  const hiddenLeak = (r.root?.hiddenAssets ?? []).filter(k => hmiAsset(k)?.variant !== r.variant);
  check(`${label}：2D 画面全 2D`, r.variant === '2d' && !leaked.length && !hiddenLeak.length, `泄漏 ${leaked.join(',') || '无'} / hiddenAssets ${hiddenLeak.join(',') || '无'}`);
}
for (const [label, text] of [['MAP 进度条', '导航中\nMAP 进度条'], ['CONTROL 除霜', '导航中\nCONTROL 除霜'], ['MAP 状态栏', '导航中\nMAP 状态栏 100 60']]) {
  const r = compile(text);
  const leaked = assetKeys(r.components).filter(k => hmiAsset(k)?.variant !== r.variant);
  check(`${label}：3D 画面全 3D`, r.variant === '3d' && !leaked.length, leaked.join(',') || '无');
}

console.log('== 部件名解析不许跨变体借用 ==');
{
  check('part(2d, nav-turn-icon) 就是 2D 部件', part('2d', 'nav-turn-icon')?.key === '2d-nav-turn-icon', part('2d', 'nav-turn-icon')?.key);
  check('part(3d, route-bar) 就是 3D 部件', part('3d', 'route-bar')?.key === '3d-route-bar', part('3d', 'route-bar')?.key);
  check('本变体没有就不画（part 不借用对立变体）', part('2d', '没有这个部件') === undefined && part('3d', '没有这个部件') === undefined, '');
}

console.log('== 2D 语义 POI 必须落到自己的 2D 徽章（同一原稿图层再导一份）==');
{
  for (const [stem, twin] of [['poi-parking', 'poi-parking-2d'], ['poi-mall', 'poi-mall-2d'], ['poi-garden', 'poi-garden-2d'], ['poi-flag', 'poi-flag-2d']]) {
    const got = resolveAssetKey(stem, '2d');
    check(`2D ${stem} → ${twin} 且不告警`, got.key === twin && !got.warning, JSON.stringify(got));
    const e = hmiAsset(twin);
    check(`${twin} 是 2d / map 组且磁盘上有 SVG`, e?.variant === '2d' && e?.group === 'map' && publicFile(twin), `${e?.variant}/${e?.group} 磁盘=${publicFile(twin)}`);
  }
  for (const stem of ['poi-parking', 'poi-mall', 'poi-garden']) {
    const got = resolveAssetKey(stem, '3d');
    check(`3D ${stem} 仍是 ${stem}-3d 且不告警`, got.key === `${stem}-3d` && !got.warning, JSON.stringify(got));
  }
  check('2D 徽章与 3D 徽章同尺寸（同一原稿图层）', ['poi-parking', 'poi-mall', 'poi-garden'].every(s => {
    const a = hmiAsset(`${s}-2d`), b = hmiAsset(`${s}-3d`);
    return !!a && !!b && a.rect.width === b.rect.width && a.rect.height === b.rect.height;
  }), ['poi-parking', 'poi-mall', 'poi-garden'].map(s => `${s} ${hmiAsset(`${s}-2d`)?.rect.width}x${hmiAsset(`${s}-2d`)?.rect.height} vs 3D ${hmiAsset(`${s}-3d`)?.rect.width}x${hmiAsset(`${s}-3d`)?.rect.height}`).join(', '));
  const named = compile('2D 找附近的停车场\nPOI 停车场 308 715\nPOI 商场 739 536\nPOI 公园 1392 376');
  const drawn = assetKeys(named.components);
  check('2D 三个语义 POI 各画各的徽章', ['poi-parking-2d', 'poi-mall-2d', 'poi-garden-2d'].every(k => drawn.includes(k)), drawn.join(','));
  check('2D 语义 POI 不出现替身告警', !named.warnings.some(w => w.includes('变体替身')), named.warnings.join(' | '));
  check('2D 语义 POI 的注册表变体全 2d', drawn.every(k => hmiAsset(k)?.variant === '2d'), drawn.filter(k => hmiAsset(k)?.variant !== '2d').join(','));
  check('原型侧 2D 停车覆盖物换成停车徽章', mapOverlayKey('poi-parking-3d', '2d') === 'poi-parking-2d', mapOverlayKey('poi-parking-3d', '2d'));
  check('替身表留着但必须走不到：每个替身词干都得有真孪生', Object.entries(MAP_VARIANT_SUBSTITUTE['2d'] ?? {}).every(([stem, sub]) => !!hmiAsset(`${stem}-2d`) && !!hmiAsset(sub)), JSON.stringify(MAP_VARIANT_SUBSTITUTE['2d']));
}

console.log('== 只有单变体的素材：不得借用，且必须说清楚 ==');
{
  const explicit3d = compile('2D 找附近的停车场\nMAP location-arrow-3d 800 400');
  check('2D 里点名只有 3D 的素材：不画它并如实告警', !drawnOf3d(explicit3d) && explicit3d.warnings.some(w => /只有 3D 素材/.test(w)), explicit3d.warnings.join(' | '));
  const sameName = compile('2D 找附近的停车场\nPOI 写字楼 800 400');
  check('2D 没有别名的 POI 仍如实告警', sameName.warnings.some(w => w.includes('未知素材')), sameName.warnings.join(' | '));
  const in3d = compile('找附近的停车场\nPOI 停车场 800 400');
  check('3D 侧同名素材不产生替身告警', !in3d.warnings.some(w => w.includes('变体替身')) && in3d.warnings.every(w => !w.includes('未知素材')), in3d.warnings.join(' | '));
}
function drawnOf3d(r) {
  return assetKeys(r.components).filter(k => hmiAsset(k)?.variant === '3d').length > 0;
}

console.log('== mapOverlayKey 解析 ==');
check('3D 名字过一遍不变', mapOverlayKey('poi-parking-3d', '3d') === 'poi-parking-3d', '');
check('halo 按变体', mapOverlayKey('location-halo-3d', '2d') === 'location-halo-2d', '');
check('2D 停车覆盖物用停车徽章，不再折到通用图钉', mapOverlayKey('poi-parking-3d', '2d') === 'poi-parking-2d', mapOverlayKey('poi-parking-3d', '2d'));
check('通用图钉只有 2D，3D 侧不强换', mapOverlayKey('poi-pin-2d', '3d') === 'poi-pin-2d', mapOverlayKey('poi-pin-2d', '3d'));
check('2D 独有素材在 3D 侧被点名时跳过并告警（注册表层）', (() => {
  const r = resolveAssetKey('poi-pin-2d', '3d');
  return r.key === null && /只有 2D 素材/.test(r.warning ?? '');
})(), JSON.stringify(resolveAssetKey('poi-pin-2d', '3d')));
check('请求文字里出现「2d」就把整屏判成 2D（已知边界，块级无法在 3D 屏点名 2D 素材）', (() => {
  const r = compile('导航中\nMAP poi-pin-2d 800 400');
  return r.variant === '2d';
})(), compile('导航中\nMAP poi-pin-2d 800 400').variant);

console.log('== 热区几何：进度条整槽 + dash 沿用 3D 触控盒 ==');
for (const [label, text] of [['3D 导航', '导航中'], ['2D 导航', '2D 导航中']]) {
  const comps = assetsOf(text);
  const hot = comps.find(c => c.component === 'HmiHotspot' && c.action?.event?.name === 'focus_route');
  check(`${label} 进度热区覆盖整条（44×685）`, hot?.width === 44 && hot?.height === 685 && hot?.x === 1760, `${hot?.width}x${hot?.height} @${hot?.x},${hot?.y}`);
}
{
  const dashActions = ['open_vehicle_menu', 'toggle_defrost', 'toggle_heater', 'toggle_seat_heat', 'raise_temp', 'cycle_fan_level', 'open_media', 'open_phone', 'cycle_volume'];
  const signature = (text) => compile(text).components
    .filter(c => c.component === 'HmiHotspot' && dashActions.includes(c.action?.event?.name))
    .map(c => `${c.label}:${c.action.event.name}=${c.width}x${c.height}@${c.x},${c.y}`);
  const hot3 = signature('导航中');
  const hot2 = signature('2D 导航中');
  check('dash 触控盒 11 个（控件全放）', hot3.length === 11 && hot2.length === 11, `3D ${hot3.length} / 2D ${hot2.length}`);
  check('触控盒一律 ≥56×56（max(56, 字形盒 +16)）', [...hot3, ...hot2].every(s => {
    const m = s.match(/=(\d+)x(\d+)/);
    return m && Number(m[1]) >= 56 && Number(m[2]) >= 56;
  }), [...hot3, ...hot2].map(s => s.split('=')[1]).join(','));
  check('换变体只换字形，触控盒逐条不变', JSON.stringify(hot3) === JSON.stringify(hot2), hot3.filter((s, i) => s !== hot2[i]).join(' | ') || '完全一致');
  const comps2 = assetsOf('2D 导航中');
  const glyphKeys = ['2d-vehicle-model', '2d-defrost', '2d-heater', '2d-seat-driver', '2d-seat-passenger', '2d-music', '2d-phone', '2d-volume'];
  const dashAssets = comps2.filter(c => c.component === 'HmiAsset' && glyphKeys.includes(c.asset));
  check('2D dash 可见字形 8 个（温度/风量是活文字，不画字形）', dashAssets.length === 8, dashAssets.map(a => a.asset).join(','));
  const liveTexts = comps2.filter(c => c.component === 'HmiText' && typeof c.text === 'object' && String(c.text.path).startsWith('/climate/'));
  check('2D dash 活文字 3 条', liveTexts.length === 3, liveTexts.map(t => t.text.path).join(','));
}

console.log('== HUD 卡：1..6 张都要装进 600,140 1060×420，装不下正文要告警 ==');
for (let n = 1; n <= 6; n += 1) {
  const cards = Array.from({length: n}, (_, i) => `CARD 卡${i + 1} | 正文内容${i + 1}`).join('\n');
  const r = compile(`空调场景\n${cards}`);
  const panels = r.components.filter(c => c.component === 'HmiPanel' && c.x === 600 && c.y >= 140 && c.y <= 560);
  const texts = r.components.filter(c => c.component === 'HmiText' && typeof c.text === 'object' && String(c.text.path ?? '').startsWith('/cards/'));
  const titles = texts.filter(t => t.text.path.endsWith('/title')).length;
  const bodies = texts.filter(t => t.text.path.endsWith('/body')).length;
  const bottom = Math.max(...panels.map(p => p.y + p.height));
  const height = panels[0]?.height;
  check(`${n} 张卡：高度 ${height}，卡底边 ${bottom} ≤ 560`, panels.length === n && bottom <= 560, `面板 ${panels.length} / 标题 ${titles} / 正文 ${bodies}`);
  const inside = texts.every(t => panels.some(p => t.y >= p.y && t.y + t.size * 1.35 <= p.y + p.height + 1));
  check(`${n} 张卡：文字落在各自面板里`, inside, inside ? '' : texts.map(t => `${t.y}+${t.size}`).join(','));
  const warned = r.warnings.some(w => w.includes('只画标题'));
  check(`${n} 张卡：正文要么画出来、要么有告警`, bodies === n || warned, bodies === n ? `正文都在` : `正文 0/${n}，告警=${warned}`);
}

console.log('== 浅色底文字：3D 不传 color，2D 传 ==');
{
  const texts3 = c3.components.filter(c => c.component === 'HmiText');
  const panels3 = c3.components.filter(c => c.component === 'HmiPanel' && c.y === 1080);
  check('3D 文字都不带 color', texts3.every(t => t.color === undefined), texts3.filter(t => t.color).map(t => t.color).join(','));
  check('3D 车控栏仍是深色底', panels3.every(p => p.fill === 'rgba(8,14,24,0.86)'), panels3.map(p => p.fill).join(','));

  const comps2 = assetsOf('2D 导航中');
  const panels2 = comps2.filter(c => c.component === 'HmiPanel' && c.y === 1080);
  check('2D 车控栏换成浅色底', panels2.length === 1 && panels2[0].fill === 'rgba(250,251,253,0.94)', panels2.map(p => p.fill).join(','));
  const dashTexts2 = comps2.filter(c => c.component === 'HmiText' && typeof c.text === 'object' && String(c.text.path).startsWith('/climate/'));
  check('2D 温度/风量文字是深色', dashTexts2.length >= 2 && dashTexts2.every(t => t.color === '#22303F'), dashTexts2.map(t => `${t.text.path}=${t.color}`).join(','));
  const statusText2 = comps2.find(c => c.component === 'HmiText' && c.text?.path === '/status/text');
  check('2D 状态栏时钟是深色', statusText2?.color === '#22303F', statusText2?.color);
  const gaugeTexts2 = comps2.filter(c => c.component === 'HmiText' && (c.text?.path === '/speed' || c.text === 'KM/H'));
  check('2D 时速数字用原稿蓝', gaugeTexts2.length === 2 && gaugeTexts2.every(t => t.color === '#2180FF'), gaugeTexts2.map(t => t.color).join(','));
  const cardTexts2 = comps2.filter(c => c.component === 'HmiText' && typeof c.text === 'object' && String(c.text.path).startsWith('/cards/'));
  check('2D 卡片文字不强行改色（卡是深色底）', cardTexts2.every(t => t.color === undefined), cardTexts2.map(t => t.color).join(','));
}

console.log(fails ? `\n${fails} 项失败` : '\n全部通过');
process.exitCode = fails ? 1 : 0;
