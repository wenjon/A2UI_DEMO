# 规格变更：generation-pipeline（add-vehicle-state-simulator）

## ADDED Requirements

### Requirement: 确定性路线 MUST 支持「先算模拟，再编译」的顺序

`hmi-cli.ts` 无模型分支 MUST 按 `blocksFromPrompt → parseHmiBlocks（只用于显式判定与原型判定）→ 原型 data → simSnapshot → 注入 CARD 行 → parseHmiBlocks（含 CARD）→ compileHmiBlocks → normalizeComponents（失败则 fallback）→ 并进模拟读数 → toMessages + updateDataModel + pinSurfaceId` 的顺序执行。

#### Scenario: 卡片来自模拟
- **WHEN** `--sim charging` 且 prompt 没写 `CARD`
- **THEN** HUD 出现「充电」卡（因为 CARD 在编译前注入）

#### Scenario: 不带 sim 时行为不变
- **WHEN** 不给 `--sim`
- **THEN** payload 不含 `sim` 键，产物与本变更前逐字节一致

### Requirement: 模型路线 MUST 保留模拟卡的注入机会

`--model` 分支 MUST 在拿到模型块后，把模拟卡块追加进块序列并重新编译，MUST NOT 直接改模型产出的组件树。

#### Scenario: 模型写的 climate 不被模拟覆盖
- **WHEN** `--hmi-model --sim rain-night --prompt "下雨晚上开车，空调主驾 26 度"`
- **THEN** 温度 26°、卡片来自模拟、画面其余读数来自模拟（本轮实测 `archetype=climate`、`componentCount=40`、3 条消息；模型分支的件数会随模型写的块小幅浮动，不作为固定断言）

## MODIFIED Requirements

### Requirement: CLI payload MUST 在带模拟时给出摘要（原：无 sim 字段）

payload MUST 含 `sim {preset, simSec, clock, speed, soc, cardsAdded, alerts}`，并 MUST 追加 warning「模拟预设 X（simSec N）：并入 K 张 HUD 卡」。

#### Scenario: 工具打印摘要
- **WHEN** `console_push.py --hmi --sim jam`
- **THEN** 输出含 `preset / clock / speed / soc / cardsAdded` 摘要行
