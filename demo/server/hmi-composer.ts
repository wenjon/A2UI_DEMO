import {
  assetBox,
  getHmiRegistry,
  glyphAsset,
  hmiAsset,
  hmiAssetSlot,
  hmiAssetsOfGroup,
  hmiSlot,
  type HmiAssetEntry,
  type HmiVariant,
} from './hmi-registry.ts';
import {
  ARCHETYPES,
  SLOT_ORDER,
  controlKeys,
  statusIconKeys,
  type SlotName,
} from './hmi-archetypes.ts';

/**
 * 部件级组装：挂件不再是一整块烧死的 SVG，而是「底板 + 独立图标 + 活文字 + 热区」的组合，
 * 坐标全部来自注册表（槽位 rect、拆解部件的实测 rect）。
 */

export type ComposedComponent = Record<string, unknown>;

export type ComposeContext = {
  variant: HmiVariant;
  archetype: string;
  data: Record<string, unknown>;
  states: Record<string, boolean | number>;
  warnings: string[];
  usedSlots: Set<SlotName>;
  hiddenAssets: Set<string>;
  nextId: (prefix: string) => string;
};

/** 拆解部件（group=parts），按语义名查找。找不到本变体就返回 undefined，MUST NOT 借用对立变体。 */
export function part(variant: HmiVariant, name: string): HmiAssetEntry | undefined {
  return hmiAsset(`${variant}-${name}`);
}

export function partsIn(slot: SlotName, variant: HmiVariant): HmiAssetEntry[] {
  return hmiAssetsOfGroup('parts', variant).filter(entry => hmiAssetSlot(entry.key) === slot);
}

function assetComponent(
  ctx: ComposeContext,
  entry: HmiAssetEntry,
  prefix: string,
  extra: Record<string, unknown> = {},
): ComposedComponent {
  const box = assetBox(entry);
  ctx.hiddenAssets.add(entry.key);
  return {
    id: ctx.nextId(prefix),
    component: 'HmiAsset',
    asset: entry.key,
    variant: ctx.variant,
    x: box.left,
    y: box.top,
    width: box.width,
    height: box.height,
    ...extra,
  };
}

/**
 * 2D 原稿里有几处是浅色底（白色控制栏、白色速度表、浅色地图上的状态栏），
 * 那些位置默认白字会糊掉，文字改成原稿的深色；导航卡 / 剩余条 / HUD 卡在 2D 原稿里
 * 同样是深色底白字，所以不动。3D 一律不传 color，产物与改动前逐字节相同。
 */
const INK_2D = '#22303F';
const GAUGE_INK_2D = '#2180FF';

function textComponent(
  ctx: ComposeContext,
  spec: {path?: string; x: number; y: number; size: number; align?: 'left' | 'center' | 'right'; font?: 'cn' | 'num'; literal?: string; color?: string; width?: number},
  prefix = 'text',
): ComposedComponent {
  return {
    id: ctx.nextId(prefix),
    component: 'HmiText',
    text: spec.literal ?? {path: spec.path},
    x: spec.x,
    y: spec.y,
    size: spec.size,
    ...(spec.width !== undefined ? {width: spec.width} : {}),
    ...(spec.align ? {align: spec.align} : {}),
    ...(spec.font ? {font: spec.font} : {}),
    ...(spec.color ? {color: spec.color} : {}),
    variant: ctx.variant,
  };
}

function hotspotComponent(
  ctx: ComposeContext,
  spec: {x: number; y: number; width: number; height: number; action: string; state?: string; label?: string; context?: Record<string, unknown>},
): ComposedComponent {
  const component: ComposedComponent = {
    id: ctx.nextId('hot'),
    component: 'HmiHotspot',
    x: spec.x,
    y: spec.y,
    width: spec.width,
    height: spec.height,
    action: {event: {name: spec.action, context: spec.context ?? {}}},
    variant: ctx.variant,
  };
  if (spec.state) component.bind = {path: `/state/${spec.state}`};
  if (spec.label) component.label = spec.label;
  return component;
}

function panelComponent(
  ctx: ComposeContext,
  spec: {x: number; y: number; width: number; height: number; fill?: string; radius?: number; border?: string},
): ComposedComponent {
  return {
    id: ctx.nextId('panel'),
    component: 'HmiPanel',
    variant: ctx.variant,
    x: spec.x,
    y: spec.y,
    width: spec.width,
    height: spec.height,
    fill: spec.fill ?? '#0B1220',
    radius: spec.radius ?? 18,
    ...(spec.border ? {border: spec.border} : {}),
  };
}

function slotRect(name: SlotName) {
  const slot = hmiSlot(name);
  return slot ? slot.rect : {x: 0, y: 0, width: 0, height: 0};
}

function capacityOf(name: SlotName, requested: number): number {
  const capacity = hmiSlot(name)?.capacity ?? 99;
  if (requested > capacity) {
    return capacity;
  }
  return requested;
}

