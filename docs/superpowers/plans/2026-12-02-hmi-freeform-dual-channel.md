# HMI 双通道（模板 + 自由拼装）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有「10 原型模板」之上增加一条「按场景描述现场拼装卡片区」的自由通道；校验两次不过时回退模板，并在车机屏上用 toast 告知「没识别出这个场景」。

**Architecture:** 意图层先判通道（模板优先、自由兜底、显式可强制）；自由通道让模型只输出一行 `FREE {json}`，由 `demo/server/hmi-freeform.ts` 校验并吸附到卡片区 `600,140 1060×420`（8pt 网格、16px 内边距、≤8 元素），映射到现有 4 个原语（`HmiPanel/HmiText/HmiAsset/HmiHotspot`）；失败两次则丢弃自由层、回退模板，并在 `root.notice` 上挂提示，由 `HmiScreen` 渲染顶部浮层。

**Tech Stack:** Node 25（原生运行 `.ts`）、TypeScript 5.9、React 19 + A2UI v0.9、Vite 8；无测试框架，断言写在 `demo/server/selftest-hmi.ts`（`check(label, condition, detail)`）。

## Global Constraints

- 仓库**不是 git 仓库**：每个任务收尾用「快照 + 门禁」代替 commit——`Copy-Item demo/public/examples .bak-<task>/examples -Recurse`（只在动示例的任务里做），并在任务备注里写命令与数字。
- 中文文案、代码标识 ASCII；`「」` 引号；命令与实测数字必须可复现。
- 设计文档：`docs/superpowers/specs/2026-12-02-hmi-freeform-dual-channel-design.md`（本计划的唯一需求来源）。
- 卡片区常量 MUST 与注册表一致：`x=600, y=140, w=1060, h=420`；网格 `8`；内边距 `16`；元素上限 `8`；字号 `16–60`；热区最小 `44×44`。
- 素材只能来自注册表 key；不引入外部图片 URL。
- **确定性**：产物里不写时间戳（`notice` 不带 `ts`），示例文件才能逐字节比对。
- 不改 `40`–`47` 示例的任何一个字节；`48`/`49` 是新文件。
- 文档层命名：卡片区写 `cards`（旧槽位 key `hud` 保留）。
- 每个任务收尾必须全绿：`node demo/server/selftest-hmi.ts`、`node sketch-tools/check-spec-refs.mjs`、`node sketch-tools/check-asset-variants.mjs`、`.\node_modules\.bin\tsc.cmd --noEmit`（workdir `demo`）、`npx vite build`。
- 基线：自检 **268 ok / 322 行 / 0 FAIL**；示例 **8 份 / 343 组件**；spec refs **272** 条。

---

## File Structure

| 文件 | 责任 |
|---|---|
| `demo/server/hmi-channel.ts`（新建） | 通道决策：`chooseChannel(request, explicit)`（模板优先/自由兜底/显式强制） |
| `demo/server/hmi-freeform.ts`（新建） | 自由元素类型、`cardsZone()`、`parseFreeElements`、`validateFreeElements`（7 个错误码）、`compileFreeform`（吸附 + 映射 + id） |
| `demo/server/hmi-archetypes.ts`（改） | 新增 `matchArchetype`（能区分「命中原型」与「没命中」）；`archetypeFromRequest` 内部改调它 |
| `demo/server/hmi-registry.ts`（改） | `HmiScreen` 规格登记 `notice` / `fallback`；新增 `FREE_ACTIONS` 白名单（或放 freeform 文件） |
| `demo/server/hmi-blocks.ts`（改） | 新增 `FREE` 块（JSON 原样保留、不走 `split`）；把自由组件并入 `extras`；free 时抑制骨架卡片；失败写 `root.notice` / `root.fallback`；`fallbackHmiComponents` 支持带提示 |
| `demo/server/scene-spec.ts`（改） | `SceneSpec.freeform` 可选字段；`normalizeSceneSpec` 校验；`compileSceneSpec` 转一行 `FREE` |
| `demo/server/prompt.ts`（改） | `buildFreeSystemPrompt` / `buildFreeRepairPrompt` |
| `demo/server/generate.ts`（改） | `channel` 选项；free 通道走 free prompt；`compiled.fallback` 当作失败参与重试；最终回退到「模板 + notice」 |
| `demo/server/hmi-cli.ts`（改） | `--channel` 参数透传 |
| `android-demo/server/a2ui_console_server.py`（改） | `/api/generate`、`/api/hmi/scene` 接收 `channel` 并传给 `run_hmi_cli` |
| `demo/src/hmi/hmi-catalog.tsx`（改） | `HmiScreen` schema 接受 `notice`/`fallback`；顶部 toast 浮层（3 秒自动消失、可点关闭） |
| `demo/server/gen-example-hmi.ts`（改） | 示例 48 / 49 |
| `demo/server/selftest-hmi.ts`（改） | 第 21 节：自由通道 14 条断言 |
| `docs/...`（改） | 设计文档补「notice 无时间戳」；能力规格与 README 同步 |

---

### Task 1: 通道决策（`matchArchetype` + `chooseChannel`）

**Files:**
- Modify: `demo/server/hmi-archetypes.ts`（`archetypeFromRequest` 附近，`ARCHETYPE_HINTS` 之后）
- Create: `demo/server/hmi-channel.ts`
- Test: `demo/server/selftest-hmi.ts`（新增第 21 节开头 3 条）

**Interfaces:**
- Produces:
  ```ts
  // hmi-archetypes.ts
  export function matchArchetype(request: string): {key: string; matched: boolean; evidence: string[]};
  // hmi-channel.ts
  export type HmiChannel = 'template' | 'free';
  export function chooseChannel(
    request: string,
    explicit?: 'auto' | HmiChannel,
  ): {channel: HmiChannel; reason: string};
  ```

- [ ] **Step 1: 写失败测试**（追加到 `demo/server/selftest-hmi.ts` 末尾的汇总之前，先建节标题）

```ts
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
}
```

并在文件顶部 import 里加：

