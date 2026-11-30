# 规格变更：hmi-archetypes（add-hmi-slot-assembly）

## ADDED Requirements

### Requirement: 系统 MUST 提供五个界面原型

`navigation / parking / media / climate / arrival` MUST 各自声明 `slots`、`mapAssets`、默认读数与默认 HUD 卡。

#### Scenario: 找车位原型不含导航槽
- **WHEN** 原型为 `parking`
- **THEN** `slots` 不含 `nav` / `route` / `progress`，`mapAssets` 为 `poi-parking-3d, location-halo-3d`

### Requirement: 原型推断 MUST 按声明顺序且 MUST 可测试

`archetypeFromRequest` MUST 按 `ARCHETYPE_HINTS` 顺序匹配，兜底 `navigation`。

#### Scenario: 到达优先于停车
- **WHEN** 「快到了，靠右准备停车」
- **THEN** 判为 `arrival`，不是 `parking`

#### Scenario: 示例生成器守住推断
- **WHEN** `gen-example-hmi.ts` 的 `expectArchetype` 与推断结果不符
- **THEN** 进程 `exit(1)`

### Requirement: 无卡片时 MUST 由原型兜底一张卡

`CARD` 存在时 MUST NOT 兜底；不存在时 MUST 按原型公式产出一张 `group:'hud'` 的卡；`navigation` MUST 返回空。

#### Scenario: 纯导航场景 HUD 为空
- **WHEN** 原型 `navigation` 且无 `CARD`
- **THEN** `data.cards` 为空，画面没有卡片

### Requirement: 绘制序 MUST 与槽位声明序分离

组件产出 MUST 按 `SLOT_ORDER`；`root.slots` MUST 保留原型声明序并 MUST 过滤 `map`。

#### Scenario: 空调原型的卡片排在状态栏之前
- **WHEN** 原型 `climate`
- **THEN** 组件顺序中 HUD 卡先于 `status` 出现，而 `root.slots` 仍是 `map,status,hud,gauge,dash`
