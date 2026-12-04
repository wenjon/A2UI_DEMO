import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ComponentSpec, PropSpec} from './catalog.ts';

/**
 * Server-side view of the shared HMI asset registry
 * (demo/shared/hmi-registry.json, produced by sketch-tools/gen-hmi-registry.js).
 *
 * The same file is imported by demo/src/hmi/asset-registry.ts, so the prompt,
 * the validator and the renderer all agree on which assets exist, where they sit
 * in the 1920x1200 design space, and how much stroke bleed they carry.
 */

export type HmiVariant = '3d' | '2d';

export type HmiAssetEntry = {
  key: string;
  name: string;
  group: string;
  kind: string;
  variant: HmiVariant | null;
  src: string;
  rect: {x: number; y: number; width: number; height: number};
  bleed: {x: number; y: number};
  svg: {width: number; height: number; viewBox: string | null};
  childCount: number;
  text: string | null;
  /** 该素材属于哪个槽位（由生成器从几何推出来）。 */
  slot?: string | null;
  /** 拆解部件的触控盒（至少 56x56）。 */
  hit?: {x: number; y: number; width: number; height: number} | null;
  /** 拆解部件所在的语义容器名。 */
  context?: string | null;
  /** 语义控件（controls / status-icons）在 3d / 2d 画面各自该画哪个素材（生成器算出）。 */
  glyph?: Record<string, string> | null;
};

export type HmiSlot = {
  name: string;
  rect: {x: number; y: number; width: number; height: number};
  z: number;
  layout: string;
  anchorAsset: string | null;
  capacity: number;
};

export type HmiRegistry = {
  catalogId: string;
  design: {width: number; height: number};
  groups: Record<string, number>;
  slots: Record<string, HmiSlot>;
  assets: HmiAssetEntry[];
  /** 六族界面单元件：只参与素材存在性校验，不进槽位/部件统计。 */
  units: HmiAssetEntry[];
  byKey: Map<string, HmiAssetEntry>;
  loaded: boolean;
};

const FALLBACK_CATALOG_ID = 'https://luckplusone.cfifa.com/a2ui/hmi/catalog.json';
const here = path.dirname(fileURLToPath(import.meta.url));

export const registryPath =
  process.env.A2UI_HMI_REGISTRY ??
  path.resolve(here, '../shared/hmi-registry.json');

let cached: HmiRegistry | null = null;

export function getHmiRegistry(): HmiRegistry {
  if (cached) return cached;

  let assets: HmiAssetEntry[] = [];
  let units: HmiAssetEntry[] = [];
  let catalogId = FALLBACK_CATALOG_ID;
  let design = {width: 1920, height: 1200};
  let groups: Record<string, number> = {};
  let slots: Record<string, HmiSlot> = {};
  let loaded = false;

  try {
    const raw = JSON.parse(readFileSync(registryPath, 'utf8')) as {
      catalogId?: string;
      design?: {width?: number; height?: number};
      groups?: Record<string, number>;
      slots?: Record<string, HmiSlot>;
      assets?: HmiAssetEntry[];
    };
    assets = Array.isArray(raw.assets) ? raw.assets : [];
    catalogId = raw.catalogId ?? FALLBACK_CATALOG_ID;
    design = {
      width: raw.design?.width ?? 1920,
      height: raw.design?.height ?? 1200,
    };
    groups = raw.groups ?? {};
    // 六族界面单元件（结构件 + 主视觉切图）单独成表：只进 byKey，
    // 这样 normalizeComponents 认这些 key，而 slots / parts 统计不受影响。
    try {
      const unitPath = path.resolve(here, '../shared/hmi-units.json');
      const unitRaw = JSON.parse(readFileSync(unitPath, 'utf8')) as {assets?: HmiAssetEntry[]};
      if (Array.isArray(unitRaw.assets)) units = unitRaw.assets.map(asset => ({...asset, group: 'units'}));
    } catch {
      // 没有单元件表时保持原行为
    }
    slots = raw.slots ?? {};
    loaded = assets.length > 0;
  } catch {
    cached = {
      catalogId,
      design,
      groups,
      slots,
      assets,
      units,
      byKey: new Map(),
      loaded: false,
    };
    return cached;
  }

  cached = {
    catalogId,
    design,
    groups,
    slots,
    assets,
    units,
    byKey: new Map([...assets, ...units].map(asset => [asset.key, asset])),
    loaded,
  };
  return cached;
}

