import {hmiAsset, hmiSlot, type HmiVariant} from './hmi-registry.ts';

export type FreeRect = {x: number; y: number; w: number; h: number};

export type FreeElement =
  | {kind: 'panel'; x: number; y: number; w: number; h: number; fill?: string; radius?: number; border?: string; opacity?: number}
  | {kind: 'text'; x: number; y: number; w: number; text?: string; path?: string; size?: number; color?: string; align?: 'left' | 'center' | 'right'; font?: 'cn' | 'num'; bold?: boolean}
  | {kind: 'asset'; x: number; y: number; w: number; h: number; asset: string}
  | {kind: 'hotspot'; x: number; y: number; w: number; h: number; action: string; label?: string; bind?: string};

export const FREE_GRID = 8;
export const FREE_PAD = 16;
export const FREE_MAX_ELEMENTS = 8;

/** 卡片区 = 注册表里的 hud 槽（名字沿用旧 key，产品里就是中控屏上的卡片区）。 */
export function cardsZone(): {x: number; y: number; w: number; h: number} {
  const slot = hmiSlot('hud');
  const rect = slot?.rect ?? {x: 600, y: 140, width: 1060, height: 420};
  return {x: rect.x, y: rect.y, w: rect.width, h: rect.height};
}

const KINDS = new Set(['panel', 'text', 'asset', 'hotspot']);

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export function parseFreeElements(raw: string): {elements: FreeElement[]; warnings: string[]} {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return {elements: [], warnings: ['free_bad_json FREE 行不是合法 JSON，已丢弃']};
  }
  const body = isObject(payload) ? payload : {elements: payload};
  const list = Array.isArray(body.elements) ? body.elements : [];
  const elements: FreeElement[] = [];
  const warnings: string[] = [];
  list.forEach((item, index) => {
    if (!isObject(item) || typeof item.kind !== 'string' || !KINDS.has(item.kind)) {
      warnings.push(`free_bad_json 第 ${index + 1} 个元素 kind 不合法，已跳过`);
      return;
    }
    elements.push(item as unknown as FreeElement);
  });
  if (!elements.length) warnings.push('free_bad_json 没有可用的自由元素');
  return {elements, warnings};
}

export type FreeIssue = {code: string; detail: string};

export const FREE_ACTIONS = new Set([
  'open_vehicle_menu', 'open_media', 'open_phone', 'open_card',
  'next_instruction', 'prev_instruction', 'exit_navigation', 'start_navigation',
  'toggle_route_pause', 'zoom_in', 'zoom_out', 'recenter_map',
  'cycle_volume', 'toggle_defrost', 'toggle_seat_heat', 'toggle_language',
  'set_temp_driver', 'set_temp_passenger',
  'toggle_heater', 'cycle_fan_level', 'raise_temp', 'select_card', 'select_poi',
]);

export const isKnownAction = (name: string): boolean =>
  FREE_ACTIONS.has(name) || /^custom:[a-z][a-z0-9_]{1,30}$/.test(name);

const snap = (value: number): number => Math.round(value / FREE_GRID) * FREE_GRID;

const rectOf = (element: FreeElement): FreeRect => ({
  x: num(element.x),
  y: num(element.y),
  w: num(element.w),
  h: element.kind === 'text' ? Math.round(num(element.size, 28) * 1.3) : num(element.h),
});

const overlapRatio = (a: FreeRect, b: FreeRect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const min = Math.min(a.w * a.h, b.w * b.h);
  return min > 0 ? (w * h) / min : 0;
};