```ts
import {archetypeFromRequest, matchArchetype} from './hmi-archetypes.ts';
import {chooseChannel} from './hmi-channel.ts';
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `SyntaxError` / import 失败（`hmi-channel.ts` 不存在，`matchArchetype` 未导出）。

- [ ] **Step 3: 实现 `matchArchetype`**

在 `demo/server/hmi-archetypes.ts` 的 `archetypeFromRequest` 之前插入：

```ts
/** 与 archetypeFromRequest 同一套正则，但能区分「命中原型」和「没命中」。 */
export function matchArchetype(request: string): {key: string; matched: boolean; evidence: string[]} {
  const text = String(request ?? '').toLowerCase();
  for (const hint of ARCHETYPE_HINTS) {
    const found = text.match(hint.re);
    if (found) return {key: hint.key, matched: true, evidence: [found[0]]};
  }
  return {key: 'navigation', matched: false, evidence: []};
}
```

把原函数体改成委托（保持调用点行为不变）：

```ts
export function archetypeFromRequest(request: string): string {
  return matchArchetype(request).key;
}
```

- [ ] **Step 4: 实现 `hmi-channel.ts`**

```ts
import {matchArchetype} from './hmi-archetypes.ts';

export type HmiChannel = 'template' | 'free';

/** 「显式要求新界面」的说法；命中这些词就不看原型匹配了。 */
const FREE_WORDS = /自定义|自己设计|设计一屏|全新界面|新界面|没有现成|随便画/i;

export function chooseChannel(
  request: string,
  explicit: 'auto' | HmiChannel = 'auto',
): {channel: HmiChannel; reason: string} {
  if (explicit === 'template' || explicit === 'free') {
    return {channel: explicit, reason: `显式指定 channel=${explicit}`};
  }
  if (FREE_WORDS.test(String(request ?? ''))) {
    return {channel: 'free', reason: '需求里有「自定义 / 新界面」这类说法'};
  }
  const match = matchArchetype(request);
  if (match.matched && match.evidence.length >= 1) {
    return {channel: 'template', reason: `命中原型 ${match.key}（${match.evidence[0]}）`};
  }
  return {channel: 'free', reason: '没有命中原型，走自由通道'};
}
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 6 条 `ok`，总数 268 → 274，FAIL 0。

- [ ] **Step 6: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'ok|FAIL' | Measure-Object
node sketch-tools/check-spec-refs.mjs
```

---

### Task 2: `hmi-freeform.ts` 类型 + 区域 + 解析

**Files:**
- Create: `demo/server/hmi-freeform.ts`
- Test: `demo/server/selftest-hmi.ts`（第 21 节追加 3 条）

**Interfaces:**
- Consumes: `hmiAsset`, `hmiSlot`（`demo/server/hmi-registry.ts`）
- Produces:
  ```ts
  export type FreeElement = /* 四种元素，见下 */;
  export function cardsZone(): {x: number; y: number; w: number; h: number};
  export function parseFreeElements(raw: string): {elements: FreeElement[]; warnings: string[]};
  ```

- [ ] **Step 1: 写失败测试**

```ts
  check('cardsZone 与注册表一致', JSON.stringify(cardsZone()) === JSON.stringify({x: 600, y: 140, w: 1060, h: 420}), cardsZone());
  const goodFree = parseFreeElements(JSON.stringify({elements: [
    {kind: 'panel', x: 16, y: 16, w: 320, h: 160},
    {kind: 'text', x: 32, y: 80, w: 200, text: '充电中', size: 30},
    {kind: 'hotspot', x: 240, y: 104, w: 72, h: 48, action: 'custom:start_charging', label: '开始充电'},
  ]}));
  check('parseFreeElements 读出 3 个元素', goodFree.elements.length === 3 && goodFree.warnings.length === 0, goodFree);
  check('坏的 JSON 只告警不抛', parseFreeElements('{oops').warnings[0]?.includes('free_bad_json') === true, parseFreeElements('{oops'));
```

import 增加：

```ts
import {cardsZone, parseFreeElements} from './hmi-freeform.ts';
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: 模块不存在，导入失败。

- [ ] **Step 3: 实现**

```ts
import {hmiSlot, type HmiVariant} from './hmi-registry.ts';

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
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 +3 条 ok（总数 277），FAIL 0。

- [ ] **Step 5: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'cardZone|cardsZone|parseFreeElements'
```

---

### Task 3: `validateFreeElements`（7 个错误码）

**Files:**
- Modify: `demo/server/hmi-freeform.ts`
- Test: `demo/server/selftest-hmi.ts`（追加 7 条）

**Interfaces:**
- Produces:
  ```ts
  export type FreeIssue = {code: string; detail: string};
  export function validateFreeElements(
    elements: FreeElement[],
    options: {variant: HmiVariant; zone?: {x: number; y: number; w: number; h: number}},
  ): FreeIssue[];
  ```

- [ ] **Step 1: 写失败测试**

```ts
  check('校验能报 free_bad_json', parseFreeElements('{oops').warnings.some(w => w.includes('free_bad_json')));
  const bads: [string, unknown][] = [
    ['free_out_of_zone', {elements: [{kind: 'panel', x: 900, y: 16, w: 320, h: 100}]}],
    ['free_overlap', {elements: [
      {kind: 'panel', x: 16, y: 16, w: 320, h: 160},
      {kind: 'panel', x: 32, y: 32, w: 320, h: 160},
    ]}],
    ['free_unknown_asset', {elements: [{kind: 'asset', x: 16, y: 16, w: 64, h: 64, asset: '3d-nope'}]}],
    ['free_bad_action', {elements: [{kind: 'hotspot', x: 16, y: 16, w: 72, h: 48, action: 'hack'}]}],
    ['free_too_many', {elements: new Array(9).fill({kind: 'panel', x: 24, y: 24, w: 8, h: 8})}],
    ['free_bad_size', {elements: [{kind: 'hotspot', x: 16, y: 16, w: 30, h: 30, action: 'custom:go'}]}],
  ];
  for (const [code, payload] of bads) {
    const parsed = parseFreeElements(JSON.stringify(payload));
    const issues = validateFreeElements(parsed.elements, {variant: '3d'});
    check(`校验能报 ${code}`, issues.some(issue => issue.code === code), {issues, warnings: parsed.warnings});
  }
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `validateFreeElements is not a function`（或导入失败）。

- [ ] **Step 3: 实现**

```ts
export type FreeIssue = {code: string; detail: string};