/** 状态栏：4 个图标 + 活时钟文字。 */
function composeStatus(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const icons = statusIconKeys().filter(key => key !== 'clock');
  for (const key of icons) {
    const entry = glyphAsset(key, ctx.variant);
    if (entry) out.push(assetComponent(ctx, entry, 'icon'));
  }
  const clock = hmiAsset('clock');
  const box = clock ? assetBox(clock) : {left: 403, top: 36, width: 142, height: 34};
  const existing = (ctx.data.status as Record<string, unknown> | undefined) ?? {};
  ctx.data.status = {...existing, text: existing.text ?? '10:21'};
  out.push(
    textComponent(
      ctx,
      {
        path: '/status/text',
        x: box.left,
        y: box.top,
        size: 26,
        align: 'center',
        font: 'num',
        color: ctx.variant === '2d' ? INK_2D : undefined,
      },
      'text',
    ),
  );
  return out;
}

/** 导航卡：底板 + 转向图标 + 三行活文字 + 整卡热区。 */
function composeNav(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const plate = hmiAsset(`nav-instruction-card-${ctx.variant}-plate`) ?? hmiAsset(`nav-instruction-card-${ctx.variant}`);
  if (plate) out.push(assetComponent(ctx, plate, 'plate'));

  const icon = part(ctx.variant, 'nav-turn-icon');
  if (icon) out.push(assetComponent(ctx, icon, 'icon'));

  const texts = [
    {path: '/nav/distance', x: 308, y: 152, size: 44, font: 'num' as const},
    {path: '/nav/label', x: 467, y: 182, size: 40, font: 'cn' as const},
    {path: '/nav/road', x: 308, y: 226, size: 30, font: 'cn' as const},
  ];
  for (const spec of texts) out.push(textComponent(ctx, spec));

  const rect = slotRect('nav');
  out.push(
    hotspotComponent(ctx, {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      action: 'next_instruction',
      label: '下一条引导',
    }),
  );
  return out;
}

/** 路线条：底板（无烧死文字）+ 7 段活文字 + 暂停/退出热区。 */
function composeRoute(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const bar = part(ctx.variant, 'route-bar') ?? hmiAsset(`route-info-bar-${ctx.variant}-plate`);
  if (bar) out.push(assetComponent(ctx, bar, 'plate'));

  const texts: {path?: string; literal?: string; x: number; y: number; size: number; font: 'cn' | 'num'}[] = [
    {literal: '剩余', x: 136, y: 362, size: 24, font: 'cn'},
    {path: '/route/distance', x: 206, y: 357, size: 30, font: 'num'},
    {literal: '公里', x: 244, y: 362, size: 24, font: 'cn'},
    {path: '/route/time', x: 306, y: 357, size: 30, font: 'num'},
    {literal: '分钟', x: 344, y: 362, size: 24, font: 'cn'},
    {path: '/route/action', x: 416, y: 362, size: 24, font: 'cn'},
  ];
  ctx.data.route = {...(ctx.data.route as object | undefined), action: '暂停'};
  for (const spec of texts) {
    out.push(
      textComponent(ctx, {
        path: spec.path ?? '/route/action',
        literal: spec.literal,
        x: spec.x,
        y: spec.y,
        size: spec.size,
        font: spec.font,
      }),
    );
  }

  out.push(
    hotspotComponent(ctx, {
      x: 410,
      y: 352,
      width: 64,
      height: 48,
      action: 'toggle_route_pause',
      state: 'routePause',
      label: '暂停',
      context: {field: '/route/action', on: '继续', off: '暂停'},
    }),
  );
  out.push(
    hotspotComponent(ctx, {x: 492, y: 352, width: 64, height: 48, action: 'exit_navigation', label: '退出'}),
  );
  return out;
}

/** 时速表：描边底板 + 大字数值 + 单位。 */
function composeGauge(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const plate = hmiAsset(`speedometer-${ctx.variant}-plate`) ?? hmiAsset(`speedometer-${ctx.variant}`);
  if (plate) out.push(assetComponent(ctx, plate, 'plate'));
  const gaugeInk = ctx.variant === '2d' ? GAUGE_INK_2D : undefined;
  out.push(textComponent(ctx, {path: '/speed', x: 120, y: 458, size: 46, font: 'num', color: gaugeInk}));
  out.push(textComponent(ctx, {literal: 'KM/H', path: '/speed', x: 120, y: 512, size: 22, font: 'num', color: gaugeInk}));
  return out;
}

/** 地图按钮组：合成图保留外观，但每个按钮有独立热区（从槽位几何推出）。 */
function composeButtons(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const composite = hmiAsset(`map-buttons-${ctx.variant}`);
  const rect = slotRect('buttons');
  if (composite) out.push(assetComponent(ctx, composite, 'asset'));
  const names = ['toggle_compass', 'toggle_layers', 'recenter_map'];
  const labels = ['指北针', '图层', '回车位置'];
  const count = capacityOf('buttons', 3);
  for (let index = 0; index < count; index += 1) {
    out.push(
      hotspotComponent(ctx, {
        x: rect.x,
        y: rect.y + index * 80,
        width: rect.width,
        height: 60,
        action: names[index],
        state: names[index],
        label: labels[index],
        context: {button: index + 1},
      }),
    );
  }
  return out;
}