export function hmiSlots(): Record<string, HmiSlot> {
  return getHmiRegistry().slots;
}

export function hmiSlot(name: string): HmiSlot | undefined {
  return getHmiRegistry().slots[name];
}

export function hmiAssetSlot(key: string): string | undefined {
  return hmiAsset(key)?.slot ?? undefined;
}

export function hmiCatalogId(): string {
  return getHmiRegistry().catalogId;
}

export function isHmiComponent(name: string): boolean {
  return name.startsWith('Hmi');
}

export function hmiAsset(key: string): HmiAssetEntry | undefined {
  return getHmiRegistry().byKey.get(key);
}

export function hmiAssetsOfGroup(group: string, variant?: HmiVariant): HmiAssetEntry[] {
  return getHmiRegistry().assets.filter(
    asset => asset.group === group && (variant === undefined || asset.variant === variant),
  );
}

/**
 * 语义控件在当前变体下该画哪个素材。注册表没有 glyph、或那个变体没配到字形时，
 * 回到这条素材自己 —— 所以 3D 画面和没有 glyph 之前逐字节相同。
 */
export function glyphAsset(key: string, variant: HmiVariant): HmiAssetEntry | undefined {
  const entry = hmiAsset(key);
  if (!entry) return undefined;
  const variantKey = entry.glyph?.[variant];
  return (variantKey ? hmiAsset(variantKey) : undefined) ?? entry;
}

// Chinese and English names a model is likely to write, mapped to manifest keys.
export const ASSET_ALIASES: Record<string, string> = {
  音量: 'volume',
  声音: 'volume',
  volume: 'volume',
  电话: 'phone',
  通话: 'phone',
  phone: 'phone',
  音乐: 'music',
  媒体: 'music',
  music: 'music',
  座椅: 'seat-driver',
  主驾: 'seat-driver',
  副驾: 'seat-passenger',
  座椅副驾: 'seat-passenger',
  温度: 'temp-driver',
  主驾温度: 'temp-driver',
  副驾温度: 'temp-passenger',
  空调: 'temp-driver',
  风扇: 'fan-level',
  风量: 'fan-level',
  加热: 'heater',
  座椅加热: 'heater',
  除霜: 'defrost',
  前挡: 'defrost',
  车型: 'vehicle-model3',
  车辆: 'vehicle-model3',
  锁: 'lock',
  解锁: 'lock',
  蓝牙: 'bluetooth',
  信号: 'cell-signal',
  微信: 'wechat',
  时间: 'clock',
  时钟: 'clock',
  停车场: 'poi-parking',
  停车: 'poi-parking',
  车位: 'poi-parking',
  商场: 'poi-mall',
  购物中心: 'poi-mall',
  万达广场: 'poi-mall',
  公园: 'poi-garden',
  花园: 'poi-garden',
  绿地: 'poi-garden',
  山河花园: 'poi-garden',
  地标: 'poi-pin',
  终点: 'poi-pin',
  状态栏: 'status-bar-3d',
  车控栏: 'control-bar-3d',
  路线: 'route-path-3d',
  路径: 'route-path-3d',
  进度条: 'route-progress-3d',
  放大: 'zoom-control-3d',
  缩放: 'zoom-control-3d',
  地图按钮: 'map-buttons-3d',
  导航卡: 'nav-instruction-card-3d-plate',
  时速表: 'speedometer-3d-plate',
  路线条: 'route-info-bar-3d-plate',
};

/** 把 `poi-parking-3d` 这类带变体后缀的 key 换成另一变体：`poi-parking-2d`、`speedometer-3d-plate` → `speedometer-2d-plate`。 */
function swapVariantSuffix(key: string, variant: HmiVariant): string | undefined {
  const other = variant === '2d' ? '3d' : '2d';
  const swapped = key.replace(new RegExp(`(^|-)${other}(-|$)`), (_m, head: string, tail: string) => `${head}${variant}${tail}`);
  if (swapped === key) return undefined;
  return hmiAsset(swapped) ? swapped : undefined;
}