export const FREE_ACTIONS = new Set([
  'open_vehicle_menu', 'open_media', 'open_phone', 'open_card',
  'next_instruction', 'prev_instruction', 'exit_navigation', 'start_navigation',
  'toggle_route_pause', 'zoom_in', 'zoom_out', 'recenter_map',
  'cycle_volume', 'toggle_defrost', 'toggle_seat_heat', 'toggle_language',
  'set_temp_driver', 'set_temp_passenger',
]);

export const isKnownAction = (name: string): boolean =>
  FREE_ACTIONS.has(name) || /^custom:[a-z][a-z0-9_]{1,30}$/.test(name);

const snap = (value: number): number => Math.round(value / FREE_GRID) * FREE_GRID;

const rectOf = (element: FreeElement): FreeRect => ({
  x: num(element.x),
  y: num(element.y),
  w: num(element.w),
  h: element.kind === 'text' ? num((element as {h?: number}).h, Math.round(num(element.size, 28) * 1.3)) : num(element.h),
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
  if (elements.length > FREE_MAX_ELEMENTS) {
    issues.push({code: 'free_too_many', detail: `元素 ${elements.length} 个，上限 ${FREE_MAX_ELEMENTS}`});
  }
  const rects: {rect: FreeRect; index: number}[] = [];
  elements.forEach((element, index) => {
    const rect = rectOf(element);
    if (!(rect.w > 0) || !(rect.h > 0)) {
      issues.push({code: 'free_bad_size', detail: `#${index + 1} 宽高必须 > 0`});
      return;
    }
    const before = {x: snap(rect.x), y: snap(rect.y), w: snap(rect.w), h: snap(rect.h)};
    if (before.x < FREE_PAD || before.y < FREE_PAD || before.x + before.w > zone.w - FREE_PAD || before.y + before.h > zone.h - FREE_PAD) {
      issues.push({code: 'free_out_of_zone', detail: `#${index + 1} ${JSON.stringify(before)} 超出卡片区 ${zone.w}×${zone.h}（内边距 ${FREE_PAD}）`});
    }
    if (element.kind === 'text') {
      const size = num(element.size, 28);
      if (size < 16 || size > 60) issues.push({code: 'free_bad_size', detail: `#${index + 1} 字号 ${size} 不在 16–60`});
    }
    if (element.kind === 'hotspot') {
      if (rect.w < 44 || rect.h < 44) issues.push({code: 'free_bad_size', detail: `#${index + 1} 热区 ${rect.w}×${rect.h} < 44×44`});
      if (!isKnownAction(element.action)) issues.push({code: 'free_bad_action', detail: `#${index + 1} 动作“${element.action}”没有登记`});
      if (element.bind && !String(element.bind).startsWith('/state/')) {
        issues.push({code: 'free_bad_action', detail: `#${index + 1} bind 必须是 /state/…`});
      }
    }
    if (element.kind === 'asset') {
      const entry = hmiAsset(element.asset);
      if (!entry || entry.variant !== options.variant) {
        issues.push({code: 'free_unknown_asset', detail: `#${index + 1} 素材“${element.asset}”不在 ${options.variant} 注册表`});
      }
    }
    rects.push({rect: before, index});
  });
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      if (overlapRatio(rects[i].rect, rects[j].rect) > 0.25) {
        issues.push({code: 'free_overlap', detail: `#${rects[i].index + 1} 与 #${rects[j].index + 1} 重叠超过 25%`});
      }
    }
  }
  return issues;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 7 条校验 `ok`（总数 284），FAIL 0。

- [ ] **Step 5: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String '校验能报'
```

---

### Task 4: `compileFreeform`（吸附 + 四原语映射）

**Files:**
- Modify: `demo/server/hmi-freeform.ts`
- Test: `demo/server/selftest-hmi.ts`（追加 3 条）

**Interfaces:**
- Consumes: `validateFreeElements`、`cardsZone`、`hmiAsset`
- Produces:
  ```ts
  export function compileFreeform(
    elements: FreeElement[],
    options: {variant: HmiVariant; nextId: (prefix: string) => string},
  ): {components: Record<string, unknown>[]; issues: FreeIssue[]};
  ```

- [ ] **Step 1: 写失败测试**

```ts
  const compiledFree = compileFreeform(goodFree.elements, {variant: '3d', nextId: prefix => `${prefix}-t`});
  check('自由元素编译成 3 个组件', compiledFree.components.length === 3 && compiledFree.issues.length === 0, compiledFree.issues);
  const [panel, label, hotspot] = compiledFree.components as Record<string, unknown>[];
  check('坐标 = 区域偏移 600/140 + 吸附（16 → 16）', panel.x === 616 && panel.y === 156 && panel.width === 320 && panel.height === 160, panel);
  check('文字高度 30×1.3=39 再吸附到 40、热区动作原样', label.height === 40 && (hotspot.action as {event: {name: string}}).event.name === 'custom:start_charging', {label, hotspot});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `compileFreeform is not a function`。

- [ ] **Step 3: 实现**

```ts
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
        ...(element.path ? {text: {path: element.path}} : {text: element.text ?? ''}),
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
  return {components, issues: []};
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 +3 条 ok（总数 287），FAIL 0。

- [ ] **Step 5: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String '自由元素编译|坐标 = 区域偏移|文字高度'
```

---

### Task 5: 注册表规格 + 客户端 toast

**Files:**
- Modify: `demo/server/hmi-registry.ts`（`hmiComponentSpecs()` 的 `HmiScreen` spec，:441 起）
- Modify: `demo/src/hmi/hmi-catalog.tsx`（`hmiScreenApi` / `HmiScreen`，:59-171）
- Test: `demo/server/selftest-hmi.ts`（追加 1 条）+ `tsc` + `vite build`

**Interfaces:**
- Produces: `HmiScreen` 接受 `notice?: {text: string; codes?: string[]}` 与 `fallback?: {from: 'free'; codes: string[]}`。

- [ ] **Step 1: 写失败测试**