function composeZoom(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const composite = hmiAsset(`zoom-control-${ctx.variant}`);
  const rect = slotRect('zoom');
  if (composite) out.push(assetComponent(ctx, composite, 'asset'));
  const count = capacityOf('zoom', 2);
  const specs = [
    {action: 'zoom_in', label: '放大', delta: 1},
    {action: 'zoom_out', label: '缩小', delta: -1},
  ];
  for (let index = 0; index < count && index < specs.length; index += 1) {
    out.push(
      hotspotComponent(ctx, {
        x: rect.x,
        y: rect.y + index * 60,
        width: rect.width,
        height: 60,
        action: specs[index].action,
        label: specs[index].label,
        context: {delta: specs[index].delta},
      }),
    );
  }
  return out;
}

function composeProgress(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const composite = hmiAsset(`route-progress-${ctx.variant}`);
  if (composite) out.push(assetComponent(ctx, composite, 'asset'));
  const rect = slotRect('progress');
  // 进度条整条都是「查看全程」的热区（原来只盖住顶部 120px，下面 565px 点了没反应）。
  // 原稿条宽 36，低于车载 44 的最小可点宽度：热区左右各放宽到 44，仍以进度条中线对齐。
  const hitWidth = Math.max(44, rect.width);
  out.push(
    hotspotComponent(ctx, {
      x: Math.round(rect.x + rect.width / 2 - hitWidth / 2),
      y: rect.y,
      width: hitWidth,
      height: rect.height,
      action: 'focus_route',
      label: '查看全程',
    }),
  );
  return out;
}

/** 车控栏：底板换成面板，11 个控件用拆解部件，温度/风量是活文字，每个控件都是热区。 */
function composeDash(ctx: ComposeContext, options: {showCompositeBar?: boolean} = {}): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const rect = slotRect('dash');

  if (options.showCompositeBar) {
    const composite = hmiAsset(`control-bar-${ctx.variant}`);
    if (composite) out.push(assetComponent(ctx, composite, 'asset'));
  } else {
    out.push(
      panelComponent(ctx, {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        // 2D 原稿的控制栏是白底深色图标；沿用 3D 的深色底会把拆出来的字形糊掉。
        fill: ctx.variant === '2d' ? 'rgba(250,251,253,0.94)' : 'rgba(8,14,24,0.86)',
        radius: 0,
      }),
    );
  }

  const liveTexts: Record<string, {path: string; literal?: string; x: number; y: number; size: number; font: 'cn' | 'num'}> = {
    'temp-driver': {path: '/climate/driver', x: 777, y: 1119, size: 30, font: 'num'},
    'temp-passenger': {path: '/climate/passenger', x: 1075, y: 1119, size: 30, font: 'num'},
    'fan-level': {path: '/climate/fan', x: 931, y: 1106, size: 26, font: 'cn'},
  };

  const actions: Record<string, {action: string; state?: string; label: string; context?: Record<string, unknown>}> = {
    'vehicle-model3': {action: 'open_vehicle_menu', label: '车辆'},
    defrost: {action: 'toggle_defrost', state: 'defrost', label: '除霜'},
    heater: {action: 'toggle_heater', state: 'heater', label: '加热'},
    'seat-driver': {action: 'toggle_seat_heat', state: 'seatDriver', label: '主驾座椅'},
    'seat-passenger': {action: 'toggle_seat_heat', state: 'seatPassenger', label: '副驾座椅', context: {side: 'passenger'}},
    'fan-level': {action: 'cycle_fan_level', state: 'fan', label: '风量', context: {max: 4}},
    'temp-driver': {action: 'raise_temp', state: 'tempDriver', label: '主驾温度', context: {side: 'driver', delta: 1}},
    'temp-passenger': {action: 'raise_temp', state: 'tempPassenger', label: '副驾温度', context: {side: 'passenger', delta: 1}},
    music: {action: 'open_media', state: 'media', label: '媒体'},
    phone: {action: 'open_phone', label: '电话'},
    volume: {action: 'cycle_volume', state: 'volume', label: '音量', context: {max: 100}},
  };

  const keys = controlKeys();
  const budget = capacityOf('dash', keys.length);
  let placed = 0;
  for (const key of keys) {
    if (placed >= budget) {
      ctx.warnings.push(`dash 槽位容量 ${budget} 已满，控件“${key}”未放置`);
      continue;
    }
    placed += 1;
    const entry = hmiAsset(key);
    if (!entry) continue;
    const live = liveTexts[key];
    if (live && !options.showCompositeBar) {
      out.push(textComponent(ctx, {...live, color: ctx.variant === '2d' ? INK_2D : undefined}, 'dashText'));
    } else if (!live) {
      // 可见字形按变体取（2D 画面用 2D 字形），触控盒仍用语义控件那条 rect。
      out.push(assetComponent(ctx, glyphAsset(key, ctx.variant) ?? entry, 'ctl'));
    }
    const action = actions[key];
    if (!action) continue;
    const box = assetBox(entry);
    const hitWidth = Math.max(56, box.width + 16);
    const hitHeight = Math.max(56, box.height + 16);
    const design = getHmiRegistry().design;
    // 底部控件的热区比字形大一圈，原来会探出画布 4px；夹回设计空间内。
    const hitX = Math.max(0, Math.min(design.width - hitWidth, Math.round(box.left + box.width / 2 - hitWidth / 2)));
    const hitY = Math.max(0, Math.min(design.height - hitHeight, Math.round(box.top + box.height / 2 - hitHeight / 2)));
    out.push(
      hotspotComponent(ctx, {
        x: hitX,
        y: hitY,
        width: hitWidth,
        height: hitHeight,
        action: action.action,
        state: action.state,
        label: action.label,
        context: action.context,
      }),
    );
  }
  return out;
}

