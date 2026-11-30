# 设计：部件级组装（add-hmi-slot-assembly）

## Context

A2UI v0.9 只保证「组件树 + 数据模型 + action」三件事，它不知道车机画面长什么样。
要把 Sketch 原稿变成能改数字、能点、能换套路的画面，需要回答四个问题：几何从哪来、槽位容量归谁管、文字是写死还是绑定、原型推断错了怎么救。

约束：素材来自一份 `.sketch`（52 张 artboard，另有拆出的部件），只能一次性生成注册表；渲染端是浏览器（WebView），没有原生布局引擎；生成端可能来自模型（不可信）或确定性块（可信）。

## Goals / Non-Goals

**Goals**

- 每个读数可被一条 `updateDataModel` 改写。
- 每个可点区域自己声明会影响哪条数据（`bind`）。
- 场景套路（导航 / 找车位 / 媒体 / 空调 / 到达）是数据，不是散落的 if。
- 地图层与挂件层不重复画同一素材。

**Non-Goals**

- 不做响应式布局（画布固定 1920×1200，只做等比缩放）。
- 不做真车信号接入（模拟读数属于 `vehicle-state-simulation`）。
- 不做整块挂件的重新绘制（`panel` 模式只是对照组）。

## Decisions

### 1. 几何只来自注册表，代码里不重复写坐标

`assetBox(entry)` 是唯一坐标出口（含 `bleed` 外扩与原点 clamp）。
替代方案：把坐标写死在 composer 常量里（`hmi.css` 里确实保留了一份槽位兜底几何）。
选择理由：改素材不用改代码；渲染端缺注册表时还有兜底，不会白屏。
代价：`bleed` 只有 3 条素材用到，且只 clamp 原点（见 spec 的「已知边界」）。

### 2. 槽位容量在组装时硬约束，而不是事后裁剪

`capacityOf(slot, requested)` 在每个 emitter 入口生效（`buttons 3 / zoom 2 / dash 11 / hud 6 / status 4+1`）。
替代方案：先生成再截断（`explicitMapAssets` 就是这种，超出容量截断并告警）。
选择理由：部件级件数由代码可控，静默越界会画到槽 rect 外；只有「模型给的覆盖物」这种不可控输入才走截断。
代价：HUD 卡 >6 时静默丢弃（数据仍在 `data.cards`），排查要区分「容量已满」与「从 root 不可达」。

### 3. 可变文字一律 `{path}` 绑定，装饰文字才写死

`textComponent` 只有在不传 `literal` 时才产出绑定。
这条是本轮唯一改产物形状的决定：修掉「卡片文字换不掉」，同时让自检可以正向断言绑定存在。
替代方案：卡文字写死 + 每次重推整棵组件树。被否：消息量与闪烁都不可接受。

### 4. 原型 = 槽位集合 + 默认读数 + 默认卡

`ARCHETYPES` 只声明「开哪些槽」，具体件由 composer 展开。
替代方案：每个原型烘一套完整组件模板（5 份 55 件的硬编码）。被否：与注册表几何重复、2D/3D 需要翻倍、卡片无处插。
`SLOT_ORDER` 与 `root.slots` 分开，是为了让「绘制序」稳定而「原型声明序」可读。

### 5. 素材自绘即屏蔽

`assetComponent` 自己把 key 加入 `hiddenAssets`（与块层的 `movedAssets` 同一 Set），避免地图层重复画。
替代方案：渲染端做去重（`hmi-catalog.tsx` 现在也确实读 `hiddenAssets`）。双层防御是刻意的：服务端漏标时端上还有一道。

### 6. 三种组装分支共存

`composed`（默认）/ `panel`（整块对照组）/ `bare`（只留导航卡 + 路线条 + 仪表）。
保留 `panel` 的意义：证明部件级组装没有把画面画坏，并且给「素材未拆全」的场景留退路。

## Risks / Trade-offs

| 风险 | 现状 | 缓解 |
| --- | --- | --- |
| 件数上涨导致超 120 闸门 | composed 55–75 件 | 自检断言件数区间；`panel` 模式做对照 |
| `controls` / `status-icons` 只有 3D 素材 | 已由 [finish-asset-variant-coverage](../finish-asset-variant-coverage/proposal.md) 解决：重拆 4 个 2D 状态字形 + 16 条字形映射 | 残留：`clock` 无 2D 字形 |
| 部件名跨变体回退（`part()` 找不到就换变体） | 字形层已按变体解析；语义部件仍可能回退 | 注册表补齐同变体部件后自然消失 |
| HUD 卡 ≥3 张超出槽 rect 底边 | 已由 finish-asset-variant-coverage 解决：高度按实际卡数均分（6 张 → 56 px，卡底边 ≤ 560） | — |
| 死代码残留（`recipes` / `slotRecipe` / `archetypeCards` 之外的文本表） | 无调用方 | 留给下一次槽位微调；不在自检路径上 |

## Migration

无需迁移：`hmi-registry.json` 一次重生成（`sketch-tools/gen-hmi-registry.js`），旧示例 JSON 由 `demo/server/gen-example-hmi.ts` 重新产出（`42–46_*.json` + `manifest.json`）。
外部如果直接消费过卡文字的字面量，需要改成读 `data.cards` 或跟随 `{path}` 绑定。
