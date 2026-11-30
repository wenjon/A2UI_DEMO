import type {HmiVariant} from './hmi-registry.ts';

/**
 * 局部按钮的「预生成子界面」目录。
 *
 * 响应原则（用户口述）：任何被看到的局部按钮，点击后都应该立刻有界面出来，
 * 而不是点了没反应。所以每个会「打开另一个界面」的热区，在服务端就登记成一条
 * `root.childScenes`：主界面先出，端上再按顺序把子界面预取回来（建 surface 但不显示），
 * 点的时候只是把显示切过去，不再等生成。
 *
 * 只有两类动作：
 * - `OPENS_SCREEN`：点了换界面 —— 必须有对应子界面；
 * - `IN_PLACE`：就地改当前界面的读数（开关、调温、放大、下一条引导……）—— 不换界面。
 * 两边都没登记的动作名会被自检判 FAIL，保证「没有哪个按钮是无主的」。
 *
 * 深度是**两层**：这里给的是第一层（主界面上的局部按钮）。子界面自己再编译时同样会
 * 拿到一份清单（`childScenesOf` 对每一屏都用同一套规则），端上把「一级清单里没有的
 * key」当成第二层接着预取（如 `#media` 上的 `card-0`），二级界面不再下钻 ——
 * 端上策略在 `demo/src/App.tsx` 的 `fetchScene` / `startPrefetch`，服务端不碰 surfaceId。
 */

/** 点了会打开另一个界面的动作名。 */
export const OPENS_SCREEN: Record<string, string> = {
  open_media: 'media',
  open_phone: 'phone',
  open_vehicle_menu: 'vehicle',
  select_card: 'card',
  focus_route: 'route',
  exit_navigation: 'home',
};

/** 就地改读数的动作（含通用 toggle_* 前缀）。 */
export const IN_PLACE = new Set<string>([
  'next_instruction',
  'toggle_route_pause',
  'toggle_compass',
  'toggle_layers',
  'toggle_defrost',
  'toggle_heater',
  'toggle_seat_heat',
  'cycle_fan_level',
  'cycle_volume',
  'raise_temp',
  'zoom_in',
  'zoom_out',
  'recenter_map',
  'select_poi',
  'navigate_back',
  'prev_track',
  'next_track',
]);

/** 动作属于哪一类：`opens` / `inPlace` / 未登记（自检会报）。 */
export function actionKind(name: string): 'opens' | 'inPlace' | 'unknown' {
  if (name in OPENS_SCREEN) return 'opens';
  if (IN_PLACE.has(name) || name.startsWith('toggle_')) return 'inPlace';
  return 'unknown';
}

export type ChildScene = {
  /** 子界面的稳定名字，端上拿它拼 surfaceId（`<主 surfaceId>#<key>`）。 */
  key: string;
  label: string;
  /** 触发它的动作名。 */
  actions: string[];
  /** 触发它的热区 id（服务端知道精确的热区，端上按 id 匹配最准）。 */
  hotspots: string[];
  /** 端上预取时直接调 `GET /api/hmi/scene?prompt=…&script=…`。 */
  prompt: string;
  script: string;
};