/** HUD 卡：面板 + 标题 + 正文（内容来自数据模型，可被后续 updateDataModel 改）。 */
function composeHud(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const rect = slotRect('hud');
  const cards = (ctx.data.cards as {title: string; body: string; group: string}[]) ?? [];
  if (!cards.length) return out;

  const budget = capacityOf('hud', cards.length);
  // 超过槽位容量（6）的卡不能悄悄消失：留一条告警，端上 / 日志都看得见。
  if (cards.length > budget) {
    ctx.warnings.push(`HUD 卡 ${cards.length} 张超过槽位容量 ${budget}，多出的 ${cards.length - budget} 张没画`);
  }
  const gap = 16;
  // 高度按「实际要画的卡数」均分可用空间（原来把分母夹在 3，卡数 ≥4 时高度不缩，卡片会排到槽外）。
  const height = Math.min(150, Math.floor((rect.height - (budget - 1) * gap) / budget));
  const titleSize = height >= 120 ? 34 : height >= 80 ? 28 : 26;
  const bodySize = height >= 120 ? 24 : height >= 60 ? 18 : 16;
  const titleOffset = height >= 120 ? 22 : 16;
  const bodyOffset = height >= 120 ? 68 : height >= 80 ? 52 : 42;
  // 放得下才画：标题行 + 正文行 + 上下留白。原来固定「高度 ≥80 才画正文」，
  // 71 高的卡明明装得下却被丢掉，正文就无声消失了。
  const showBody = titleOffset + titleSize + 4 + bodySize + 6 <= height;
  if (!showBody) {
    ctx.warnings.push(`HUD ${budget} 张卡每张只有 ${height} 高，标题加正文放不下，只画标题`);
  }
  cards.slice(0, budget).forEach((card, index) => {
    const top = rect.y + index * (height + gap);
    out.push(
      panelComponent(ctx, {
        x: rect.x,
        y: top,
        width: Math.min(rect.width, 520),
        height,
        fill: 'rgba(10,18,30,0.78)',
        radius: 22,
        border: 'rgba(120,180,255,0.28)',
      }),
    );
    out.push(
      // 卡片文字绑到数据模型，不写死：一次 updateDataModel 就能换掉卡内容。
      textComponent(ctx, {path: `/cards/${index}/title`, x: rect.x + 28, y: top + titleOffset, size: titleSize, font: 'cn'}, 'cardText'),
    );
    if (showBody) {
      out.push(
        textComponent(ctx, {path: `/cards/${index}/body`, x: rect.x + 28, y: top + bodyOffset, size: bodySize, font: 'cn'}, 'cardText'),
      );
    }
    out.push(
      hotspotComponent(ctx, {
        x: rect.x,
        y: top,
        width: Math.min(rect.width, 520),
        height,
        action: 'select_card',
        label: card.title,
        context: {card: index, group: card.group ?? 'hud'},
      }),
    );
  });
  return out;
}

/**
 * 播放器：独立的一屏。`player` 槽先铺满整屏底板，把导航地图整个盖住——
 * 播放界面不该长在地图上。左上是封面（圆角底 + 黑胶圆 + 音符），右侧是曲目、
 * 进度、播放控制，下面三行播放列表；状态栏和车控栏由各自的槽画在最上层。
 */
