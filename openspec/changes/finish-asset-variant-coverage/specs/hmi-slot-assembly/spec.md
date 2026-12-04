# 增量规格：hmi-slot-assembly（finish-asset-variant-coverage）

## MODIFIED Requirements

### Requirement: 组装 MUST 尊重槽位容量并 MUST 把超出件丢弃而不是越界画满

容量限制不变（`buttons` 3、`zoom` 2、`dash` 11/12、`hud` 6、`status` 4 图标 + 1 文字）。
HUD 卡高度 MUST 按**实际要画的卡数**均分槽内空间：

```ts
const budget = capacityOf('hud', cards.length);   // ≤ 6
const height = Math.min(150, Math.floor((rect.height - (budget - 1) * gap) / budget));  // gap = 16
const titleSize = height >= 120 ? 34 : height >= 80 ? 28 : 26;
const bodySize = height >= 120 ? 24 : 20;
const titleOffset = height >= 120 ? 22 : 16;
const bodyOffset = height >= 120 ? 68 : 52;
const showBody = height >= 80;
```

#### Scenario: HUD 卡高度随卡数收缩（实测）
- **WHEN** 卡数 1 / 2 / 3 / 4 / 5 / 6
- **THEN** 高度 150 / 150 / 129 / 93 / 71 / 56，最后一张卡底边 290 / 456 / 559 / 560 / 559 / 556，全部 ≤ `hud` 槽底边 560；6 张卡时 `showBody` 为假，只画标题
- **AND** 自检逐条核对「`/cards/` 开头的文字落在自己的面板矩形里」

#### Scenario: 进度条整条可点
- **WHEN** `progress` 槽 composed 组装（两个变体）
- **THEN** 热区是 `1764,120,36×685`（`height = rect.height`），不再是 36×120；`action focus_route`、label `查看全程`
- **AND** 本轮产物是 `36×685`；后续为满足车载最小可点宽度 44，热区改为 `1760,120,44×685`（`width = max(44, rect.width)`），活 spec 与 `check-asset-variants.mjs` 已同步

## ADDED Requirements

### Requirement: 落在浅色底上的文字与面板 MUST 换墨色，3D MUST NOT 被牵连

composer MUST 只在显式传 `color` 时把颜色写进产物；`color` 缺省时 `HmiText` 不带 `color` 字段（3D 产物逐字节不变）。

| 落点 | 3D | 2D |
| --- | --- | --- |
| 状态栏时钟（`/status/text`） | 不带 color | `#22303F` |
| 车控栏温度 / 风量（`/climate/*`） | 不带 color | `#22303F` |
| 速度表数字与 `KM/H` | 不带 color | `#2180FF`（与渲染器 `HmiSpeedometer` 一致） |
| HUD 卡 / 导航卡 / 剩余条文字 | 不带 color | 不带 color（原稿这三处是深底白字） |
| `dash` 面板 `fill` | `rgba(8,14,24,0.86)` | `rgba(250,251,253,0.94)` |

#### Scenario: 2D 车控栏换成浅色底
- **WHEN** 变体 `2d` 组装 `dash`
- **THEN** `HmiPanel` 是 `rgba(250,251,253,0.94)`，11 个可见字形取 `glyph` 的 2D 条目（深灰 `#27313c` 线条），三条活文字 `#22303F` —— 与 2D 原稿的白底深字控制栏同族
- **AND** 变体 `3d` 时面板仍是 `rgba(8,14,24,0.86)`、文字不带 `color`

### Requirement: 槽位字形 MUST 按变体解析

`composeStatus` 的图标与 `composeDash` 的可见字形 MUST 走 `glyphAsset(key, ctx.variant)`；`composeDash` 的热区几何 MUST 仍按 3D 条目的 `assetBox(entry)`（2D 部件的 `hit` 盒只有 40×34，直接用会让触控小于 56×56）。

#### Scenario: 2D 状态栏的字形
- **WHEN** 变体 `2d` 组装 `status`
- **THEN** 四个 `HmiAsset` 是 `wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`（各 48×48）；`3d` 时仍是 `wechat / lock / bluetooth / cell-signal`
