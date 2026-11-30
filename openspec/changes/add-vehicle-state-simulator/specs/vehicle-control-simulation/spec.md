# 规格变更：vehicle-control-simulation（add-vehicle-state-simulator）

## ADDED Requirements

### Requirement: 车控 MUST 走封闭白名单

控制域 MUST 是 `climate / media / adas / vehicle / energy`；每个域的属性 MUST 分布尔 / 枚举 / 数值区间三类；未知域与未知属性 MUST 产生含可用清单的错误。

#### Scenario: 未知控制域
- **WHEN** `{"domain":"brake","key":"pressure","value":1}`
- **THEN** 错误「未知模拟控制域 “brake”（可用：climate / media / adas / vehicle / energy）」

#### Scenario: 属性越界
- **WHEN** `{"domain":"climate","key":"driverSetC","value":40}`
- **THEN** 错误「climate.driverSetC 要在 14–32 之间，收到 40」

### Requirement: 部分失败 MUST 可诊断且不回滚

MUST 逐条处理并返回 `applied` 与 `errors`；合法指令 MUST 仍然生效；CLI MUST 在 `errors` 非空时 `exit 1` 并逐条打印。

#### Scenario: 混合一批指令
- **WHEN** 3 条合法（`climate.driverSetC 27` / `media.volume 62` / `climate.recirc 外循环`）+ 2 条非法（`brake` 未知域、`climate.fanLevel 9` 越界）
- **THEN** `applied` 3 条并全部进 `snapshot.controls`，`errors` 2 条逐条说明，响应仍是完整快照（`fanLevel` 保持原值 2）

### Requirement: 指令生效之后 MUST 重算派生读数

`rangeKm`、`batteryC`、`charging`（功率 / 电压 / 电流 / 剩余分钟 / 已充电度数 / 账单）、`cabinC`、`media.volume|positionSec`、`alerts` MUST 在指令处理完成后统一重算。

#### Scenario: 改 SOC 改写充电卡
- **WHEN** `charging` 预设下 `energy.soc = 70`
- **THEN** `billKwh 28.1`、`billYuan ≈ 39.90`、`minutesToFull` 与功率同步变化

### Requirement: 跨域一致性 MUST 有明确规则

`acc = true` MUST 补 `accGapSteps` 默认 2、`false` MUST 置 null；`energy.soc` MUST 只适用纯电预设、`fuelLevelPct` MUST 只适用燃油预设；`muted = true` MUST 使 `volume = 0`。

#### Scenario: 在燃油预设上写 SOC
- **WHEN** `fuel-city` + `{"domain":"energy","key":"soc","value":50}`
- **THEN** 错误「energy.soc 只适用纯电预设，fuel-city 是 combustion」