export function validateFreeElements(
  elements: FreeElement[],
  options: {variant: HmiVariant; zone?: {x: number; y: number; w: number; h: number}},
): FreeIssue[] {
  const zone = options.zone ?? cardsZone();
  const issues: FreeIssue[] = [];
  // 结构：数量上限。
  if (elements.length > FREE_MAX_ELEMENTS) {
    issues.push({code: 'free_too_many', detail: `元素 ${elements.length} 个，上限 ${FREE_MAX_ELEMENTS}`});
  }
  // 先吸附到 8px 栅格：区域 / 尺寸 / 重叠都用吸附后的矩形。
  const layout = elements.map((element, index) => {
    const rect = rectOf(element);
    return {element, index, rect, placed: {x: snap(rect.x), y: snap(rect.y), w: snap(rect.w), h: snap(rect.h)}};
  });
  // 区域：吸附后矩形必须落在卡片区内侧 16px。
  layout.forEach(({index, placed}) => {
    if (placed.x < FREE_PAD || placed.y < FREE_PAD || placed.x + placed.w > zone.w - FREE_PAD || placed.y + placed.h > zone.h - FREE_PAD) {
      issues.push({code: 'free_out_of_zone', detail: `#${index + 1} ${JSON.stringify(placed)} 超出卡片区 ${zone.w}×${zone.h}（内边距 ${FREE_PAD}）`});
    }
  });
  // 尺寸：吸附后 w/h ≤ 0 也算（w=1 会被吸成 0）。不早退，同一元素继续查素材 / 动作。
  layout.forEach(({element, index, rect, placed}) => {
    if (!(placed.w > 0) || !(placed.h > 0)) {
      issues.push({code: 'free_bad_size', detail: `#${index + 1} 吸附后宽高必须 > 0（${placed.w}×${placed.h}）`});
    }
    if (element.kind === 'text') {
      const size = num(element.size, 28);
      if (size < 16 || size > 60) issues.push({code: 'free_bad_size', detail: `#${index + 1} 字号 ${size} 不在 16–60`});
    }
    if (element.kind === 'hotspot' && (rect.w < 44 || rect.h < 44)) {
      issues.push({code: 'free_bad_size', detail: `#${index + 1} 热区 ${rect.w}×${rect.h} < 44×44`});
    }
  });
  // 重叠：panel 是底板，panel 与其它种类一律跳过；只看 panel↔panel 与非 panel↔非 panel。
  for (let i = 0; i < layout.length; i += 1) {
    const a = layout[i];
    if (!(a.placed.w > 0) || !(a.placed.h > 0)) continue;
    for (let j = i + 1; j < layout.length; j += 1) {
      const b = layout[j];
      if (!(b.placed.w > 0) || !(b.placed.h > 0)) continue;
      if ((a.element.kind === 'panel') !== (b.element.kind === 'panel')) continue;
      if (overlapRatio(a.placed, b.placed) > 0.25) {
        issues.push({code: 'free_overlap', detail: `#${a.index + 1} 与 #${b.index + 1} 重叠超过 25%`});
      }
    }
  }
  // 素材：不在注册表或与请求变体不符。
  layout.forEach(({element, index}) => {
    if (element.kind !== 'asset') return;
    const entry = hmiAsset(element.asset);
    if (!entry || entry.variant !== options.variant) {
      issues.push({code: 'free_unknown_asset', detail: `#${index + 1} 素材“${element.asset}”不在 ${options.variant} 注册表`});
    }
  });
  // 动作：动作未登记 / bind 不是 /state/…（空串也算坏 bind）；text 的 path 必须是 /… 绝对数据路径。
  layout.forEach(({element, index}) => {
    if (element.kind === 'text') {
      // 文字可绑任意绝对数据路径（/nav/…、/climate/…、/charging/…）；/state/… 留给 bind 这类布尔开关。
      const path = element.path === undefined ? null : String(element.path);
      if (path !== null && !(path.startsWith('/') && path.length > 1)) {
        issues.push({code: 'free_bad_action', detail: `#${index + 1} text path 必须是以 / 开头的绝对数据路径`});
      }
      return;
    }
    if (element.kind !== 'hotspot') return;
    if (!isKnownAction(element.action)) {
      issues.push({code: 'free_bad_action', detail: `#${index + 1} 动作“${element.action}”没有登记`});
    }
    if (element.bind !== undefined && !String(element.bind).startsWith('/state/')) {
      issues.push({code: 'free_bad_action', detail: `#${index + 1} bind 必须是 /state/…`});
    }
  });
  return issues;
}

/** 自由元素 → A2UI 组件：先按 7 码校验；没有 issue 才用卡片区偏移 + 8px 吸附映射到四个原语。 */
export function compileFreeform(
  elements: FreeElement[],
  options: {variant: HmiVariant; nextId: (prefix: string) => string},
): {components: Record<string, unknown>[]; issues: FreeIssue[]} {
  const issues = validateFreeElements(elements, {variant: options.variant});
  if (issues.length) return {components: [], issues};
  const zone = cardsZone();
  const components: Record<string, unknown>[] = [];
  for (const element of elements) {
    const box = {
      x: zone.x + snap(num(element.x)),
      y: zone.y + snap(num(element.y)),
      w: snap(num(element.w)),
      h: snap(rectOf(element).h),
    };
    const id = options.nextId('free');
    if (element.kind === 'panel') {
      components.push({
        id, component: 'HmiPanel', x: box.x, y: box.y, width: box.w, height: box.h,
        ...(element.fill ? {fill: element.fill} : {}),
        ...(element.radius !== undefined ? {radius: element.radius} : {}),
        ...(element.border ? {border: element.border} : {}),
        ...(element.opacity !== undefined ? {opacity: element.opacity} : {}),
        variant: options.variant,
      });
    } else if (element.kind === 'text') {
      components.push({
        id, component: 'HmiText',
        ...(element.path !== undefined ? {text: {path: element.path}} : {text: element.text ?? ''}),
        x: box.x, y: box.y, width: box.w,
        size: num(element.size, 28),
        ...(element.color ? {color: element.color} : {}),
        ...(element.align ? {align: element.align} : {}),
        ...(element.font ? {font: element.font} : {}),
        ...(element.bold === undefined ? {} : {bold: element.bold}),
        variant: options.variant,
      });
    } else if (element.kind === 'asset') {
      components.push({id, component: 'HmiAsset', asset: element.asset, x: box.x, y: box.y, width: box.w, height: box.h, variant: options.variant});
    } else {
      components.push({
        id, component: 'HmiHotspot',
        x: box.x, y: box.y, width: box.w, height: box.h,
        action: {event: {name: element.action, context: {}}},
        ...(element.label ? {label: element.label} : {}),
        ...(element.bind ? {bind: {path: element.bind}} : {}),
        variant: options.variant,
      });
    }
  }
  // 编译期 panel 前置：组件上没有元素级 z，端上按 root.children 顺序绘制。
  // 声明在后面的 panel 如果照原序输出，就会盖住先声明的文字 / 热区。
  const panels = components.filter(component => component.component === 'HmiPanel');
  const rest = components.filter(component => component.component !== 'HmiPanel');
  return {components: [...panels, ...rest], issues: []};
}