```ts
  const screenSpec = hmiComponentSpecs().get('HmiScreen');
  check('HmiScreen 登记了 notice / fallback', screenSpec?.allowedProps.has('notice') === true && screenSpec?.allowedProps.has('fallback') === true, {
    notice: screenSpec?.allowedProps.has('notice'),
    fallback: screenSpec?.allowedProps.has('fallback'),
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: FAIL `HmiScreen 登记了 notice / fallback`。

- [ ] **Step 3: 服务端登记**

`demo/server/hmi-registry.ts` 的 `HmiScreen` spec 属性表追加（与 `childScenes` 同级）：

```ts
        {name: 'notice', type: 'object', required: false},
        {name: 'fallback', type: 'object', required: false},
```

- [ ] **Step 4: 客户端 schema + 浮层**

在 `demo/src/hmi/hmi-catalog.tsx` 的 `hmiScreenApi.schema` 里加：

```ts
    notice: z.object({text: z.string(), codes: z.array(z.string()).optional()}).optional(),
    fallback: z.object({from: z.string(), codes: z.array(z.string()).optional()}).optional(),
```

在 `HmiScreen` 组件里（`children` / `scale` 之后）加：

```tsx
  const noticeText = typeof (props.notice as {text?: unknown} | undefined)?.text === 'string'
    ? String((props.notice as {text: string}).text)
    : '';
  const [noticeOpen, setNoticeOpen] = useState(false);
  useEffect(() => {
    if (!noticeText) {
      setNoticeOpen(false);
      return;
    }
    setNoticeOpen(true);
    const timer = window.setTimeout(() => setNoticeOpen(false), 3000);
    return () => window.clearTimeout(timer);
  }, [noticeText]);
```

在 `hmi-stage` 的 `children.map` 之后、`</div>`（stage 收口）之前插入：

```tsx
        {noticeOpen && (
          <div
            className="hmi-notice"
            role="status"
            onClick={() => setNoticeOpen(false)}
            style={{
              position: 'absolute', left: '50%', top: 96, transform: 'translateX(-50%)',
              zIndex: 60, padding: '14px 28px', borderRadius: 16,
              background: 'rgba(10,18,30,0.92)', border: '1px solid rgba(96,150,255,0.45)',
              color: '#ffffff', fontFamily: CN_FONT, fontSize: 24, lineHeight: '32px',
              cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            {noticeText}
          </div>
        )}
```

确认 `useEffect`、`useState` 已在 import 里（该文件已用 `useState`/`useLayoutEffect`；没有 `useEffect` 就补进 import）。

- [ ] **Step 5: 跑测试确认通过**

Run:
```powershell
node demo/server/selftest-hmi.ts
cd demo; .\node_modules\.bin\tsc.cmd --noEmit
npx vite build
```
Expected: 自检 288 ok / 0 FAIL；tsc exit 0；build ✓。

- [ ] **Step 6: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'notice'
```

---

### Task 6: `FREE` 块接入 `hmi-blocks.ts`

**Files:**
- Modify: `demo/server/hmi-blocks.ts`（`HmiBlockKind`/`KINDS`、`parseHmiBlocks`、`compileHmiBlocks` 主循环、`cards` 抑制、root、`fallbackHmiComponents`）
- Test: `demo/server/selftest-hmi.ts`（追加 3 条）

**Interfaces:**
- Consumes: `parseFreeElements`、`compileFreeform`
- Produces:
  ```ts
  export type HmiCompileResult = {
    components: Record<string, unknown>[];
    data: Record<string, unknown>;
    variant: HmiVariant;
    warnings: string[];
    fallback?: {from: 'free'; codes: string[]};   // 新增
  };
  export function fallbackHmiComponents(request: string, notice?: {text: string}): {components: Record<string, unknown>[]; data: Record<string, unknown>};
  ```

- [ ] **Step 1: 写失败测试**

```ts
  const freeOk = compile('MODE 组装\nFREE {"elements":[{"kind":"panel","x":16,"y":16,"w":320,"h":160},{"kind":"text","x":32,"y":80,"w":200,"text":"充电中","size":30}]}\nSPEED 45', '导航中');
  check('FREE 块进了组件树', freeOk.compiled.components.some(c => c.component === 'HmiPanel' && String(c.id).startsWith('free')) && freeOk.compiled.fallback === undefined, freeOk.compiled.fallback);
  const freeBad = compile('FREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":30,"h":30,"action":"nope"}]}', '小憩 30 分钟');
  const badRoot = freeBad.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  check('坏的自由层回退模板并写 notice/fallback', (badRoot.notice as {text: string})?.text.includes('没识别出这个场景') === true && (badRoot.fallback as {codes: string[]})?.codes.includes('free_bad_size') === true, {notice: badRoot.notice, fallback: badRoot.fallback});
  check('失败时卡片区回退给骨架卡（小憩原型有卡）', Array.isArray((freeBad.compiled.data as Record<string, unknown>).cards), (freeBad.compiled.data as Record<string, unknown>).cards);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `FREE` 块被当成未知块（`第 N 行使用了未知块 FREE`），断言失败。

- [ ] **Step 3: 块类型 + 解析**

`HmiBlockKind` 联合加 `| 'FREE'`；`KINDS` 加 `'FREE'`。

`parseHmiBlocks` 里把 `args` 的构造改成：

```ts
    // FREE 的载荷是一整行 JSON（含空格），不能按空白切分，原样保留给 JSON.parse。
    const blockArgs = kind === 'FREE' ? [rest] : rest.split(/\s+/).filter(Boolean).map(unquote);
```

并把 `blocks.push` 的 `args` 换成 `blockArgs`。

- [ ] **Step 4: 编译接入**

`compileHmiBlocks` 状态区新增（`let mode` 附近）：

```ts
  let freeformRequested = false;
  const freeformIssues: FreeIssue[] = [];
```

主循环加分支（放在 `MODE` 分支之后即可）：

```ts
    if (kind === 'FREE') {
      freeformRequested = true;
      const parsedFree = parseFreeElements(args[0] ?? '');
      warnings.push(...parsedFree.warnings);
      if (!parsedFree.elements.length) {
        freeformIssues.push({code: 'free_bad_json', detail: 'FREE 行没有可用元素'});
        continue;
      }
      const compiledFree = compileFreeform(parsedFree.elements, {variant, nextId});
      if (compiledFree.issues.length) {
        freeformIssues.push(...compiledFree.issues);
        for (const issue of compiledFree.issues) warnings.push(`自由层校验：${issue.code} ${issue.detail}`);
        continue;
      }
      for (const component of compiledFree.components) {
        components.push(component);
        extraIds.push(component.id as string);
      }
      continue;
    }
```

注意：自由组件要进 `extraIds`（root.children 用），且不要进 `chromeIds`。

`cards` 抑制（:655 附近）：

```ts
  // 自由层成功时卡片区归自由层，骨架卡让位；失败或没自由层时照旧给卡片。
  const freeOk = freeformRequested && freeformIssues.length === 0;
  if (!freeOk) {
    if (cards.length) data.cards = cards;
    else {
      const seeded = archetypeCards(archetypeKey, data);
      if (seeded.length) data.cards = seeded;
    }
  }
```

root 收口（`root` 创建之后、`if (movedAssets.size)` 之前）：

```ts
  if (freeformIssues.length) {
    const name = ARCHETYPES[archetypeKey]?.name ?? '导航中';
    root.fallback = {from: 'free', codes: freeformIssues.map(issue => issue.code)};
    root.notice = {text: `没识别出这个场景，已用最接近的模板（${name}）`};
  }
```

返回值加：

```ts
    fallback: freeformIssues.length ? {from: 'free' as const, codes: freeformIssues.map(issue => issue.code)} : undefined,
```

`fallbackHmiComponents(request, notice?)`：

```ts
export function fallbackHmiComponents(
  request: string,
  notice?: {text: string},
): {components: Record<string, unknown>[]; data: Record<string, unknown>} {
  const compiled = compileHmiBlocks([], request);
  ...
  if (notice) {
    compiled.components[0].notice = {text: notice.text};
    compiled.components[0].fallback = {from: 'free'};
  }
  return {components: compiled.components, data: compiled.data};
}
```

顶部 import 增加：

```ts
import {compileFreeform, parseFreeElements, type FreeIssue} from './hmi-freeform.ts';
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 +3 条 ok（总数 291），FAIL 0。

- [ ] **Step 6: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'FREE 块|坏的自由层|data.cards'
```

---

### Task 7: `SceneSpec.freeform`

**Files:**
- Modify: `demo/server/scene-spec.ts`（`SceneSpec` 类型 + `normalizeSceneSpec` + `compileSceneSpec`）
- Test: `demo/server/selftest-hmi.ts`（追加 2 条）

**Interfaces:**
- Consumes: `parseFreeElements`、`validateFreeElements`
- Produces: `SceneSpec['freeform']?: {zone: 'cards'; elements: FreeElement[]}`；`compileSceneSpec` 输出含 `FREE` 行。

- [ ] **Step 1: 写失败测试**

```ts
  const freeSpec = normalizeSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d',
    slots: {},
    data: {},
    freeform: {zone: 'cards', elements: [{kind: 'panel', x: 16, y: 16, w: 320, h: 160}]},
  });
  check('SceneSpec 收下 freeform', freeSpec.spec?.freeform?.elements.length === 1 && freeSpec.issues.length === 0, freeSpec.issues);
  const freeCompiled = compileSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d',
    slots: {}, data: {},
    freeform: {zone: 'cards', elements: [{kind: 'panel', x: 16, y: 16, w: 320, h: 160}]},
  });
  check('compileSceneSpec 把 freeform 编进组件树', freeCompiled.components.some(c => c.component === 'HmiPanel' && String(c.id).startsWith('free')) === true, freeCompiled.issues);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `spec.freeform` 为 `undefined`，两条 FAIL。