function composePlayer(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const media = (ctx.data.media ?? {}) as Record<string, unknown>;
  const playlist = Array.isArray(media.playlist) ? (media.playlist as Record<string, unknown>[]) : [];
  const ink = '#F4F8FF';
  const muted = '#8FA6C6';

  // 整屏底（不透明），顺便把地图那层挡住。
  out.push(panelComponent(ctx, {x: 0, y: 0, width: 1920, height: 1200, fill: '#060A14', radius: 0}));

  // 封面：圆角方块 + 黑胶圆 + 音符图标。
  out.push(
    panelComponent(ctx, {
      x: 120,
      y: 216,
      width: 460,
      height: 460,
      fill: '#13233D',
      radius: 28,
      border: 'rgba(96,150,255,0.35)',
    }),
  );
  out.push(panelComponent(ctx, {x: 170, y: 266, width: 360, height: 360, fill: '#0B1526', radius: 180}));
  out.push(panelComponent(ctx, {x: 260, y: 356, width: 180, height: 180, fill: '#1B2E4E', radius: 90}));
  // 封面中间的音符用文字画：注册表里没有封面素材，白色 ♪ 比深色图标按钮干净。
  out.push(textComponent(ctx, {literal: '♪', x: 260, y: 366, width: 180, size: 120, align: 'center', font: 'num', color: 'rgba(255,255,255,0.82)'}));
  out.push(textComponent(ctx, {path: '/media/album', x: 120, y: 706, size: 24, align: 'center', font: 'cn', color: muted}));

  // 右侧曲目信息。
  out.push(textComponent(ctx, {literal: '正在播放', x: 680, y: 210, size: 20, font: 'cn', color: '#7E93B4'}));
  out.push(textComponent(ctx, {path: '/media/title', x: 680, y: 244, size: 60, font: 'cn', color: ink}));
  out.push(textComponent(ctx, {path: '/media/artist', x: 682, y: 328, size: 26, font: 'cn', color: '#9FB4D4'}));

  // 进度条：整条轨道 + 已播部分（宽度按默认 2:14 / 4:38 定，端上改读数不挪条）。
  out.push(panelComponent(ctx, {x: 680, y: 402, width: 940, height: 6, fill: '#243550', radius: 3}));
  out.push(panelComponent(ctx, {x: 680, y: 402, width: 470, height: 6, fill: '#5B9BFF', radius: 3}));
  out.push(textComponent(ctx, {path: '/media/position', x: 680, y: 424, size: 22, font: 'num', color: '#B7C7DE'}));

  // 播放控制：上一首 / 播放 / 下一首，圆形按钮 + 中文标签。
  out.push(panelComponent(ctx, {x: 680, y: 500, width: 76, height: 76, fill: 'rgba(255,255,255,0.06)', radius: 38, border: 'rgba(140,170,220,0.28)'}));
  out.push(panelComponent(ctx, {x: 780, y: 486, width: 104, height: 104, fill: '#3D7BFF', radius: 52}));
  out.push(panelComponent(ctx, {x: 908, y: 500, width: 76, height: 76, fill: 'rgba(255,255,255,0.06)', radius: 38, border: 'rgba(140,170,220,0.28)'}));
  out.push(textComponent(ctx, {literal: '‹', x: 680, y: 508, width: 76, size: 44, align: 'center', font: 'num', color: ink}));
  out.push(textComponent(ctx, {literal: '▶', x: 780, y: 504, width: 104, size: 42, align: 'center', font: 'num', color: '#FFFFFF'}));
  out.push(textComponent(ctx, {literal: '›', x: 908, y: 508, width: 76, size: 44, align: 'center', font: 'num', color: ink}));

  // 播放列表：三行，第一行是当前曲目（底色更亮）。
  out.push(textComponent(ctx, {literal: '播放列表', x: 680, y: 704, size: 24, font: 'cn', color: muted}));
  playlist.slice(0, 3).forEach((_, index) => {
    const top = 744 + index * 96;
    out.push(
      panelComponent(ctx, {
        x: 680,
        y: top,
        width: 1080,
        height: 84,
        fill: index === 0 ? 'rgba(61,123,255,0.16)' : 'rgba(255,255,255,0.045)',
        radius: 18,
        border: index === 0 ? 'rgba(91,155,255,0.45)' : 'rgba(120,160,220,0.18)',
      }),
    );
    out.push(textComponent(ctx, {literal: String(index + 1), x: 700, y: top + 28, size: 22, font: 'num', color: index === 0 ? '#8FB8FF' : muted}));
    out.push(textComponent(ctx, {path: `/media/playlist/${index}/title`, x: 750, y: top + 16, size: 26, font: 'cn', color: ink}));
    out.push(textComponent(ctx, {path: `/media/playlist/${index}/artist`, x: 750, y: top + 48, size: 20, font: 'cn', color: muted}));
    out.push(textComponent(ctx, {path: `/media/playlist/${index}/duration`, x: 1640, y: top + 28, width: 100, size: 20, align: 'right', font: 'num', color: muted}));
  });

  // 控制热区没有素材，只占几何：图标是上面画好的圆和字，点下去是就地读数。
  out.push(hotspotComponent(ctx, {x: 680, y: 500, width: 76, height: 76, action: 'prev_track', label: '上一首'}));
  out.push(hotspotComponent(ctx, {x: 780, y: 486, width: 104, height: 104, action: 'toggle_play', state: 'playing', label: '播放'}));
  out.push(hotspotComponent(ctx, {x: 908, y: 500, width: 76, height: 76, action: 'next_track', label: '下一首'}));
  return out;
}

/**
 * 整屏舞台（游戏 / 仪表）：先铺一层不透明底把地图盖住，再按原型叠内容。
 * 仪表只铺底，时速表 / 状态栏 / 车控栏仍由各自槽位画在上面。
 */
