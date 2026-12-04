import {hmiAsset, hmiAssetsOfGroup, MAP_VARIANT_SUBSTITUTE, type HmiVariant} from './hmi-registry.ts';

/**
 * Screen archetypes.
 *
 * An archetype decides *which slots are on the screen*, *what goes into each
 * slot*, and *which map overlays get drawn* — so two different requests compile
 * into two different component trees instead of the same nine widgets with new
 * text. Every part is placed from registry geometry, never from a baked panel.
 */

export type SlotName =
  | 'status'
  | 'nav'
  | 'route'
  | 'gauge'
  | 'buttons'
  | 'zoom'
  | 'progress'
  | 'dash'
  | 'map'
  | 'player'
  | 'stage'
  | 'rest'
  | 'hud';

export const SLOT_ORDER: SlotName[] = [
  'map',
  'player',
  'stage',
  'rest',
  'hud',
  'nav',
  'route',
  'gauge',
  'buttons',
  'zoom',
  'progress',
  'dash',
  'status',
];

export const SLOT_ALIASES: Record<string, SlotName> = {
  // 槽位本名（SceneSpec / HIDE / SHOW 用的是这套裸键，别名表必须认）。
  // gauge / buttons / zoom / progress / dash / hud / player / stage / rest / map 下面本来就有。
  status: 'status',
  nav: 'nav',
  route: 'route',
  bar: 'status',
  statusbar: 'status',
  状态栏: 'status',
  navcard: 'nav',
  navcard3d: 'nav',
  导航卡: 'nav',
  导航: 'nav',
  routebar: 'route',
  路线条: 'route',
  剩余: 'route',
  speed: 'gauge',
  gauge: 'gauge',
  时速表: 'gauge',
  仪表: 'gauge',
  buttons: 'buttons',
  mapbuttons: 'buttons',
  按钮组: 'buttons',
  zoom: 'zoom',
  缩放: 'zoom',
  缩放控件: 'zoom',
  progress: 'progress',
  routeprogress: 'progress',
  进度条: 'progress',
  dash: 'dash',
  controlbar: 'dash',
  carbar: 'dash',
  车控栏: 'dash',
  车控: 'dash',
  hud: 'hud',
  card: 'hud',
  卡片: 'hud',
  自由区: 'hud',
  player: 'player',
  musicplayer: 'player',
  stage: 'stage',
  game: 'stage',
  游戏: 'stage',
  游戏画面: 'stage',
  rest: 'rest',
  小憩: 'rest',
  休息: 'rest',
  小憩画面: 'rest',
  播放器: 'player',
  音乐页: 'player',
  map: 'map',
  地图: 'map',
};

export type SlotRecipe = {
  /** Panel backdrop: the asset key of the exported plate (drawn first). */
  plate?: string;
  /** A single composite asset used instead of individual parts. */
  composite?: string;
  /** Individual icon / control assets, kept at their own design coordinates. */
  assets?: string[];
  /** Text parts: [dataModel path or literal, x, y, size, align, font]. */
  texts?: {key: string; value?: string; x: number; y: number; size: number; align?: 'left' | 'center'; font?: 'cn' | 'num'}[];
  /** Controls in this slot become hotspots with these action names. */
  hotspots?: {asset: string; action: string; label?: string; state?: string}[];
  /** True when the slot's own assets should be tappable by default. */
  tappable?: boolean;
};

export type Archetype = {
  key: string;
  name: string;
  /** Slots rendered on this screen, in paint order. */
  slots: SlotName[];
  /** Map overlays drawn by HmiScreen, in registry order. */
  mapAssets: string[];
  /** Data model defaults the archetype starts with. */
  data: () => Record<string, unknown>;
  /** Per-slot content. Slots missing here fall back to the slot defaults. */
  recipes?: Partial<Record<SlotName, SlotRecipe>>;
};

/** Text offsets measured from the verified render of the exported panels. */
const NAV_TEXTS: SlotRecipe['texts'] = [
  {key: 'distance', x: 308, y: 152, size: 44, font: 'num'},
  {key: 'label', x: 467, y: 182, size: 40, font: 'cn'},
  {key: 'road', x: 308, y: 226, size: 30, font: 'cn'},
];

