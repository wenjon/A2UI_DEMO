# 规格变更：hmi-asset-registry（add-hmi-slot-assembly）

## ADDED Requirements

### Requirement: 注册表 MUST 声明槽位几何与容量

`slots` MUST 含 10 个槽位，每项 MUST 带 `rect`、`z`、`layout`、`anchorAsset`、`capacity`。
`dash` MUST 是唯一的 `layout: spread`；`hud` MUST 是唯一的 `anchorAsset: null`；`map` MUST 覆盖整屏且 `z = 0`。

#### Scenario: 槽位可被程序读取
- **WHEN** `hmiSlot('hud')`
- **THEN** 返回 `rect 600,140 1060×420`、`z 15`、`capacity 6`、`anchorAsset null`

### Requirement: 部件级素材 MUST 带槽位归属与触控盒

`parts` 组每条 MUST 带 `slot`、`hit`（≥56×56）、`context`；整屏原稿（`hmi-2d-screen` / `hmi-3d-screen`）MUST 是仅有的 `slot: null`。

#### Scenario: 热区尺寸来自触控盒而不是素材视觉尺寸
- **WHEN** 为一个 24×24 的图标生成热区
- **THEN** 热区为 `max(56, box.width+16) × max(56, box.height+16)`，居中于素材盒

### Requirement: 组装层 MUST 只通过 assetBox 取几何

任何组件的 `x/y/width/height` MUST 来自 `assetBox(entry, override?)` 或槽位 rect；`LABEL` 是唯一允许外部直接给坐标的入口。

#### Scenario: 仪表底板含 bleed
- **WHEN** `speedometer-3d-plate`（`bleed 3`）
- **THEN** 盒为 `117,447,106×106`，与 `gauge` 槽 rect 完全一致

## MODIFIED Requirements

（无 —— 本变更对注册表是纯新增）