function composeStage(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const fill =
    ctx.archetype === 'game' ? '#05070D'
      : ctx.archetype === 'stargaze' ? '#050914'
        : '#04060A';
  out.push(panelComponent(ctx, {x: 0, y: 0, width: 1920, height: 1200, fill, radius: 0}));
  if (ctx.archetype === 'stargaze') {
    // 夜空底板必须先铺上：直接 return composeStargaze 会把这层 fill 丢掉，透出地图。
    out.push(...composeStargaze(ctx));
    return out;
  }
  if (ctx.archetype !== 'game') return out;

  const game = (ctx.data.game ?? {}) as Record<string, unknown>;
  out.push(textComponent(ctx, {literal: '游戏模式', x: 120, y: 64, size: 24, font: 'cn', color: '#7E93B4'}));
  out.push(textComponent(ctx, {path: '/game/title', x: 120, y: 100, size: 46, font: 'cn', color: '#F4F8FF'}));
  out.push(textComponent(ctx, {path: '/game/hint', x: 120, y: 176, size: 20, font: 'cn', color: '#8FA6C6'}));

  out.push(panelComponent(ctx, {x: 120, y: 232, width: 340, height: 150, fill: 'rgba(61,123,255,0.12)', radius: 22, border: 'rgba(91,155,255,0.35)'}));
  out.push(textComponent(ctx, {literal: '本局得分', x: 148, y: 256, size: 20, font: 'cn', color: '#8FB8FF'}));
  out.push(textComponent(ctx, {path: '/game/score', x: 148, y: 288, size: 64, font: 'num', color: '#FFFFFF'}));
  out.push(panelComponent(ctx, {x: 480, y: 232, width: 320, height: 150, fill: 'rgba(255,255,255,0.05)', radius: 22, border: 'rgba(140,170,220,0.22)'}));
  out.push(textComponent(ctx, {literal: '最高分', x: 508, y: 256, size: 20, font: 'cn', color: '#9FB4D4'}));
  out.push(textComponent(ctx, {path: '/game/best', x: 508, y: 292, size: 44, font: 'num', color: '#DCE7F8'}));

  // 游戏画面：纯色底板 + 三条车道 + 玩家车辆 + 前方障碍。
  out.push(panelComponent(ctx, {x: 600, y: 380, width: 1200, height: 620, fill: '#0B1322', radius: 28, border: 'rgba(96,150,255,0.28)'}));
  for (const x of [860, 1100, 1340]) {
    out.push(panelComponent(ctx, {x, y: 420, width: 6, height: 520, fill: 'rgba(120,170,240,0.22)', radius: 3}));
  }
  out.push(panelComponent(ctx, {x: 1006, y: 900, width: 180, height: 72, fill: '#3D7BFF', radius: 16}));
  out.push(textComponent(ctx, {literal: '▲', x: 1006, y: 916, width: 180, size: 34, align: 'center', font: 'num', color: '#FFFFFF'}));
  out.push(panelComponent(ctx, {x: 900, y: 560, width: 90, height: 90, fill: 'rgba(255,92,92,0.55)', radius: 14}));
  out.push(panelComponent(ctx, {x: 1160, y: 500, width: 90, height: 90, fill: 'rgba(255,196,92,0.5)', radius: 14}));

  // 右上：暂停 / 退出，热区都 ≥ 56。
  out.push(panelComponent(ctx, {x: 1600, y: 56, width: 120, height: 56, fill: 'rgba(255,255,255,0.08)', radius: 28}));
  out.push(textComponent(ctx, {literal: game.paused ? '继续' : '暂停', x: 1600, y: 68, width: 120, size: 22, align: 'center', font: 'cn', color: '#F4F8FF'}));
  out.push(hotspotComponent(ctx, {x: 1600, y: 56, width: 120, height: 56, action: 'toggle_game_pause', state: 'gamePaused', label: '暂停'}));
  out.push(panelComponent(ctx, {x: 1740, y: 56, width: 120, height: 56, fill: 'rgba(255,255,255,0.08)', radius: 28}));
  out.push(textComponent(ctx, {literal: '退出', x: 1740, y: 68, width: 120, size: 22, align: 'center', font: 'cn', color: '#F4F8FF'}));
  out.push(hotspotComponent(ctx, {x: 1740, y: 56, width: 120, height: 56, action: 'exit_game', label: '退出游戏'}));
  return out;
}