type Parent = {
  variant: HmiVariant;
  /** 父场景的数据模型，用来让子界面继承温度 / 卡内容这类读数。 */
  data: Record<string, unknown>;
};

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function num(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const digits = String(value ?? '').replace(/[^\d.-]/g, '');
  const parsed = digits ? Number.parseFloat(digits) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 父场景里第 index 张卡（CARD 块写的标题/正文）。 */
function cardOf(data: Record<string, unknown>, index: number): {title: string; body: string} {
  const cards = Array.isArray(data.cards) ? (data.cards as Record<string, unknown>[]) : [];
  const card = cards[index] ?? cards[0] ?? {};
  return {title: str(card.title, '卡片详情'), body: str(card.body, '这里是这张卡的详细内容')};
}

const STATS = {
  media: {speed: 62, clock: '21:47'},
  phone: {speed: 0, clock: '21:48'},
  vehicle: {speed: 0, clock: '21:49'},
  card: {speed: 42, clock: '21:50'},
  route: {speed: 45, clock: '21:51'},
  home: {speed: 0, clock: '21:52'},
} as const;

type Key = keyof typeof STATS;

/**
 * 子界面的块脚本。三条规矩：
 * 1. 第一行 `SCREEN` 带上父场景的变体（2D 屏的子界面也得是 2D，不能是最省事的 3D）；
 * 2. 每张子界面都是一张完整车机画面（状态栏 + 地图 + 车控栏 + 内容卡），不是一块浮层；
 * 3. 子界面里不再登记新子界面：它的车控栏按钮是就地读数，点媒体/电话/车辆这类会「开界面」的图标，
 *    运行时按同级切换处理（切到主界面已经预取好的那一张），所以只有一层，不会再长第三层。
 */
function scriptFor(key: Key, parent: Parent, context: Record<string, unknown> = {}): string {
  const screen = parent.variant === '2d' ? '2d' : '3d';
  const stats = STATS[key];
  const head = [`SCREEN ${screen} ${key === 'vehicle' ? 'climate' : 'media'}`, `SPEED ${stats.speed}`, `STATUS ${stats.clock}`];
  const volume = ['CONTROL volume cycle_volume 音量'];

  switch (key) {
    case 'media': {
      return [
        ...head,
        'CARD 正在播放 夜航 · 港口电台 FM 92.1 · 2:14 / 4:38',
        'CARD 播放列表 夜航 / 港口电台 / 晚风（3 首）',
        ...volume,
      ].join('\n');
    }
    case 'phone': {
      return [
        ...head,
        'CARD 正在通话 妈妈 · 00:42',
        'CARD 通话记录 妈妈 09:12 · 同事 昨天 · 4S 店 周一',
        ...volume,
      ].join('\n');
    }
    case 'vehicle': {
      const climate = (parent.data.climate ?? {}) as Record<string, unknown>;
      return [
        ...head,
        `CARD 座舱状态 主驾 ${str(climate.driver, '22°')} · 副驾 ${str(climate.passenger, '24°')} · 风量 ${str(climate.fan, '2 档')}`,
        'CARD 车辆状态 车速 0 km/h · 电量 62% · 胎压正常',
        'CONTROL defrost toggle_defrost 除霜',
        'CONTROL heater toggle_heater 加热',
        'CONTROL seat-driver toggle_seat_heat 主驾座椅',
        ...volume,
      ].join('\n');
    }
    case 'card': {
      const card = cardOf(parent.data, num(context.card, 0));
      return [
        ...head,
        `CARD ${card.title} ${card.body}`,
        'CARD 相关内容 附近的充电站 · 停车场 · 服务区',
      ].join('\n');
    }
    case 'route': {
      const route = (parent.data.route ?? {}) as Record<string, unknown>;
      // 导航中原型没有 hud 槽位，写 CARD 会被编译器「自动加回」并记一条告警；全程视图靠路线条上的剩余量就够了。
      return [
        'SCREEN ' + screen + ' navigation',
        'SPEED ' + stats.speed,
        `STATUS ${stats.clock}`,
        'NAV 268米后 进入 世纪大道西辅路',
        `ROUTE ${str(route.distance, '8')} ${str(route.time, '19')}`,
      ].join('\n');
    }
    case 'home':
    default: {
      return [
        ...head,
        'CARD 首页 导航已退出 · 点地图上的车位或媒体图标继续',
        'CARD 常用 家 · 公司 · 充电站',
        ...volume,
      ].join('\n');
    }
  }
}

const LABELS: Record<string, string> = {
  media: '媒体播放',
  phone: '电话',
  vehicle: '车辆与座舱',
  card: '卡片详情',
  route: '全程路线',
  home: '首页',
};

const PROMPTS: Record<string, string> = {
  media: '媒体播放界面：正在播放的歌、播放列表，底部车控栏可调音量',
  phone: '电话界面：当前通话与通话记录',
  vehicle: '车辆与座舱界面：座舱温度、车辆状态，能开除霜 / 加热 / 座椅加热',
  card: '卡片详情界面：把这张卡的内容展开，并给几条相关内容',
  route: '全程路线界面：整条路线、剩余距离与时间、沿途提示',
  home: '首页：导航已退出，地图 + 常用入口',
};

/**
 * 扫一遍组装好的组件，把每个「会打开界面」的热区登记成子界面。
 * 同一个 key 只登记一条（多个热区可以指向同一个子界面，`hotspots` 里都记上）。
 */
export function childScenesOf(
  components: Record<string, unknown>[],
  parent: Parent,
): ChildScene[] {
  const byKey = new Map<string, ChildScene>();
  for (const component of components) {
    if (component.component !== 'HmiHotspot') continue;
    const event = (component.action as {event?: {name?: unknown; context?: Record<string, unknown>}} | undefined)?.event;
    const name = event?.name;
    if (typeof name !== 'string') continue;
    const opened = OPENS_SCREEN[name];
    if (!opened) continue;
    // 卡片详情按卡片各开一张：每张卡都是一个独立的局部按钮，点哪张看哪张。
    const isCard = opened === 'card';
    const cardIndex = isCard ? num(event?.context?.card, 0) : 0;
    const key = isCard ? `card-${cardIndex}` : opened;
    const existing = byKey.get(key);
    const id = str(component.id);
    if (existing) {
      if (id && !existing.hotspots.includes(id)) existing.hotspots.push(id);
      if (!existing.actions.includes(name)) existing.actions.push(name);
      continue;
    }
    byKey.set(key as Key, {
      key,
      label: isCard ? cardOf(parent.data, cardIndex).title : LABELS[opened as Key],
      actions: [name],
      hotspots: id ? [id] : [],
      prompt: isCard ? `卡片详情：${cardOf(parent.data, cardIndex).title}` : PROMPTS[opened as Key],
      script: scriptFor(opened as Key, parent, event?.context ?? {}),
    });
  }
  return [...byKey.values()];
}