const ROUTE_TEXTS: SlotRecipe['texts'] = [
  {key: 'remainLabel', value: '剩余', x: 136, y: 356, size: 22, font: 'cn'},
  {key: 'distance', x: 208, y: 350, size: 26, font: 'num'},
  {key: 'distanceUnit', value: '公里', x: 244, y: 356, size: 22, font: 'cn'},
  {key: 'time', x: 308, y: 350, size: 26, font: 'num'},
  {key: 'timeUnit', value: '分钟', x: 344, y: 356, size: 22, font: 'cn'},
  {key: 'pauseLabel', value: '暂停', x: 416, y: 356, size: 22, font: 'cn'},
  {key: 'exitLabel', value: '退出', x: 498, y: 356, size: 22, font: 'cn'},
];

const GAUGE_TEXTS: SlotRecipe['texts'] = [
  {key: 'speed', x: 120, y: 458, size: 46, font: 'num'},
  {key: 'speedUnit', value: 'KM/H', x: 120, y: 512, size: 22, font: 'num'},
];

function plateFor(componentAsset: string, variant: HmiVariant): string | undefined {
  const key = `${componentAsset}-plate`;
  return hmiAsset(key) ? key : hmiAsset(`${componentAsset}-${variant}`) ? `${componentAsset}-${variant}` : undefined;
}

/** All POI / marker / route assets of a variant, registry order. */
export function mapOverlayKeys(variant: HmiVariant): string[] {
  const rank = (kind: string) => (kind === 'route' ? 0 : kind === 'poi' ? 1 : 2);
  return hmiAssetsOfGroup('map', variant)
    .filter(asset => asset.kind === 'route' || asset.kind === 'poi' || asset.kind === 'marker')
    .sort((a, b) => rank(a.kind) - rank(b.kind) || a.rect.x - b.rect.x)
    .map(asset => asset.key);
}

/** 原型写死的覆盖物是 3D 那套；按变体换成同一原稿里的对应素材，没有同名素材就用注册表的变体替身。 */
export function mapOverlayKey(key: string, variant: HmiVariant): string {
  const base = key.replace(/-(2|3)d$/, '');
  const exact = `${base}-${variant}`;
  if (hmiAsset(exact)) return exact;
  const substitute = MAP_VARIANT_SUBSTITUTE[variant]?.[base];
  return substitute && hmiAsset(substitute) ? substitute : key;
}

export function statusIconKeys(): string[] {
  return hmiAssetsOfGroup('status-icons')
    .filter(asset => asset.kind === 'icon')
    .sort((a, b) => a.rect.x - b.rect.x)
    .map(asset => asset.key);
}

export function controlKeys(): string[] {
  return hmiAssetsOfGroup('controls')
    .slice()
    .sort((a, b) => a.rect.x - b.rect.x)
    .map(asset => asset.key);
}

const DEFAULT_DATA = () => ({
  nav: {distance: '268 米后', label: '进入', road: '世纪大道西辅路'},
  route: {distance: '20', time: '36'},
  speed: 63,
  status: {text: '10:21'},
});

