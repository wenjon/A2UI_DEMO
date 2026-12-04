/**
 * SceneSpec：意图层和编译层之间的契约（scene-v1）。
 *
 * 意图层只做两件事：选原型、填槽位与数据。它不画布局。
 * 编译层拿着这份 spec 走确定性的「原型 → 槽位 → 组件树」，
 * 同一个 spec 每次编译出来的组件树一致，模型不参与。
 */
import {
  ARCHETYPES,
  SLOT_ALIASES,
  SLOT_ORDER,
  resolveArchetype,
  type SlotName,
} from './hmi-archetypes.ts';
import {compileHmiBlocks, parseHmiBlocks, variantFromRequest} from './hmi-blocks.ts';
import type {FreeElement} from './hmi-freeform.ts';
import type {HmiVariant} from './hmi-registry.ts';
export type SceneSurface = 'center' | 'cluster' | 'passenger' | 'hud';

/** 槽位值只表达「这里放什么」，编译层按原型决定具体部件。 */
export type SceneSlotValue = true | string | string[] | {kind?: string; value?: unknown; items?: string[]};

export type SceneSpec = {
  version: 'scene-v1';
  archetype: string;
  surface: SceneSurface;
  canvas: {width: number; height: number};
  variant: HmiVariant;
  slots: Partial<Record<SlotName, SceneSlotValue>>;
  data: Record<string, unknown>;
  /** 自由拼装层（M1 只支持卡片区）；缺省 = 模板通道，行为与旧 spec 一致。 */
  freeform?: {zone: 'cards'; elements: FreeElement[]};
  locale: string;
  source?: {
    request?: string;
    confidence?: number;
    evidence?: string[];
  };
};

export type SceneIssue = {
  /** JSON Pointer 风格路径，方便直接回灌 repair。 */
  path: string;
  message: string;
  severity: 'error' | 'warning';
};

const SURFACES: SceneSurface[] = ['center', 'cluster', 'passenger', 'hud'];
const DEFAULT_CANVAS = {width: 1920, height: 1200};

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.replace(/^\//, '').split('/').filter(Boolean);
  if (!parts.length) return;
  let node = target;
  for (const part of parts.slice(0, -1)) {
    const next = node[part];
    if (!isObject(next)) node[part] = {};
    node = node[part] as Record<string, unknown>;
  }
  node[parts[parts.length - 1]] = value;
}

/** data 既接受 {"speed": 63} 这样的树，也接受 {"/route/time": "36"} 这样的指针。 */
function expandData(raw: Record<string, unknown>, issues: SceneIssue[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('/')) setPath(out, key, value);
    else if (key.includes('.')) setPath(out, key.replace(/\./g, '/'), value);
    else out[key] = value;
  }
  if (Object.keys(out).length === 0) {
    issues.push({path: '$.data', message: 'data 为空，界面只剩原型默认值', severity: 'warning'});
  }
  return out;
}

function normalizeSlotName(raw: string): SlotName | null {
  const trimmed = raw.trim();
  if ((SLOT_ORDER as string[]).includes(trimmed)) return trimmed as SlotName;
  return SLOT_ALIASES[trimmed] ?? SLOT_ALIASES[trimmed.toLowerCase()] ?? null;
}