/** 观星：整屏夜空（星点 + 山脊剪影）+ 观测信息 + 天窗/遮光帘控制。 */
function composeStargaze(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];

  // 星点：确定性分布，只铺在车控栏以上；亮星用大字号，暗星用小点。
  const glyphs = ['·', '✦', '✧', '⋆'];
  for (let i = 0; i < 96; i += 1) {
    const bright = i % 11 === 0;
    out.push(textComponent(ctx, {
      literal: glyphs[i % glyphs.length],
      x: 36 + ((i * 137) % 1848),
      y: 60 + ((i * 79) % 880),
      size: bright ? 20 : (i % 3 === 0 ? 14 : 10),
      font: 'num',
      color: bright ? '#F2F7FF' : (i % 4 === 0 ? '#C6D8FF' : '#8CA4DC'),
    }));
  }

  // 山脊剪影压住底部，让星空像「从车窗往外看」。
  out.push(panelComponent(ctx, {x: 0, y: 958, width: 1920, height: 242, fill: '#02040A', radius: 0}));
  for (const [x, y, w] of [[0, 900, 260], [240, 928, 220], [440, 884, 210], [630, 936, 240], [860, 908, 180], [1030, 944, 300], [1320, 892, 210], [1510, 930, 250], [1740, 900, 180]]) {
    out.push(panelComponent(ctx, {x, y, width: w, height: 1200 - y, fill: '#01030A', radius: 6}));
  }

  // 月亮与光晕：夜空里唯一的暖白焦点。
  out.push(panelComponent(ctx, {x: 1444, y: 44, width: 272, height: 272, radius: 136, fill: 'rgba(150,180,255,0.035)'}));
  out.push(panelComponent(ctx, {x: 1478, y: 78, width: 204, height: 204, radius: 102, fill: 'rgba(190,212,255,0.05)'}));
  out.push(panelComponent(ctx, {x: 1532, y: 132, width: 96, height: 96, radius: 48, fill: '#E9F1FF'}));

  // 北斗七星：七颗亮星 + 虚点连线，让纯星点里有个能认出来的星座。
  const dipper: [number, number][] = [[960, 214], [1038, 246], [1116, 232], [1178, 296], [1156, 378], [1054, 410], [972, 378]];
  for (let i = 0; i < dipper.length; i += 1) {
    const [x, y] = dipper[i];
    out.push(textComponent(ctx, {literal: '✦', x, y, size: i % 2 ? 18 : 22, font: 'num', color: '#EAF2FF'}));
    if (i === 0) continue;
    const [px, py] = dipper[i - 1];
    for (let step = 1; step <= 4; step += 1) {
      const t = step / 5;
      out.push(textComponent(ctx, {literal: '·', x: Math.round(px + (x - px) * t), y: Math.round(py + (y - py) * t), size: 7, font: 'num', color: 'rgba(150,180,255,0.45)'}));
    }
  }

  out.push(textComponent(ctx, {literal: '观星模式', x: 120, y: 64, size: 24, font: 'cn', color: '#7E93B4'}));  out.push(textComponent(ctx, {path: '/stargaze/title', x: 120, y: 100, size: 46, font: 'cn', color: '#F4F8FF'}));
  out.push(textComponent(ctx, {path: '/stargaze/cover', x: 120, y: 176, size: 20, font: 'cn', color: '#8FA6C6'}));

  // 左：观测信息
  out.push(panelComponent(ctx, {x: 120, y: 288, width: 560, height: 360, fill: 'rgba(8,16,36,0.74)', radius: 28, border: 'rgba(120,160,255,0.28)'}));
  const rows: [string, string, number][] = [
    ['最佳时段', '/stargaze/window', 328],
    ['银河方位', '/stargaze/direction', 436],
    ['流星雨', '/stargaze/meteor', 544],
  ];
  for (const [label, path, y] of rows) {
    out.push(textComponent(ctx, {literal: label, x: 152, y, size: 20, font: 'cn', color: '#8FB8FF'}));
    out.push(textComponent(ctx, {path, x: 152, y: y + 34, size: 30, font: 'cn', color: '#E8F0FF'}));
  }

  // 右：今晚可见的星数 + 云量
  out.push(panelComponent(ctx, {x: 1280, y: 288, width: 520, height: 220, fill: 'rgba(10,20,44,0.78)', radius: 28, border: 'rgba(120,160,255,0.22)'}));
  out.push(textComponent(ctx, {literal: '今晚可见', x: 1312, y: 320, size: 20, font: 'cn', color: '#8FB8FF'}));
  out.push(textComponent(ctx, {path: '/stargaze/visible', x: 1312, y: 352, size: 64, font: 'num', color: '#FFFFFF'}));
  out.push(textComponent(ctx, {literal: '颗 · 6 等星以上', x: 1412, y: 386, size: 20, font: 'cn', color: '#9FB4D4'}));
  out.push(textComponent(ctx, {literal: '云量', x: 1312, y: 442, size: 20, font: 'cn', color: '#8FB8FF'}));
  out.push(textComponent(ctx, {path: '/stargaze/cloud', x: 1364, y: 438, size: 26, font: 'num', color: '#DCE7F8'}));

  // 底部：天窗 / 遮光帘 / 投影 / 退出（热区 220×56，文字水平垂直都居中）
  const controls: [string, string][] = [
    ['天窗全开', 'open_sunroof'],
    ['遮光帘 20%', 'dim_shade'],
    ['星空投影', 'star_projection'],
    ['关闭观星', 'exit_stargaze'],
  ];
  controls.forEach(([caption, action], index) => {
    const x = 484 + index * 244;
    out.push(panelComponent(ctx, {
      x, y: 990, width: 220, height: 56, radius: 28,
      fill: index === 0 ? 'rgba(61,123,255,0.22)' : 'rgba(255,255,255,0.06)',
      border: index === 0 ? 'rgba(91,155,255,0.4)' : undefined,
    }));
    out.push(textComponent(ctx, {literal: caption, x, y: 1004, width: 220, size: 22, align: 'center', font: 'cn', color: index === 0 ? '#DCE7F8' : '#F4F8FF'}));
    // 不要再给热区传 label：HmiHotspot 会把 label 画出来，和上面这行文字叠成双份。
    out.push(hotspotComponent(ctx, {x, y: 990, width: 220, height: 56, action}));
  });

  return out;
}