export const ARCHETYPES: Record<string, Archetype> = {
  navigation: {
    key: 'navigation',
    name: '导航中',
    slots: ['map', 'status', 'nav', 'route', 'gauge', 'buttons', 'zoom', 'progress', 'dash'],
    mapAssets: [],
    data: DEFAULT_DATA,
  },
  parking: {
    key: 'parking',
    name: '找车位',
    slots: ['map', 'status', 'hud', 'gauge', 'buttons', 'dash'],
    mapAssets: ['poi-parking-3d', 'location-halo-3d'],
    data: () => ({
      ...DEFAULT_DATA(),
      search: {title: '附近停车场', count: '3 处', nearest: '180 米', lots: '中央商场 · 180 米|老码头地下库 · 420 米|外滩观景停车库 · 760 米'},
    }),
  },
  media: {
    key: 'media',
    name: '媒体',
    slots: ['map', 'status', 'hud', 'gauge', 'dash'],
    mapAssets: ['location-halo-3d'],
    data: () => ({
      ...DEFAULT_DATA(),
      media: {title: '夜航', artist: '港口电台 · FM 92.1', volume: 42, position: '2:14 / 4:38'},
    }),
  },
  music: {
    key: 'music',
    name: '音乐播放',
    /**
     * 播放器是独立的一屏：`player` 槽先铺满整屏底板，把导航地图盖住，
     * 上面再放封面 / 曲目 / 进度 / 播放控制 / 播放列表；状态栏和车控栏照常在最上层。
     */
    slots: ['player', 'status', 'dash'],
    mapAssets: [],
    data: () => ({
      ...DEFAULT_DATA(),
      media: {
        title: '夜航',
        artist: '港口电台 · FM 92.1',
        album: '《夜航》· 城市电台合辑',
        position: '2:14 / 4:38',
        volume: 42,
        playlist: [
          {title: '夜航', artist: '港口电台', duration: '4:38'},
          {title: '城市灯火', artist: '陈屿', duration: '3:52'},
          {title: '晚风情报', artist: '林间四重奏', duration: '5:21'},
        ],
      },
    }),
  },
  climate: {
    key: 'climate',
    name: '空调',
    slots: ['map', 'status', 'hud', 'gauge', 'dash'],
    mapAssets: ['location-halo-3d'],
    data: () => ({
      ...DEFAULT_DATA(),
      climate: {driver: '22°', passenger: '24°', fan: '2 档', mode: '内循环'},
    }),
  },
  game: {
    key: 'game',
    name: '游戏',
    slots: ['stage', 'status', 'hud', 'dash'],
    mapAssets: [],
    data: () => ({
      ...DEFAULT_DATA(),
      game: {title: '赛道狂飙', score: 0, best: 12800, paused: false, hint: '轻点屏幕开始 · 左右转向躲避障碍'},
    }),
  },
  rest: {
    key: 'rest',
    name: '小憩',
    slots: ['rest', 'status', 'hud', 'dash'],
    mapAssets: [],
    data: () => ({
      ...DEFAULT_DATA(),
      climate: {driver: '24°', passenger: '24°', fan: '1 档', mode: '内循环'},
      rest: {
        countdown: '30:00',
        minutes: 30,
        wake: '14:30',
        seat: '120°',
        note: '车窗已关闭 · 空调保持 24° · 门锁已上锁',
      },
    }),
  },
  cluster: {
    key: 'cluster',
    name: '仪表',
    slots: ['stage', 'status', 'gauge', 'hud', 'dash'],
    mapAssets: [],
    data: () => ({
      ...DEFAULT_DATA(),
      cluster: {gear: 'D', range: '420 公里', trip: '126.4 公里'},
    }),
  },
  adas: {
    key: 'adas',
    name: '辅助驾驶',
    slots: ['map', 'status', 'nav', 'gauge', 'hud', 'dash'],
    mapAssets: ['location-halo-3d'],
    data: () => ({
      ...DEFAULT_DATA(),
      adas: {mode: 'ACC', active: true, distance: '2 格', lane: true},
    }),
  },
  arrival: {
    key: 'arrival',
    name: '即将到达',
    slots: ['map', 'status', 'nav', 'route', 'gauge', 'progress', 'dash'],
    mapAssets: ['poi-parking-3d', 'location-halo-3d'],
    data: () => ({
      ...DEFAULT_DATA(),
      arrival: {title: '已到达目的地附近', note: '世纪大道西辅路 · 建议靠右停车'},
    }),
  },
  stargaze: {
    key: 'stargaze',
    name: '星空',
    /** 整屏观星场景：天窗视角的夜空 + 观测信息卡 + 天窗/遮光帘控制。 */
    slots: ['stage', 'status', 'dash'],
    mapAssets: [],
    data: () => ({
      ...DEFAULT_DATA(),
      stargaze: {
        title: '星空模式',
        window: '22:40 – 23:30',
        direction: '东南 · 银河中心',
        meteor: '双子座流星雨 · 12 月 14 日',
        visible: 42,
        magnitude: 6,
        cloud: '8%',
        cover: '天窗已开 · 遮光帘 20%',
      },
    }),
  },
};

