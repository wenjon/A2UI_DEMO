/**
 * 意图层：自然语言 + 外界数据 → SceneSpec。
 *
 * 原则：这里只选原型、填槽位、填数据，不画布局。规则优先（离线可用、可解释），
 * 模型将来只需要补「规则没覆盖到的那一小块」，而不是直接产出组件树。
 */
import {ARCHETYPES, archetypeFromRequest, type SlotName} from './hmi-archetypes.ts';
import {variantFromRequest} from './hmi-blocks.ts';
import type {SceneSlotValue, SceneSpec} from './scene-spec.ts';
import type {HmiVariant} from './hmi-registry.ts';

export type TypedFact = {
  value: string | number | boolean;
  unit?: string;
  ts?: number;
  source?: string;
  min?: number;
  max?: number;
};

export type IntentOptions = {
  facts?: Record<string, unknown>;
  variant?: HmiVariant;
  surface?: SceneSpec['surface'];
  canvas?: {width: number; height: number};
};

export type IntentResult = {
  spec: SceneSpec;
  confidence: number;
  evidence: string[];
  warnings: string[];
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** 外部数据按「域.字段」命名；这里声明每个字段的类型、单位与范围。 */
export const FACT_PATHS: Record<string, {path: string; unit?: string; min?: number; max?: number; kind: 'number' | 'string' | 'boolean'}> = {
  speed: {path: 'speed', unit: 'km/h', min: 0, max: 300, kind: 'number'},
  'route.remainingDistance': {path: 'route.distance', unit: '公里', min: 0, max: 20000, kind: 'number'},
  'route.remainingTime': {path: 'route.time', unit: '分钟', min: 0, max: 1440, kind: 'number'},
  'status.clock': {path: 'status.text', kind: 'string'},
  'climate.driverTemp': {path: 'climate.driver', unit: '°C', min: 16, max: 32, kind: 'number'},
  'climate.passengerTemp': {path: 'climate.passenger', unit: '°C', min: 16, max: 32, kind: 'number'},
  'climate.fan': {path: 'climate.fan', unit: '档', min: 0, max: 7, kind: 'number'},
  'media.volume': {path: 'media.volume', unit: '%', min: 0, max: 100, kind: 'number'},
  'media.title': {path: 'media.title', kind: 'string'},
  'media.artist': {path: 'media.artist', kind: 'string'},
  'game.score': {path: 'game.score', min: 0, kind: 'number'},
  'game.best': {path: 'game.best', min: 0, kind: 'number'},
  'rest.minutes': {path: 'rest.minutes', unit: '分钟', min: 1, max: 180, kind: 'number'},
  'rest.remainingSec': {path: 'rest.remainingSec', unit: '秒', min: 0, max: 10800, kind: 'number'},
  'parking.status': {path: 'parking.status', kind: 'string'},
  'adas.mode': {path: 'adas.mode', kind: 'string'},
  'adas.active': {path: 'adas.active', kind: 'boolean'},
  'cluster.gear': {path: 'cluster.gear', kind: 'string'},
};

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split('.').filter(Boolean);
  let node = target;
  for (const part of parts.slice(0, -1)) {
    const next = node[part];
    if (!isObject(next)) node[part] = {};
    node = node[part] as Record<string, unknown>;
  }
  node[parts[parts.length - 1]] = value;
}

function asFact(value: unknown): TypedFact | null {
  if (!isObject(value)) return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? {value}
    : null;
  const raw = value.value;
  if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') return null;
  return {
    value: raw,
    unit: typeof value.unit === 'string' ? value.unit : undefined,
    ts: typeof value.ts === 'number' ? value.ts : undefined,
    source: typeof value.source === 'string' ? value.source : undefined,
    min: typeof value.min === 'number' ? value.min : undefined,
    max: typeof value.max === 'number' ? value.max : undefined,
  };
}