/** 小憩：整屏深色 + 倒计时卡 + 唤醒信息 + 延长 / 退出。 */
function composeRest(ctx: ComposeContext): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  const rest = (ctx.data.rest ?? {}) as Record<string, unknown>;
  out.push(panelComponent(ctx, {x: 0, y: 0, width: 1920, height: 1200, fill: '#07070E', radius: 0}));
  out.push(panelComponent(ctx, {x: 520, y: 300, width: 880, height: 460, fill: '#0D1220', radius: 32, border: 'rgba(120,150,220,0.22)'}));
  out.push(textComponent(ctx, {literal: '小憩模式', x: 560, y: 330, size: 26, font: 'cn', color: '#8FA6C6'}));
  out.push(textComponent(ctx, {path: '/rest/countdown', x: 520, y: 380, width: 880, size: 96, align: 'center', font: 'num', color: '#F4F8FF'}));
  out.push(textComponent(ctx, {literal: '后唤醒', x: 520, y: 510, width: 880, size: 22, align: 'center', font: 'cn', color: '#9FB4D4'}));
  out.push(textComponent(ctx, {path: '/rest/wake', x: 560, y: 552, size: 30, font: 'num', color: '#DCE7F8'}));
  out.push(textComponent(ctx, {literal: '靠背', x: 560, y: 620, size: 22, font: 'cn', color: '#9FB4D4'}));
  out.push(textComponent(ctx, {path: '/rest/seat', x: 620, y: 618, size: 26, font: 'num', color: '#F4F8FF'}));
  out.push(textComponent(ctx, {literal: '空调', x: 900, y: 620, size: 22, font: 'cn', color: '#9FB4D4'}));
  out.push(textComponent(ctx, {path: '/climate/driver', x: 960, y: 618, size: 26, font: 'num', color: '#F4F8FF'}));
  out.push(textComponent(ctx, {path: '/rest/note', x: 520, y: 692, width: 880, size: 20, align: 'center', font: 'cn', color: '#8FA6C6'}));

  out.push(panelComponent(ctx, {x: 760, y: 800, width: 180, height: 64, fill: 'rgba(61,123,255,0.2)', radius: 32, border: 'rgba(91,155,255,0.4)'}));
  out.push(textComponent(ctx, {literal: '延长 10 分钟', x: 760, y: 818, width: 180, size: 22, align: 'center', font: 'cn', color: '#DCE7F8'}));
  out.push(hotspotComponent(ctx, {x: 760, y: 800, width: 180, height: 64, action: 'extend_rest', context: {minutes: 10}, label: '延长小憩'}));
  out.push(panelComponent(ctx, {x: 980, y: 800, width: 180, height: 64, fill: 'rgba(255,255,255,0.06)', radius: 32}));
  out.push(textComponent(ctx, {literal: '退出小憩', x: 980, y: 818, width: 180, size: 22, align: 'center', font: 'cn', color: '#F4F8FF'}));
  out.push(hotspotComponent(ctx, {x: 980, y: 800, width: 180, height: 64, action: 'exit_rest', label: '退出小憩'}));
  return out;
}

const EMITTERS: Partial<Record<SlotName, (ctx: ComposeContext) => ComposedComponent[]>> = {
  player: composePlayer,
  stage: composeStage,
  rest: composeRest,
  status: composeStatus,
  nav: composeNav,
  route: composeRoute,
  gauge: composeGauge,
  buttons: composeButtons,
  zoom: composeZoom,
  progress: composeProgress,
  dash: ctx => composeDash(ctx),
  hud: composeHud,
};

export function composeSlot(slot: SlotName, ctx: ComposeContext): ComposedComponent[] {
  const emit = EMITTERS[slot];
  if (!emit) return [];
  return emit(ctx);
}

export function composeScreenSlots(
  slots: SlotName[],
  ctx: ComposeContext,
  options: {compositeDash?: boolean} = {},
): ComposedComponent[] {
  const out: ComposedComponent[] = [];
  for (const slot of SLOT_ORDER) {
    if (!slots.includes(slot) || slot === 'map') continue;
    ctx.usedSlots.add(slot);
    if (slot === 'dash' && options.compositeDash) {
      out.push(...composeDash(ctx, {showCompositeBar: true}));
      continue;
    }
    out.push(...composeSlot(slot, ctx));
  }
  return out;
}

export function archetypeSlots(key: string): SlotName[] {
  const archetype = ARCHETYPES[key] ?? ARCHETYPES.navigation;
  return archetype.slots.filter(slot => slot !== 'map');
}

export function mapOverlayBudget(): number {
  return hmiSlot('map')?.capacity ?? 12;
}

export {slotRect};