const ARCHETYPE_ALIASES: Record<string, string> = {
  导航: 'navigation',
  导航中: 'navigation',
  巡航: 'navigation',
  nav: 'navigation',
  driving: 'navigation',
  找车位: 'parking',
  停车: 'parking',
  停车场: 'parking',
  parking: 'parking',
  媒体: 'media',
  收音机: 'media',
  歌: 'media',
  media: 'media',
  音乐: 'music',
  听音乐: 'music',
  听歌: 'music',
  歌单: 'music',
  播放器: 'music',
  音乐播放: 'music',
  musicplayer: 'music',
  空调: 'climate',
  温度: 'climate',
  除霜: 'climate',
  climate: 'climate',
  hvac: 'climate',
  游戏: 'game',
  打游戏: 'game',
  game: 'game',
  小憩: 'rest',
  休息: 'rest',
  眯一会: 'rest',
  rest: 'rest',
  仪表: 'cluster',
  仪表盘: 'cluster',
  仪表屏: 'cluster',
  cluster: 'cluster',
  辅助驾驶: 'adas',
  自适应巡航: 'adas',
  跟车: 'adas',
  acc: 'adas',
  adas: 'adas',
  到达: 'arrival',
  终点: 'arrival',
  即将到达: 'arrival',
  arrival: 'arrival',
  星空: 'stargaze',
  观星: 'stargaze',
  看星星: 'stargaze',
  夜空: 'stargaze',
  stargaze: 'stargaze',
};

const ARCHETYPE_HINTS: {re: RegExp; key: string}[] = [
  // 观星是整屏夜空，先于「休息 / 停车」匹配（“停车看星星”要落到观星）。
  {re: /看星星|观星|星空|银河|流星|夜空|stargaze|stargazing/i, key: 'stargaze'},
  // 小憩 / 游戏是整屏场景，先于「停车 / 音乐」匹配（“停车休息”要落到小憩）。
  {re: /小憩|休息|眯一会|睡一觉|睡一会/, key: 'rest'},
  {re: /游戏|打游戏|玩一局|赛车|跑酷|game/i, key: 'game'},
  {re: /到达|终点|抵达|快到了|靠右停车|arrival/i, key: 'arrival'},
  {re: /停车|车位|parking/i, key: 'parking'},
  // 「听音乐 / 播放器」是整屏播放器，不是地图上的媒体卡：先于 media 匹配。
  {re: /音乐|播放器|音乐播放|放首歌|music|player/i, key: 'music'},
  {re: /音乐|歌|媒体|电台|收音机|radio|播放/i, key: 'media'},
  {re: /空调|温度|除霜|风扇|加热|climate|hvac/i, key: 'climate'},
  {re: /仪表盘|仪表屏|仪表|cluster/i, key: 'cluster'},
  {re: /辅助驾驶|自适应巡航|车道保持|跟车|acc|adas/i, key: 'adas'},
  // 导航显式放在末尾：它原本只是「没命中」时的兜底默认值，放在最后（而不是最前）
  // 既让 matchArchetype 能把「导航中」这种请求认成命中，又不改变任何请求的原型选择。
  {re: /导航|巡航|路线|路况|目的地|nav|driving|navigation/i, key: 'navigation'},
];