- [ ] **Step 3: 实现**

`SceneSpec` 类型加：

```ts
  /** 自由拼装层（M1 只支持卡片区）；缺省 = 模板通道，行为与旧 spec 一致。 */
  freeform?: {zone: 'cards'; elements: FreeElement[]};
```

`normalizeSceneSpec` 里、`data` 处理之后加：

```ts
  let freeform: SceneSpec['freeform'];
  if (isObject(raw.freeform)) {
    const zone = String(raw.freeform.zone ?? 'cards');
    if (zone !== 'cards') issues.push({path: '$.freeform.zone', message: `zone 只支持 cards，收到 ${zone}`, severity: 'warning'});
    const parsed = parseFreeElements(JSON.stringify({elements: raw.freeform.elements ?? []}));
    issues.push(...parsed.warnings.map(message => ({path: '$.freeform.elements', message, severity: 'warning' as const})));
    if (parsed.elements.length) freeform = {zone: 'cards', elements: parsed.elements};
  }
```

并在 return 的 spec 对象里加 `...(freeform ? {freeform} : {})`。

`compileSceneSpec` 在 blocks 行拼接之后（`lines.push(...)` 那段之后）：

```ts
  if (spec.freeform?.elements.length) lines.push(`FREE ${JSON.stringify(spec.freeform)}`);
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 +2 条 ok（总数 293），FAIL 0。

- [ ] **Step 5: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'SceneSpec 收下|compileSceneSpec 把'
```

---

### Task 8: free prompt + `generate.ts` 通道与重试

**Files:**
- Modify: `demo/server/prompt.ts`（新增 `buildFreeSystemPrompt` / `buildFreeRepairPrompt`）
- Modify: `demo/server/generate.ts`（`GenerateResult` 增 `channel`；`generateFromHmi` 增 channel；`generateUi` 第三参）
- Test: `demo/server/selftest-hmi.ts`（追加 2 条：prompt 文本 + 回退文案）

**Interfaces:**
- Consumes: `chooseChannel`、`FREE_ACTIONS`、`promptAssetText`
- Produces:
  ```ts
  export function buildFreeSystemPrompt(variant: '3d' | '2d' = '3d'): string;
  export function buildFreeRepairPrompt(original: string, rawOutput: string, problems: string[]): string;
  export type GenerateUiOptions = {channel?: 'auto' | 'template' | 'free'};
  export async function generateUi(request: string, mode?: GenerateMode, options?: GenerateUiOptions): Promise<GenerateResult>;
  ```