/** `2d-defrost` 反向找回控件本尊 `defrost`：字形表倒排一次，供 3D 画面消化 2D 名字。 */
function glyphOwner(key: string, variant: HmiVariant): string | undefined {
  for (const asset of getHmiRegistry().assets) {
    const own = asset.variant;
    if (typeof own !== 'string') continue;
    const mapped = asset.glyph?.[own];
    if (mapped === key && own === variant) return asset.key;
  }
  return undefined;
}

/** 某变体缺同名素材时查注册表的变体替身（只有单变体素材才走得到这一步）。 */
function variantSubstitute(key: string, variant: HmiVariant): string | undefined {
  const base = key.replace(/-(2|3)d$/, '');
  const substitute = MAP_VARIANT_SUBSTITUTE[variant]?.[base] ?? MAP_VARIANT_SUBSTITUTE[variant]?.[key];
  return substitute && hmiAsset(substitute) ? substitute : undefined;
}

/**
 * 变体替身：只在「某词干只剩一个变体素材」时兜底，命中 MUST 附告警。三个语义 POI 现在各有 2D 徽章
 * （Group 35366 / 35367 / 35368 再导一份），正常解析在「换后缀的孪生」那步就结束，走不到这里。
 */
export const MAP_VARIANT_SUBSTITUTE: Record<string, Record<string, string>> = {
  '2d': {'poi-parking': 'poi-pin-2d', 'poi-mall': 'poi-pin-2d', 'poi-garden': 'poi-pin-2d'},
};

/**
 * 把一个 key 落到请求变体的素材上。规则按代价从小到大：
 * 同变体 → 换后缀的孪生 → 字形表（正/反） → 加后缀的兄弟 → 变体替身（会告警）。
 * 全落空时 MUST 返回 null 加告警：2D 画面宁可少画一个挂件，也不得叠一层别的光栅。
 */
function toVariant(key: string, variant: HmiVariant): {key?: string; substitute?: string; none?: boolean} {
  const entry = hmiAsset(key);
  if (!entry) return {none: true};
  if (entry.variant === variant) return {key};
  const twin = swapVariantSuffix(key, variant);
  if (twin) return {key: twin};
  const glyph = entry.glyph?.[variant];
  if (glyph && hmiAsset(glyph)) return {key: glyph};
  const owner = glyphOwner(key, variant);
  if (owner) return {key: owner};
  const sibling = `${key}-${variant}`;
  if (hmiAsset(sibling)) return {key: sibling};
  const substitute = variantSubstitute(key, variant);
  if (substitute) return {key: substitute, substitute};
  return {none: true};
}

/** Map whatever the model wrote to a real asset key, or report why it failed. */
export function resolveAssetKey(
  raw: string,
  variant: HmiVariant,
): {key: string | null; warning?: string} {
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return {key: null, warning: '素材名为空'};

  const registry = getHmiRegistry();
  const lowered = trimmed.toLowerCase();
  const label = variant === '2d' ? '2D' : '3D';
  const wrongLabel = variant === '2d' ? '3D' : '2D';
  const noTwin = (name: string, resolvedKey: string) => ({
    key: null,
    warning: `“${name}”（${resolvedKey}）只有 ${wrongLabel} 素材，${label} 画面没有可画的对应图层，已跳过`,
  });

  const direct = registry.byKey.get(trimmed)
    ? trimmed
    : registry.assets.find(asset => asset.key.toLowerCase() === lowered)?.key;
  const alias = ASSET_ALIASES[trimmed] ?? ASSET_ALIASES[lowered];
  // 别名可能只是个词干（poi-parking / poi-pin），本身不是素材 key，那就往下走词干匹配。
  const named = direct ?? (alias && hmiAsset(alias) ? alias : undefined);

  if (named) {
    const moved = toVariant(named, variant);
    if (moved.key) {
      return moved.substitute
        ? {key: moved.key, warning: `“${trimmed}”在 ${label} 画面没有同名素材，已改用变体替身 ${moved.key}`}
        : {key: moved.key};
    }
    return noTwin(trimmed, named);
  }

  // Loose match on the descriptive part, e.g. "poi-parking" -> "poi-parking-3d".
  // 词干为空时 MUST 不做前缀匹配：startsWith('') 会命中该变体的所有素材。
  const stem = lowered.replace(/-?[23]d$/, '');
  const aliasStem = alias ? alias.toLowerCase().replace(/-?[23]d$/, '') : null;
  const stems = [stem, aliasStem].filter((s): s is string => !!s && s.length >= 2);
  const candidate = stems.length
    ? registry.assets.find(
        asset => asset.group === 'map'
          && asset.variant === variant
          && stems.some(s => asset.key.toLowerCase().startsWith(s)),
      )
    : undefined;
  if (candidate) return {key: candidate.key};

  // 同变体没有对应素材时，最后一次机会是变体替身（2D 语义 POI → poi-pin-2d）。
  const substitute = variantSubstitute(alias ?? stem, variant);
  if (substitute) return {key: substitute, warning: `“${trimmed}”在 ${label} 画面没有同名素材，已改用变体替身 ${substitute}`};

  return {
    key: null,
    warning: `未知素材“${trimmed}”，可用素材见 MAP/CONTROL 说明`,
  };
}