/** 原型自带的 HUD 卡片内容：模型没写 CARD 时，HUD 卡也不至于空着。 */
export function archetypeCards(key: string, data: Record<string, unknown>): {title: string; body: string; group: string}[] {
  const text = (value: unknown) => (typeof value === 'string' ? value : String(value ?? ''));
  const pick = (name: string) => (data[name] as Record<string, unknown> | undefined) ?? {};
  if (key === 'parking') {
    const search = pick('search');
    return [{title: text(search.title) || '附近停车场', body: `${text(search.count) || '3 处'} · 最近 ${text(search.nearest) || '180 米'}`, group: 'hud'}];
  }
  if (key === 'media') {
    const media = pick('media');
    return [{title: text(media.title) || '正在播放', body: `${text(media.artist)} · ${text(media.position)} · 音量 ${text(media.volume)}`, group: 'hud'}];
  }
  if (key === 'climate') {
    const climate = pick('climate');
    return [{title: '座舱空调', body: `主驾 ${text(climate.driver) || '22°'} · 副驾 ${text(climate.passenger) || '24°'} · 风量 ${text(climate.fan) || '2 档'}`, group: 'hud'}];
  }
  if (key === 'game') {
    const game = pick('game');
    return [{title: text(game.title) || '本局目标', body: `得分 ${text(game.score) || '0'} · 最高 ${text(game.best) || '12800'}`, group: 'hud'}];
  }
  if (key === 'rest') {
    const rest = pick('rest');
    return [{title: '小憩中', body: `${text(rest.countdown) || '30:00'} 后唤醒 · 靠背 ${text(rest.seat) || '120°'}`, group: 'hud'}];
  }
  if (key === 'cluster') {
    const cluster = pick('cluster');
    return [{title: '行程', body: `续航 ${text(cluster.range) || '420 公里'} · 小计 ${text(cluster.trip) || '126.4 公里'} · 挡位 ${text(cluster.gear) || 'D'}`, group: 'hud'}];
  }
  if (key === 'adas') {
    const adas = pick('adas');
    return [{title: `${text(adas.mode) || 'ACC'} 已激活`, body: `跟车 ${text(adas.distance) || '2 格'} · 车道保持 ${adas.lane === false ? '关闭' : '开启'}`, group: 'hud'}];
  }
  if (key === 'arrival') {
    const arrival = pick('arrival');
    return [{title: text(arrival.title) || '已到达目的地附近', body: text(arrival.note) || '建议靠右停车', group: 'hud'}];
  }
  if (key === 'stargaze') {
    const sg = pick('stargaze');
    return [{title: text(sg.title) || '星空模式', body: `${text(sg.window) || '22:40'} · ${text(sg.direction) || '东南'} · 可见 ${text(sg.visible) || '42'} 颗`, group: 'hud'}];
  }
  return [];
}

/** 与 archetypeFromRequest 同一套正则，但能区分「命中原型」和「没命中」。 */
export function matchArchetype(request: string): {key: string; matched: boolean; evidence: string[]} {
  const text = String(request ?? '').toLowerCase();
  for (const hint of ARCHETYPE_HINTS) {
    const found = text.match(hint.re);
    if (found) return {key: hint.key, matched: true, evidence: [found[0]]};
  }
  return {key: 'navigation', matched: false, evidence: []};
}

export function archetypeFromRequest(request: string): string {
  return matchArchetype(request).key;
}

export function resolveArchetype(raw: string | undefined): {key: string; warning?: string} {
  if (!raw) return {key: 'navigation'};
  const cleaned = raw.trim().toLowerCase();
  const direct = ARCHETYPES[cleaned];
  if (direct) return {key: direct.key};
  const aliased = ARCHETYPE_ALIASES[raw.trim()] ?? ARCHETYPE_ALIASES[cleaned];
  if (aliased && ARCHETYPES[aliased]) return {key: aliased};
  return {key: 'navigation', warning: `界面原型“${raw}”不存在，已用 navigation`};
}

/** Default slot recipes: plate + individual parts, built from the registry. */
export function slotRecipe(slot: SlotName, variant: HmiVariant): SlotRecipe {
  switch (slot) {
    case 'status':
      return {assets: statusIconKeys(), texts: [{key: 'status', x: 403, y: 36, size: 26, align: 'center', font: 'num'}]};
    case 'nav':
      return {plate: plateFor('nav-instruction-card', variant), texts: NAV_TEXTS};
    case 'route':
      return {plate: plateFor('route-info-bar', variant), texts: ROUTE_TEXTS};
    case 'gauge':
      return {plate: plateFor('speedometer', variant), texts: GAUGE_TEXTS};
    case 'buttons':
      return {composite: `map-buttons-${variant}`};
    case 'zoom':
      return {composite: `zoom-control-${variant}`};
    case 'progress':
      return {composite: `route-progress-${variant}`};
    case 'dash':
      return {composite: `control-bar-${variant}`};
    case 'map':
    case 'hud':
      return {};
    default:
      return {};
  }
}

export function archetypeList(): {key: string; name: string; slots: SlotName[]}[] {
  return Object.values(ARCHETYPES).map(a => ({key: a.key, name: a.name, slots: a.slots}));
}