- [ ] **Step 1: 写失败测试**

```ts
  const freePrompt = buildFreeSystemPrompt('3d');
  check('free prompt 含规则与 JSON 行', freePrompt.includes('FREE {') && freePrompt.includes('8 的倍数') && freePrompt.includes('1060'), freePrompt.slice(0, 120));
  check('free prompt 带动作白名单', freePrompt.includes('custom:') && freePrompt.includes('recenter_map'), freePrompt.length);
```

（实现时按文案收口：prompt 里写「x/y/w/h 用 8 的倍数」「卡片区 1060×420」「custom:动作名」。）

- [ ] **Step 2: 跑测试确认失败**

Run: `node demo/server/selftest-hmi.ts`
Expected: `buildFreeSystemPrompt` 未导出，导入失败。

- [ ] **Step 3: prompt 实现**

`prompt.ts` 末尾（`buildHmiRepairPrompt` 之后）加：

```ts
export function buildFreeSystemPrompt(variant: '3d' | '2d' = '3d'): string {
  return `你是 A2UI 车机界面生成器。这次不用改整套挂件，只在中控屏的**卡片区**里新建一小块界面。

输出格式：一行，且只输出一行：
FREE {"elements":[...]}

元素只有四种（不要写 HmiAsset / HmiText / HmiPanel 这些组件名）：
{"kind":"panel","x":16,"y":16,"w":320,"h":160,"fill":"#0B1220","radius":18}
{"kind":"text","x":32,"y":80,"w":200,"text":"充电中","size":30,"color":"#ffffff","font":"cn"}
{"kind":"text","x":32,"y":130,"w":200,"path":"/charging/eta","size":26}
{"kind":"asset","x":32,"y":96,"w":56,"h":56,"asset":"<材质 key>"}
{"kind":"hotspot","x":240,"y":104,"w":72,"h":48,"action":"custom:start_charging","label":"开始充电"}

坐标（x/y/w/h）都在卡片区内，相对卡片区左上：宽 ${'1060'}、高 ${'420'}。
规则：x/y/w/h 用 8 的倍数；四周留 16 内边距；字号 16–60；热区 ≥44×44；最多 8 个元素；元素不要重叠。
动作名只能用：${[...FREE_ACTIONS_PUBLIC].join(' / ')}，或 custom:小写动作名。
素材 key 只能用下面这份表：
${promptAssetText(variant)}

文案用简体中文。只输出一行 FREE JSON。`;
}

export function buildFreeRepairPrompt(original: string, rawOutput: string, problems: string[]): string {
  return `你上一次的自由拼装没通过校验。

用户需求：${original}

上次输出：
${rawOutput.slice(0, 1200)}