/** Absolute placement for an asset, including the stroke bleed the SVG keeps. */
export function assetBox(
  entry: HmiAssetEntry,
  override?: Partial<{x: number; y: number; width: number; height: number}>,
): {left: number; top: number; width: number; height: number} {
  const design = getHmiRegistry().design;
  const width = Math.max(
    1,
    Math.round(override?.width ?? entry.rect.width + entry.bleed.x * 2),
  );
  const height = Math.max(
    1,
    Math.round(override?.height ?? entry.rect.height + entry.bleed.y * 2),
  );
  const x = override?.x ?? entry.rect.x - entry.bleed.x;
  const y = override?.y ?? entry.rect.y - entry.bleed.y;
  return {
    left: Math.max(-design.width, Math.min(design.width * 2, Math.round(x))),
    top: Math.max(-design.height, Math.min(design.height * 2, Math.round(y))),
    width,
    height,
  };
}

export function promptAssetText(variant: HmiVariant = '3d'): string {
  const groups: [string, string][] = [
    ['controls', 'CONTROL 车控按钮'],
    ['status-icons', 'STATUS 状态图标'],
    ['map', 'POI / MAP 地图覆盖物'],
    ['plates', 'MAP 无字底板（配 LABEL 自己写字）'],
  ];
  const lines: string[] = [];
  for (const [group, label] of groups) {
    const keys = hmiAssetsOfGroup(group)
      .filter(asset => asset.variant !== (variant === '3d' ? '2d' : '3d'))
      .map(asset => asset.key);
    if (keys.length) lines.push(`${label}：${keys.join(', ')}`);
  }
  // 2D 控件件在 `parts` 组里（`2d-defrost` 这类），不在 `controls` 组，所以单列一行给 json 路线的模型。
  // 3D 名也能用：`resolveAssetKey` 会用字形表把 `2d-defrost` 换回 `3d-defrost`。
  if (variant === '2d') {
    const keys = hmiAssetsOfGroup('parts', '2d')
      .filter(asset => asset.slot === 'dash' && (asset.kind === 'icon-button' || asset.kind === 'text'))
      .map(asset => asset.key);
    if (keys.length) lines.push(`CONTROL 2D 控件（写这些名字，或直接写 3D 名）：${keys.join(', ')}`);
  }
  return lines.join('\n');
}

const COMMON = new Set(['id', 'component', 'weight', 'accessibility']);

function spec(
  name: string,
  purpose: string,
  props: PropSpec[],
  required: string[] = [],
  extraProps: string[] = [],
): ComponentSpec {
  return {
    name,
    purpose,
    props,
    required,
    allowedProps: new Set([
      ...props.map(prop => prop.name),
      ...extraProps,
      ...COMMON,
    ]),
  };
}

const dynamicString = (name: string, required = false): PropSpec => ({
  name,
  type: 'dynamicString',
  required,
});

const designNumber = (name: string, required = false): PropSpec => ({
  name,
  type: 'number',
  required,
});

const variantProp = (): PropSpec => ({
  name: 'variant',
  type: 'enum',
  required: false,
  enumValues: ['3d', '2d'],
  defaultValue: '3d',
});

