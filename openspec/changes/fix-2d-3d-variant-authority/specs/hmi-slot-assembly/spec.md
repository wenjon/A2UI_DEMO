# 增量规格：hmi-slot-assembly（fix-2d-3d-variant-authority）

## MODIFIED Requirements

### Requirement: 组装 MUST 尊重槽位容量并 MUST 把超出件丢弃而不是越界画满

每个 emitter MUST 用 `capacityOf(slot, requested)`（`demo/server/hmi-composer.ts:136-142`）限制件数：`buttons` 3、`zoom` 2、`dash` 11（capacity 12）、`hud` 6（capacity 6）、`status` 图标 4 + 1 文字。超出时 `dash` MUST 告警、`hud` 静默截断（`cards.slice(0, budget)`，`hmi-composer.ts:442`）。

HUD 卡高 MUST 按**实际要画的卡数**均分（原来分母夹在 3，卡数 ≥ 4 时高度不缩，卡片排到槽外）：

#### Scenario: HUD 卡高度随卡数收缩（实测）
- **WHEN** 卡数 n = 1 / 2 / 3 / 4 / 5 / 6（`hud` rect 高 420、间距 16）
- **THEN** 卡高 `Math.min(150, Math.floor((420 - (n-1)*16) / n))` = 150 / 150 / 129 / 93 / 71 / 56，最后一张卡底边 290 / 456 / 559 / 560 / 559 / 556，全部 ≤ 槽底 560（`hmi-composer.ts:413-416`）
- **AND** 正文画不画由 `titleOffset + titleSize + 4 + bodySize + 6 <= height` 决定（`:438`）：1..5 张卡有正文，第 6 张没有且 MUST 附「HUD 6 张卡每张只有 56 高，标题加正文放不下，只画标题」（`:440`）。旧口径「height ≥ 80 才画正文」被废弃，因为它把 71 高、其实装得下的正文无声丢掉

### Requirement: 画过的素材 MUST 从地图覆盖物里排除

每个 `assetComponent` MUST 把自身 asset key 加入 `ctx.hiddenAssets`（`hmi-composer.ts:54`），`ctx.hiddenAssets` 与块层 `movedAssets` 是同一个 Set（`hmi-blocks.ts:690`），最终写进 `root.hiddenAssets`（`hmi-blocks.ts:813`）。新增约束：`root.hiddenAssets` 里的每个 key MUST 与当前变体一致（2D 屏不得出现 3D key）。

#### Scenario: composed 画面必然带 hiddenAssets
- **WHEN** 3d navigation 原型 composed 组装
- **THEN** `root.hiddenAssets` 恰为 19 条：`nav-instruction-card-3d-plate / 3d-nav-turn-icon / 3d-route-bar / speedometer-3d-plate / map-buttons-3d / zoom-control-3d / route-progress-3d` + 8 个 dash 控件（`vehicle-model3 defrost heater seat-driver seat-passenger music phone volume`）+ 4 个状态图标（`wechat lock bluetooth cell-signal`）；`temp-driver / temp-passenger / fan-level` 走活文字不画图标，不在其中

#### Scenario: 2D 屏的 hiddenAssets 也不得含 3D 素材
- **WHEN** 变体 `2d` 的 composed 场景
- **THEN** `root.hiddenAssets` 中每个 key 的注册表 `variant` 都是 `2d`（`demo/server/selftest-hmi.ts:344` 断言过）

## ADDED Requirements

### Requirement: dash 热区 MUST 满 11 个且两变体签名一致

`composeDash` MUST 产出 11 个热区（`hmi-composer.ts:337,396-416`），几何取 `max(56, box.width + 16) × max(56, box.height + 16)`；同一槽位在 `3d` 与 `2d` 下的「标签 + action + 几何」签名 MUST 完全相同 —— 换字形 MUST NOT 改变触控语义。

#### Scenario: 两个变体的热区签名相同
- **WHEN** 分别以 `3d` / `2d` 组装 `dash`，取 11 个 `HmiHotspot` 的 `label|action|x|y|width|height` 拼成签名
- **THEN** 两份签名逐条相等（`sketch-tools/check-asset-variants.mjs` 断言过）