export function normalizeSceneSpec(raw: unknown): {spec: SceneSpec | null; issues: SceneIssue[]} {
  const issues: SceneIssue[] = [];
  if (!isObject(raw)) {
    return {
      spec: null,
      issues: [{path: '$', message: 'SceneSpec 必须是对象', severity: 'error'}],
    };
  }

  const request = typeof raw.source === 'object' && raw.source && typeof (raw.source as Record<string, unknown>).request === 'string'
    ? String((raw.source as Record<string, unknown>).request)
    : '';

  const archetypeRaw = typeof raw.archetype === 'string' ? raw.archetype : '';
  const resolved = resolveArchetype(archetypeRaw || 'navigation');
  if (resolved.warning) issues.push({path: '$.archetype', message: resolved.warning, severity: 'warning'});
  if (!archetypeRaw) issues.push({path: '$.archetype', message: '缺 archetype，已用 navigation', severity: 'warning'});

  const surfaceRaw = typeof raw.surface === 'string' ? raw.surface : 'center';
  const surface = (SURFACES as string[]).includes(surfaceRaw) ? (surfaceRaw as SceneSurface) : 'center';
  if (surface !== surfaceRaw) {
    issues.push({path: '$.surface', message: `surface “${surfaceRaw}” 不认识，只能是 ${SURFACES.join(' / ')}`, severity: 'warning'});
  }

  const canvasRaw = isObject(raw.canvas) ? raw.canvas : {};
  const width = Number(canvasRaw.width);
  const height = Number(canvasRaw.height);
  const canvas = {
    width: Number.isFinite(width) && width > 0 ? width : DEFAULT_CANVAS.width,
    height: Number.isFinite(height) && height > 0 ? height : DEFAULT_CANVAS.height,
  };
  if (canvas.width !== DEFAULT_CANVAS.width || canvas.height !== DEFAULT_CANVAS.height) {
    issues.push({
      path: '$.canvas',
      message: `设计空间固定 ${DEFAULT_CANVAS.width}×${DEFAULT_CANVAS.height}，${canvas.width}×${canvas.height} 只用于端上缩放，不改变组件坐标`,
      severity: 'warning',
    });
  }

  const variantRaw = typeof raw.variant === 'string' ? raw.variant.toLowerCase() : '';
  const variant: HmiVariant = variantRaw === '2d' ? '2d' : variantRaw === '3d' ? '3d' : variantFromRequest(request || '', '3d');
  if (variantRaw && variantRaw !== variant) {
    issues.push({path: '$.variant', message: `variant “${variantRaw}” 只能是 2d / 3d`, severity: 'warning'});
  }

  const slotsRaw = isObject(raw.slots) ? raw.slots : {};
  const slots: Partial<Record<SlotName, SceneSlotValue>> = {};
  const seen = new Set<SlotName>();
  for (const [key, value] of Object.entries(slotsRaw)) {
    const slot = normalizeSlotName(key);
    if (!slot) {
      issues.push({
        path: `$.slots.${key}`,
        message: `槽位 “${key}” 不存在，可用：${SLOT_ORDER.join(' / ')}`,
        severity: 'warning',
      });
      continue;
    }
    if (seen.has(slot)) {
      issues.push({path: `$.slots.${key}`, message: `槽位 ${slot} 重复声明，保留第一个`, severity: 'warning'});
      continue;
    }
    seen.add(slot);
    slots[slot] = value as SceneSlotValue;
  }

  const data = isObject(raw.data) ? expandData(raw.data, issues) : {};
  if (!isObject(raw.data)) {
    issues.push({path: '$.data', message: 'data 必须是对象，已按空对象处理', severity: 'warning'});
  }

  let freeform: SceneSpec['freeform'];
  if (isObject(raw.freeform)) {
    const zone = String(raw.freeform.zone ?? 'cards');
    if (zone !== 'cards') issues.push({path: '$.freeform.zone', message: `zone 只支持 cards，收到 ${zone}`, severity: 'warning'});
    // 只做结构判断，不在这里 parse / 清洗：非法 kind 原样透传给编译层，
    // 让 SceneSpec 通道和块通道一样走 free_bad_json 回退，而不是静默丢元素。
    const elements = raw.freeform.elements;
    if (!Array.isArray(elements)) {
      issues.push({path: '$.freeform.elements', message: 'elements 必须是数组，已忽略 freeform', severity: 'warning'});
    } else if (!elements.length) {
      issues.push({path: '$.freeform.elements', message: 'elements 为空，已忽略 freeform', severity: 'warning'});
    } else {
      freeform = {zone: 'cards', elements: elements as FreeElement[]};
    }
  } else if (raw.freeform !== undefined) {
    issues.push({path: '$.freeform', message: 'freeform 必须是对象，已忽略', severity: 'warning'});
  }

  const locale = typeof raw.locale === 'string' && raw.locale.trim() ? raw.locale.trim() : 'zh-CN';

  const sourceRaw = isObject(raw.source) ? raw.source : undefined;
  const confidence = Number(sourceRaw?.confidence);
  const source = sourceRaw
    ? {
      request: typeof sourceRaw.request === 'string' ? sourceRaw.request : undefined,
      confidence: Number.isFinite(confidence) ? confidence : undefined,
      evidence: Array.isArray(sourceRaw.evidence) ? sourceRaw.evidence.map(String) : undefined,
    }
    : undefined;

  const spec: SceneSpec = {
    version: 'scene-v1',
    archetype: resolved.key,
    surface,
    canvas,
    variant,
    slots,
    data,
    locale,
    ...(freeform ? {freeform} : {}),
    ...(source ? {source} : {}),
  };
  return {spec, issues};
}

function deepMerge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {...base};
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isObject(value) && isObject(current) ? deepMerge(current, value) : value;
  }
  return out;
}

export type SceneCompileResult = {
  ok: boolean;
  spec: SceneSpec;
  components: Record<string, unknown>[];
  data: Record<string, unknown>;
  variant: HmiVariant;
  warnings: string[];
  issues: SceneIssue[];
};

/**
 * SceneSpec → 组件树。槽位清单是权威的：spec 里没写的原型槽位会被 HIDE，
 * spec 里多出来的槽位会被 SHOW。slots 为空对象时表示「沿用原型默认」。
 */
export function compileSceneSpec(raw: unknown): SceneCompileResult {
  const {spec, issues} = normalizeSceneSpec(raw);
  if (!spec) {
    return {
      ok: false,
      spec: {
        version: 'scene-v1',
        archetype: 'navigation',
        surface: 'center',
        canvas: {...DEFAULT_CANVAS},
        variant: '3d',
        slots: {},
        data: {},
        locale: 'zh-CN',
      },
      components: [],
      data: {},
      variant: '3d',
      warnings: [],
      issues,
    };
  }

  const archetypeSlots = ARCHETYPES[spec.archetype]?.slots ?? [];
  const declared = Object.keys(spec.slots) as SlotName[];
  const lines = [`SCREEN ${spec.variant} ${spec.archetype}`];
  if (declared.length) {
    for (const slot of archetypeSlots) {
      if (!declared.includes(slot)) lines.push(`HIDE ${slot}`);
    }
    for (const slot of declared) {
      if (!archetypeSlots.includes(slot)) lines.push(`SHOW ${slot}`);
    }
  }
  if (spec.freeform?.elements.length) lines.push(`FREE ${JSON.stringify(spec.freeform)}`);

  const parsed = parseHmiBlocks(lines.join('\n'));
  const compiled = compileHmiBlocks(parsed.blocks, spec.source?.request ?? spec.archetype);
  const data = deepMerge(compiled.data, spec.data);
  const warnings = [...parsed.warnings, ...compiled.warnings];

  return {
    ok: issues.every(issue => issue.severity !== 'error'),
    spec,
    components: compiled.components,
    data,
    variant: compiled.variant,
    warnings,
    issues,
  };
}

export function sceneSpecToJson(spec: SceneSpec, pretty = true): string {
  return JSON.stringify(spec, null, pretty ? 2 : 0);
}