# 规格变更：vehicle-state-simulation（add-vehicle-state-simulator）

## ADDED Requirements

### Requirement: 系统 MUST 提供可复现的整车快照

`simSnapshot(preset, simSec, seed)` MUST 只由三个入参决定，MUST NOT 使用随机数、当前时间或进程状态；`simSec` MUST clamp 到 `[0, 86400]`，缺省用预设 `defaultSimSec`；`seed` 缺省 7。

#### Scenario: 同参数两次一致
- **WHEN** 连跑两次 `--preset jam --at 2520 --seed 7`
- **THEN** 两份快照逐字段相同

### Requirement: MUST 提供八个预设并支持中文别名

`city-cruise / jam / highway-acc / parking-search / charging / arrival / rain-night / fuel-city` MUST 存在，并 MUST 支持 `拥堵 / 高速 / 找车位 / 充电 / 到达 / 雨夜 / 油车` 等中文别名归一。

#### Scenario: 未知预设名
- **WHEN** `--preset 雪地`
- **THEN** 报错并列出 8 个可用名

### Requirement: 随时间推进的量 MUST 单调

SOC（行驶降 / 充电升）、剩余距离与剩余时间（降）、里程（升）、充满剩余分钟（降）、`positionSec ≤ durationSec`、车速 ≤ 当时限速。

#### Scenario: 拥堵 42 分钟
- **WHEN** `jam @ 2520`
- **THEN** `speed 11`、`soc 53.5%`、`续航 202 km`、`剩余 39 分钟 / ETA 10:02`、`odometer 21447`

#### Scenario: 高架到主线
- **WHEN** `highway-acc @ 1800`（已过 `afterSec 720`）
- **THEN** 当时限速 120、车速 101

### Requirement: 派生读数 MUST 有物理关系

续航 MUST 由 SOC/油量 × 满续航 × 路况与温度折损得出；车内温度 MUST 随空调设定与风量指数逼近目标；充电 MUST 按 SOC 收功率并同步电压 / 电流 / 剩余分钟 / 账单；单耗 MUST 随车速变化。

#### Scenario: 低温折损
- **WHEN** `rain-night`（外温 5 °C）
- **THEN** `rangeFactor` 比同路况常温低 0.14

### Requirement: 模拟读数 MUST 让位于块里的显式指令

MUST 以与 `compileHmiBlocks` 相同的粒度识别显式读数，并 MUST 跳过这些键；模拟 HUD 卡 MUST ≤2 张、总卡 MUST ≤3 张、原型自带卡 MUST NOT 被挤掉。

#### Scenario: 显式温度胜出
- **WHEN** `--sim rain-night` 且 prompt 含「空调主驾 26 度」
- **THEN** 画面温度 26°，风量与循环方式仍来自模拟

### Requirement: 模拟卡 MUST 在编译前注入

模拟卡 MUST 以 `CARD` 块形式进入编译器，MUST NOT 只在事后改 `data.cards`。

#### Scenario: HUD 组件确实出现
- **WHEN** `--sim parking-search`
- **THEN** 画面出现「附近停车场」卡，且其文字是 `{path}` 绑定
