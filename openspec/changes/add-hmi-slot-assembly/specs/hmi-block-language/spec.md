# 规格变更：hmi-block-language（add-hmi-slot-assembly）

## MODIFIED Requirements

### Requirement: 块语言 MUST 支持组装模式与槽位开关（原：只有内容型块）

`SCREEN` MUST 接受变体、原型名与 `bare / panel / composed`；`MODE` MUST 能覆盖 `SCREEN` 的模式；`HIDE` / `SHOW` MUST 接受槽位名或中文别名且 MUST 互斥。
槽位集合 MUST 由「原型 slots → HIDE 删除 → SHOW 删除 hidden → needSlot 补回」的顺序得出。

#### Scenario: 写了 NAV 但原型没开导航槽
- **WHEN** 原型 `parking`，块里出现 `NAV 268 米后 进入 世纪大道西辅路`
- **THEN** `nav` 被自动补回 slots 并产生告警

#### Scenario: 被显式关掉的槽位不强行补回
- **WHEN** 先 `HIDE 导航卡` 再写 `NAV …`
- **THEN** 只告警，不重新打开该槽

### Requirement: 卡片与控件块 MUST 参与数据模型

`CARD` MUST 写 `data.cards[] {title, body, group:'hud'}`；`CONTROL` MUST 把参数中的数字并入 `data.climate.*` / `data.media.volume`；`CLIMATE` / `MEDIA` MUST 用与模拟层同粒度的中文抽取规则。

#### Scenario: 卡片正文可缺省
- **WHEN** `CARD 路况` （只有标题）
- **THEN** `body` 为 `'点卡片看详情'`

#### Scenario: 缺标题的卡片被丢弃
- **WHEN** 一行只有参数没有可用作标题的内容
- **THEN** 该块跳过并告警

## ADDED Requirements

### Requirement: 块数量闸门 MUST 分层说明

解析层 60 条（超出截断 + 告警）、模型复读按签名去重 + 告警、提示词建议 ≤8 行、HUD 只画 6 张、校验上限 120 组件——四道闸门口径不同 MUST 在文档中并列说明。

#### Scenario: 模型一次写 10 张卡
- **WHEN** 10 条 `CARD`
- **THEN** `data.cards` 10 条、画面 6 张、无截断告警