/** Server-side mirror of the HMI catalog in demo/src/hmi/hmi-catalog.tsx. */
export function hmiComponentSpecs(): Map<string, ComponentSpec> {
  const specs = [
    spec(
      'HmiScreen',
      '车机横屏画布（1920×1200 设计空间，自动等比缩放）',
      [
        {name: 'children', type: 'array<string>', required: true},
        variantProp(),
        {name: 'hiddenAssets', type: 'array<string>', required: false},
        {name: 'mapAssets', type: 'array<string>', required: false},
        {name: 'slots', type: 'array<string>', required: false},
        {
          name: 'assembly',
          type: 'enum',
          required: false,
          enumValues: ['composed', 'panel'],
          defaultValue: 'composed',
        },
        // 局部按钮的子界面清单（demo/server/hmi-children.ts 产出）：主界面先出，
        // 端上照着它在后台逐个预生成、建 surface 但不显示。
        {name: 'childScenes', type: 'array<object>', required: false},
        {name: 'notice', type: 'object', required: false},
        {name: 'fallback', type: 'object', required: false},
      ],
      ['children'],
    ),
    spec('HmiNavInstruction', '左上导航指引卡：距离 + 动作 + 路名', [
      dynamicString('distance'),
      dynamicString('road'),
      dynamicString('label'),
      variantProp(),
    ]),
    spec('HmiRouteInfo', '路线剩余信息条：公里 + 分钟', [
      dynamicString('remainingDistance'),
      dynamicString('remainingTime'),
      variantProp(),
    ]),
    spec('HmiSpeedometer', '时速表（数字 + KM/H）', [
      {name: 'speed', type: 'number', required: false},
      variantProp(),
    ]),
    spec('HmiStatusBar', '状态栏素材（微信/锁/蓝牙/信号/时间）', [variantProp()]),
    spec('HmiMapButtons', '地图右侧按钮组素材', [variantProp()]),
    spec('HmiZoomControl', '地图缩放控件素材', [variantProp()]),
    spec('HmiRouteProgress', '路线进度条素材', [variantProp()]),
    spec('HmiControlBar', '底部车控栏素材', [variantProp()]),
    spec(
      'HmiAsset',
      '按素材 key 放任意 HMI 素材（自动带描边出血）',
      [dynamicString('asset', true), designNumber('x'), designNumber('y'), designNumber('width'), designNumber('height'), variantProp()],
      ['asset'],
      ['anchor'],
    ),
    spec(
      'HmiText',
      '设计空间里的文字（配无字底板用）',
      [
        dynamicString('text', true),
        designNumber('x', true),
        designNumber('y', true),
        designNumber('width'),
        designNumber('size'),
        {name: 'color', type: 'string', required: false},
        {name: 'align', type: 'enum', required: false, enumValues: ['left', 'center', 'right'], defaultValue: 'left'},
        {name: 'font', type: 'enum', required: false, enumValues: ['cn', 'num'], defaultValue: 'cn'},
        {name: 'bold', type: 'boolean', required: false},
        variantProp(),
      ],
      ['text', 'x', 'y'],
      ['anchor'],
    ),
    spec(
      'HmiHotspot',
      '可点击热区（有素材名就照素材位置，没有就用 x/y/宽/高；点击后发 action）',
      [
        dynamicString('asset'),
        {name: 'action', type: 'action', required: true},
        dynamicString('label'),
        {name: 'bind', type: 'dynamicValue', required: false},
        designNumber('x'),
        designNumber('y'),
        designNumber('width'),
        designNumber('height'),
        variantProp(),
      ],
      ['action'],
      ['anchor'],
    ),
    spec(
      'HmiPanel',
      '组装用的底板面板（颜色圆角矩形，给卡片/车控栏当背景）',
      [
        designNumber('x', true),
        designNumber('y', true),
        designNumber('width', true),
        designNumber('height', true),
        {name: 'fill', type: 'string', required: false},
        {name: 'radius', type: 'number', required: false},
        {name: 'border', type: 'string', required: false},
        {name: 'opacity', type: 'number', required: false},
        variantProp(),
      ],
      ['x', 'y', 'width', 'height'],
      ['anchor'],
    ),
  ];

  return new Map(specs.map(entry => [entry.name, entry]));
}