function formatSeconds(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(clamped / 60);
  const rest = clamped % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** 外部数据 → data 树。超出范围就夹到边界并留一条 warning，不让坏数据把画面打穿。 */
export function factsToData(facts: Record<string, unknown> | undefined): {
  data: Record<string, unknown>;
  evidence: string[];
  warnings: string[];
} {
  const data: Record<string, unknown> = {};
  const evidence: string[] = [];
  const warnings: string[] = [];
  if (!facts) return {data, evidence, warnings};

  for (const [key, raw] of Object.entries(facts)) {
    const rule = FACT_PATHS[key];
    const fact = asFact(raw);
    if (!rule) {
      warnings.push(`外部数据 “${key}” 没有登记类型与范围，已忽略`);
      continue;
    }
    if (!fact) {
      warnings.push(`外部数据 “${key}” 的值必须是字符串 / 数字 / 布尔或 {value} 对象`);
      continue;
    }
    let value: unknown = fact.value;
    const min = fact.min ?? rule.min;
    const max = fact.max ?? rule.max;
    if (rule.kind === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        warnings.push(`外部数据 “${key}” 要的是数字，收到 ${JSON.stringify(value)}`);
        continue;
      }
      if (min !== undefined && value < min) {
        warnings.push(`外部数据 “${key}”=${value} 小于下限 ${min}，已夹到 ${min}`);
        value = min;
      }
      if (max !== undefined && value > max) {
        warnings.push(`外部数据 “${key}”=${value} 超过上限 ${max}，已夹到 ${max}`);
        value = max;
      }
    } else if (rule.kind === 'boolean' && typeof value !== 'boolean') {
      warnings.push(`外部数据 “${key}” 要的是布尔，收到 ${JSON.stringify(value)}`);
      continue;
    } else if (rule.kind === 'string' && typeof value !== 'string') {
      value = String(value);
    }

    if (key === 'climate.driverTemp' || key === 'climate.passengerTemp') {
      value = `${Math.round(Number(value))}°`;
    } else if (key === 'climate.fan') {
      value = `${Math.round(Number(value))} 档`;
    } else if (key === 'route.remainingDistance') {
      value = String(value);
    } else if (key === 'route.remainingTime') {
      value = String(value);
    } else if (key === 'rest.remainingSec') {
      setPath(data, 'rest.countdown', formatSeconds(Number(value)));
      setPath(data, 'rest.remainingSec', Number(value));
      evidence.push(`${key} ← ${fact.source ?? 'external'}（${fact.value}${fact.unit ?? rule.unit ?? ''}）`);
      continue;
    }

    setPath(data, rule.path, value);
    evidence.push(`${key} ← ${fact.source ?? 'external'}（${fact.value}${rule.unit ? rule.unit : ''}）`);
  }
  return {data, evidence, warnings};
}

function slotValue(slot: SlotName, variant: HmiVariant): SceneSlotValue {
  switch (slot) {
    case 'map':
      return variant;
    case 'gauge':
      return 'speed';
    case 'nav':
      return 'instruction';
    case 'route':
      return 'remaining';
    case 'hud':
      return 'cards';
    case 'buttons':
      return ['zoom-in', 'zoom-out', 'recenter'];
    case 'zoom':
      return 'zoom';
    case 'progress':
      return 'route-progress';
    case 'dash':
      return 'vehicle-controls';
    case 'status':
      return 'status';
    case 'player':
      return 'media-player';
    case 'stage':
      return 'full-screen';
    case 'rest':
      return 'rest-screen';
    default:
      return true;
  }
}