问题：
${problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n')}

请只输出一行修正后的 FREE {"elements":[...]}。不要解释，不要输出其它块。`;
}
```

`FREE_ACTIONS_PUBLIC` 从 `hmi-freeform.ts` 导出（`export const FREE_ACTIONS = new Set([...])` 已有；为了能 `[...FREE_ACTIONS]` 使用 `Set`，可写 `FREE_ACTIONS` 本身）。在 `prompt.ts` 顶部加：

```ts
import {FREE_ACTIONS, cardsZone} from './hmi-freeform.ts';
```

并把文案里的 `1060`/`420` 改为 `${cardsZone().w}` / `${cardsZone().h}`。

- [ ] **Step 4: generate 接入**

`GenerateResult` 加：

```ts
  channel?: 'template' | 'free';
```

`generateFromHmi(request, started, channel?: 'auto' | 'template' | 'free')`：

```ts
  const decision = chooseChannel(request, channel ?? 'auto');
  const freeChannel = decision.channel === 'free';
  const messages: ChatMessage[] = [
    {role: 'system', content: freeChannel ? buildFreeSystemPrompt(variant) : buildHmiSystemPrompt(variant)},
    {role: 'user', content: buildHmiUserPrompt(request)},
  ];
```

循环内编译后判定失败（`const compiled = compileHmiBlocks(parsed.blocks, request);` 之后）：

```ts
        const freeCodes = compiled.fallback?.codes ?? [];
        const freeErrors = freeCodes.map(code => `自由层校验失败：${code}（${decision.reason}）`);
```

把成功条件改成：

```ts
        if (normalized.ok && !freeCodes.length) { ... return {..., channel: decision.channel, ...}; }
```

并把 `lastErrors` 赋值改为：

```ts
        lastErrors = freeErrors.length ? freeErrors : normalized.errors;
```

repair prompt 选择：

```ts
        content: freeChannel
          ? buildFreeRepairPrompt(request, content, lastErrors.slice(0, 8))
          : buildHmiRepairPrompt(request, content, lastErrors.slice(0, 8)),
```

最终回退：

```ts
  const name = archetypeFromRequest(request);
  const fallback = freeChannel
    ? fallbackHmiComponents(request, {text: `没识别出这个场景，已用最接近的模板（${ARCHETYPES[name]?.name ?? '导航中'}）`})
    : fallbackHmiComponents(request);
```

并给返回对象加 `channel: decision.channel`。

`generateUi`：

```ts
export async function generateUi(
  request: string,
  mode: GenerateMode = 'blocks',
  options: {channel?: 'auto' | 'template' | 'free'} = {},
): Promise<GenerateResult> {
  const started = Date.now();
  if (mode === 'json') return generateFromJson(request, started);
  if (mode === 'hmi') return generateFromHmi(request, started, options.channel);
  return generateFromBlocks(request, started);
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node demo/server/selftest-hmi.ts`
Expected: 第 21 节 +2 条 ok（总数 295），FAIL 0。

- [ ] **Step 6: 记录**

```powershell
node demo/server/selftest-hmi.ts | Select-String 'free prompt'
```

---

### Task 9: `--channel` 贯通（CLI + Python hub）

**Files:**
- Modify: `demo/server/hmi-cli.ts`（`main()` 的 flag 表 + `runWithModel` 调用）
- Modify: `android-demo/server/a2ui_console_server.py`（`run_hmi_cli` 签名与 argv；`/api/generate`、`/api/hmi/scene` 收参）
- Test: CLI 命令输出 + `curl`

**Interfaces:**
- Consumes: `generateUi(..., {channel})`
- Produces: `node demo/server/hmi-cli.ts --prompt "…" --channel free --model`；`POST /api/generate {"prompt":"…","surfaceKind":"hmi","channel":"free"}`；`GET /api/hmi/scene?prompt=…&model=1&channel=free`。

- [ ] **Step 1: 先手动确认现状（预期失败）**

Run:
```powershell
node demo/server/hmi-cli.ts --prompt "充完电等 20 分钟，做个充电等待界面" --channel free
```
Expected: 未知参数不影响（CLI 忽略多余 flag），但输出仍是模板通道。

- [ ] **Step 2: CLI 实现**

`main()` 里加：

```ts
  const channelRaw = readFlag('channel');
  const channel = channelRaw === 'free' || channelRaw === 'template' ? channelRaw : 'auto';
```

`runWithModel` 调用改为：

```ts
    void runWithModel(prompt, pretty, surfaceId, readSimRequest(readFlag), channel);
```

`runWithModel` 签名与内部：

```ts
async function runWithModel(prompt: string, pretty: boolean, surfaceId: string, sim: SimRequest | null, channel: 'auto' | 'template' | 'free' = 'auto') {
  const result = await generateUi(prompt, 'hmi', {channel});
  ...
}
```

（若该函数当前直接调 `generateUi(prompt, 'hmi')`，只改这一处调用。）

- [ ] **Step 3: Python hub 实现**

`run_hmi_cli` 签名加 `channel=None`，argv 拼接：

```python
    if channel and channel != "auto":
        argv += ["--channel", channel]
```

两个入口把 `channel` 从请求里读出来（`/api/generate` body 的 `channel`；`/api/hmi/scene` 的 query `channel`），调用 `run_hmi_cli(..., channel=channel)`；缺省 `None` 时 argv 与原来**一字不差**。

- [ ] **Step 4: 验证**

```powershell
# 1) 直接验证编译与回退（不调模型）：空 FREE 故意失败 → 回退模板 + notice
node demo/server/hmi-cli.ts --prompt "充完电等 20 分钟" --channel free --script 'FREE {"elements":[]}' | Out-File -Encoding utf8 .qa-free.json
Select-String -Path .qa-free.json -Pattern 'notice' | Out-String
# 2) 成功例（合法 FREE）
node demo/server/hmi-cli.ts --prompt "充完电等 20 分钟" --channel free --script 'FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":360,"h":200},{"kind":"text","x":40,"y":80,"w":280,"text":"充电中","size":30}]}' | Select-String -Pattern 'free1|notice'
# 3) 真模型（本地 qwen）：走 free prompt
node demo/server/hmi-cli.ts --prompt "充完电等 20 分钟，帮我设计一个充电等待的卡片" --channel free --model | Select-String -Pattern 'channel|notice|free1'
```

Expected：① 输出 root 有 `notice`、无自由组件；② 输出含 `free1`、无 `notice`；③ 模型输出一行 FREE 并编译成功（若模型写出非法坐标，能看到回退与 notice）。

- [ ] **Step 5: 记录**

```powershell
node demo/server/hmi-cli.ts --help 2>&1 | Select-String 'channel'
```

---

### Task 10: 示例 48 / 49 + 快照

**Files:**
- Modify: `demo/server/gen-example-hmi.ts`（`EXAMPLES` 末尾加两条）
- Regenerate: `demo/public/examples/48_hmi-free-cards.json`、`49_hmi-free-fallback.json`、`manifest.json`
- Test: 重生成输出计数 + 哈希比对 40–47 不变

**Interfaces:**
- Consumes: `FREE` 块、`channel='free'`
- Produces: 两个示例文件；总账数字更新。

- [ ] **Step 1: 先做快照（40–47 的基线）**

```powershell
Copy-Item demo/public/examples .bak-free-baseline -Recurse
Get-FileHash demo/public/examples/40_hmi-navigation.json, demo/public/examples/47_hmi-navigation-panel-tappable.json | Format-Table
```

- [ ] **Step 2: 写示例**

`EXAMPLES` 末尾追加（⚠ 落地后改过：`panel` 的 `h` 由 200 → **240**、`hotspot` 的 `y` 由 136 → **168**，否则热区的 label 会压在正文上；见 task-11 第 1 轮修复与 `.shots/mumu-ex48.png`。下面这段是当时的计划原文）：

```ts
  {
    file: '48_hmi-free-cards.json',
    surfaceId: 'hmi-free-cards',
    name: 'HMI 自由卡片（充电等待）',
    description: '自由通道成功例：模板骨架不变，卡片区由 FREE 块拼出 1 张充电卡（底板 + 标题 + 预计时长 + 开始充电热区）。',
    request: '充完电等 20 分钟，帮我设计一个充电等待的卡片',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 0',
      'ROUTE 0 0',
      'FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":360,"h":200,"fill":"#0B1220","radius":20},{"kind":"text","x":40,"y":40,"w":300,"text":"充电中","size":34},{"kind":"text","x":40,"y":96,"w":300,"text":"预计还需 20 分钟","size":26},{"kind":"hotspot","x":40,"y":136,"w":144,"h":48,"action":"custom:start_charging","label":"开始充电"}]}',
    ].join('\n'),
  },
  {
    file: '49_hmi-free-fallback.json',
    surfaceId: 'hmi-free-fallback',
    name: 'HMI 自由卡片（回退 + toast）',
    description: '自由通道失败例：动作没登记，回退到模板屏，root.notice 让端上弹出「没识别出这个场景」。',
    request: '充完电等 20 分钟，帮我做个没有现成样式的界面',
    expectArchetype: 'navigation',
    script: [
      'SCREEN 3d navigation',
      'SPEED 45',
      'FREE {"elements":[{"kind":"hotspot","x":16,"y":16,"w":40,"h":40,"action":"hack_me","label":"越界"}]}',
    ].join('\n'),
  },
```

- [ ] **Step 3: 重生成并哈希比对**

```powershell
node demo/server/gen-example-hmi.ts | Select-String '共 |componentCount'
node .qa-hash.mjs   # 见下
```

`.qa-hash.mjs`（把 48/49 排除）：

```js
import fs from 'node:fs';
import crypto from 'node:crypto';
const base = '.bak-free-baseline';
const now = 'demo/public/examples';
const files = fs.readdirSync(now).filter(f => f.endsWith('.json') && !/^4[89]_/.test(f) && f !== 'manifest.json');
for (const f of files) {
  const a = crypto.createHash('sha256').update(fs.readFileSync(`${base}/${f}`)).digest('hex');
  const b = crypto.createHash('sha256').update(fs.readFileSync(`${now}/${f}`)).digest('hex');
  console.log(a === b ? 'same' : 'DIFF', f);
}
```

Expected：40–47 全部 `same`；总账从「共 8 份 / 343 组件」变为新值（约 8→10 份）。

- [ ] **Step 4: 删快照**

```powershell
Remove-Item .bak-free-baseline -Recurse -Force
```

---

### Task 11: 自检第 21 节收口 + 文档同步 + 全门禁 + 真机

**Files:**
- Modify: `demo/server/selftest-hmi.ts`（第 21 节补足 14 条；示例清单加 48/49）
- Modify: `docs/superpowers/specs/2026-12-02-hmi-freeform-dual-channel-design.md`（notice 去时间戳；text 的 `w` 必填）
- Modify: `openspec/specs/hmi-slot-assembly/spec.md`、`openspec/specs/hmi-block-language/spec.md`、`openspec/specs/generation-pipeline/spec.md`、`openspec/project.md`、`README.md`、`docs/hmi-features-and-sim.md`
- Test: 全部门禁 + MuMu 截图

- [ ] **Step 1: 示例清单断言**

`expectedChildren` 加：

```ts
    ['48_hmi-free-cards.json', 0],
    ['49_hmi-free-fallback.json', 0],
```

- [ ] **Step 2: 补足第 21 节到 14 条**

在第 21 节内补：

```ts
  const goodFreeRoot = freeOk.compiled.components.find(c => c.id === 'root') as Record<string, unknown>;
  check('成功路径没有 notice/fallback', goodFreeRoot.notice === undefined && goodFreeRoot.fallback === undefined, goodFreeRoot.notice);
  const normalizedNotice = compileSceneSpec({
    version: 'scene-v1', archetype: 'navigation', variant: '3d', slots: {}, data: {},
    freeform: {zone: 'cards', elements: [{kind: 'hotspot', x: 16, y: 16, w: 30, h: 30, action: 'custom:ok'}]},
  });
  check('scene-spec 的自由层失败也带 notice', ((normalizedNotice.components.find(c => c.id === 'root') as Record<string, unknown>)?.notice as {text: string} | undefined)?.text.includes('没识别出') === true, normalizedNotice.issues);
  const freeMessages = toMessages(freeBad.normalized.components, 'selftest');
  check('notice 在 messages 里（因此 /api/push 能带过去）', JSON.stringify(freeMessages).includes('没识别出这个场景') === true);
```

- [ ] **Step 3: 文档同步**（按实际数字改写：自检条数、示例份数/组件数、`FREE` 块与 `cards` 命名、notice 无时间戳）

- [ ] **Step 4: 全门禁**

```powershell
node demo/server/selftest-hmi.ts
node sketch-tools/check-spec-refs.mjs
node sketch-tools/check-asset-variants.mjs
cd demo; .\node_modules\.bin\tsc.cmd --noEmit; npx vite build
```

- [ ] **Step 5: 真机**

```powershell
$adb = 'D:\Program Files\NetEase\MuMu\nx_main\adb.exe'
& $adb -s 127.0.0.1:16384 shell "am force-stop com.example.a2uidemo"
& $adb -s 127.0.0.1:16384 shell "am start -n com.example.a2uidemo/.HmiViewerActivity --es url 'http://127.0.0.1:5173/?example=48_hmi-free-cards.json&fit=1'"
Start-Sleep 12
& $adb -s 127.0.0.1:16384 shell 'screencap -p /sdcard/Download/ex48.png'
& $adb -s 127.0.0.1:16384 pull /sdcard/Download/ex48.png .shots/mumu-ex48.png
& $adb -s 127.0.0.1:16384 shell "am force-stop com.example.a2uidemo"
& $adb -s 127.0.0.1:16384 shell "am start -n com.example.a2uidemo/.HmiViewerActivity --es url 'http://127.0.0.1:5173/?example=49_hmi-free-fallback.json&fit=1'"
Start-Sleep 12
& $adb -s 127.0.0.1:16384 shell 'screencap -p /sdcard/Download/ex49.png'
& $adb -s 127.0.0.1:16384 pull /sdcard/Download/ex49.png .shots/mumu-ex49.png
```

Expected：48 截图里卡片区出现「充电中 / 预计还需 20 分钟 / 开始充电」；49 截图顶部有 toast「没识别出这个场景，已用最接近的模板（导航中）」，3 秒后消失。

---

## Self-Review

- **Spec coverage**：设计文档 §3 D1→Task1/8；D2/D3→Task2–4/6；D4→Task6/8；D5→Task5；§5 契约→Task2/6/7；§7 错误码→Task3；§8 toast→Task5/6；§9 决策→Task1/8；§10 示例/自检→Task10/11；§11 M1 范围→全部任务；§12 风险（卡片冲突）→Task6 的 `data.cards` 抑制与测试。
- **Placeholder scan**：无 TBD/TODO；Task8 的 prompt 断言写法留了「按文案收口」说明，实现时以 prompt 实际文案为准（断言与文案同一步写）。
- **Type consistency**：`FreeElement`/`FreeIssue`/`cardsZone`/`parseFreeElements`/`validateFreeElements`/`compileFreeform` 在 Task2–4 定义，Task6–7 按同名调用；`notice`/`fallback` 在 Task5 登记、Task6 写入、Task8 透传；`HmiCompileResult.fallback` 在 Task6 定义、Task8 读取。

---

## Execution Handoff

计划已保存。两种执行方式：

1. **Subagent-Driven（推荐）**：每个任务派一个新子代理，任务间我审查，迭代快；
2. **Inline Execution**：在当前会话内按 executing-plans 批量执行，带检查点。

你选哪种？