/** 请求里明确说了「不要 / 只要」，优先于原型默认槽位。 */
function slotOverrides(request: string, base: SlotName[]): {slots: SlotName[]; evidence: string[]} {
  let slots = [...base];
  const evidence: string[] = [];
  const drop = (slot: SlotName, pattern: RegExp, label: string) => {
    if (pattern.test(request) && slots.includes(slot)) {
      slots = slots.filter(item => item !== slot);
      evidence.push(`槽位: ${label} → 去掉 ${slot}`);
    }
  };
  const add = (slot: SlotName, pattern: RegExp, label: string) => {
    if (pattern.test(request) && !slots.includes(slot)) {
      slots.push(slot);
      evidence.push(`槽位: ${label} → 加上 ${slot}`);
    }
  };
  drop('hud', /不要卡片|别显示卡片|隐藏卡片|无卡片/, '不要卡片');
  drop('gauge', /不要时速|隐藏时速|不显示时速/, '不要时速');
  drop('nav', /不要导航卡|隐藏导航卡/, '不要导航卡');
  drop('route', /不要路线条|隐藏路线条|不要剩余/, '不要路线条');
  add('hud', /来张卡片|显示卡片|加一张卡/, '要卡片');
  add('nav', /显示导航卡|加导航卡/, '要导航卡');
  add('route', /显示路线条|加路线条/, '要路线条');
  if (/只要地图|纯地图|只看地图|地图就行/.test(request)) {
    slots = ['map', 'status', 'dash'];
    evidence.push('槽位: 只要地图 → map/status/dash');
  }
  return {slots, evidence};
}

function extractData(request: string, archetype: string, variant: HmiVariant): {data: Record<string, unknown>; evidence: string[]; warnings: string[]} {
  const data: Record<string, unknown> = {};
  const evidence: string[] = [];
  const warnings: string[] = [];
  const put = (path: string, value: unknown, why: string) => {
    setPath(data, path, value);
    evidence.push(`${why} → ${path}`);
  };

  const speed = request.match(/(?:时速|速度|车速)\D{0,3}(\d{1,3})/);
  if (speed) put('speed', Number(speed[1]), `时速 ${speed[1]}`);

  const remain = request.match(/剩余\D{0,3}(\d{1,4})\s*(?:公里|km)?\D{0,4}(\d{1,4})?\s*(?:分钟|min)?/);
  if (remain && /剩余/.test(request)) {
    put('route.distance', remain[1], `剩余 ${remain[1]}`);
    if (remain[2]) put('route.time', remain[2], `剩余 ${remain[2]} 分钟`);
  } else {
    const km = request.match(/(\d{1,4})\s*(?:公里|km)/);
    if (km && /导航|路线|路程|距离/.test(request)) put('route.distance', km[1], `${km[1]} 公里`);
    const minutes = request.match(/(\d{1,4})\s*(?:分钟|min)/);
    if (minutes && /导航|路线|路程|剩余/.test(request)) put('route.time', minutes[1], `${minutes[1]} 分钟`);
  }

  const clock = request.match(/(?:时间|时钟|现在是)\D{0,2}(\d{1,2}[:：]\d{2})/);
  if (clock) put('status.text', clock[1].replace('：', ':'), `时钟 ${clock[1]}`);

  const destination = request.match(/(?:去|导航到|导航去|前往)\s*([^\s，。,；;]{2,12})/);
  if (destination && !/^(哪|哪里|哪儿)$/.test(destination[1])) {
    put('nav.road', destination[1], `目的地 ${destination[1]}`);
    put('nav.label', '前往', '目的地前缀');
  }

  const driverTemp = request.match(/(?:主驾|驾驶员|左边)\D{0,4}(\d{1,2})\s*(?:度|°|℃)/);
  const passengerTemp = request.match(/(?:副驾|乘客|右边)\D{0,4}(\d{1,2})\s*(?:度|°|℃)/);
  const temp = driverTemp ?? passengerTemp ?? request.match(/(?:空调|温度|暖气|制冷|车内)\D{0,6}?(\d{1,2})\s*(?:度|°|℃)/);
  if (driverTemp) put('climate.driver', `${driverTemp[1]}°`, `主驾 ${driverTemp[1]} 度`);
  if (passengerTemp) put('climate.passenger', `${passengerTemp[1]}°`, `副驾 ${passengerTemp[1]} 度`);
  if (!driverTemp && !passengerTemp && temp) put('climate.driver', `${temp[1]}°`, `温度 ${temp[1]} 度`);
  const fan = request.match(/(?:风量|风速)\D{0,3}?(\d{1,2})/);
  if (fan) put('climate.fan', `${fan[1]} 档`, `风量 ${fan[1]} 档`);
  if (/内循环/.test(request)) put('climate.mode', '内循环', '内循环');
  if (/外循环/.test(request)) put('climate.mode', '外循环', '外循环');

  const volume = request.match(/(?:音量|声音)\D{0,3}?(\d{1,3})/);
  const song = request.match(/(?:听|播放|放)\s*([^\s，。,；;]{2,12})/);
  const genericSong = song && /^(音乐|歌|歌单|播放器|播放|电台|收音机|媒体)$/.test(song[1]);
  if (song && !genericSong) put('media.title', song[1], `播放 ${song[1]}`);
  if (volume) put('media.volume', Number(volume[1]), `音量 ${volume[1]}`);

  const quote = request.match(/[「“"]([^」”"]{2,16})[」”"]/);
  if (quote && archetype === 'game') put('game.title', quote[1], `游戏名 ${quote[1]}`);
  const gameName = request.match(/(?:玩|打开|启动)\s*(赛车|跑酷|消除|棋牌|贪吃蛇|拳皇|原神)/);
  if (gameName && !data.game) put('game.title', gameName[1], `游戏名 ${gameName[1]}`);
  const score = request.match(/(?:得分|分数|积分)\D{0,3}(\d{1,6})/);
  if (score) put('game.score', Number(score[1]), `得分 ${score[1]}`);
  const best = request.match(/(?:最高分|记录|纪录)\D{0,3}(\d{1,6})/);
  if (best) put('game.best', Number(best[1]), `最高分 ${best[1]}`);
  if (archetype === 'game') {
    if (/暂停/.test(request)) put('game.paused', true, '暂停');
    put('game.hint', '轻点屏幕开始 · 左右转向躲避障碍', '游戏操作提示');
  }

  if (archetype === 'rest') {
    const minutes = request.match(/(?:小憩|休息|睡|眯)\D{0,6}(\d{1,3})\s*分钟/);
    const duration = minutes ? Number(minutes[1]) : 30;
    if (minutes) put('rest.minutes', duration, `小憩 ${duration} 分钟`);
    put('rest.countdown', formatSeconds(duration * 60), `倒计时 ${formatSeconds(duration * 60)}`);
    const wake = request.match(/(?:到|闹钟|唤醒)\s*(\d{1,2}[:：]\d{2})/) ?? request.match(/(\d{1,2}[:：]\d{2})\s*(?:唤醒|叫醒)/);
    if (wake) put('rest.wake', wake[1].replace('：', ':'), `唤醒 ${wake[1]}`);
    const seat = request.match(/(?:座椅|靠背)\D{0,4}(\d{1,3})\s*(?:度|°)/);
    if (seat) put('rest.seat', `${seat[1]}°`, `靠背 ${seat[1]} 度`);
    put('rest.note', '车窗已关闭 · 空调保持 24° · 门锁已上锁', '小憩环境');
  }

  if (archetype === 'adas') {
    const mode = /自适应巡航|ACC|自动巡航/i.test(request) ? 'ACC' : 'LKA';
    put('adas.mode', mode, `辅助驾驶 ${mode}`);
    put('adas.active', !/关闭|退出|取消/.test(request), '辅助驾驶开关');
    const gap = request.match(/(?:跟车|车距|前车)\D{0,4}(\d+(?:\.\d+)?)\s*(米|m|格)/);
    if (gap) put('adas.distance', `${gap[1]} ${gap[2]}`, `跟车距离 ${gap[1]} ${gap[2]}`);
    if (/车道保持|LKA/i.test(request)) put('adas.lane', true, '车道保持');
  }

  if (archetype === 'cluster') {
    const gear = request.match(/([PRND])\s*(?:挡|档)/i);
    if (gear) put('cluster.gear', gear[1].toUpperCase(), `挡位 ${gear[1]}`);
  }

  if (archetype === 'parking') {
    if (/找到|已找到/.test(request)) put('parking.status', '找到车位', '停车状态 已找到');
    else put('parking.status', '搜索中', '停车状态 搜索中');
    const nearest = request.match(/(?:最近|附近)\D{0,4}(\d{1,4})\s*(米|m)/);
    if (nearest) put('search.nearest', `${nearest[1]} ${nearest[2]}`, `最近车位 ${nearest[1]} ${nearest[2]}`);
    const count = request.match(/(\d{1,2})\s*(?:处|个)\s*(?:停车场|车位)?/);
    if (count) put('search.count', `${count[1]} 处`, `停车场 ${count[1]} 处`);
  }

  if (archetype === 'stargaze') {
    const direction = request.match(/东南|西南|东北|西北|正东|正西|正南|正北/);
    if (direction) put('stargaze.direction', `${direction[0]} · 银河中心`, `方位 ${direction[0]}`);
    const shower = request.match(/(双子座|英仙座|象限仪座|天琴座|猎户座)/);
    if (shower) put('stargaze.meteor', `${shower[1]}流星雨`, `流星雨 ${shower[1]}`);
    put('stargaze.title', '星空模式', '观星场景');
    put('stargaze.cover', '天窗已开 · 遮光帘 20%', '天窗与遮光帘');
  }

  if (variant === '2d') evidence.push('变体: 2D 平面地图');

  return {data, evidence, warnings};
}

export function parseIntent(request: string, options: IntentOptions = {}): IntentResult {
  const text = String(request ?? '').trim();
  const warnings: string[] = [];
  if (text.length < 4) warnings.push('输入过短：意图层只能按原型默认值出画面，建议补充场景/数值/操作对象');

  const archetype = archetypeFromRequest(text);
  const variant: HmiVariant = options.variant ?? variantFromRequest(text, '3d');
  const baseSlots = ARCHETYPES[archetype]?.slots ?? ARCHETYPES.navigation.slots;
  const override = slotOverrides(text, baseSlots);

  const extracted = extractData(text, archetype, variant);
  const facts = factsToData(options.facts);

  const slots: Partial<Record<SlotName, SceneSlotValue>> = {};
  for (const slot of override.slots) slots[slot] = slotValue(slot, variant);

  const data: Record<string, unknown> = {...extracted.data};
  for (const [key, value] of Object.entries(facts.data)) {
    const current = data[key];
    data[key] = isObject(value) && isObject(current) ? {...current, ...value} : value;
  }

  const evidence = [...override.evidence, ...extracted.evidence, ...facts.evidence];
  const warningsAll = [...warnings, ...extracted.warnings, ...facts.warnings];

  const confidence = Math.round(Math.min(0.95, 0.45 + 0.08 * evidence.length + (archetype !== 'navigation' ? 0.1 : 0)) * 100) / 100;

  const spec: SceneSpec = {
    version: 'scene-v1',
    archetype,
    surface: options.surface ?? (archetype === 'cluster' ? 'cluster' : 'center'),
    canvas: options.canvas ?? {width: 1920, height: 1200},
    variant,
    slots,
    data,
    locale: 'zh-CN',
    source: {request: text, confidence, evidence},
  };

  return {spec, confidence, evidence, warnings: warningsAll};
}

/** 「输入 → 画面」链路的可解释摘要，CLI / 控制台可以直接展示。 */
export function intentSummary(result: IntentResult): Record<string, unknown> {
  return {
    archetype: result.spec.archetype,
    confidence: Number(result.confidence.toFixed(2)),
    evidence: result.evidence,
    warnings: result.warnings,
  };
}