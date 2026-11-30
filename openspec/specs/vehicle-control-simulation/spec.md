# 能力：模拟车控（vehicle-control-simulation）

## Purpose

模拟的不只是读数，还有「按下去会发生什么」：改温度、开除霜、切音量、开 ACC、把 SOC 拉到 70%，之后的**派生数必须跟着变**（续航、车内温度、充电功率、告警），否则画面会自相矛盾。

主文件：`demo/server/hmi-sim.ts`（`simControl` `:1463-1599`、`recomputeDerived` `:1428-1460`）

## 契约

```jsonc
// 请求
{ "preset": "city-cruise", "at": 300, "seed": 7,
  "actions": [ {"domain": "climate", "key": "driverSetC", "value": 27},
               {"domain": "media",   "key": "volume",     "value": 62} ] }

// 响应（node stdout；后台原样透传）
{ "ok": true, "snapshot": { ... }, "applied": ["climate.driverSetC = 27", "media.volume = 62"],
  "errors": [] }
```

`snapshot.controls` MUST 回填生效的指令（键为 `domain.key`，值为字符串化的 value）；未生效的指令不出现在 `controls` 里。

### Requirement: 控制域与属性 MUST 是封闭白名单

`SIM_CONTROL_DOMAINS = ['climate', 'media', 'adas', 'vehicle', 'energy']`（`:167`）。
未知域 MUST 产生错误 `未知模拟控制域 “X”（可用：climate / media / adas / vehicle / energy）`，并且**其它合法指令仍然生效**（逐条 try/catch，不整批回滚）。

| 域 | 布尔 | 枚举 | 数值（闭区间） | 错误里给出的可用清单 |
| --- | --- | --- | --- | --- |
| `climate` | `powerOn acOn autoOn dualOn defrost steeringWheelHeat` | `fanDirection: 吹面/吹脚/吹窗/吹面+吹脚`、`recirc: 内循环/外循环` | `driverSetC 14–32`、`passengerSetC 14–32`、`fanLevel 0–7`（取整）、`seatHeatDriver 0–3`、`seatHeatPassenger 0–3`（取整） | 13 个属性（`:1508-1510`） |
| `media` | `muted` | `playback: 播放中/暂停/停止`、`source: 蓝牙/USB/网络电台/本地/DAB` | `volume 0–100`（取整）、`positionSec 0–当前曲目 durationSec` | `playback / source / volume / muted / positionSec / title / artist / album`；`title/artist/album` 非空且 ≤ 40 字 |
| `adas` | `acc blindSpot` | `laneKeep: 未激活/车道居中/辅助`、`camera: 关闭/360°/前视/泊车` | `accGapSteps 1–4`（取整） | `acc / accGapSteps / laneKeep / blindSpot / camera` |
| `vehicle` | `driverPresent` | `lights: 关/示廓/近光/近光+雾灯/远光`、`wiper: 关/间歇/常开`、`gear: P/R/N/D`、`doorDriver doorPassenger doorRearLeft doorRearRight: 开/关` | — | `lights / wiper / gear / driverPresent / door*` |
| `energy` | — | `regen: 强/中/弱/关` | `soc 0–100`、`fuelLevelPct 0–100`（1 位小数） | `soc / fuelLevelPct / regen` |

值解析 MUST 宽容：`toBool` 接受 `true/1/on/开/打开/yes/y` 与 `false/0/off/关/关闭/no/n`（大小写不敏感），数字 `0/1` 直接当布尔，其它抛错（`:1398-1408`）；`toNumber` 接受数字字符串（`:1410-1417`）；`toEnum` 精确匹配（去首尾空白），否则列出可选值（`:1419-1425`）。

### Requirement: 域相关的连带语义 MUST 明确

- `adas.acc = true` 时 `accGapSteps` MUST 补默认 `2`（若为 null）；`acc = false` 时 MUST 置 `null`（`:1541`）。
- `energy.soc` MUST 只用于纯电预设、`energy.fuelLevelPct` MUST 只用于燃油预设，否则报错 `energy.soc 只适用纯电预设，fuel-city 是 combustion`（`:1575-1581`）。
- `media.muted = true` MUST 让 `volume` 归 0（在 `recomputeDerived` 里收口，`:1456`）。

#### Scenario: 实测的一次控制
- **WHEN** `POST /api/sim/control {"preset":"city-cruise","at":300,"actions":[{"domain":"climate","key":"driverSetC","value":27},{"domain":"climate","key":"recirc","value":"外循环"},{"domain":"media","key":"volume","value":62},{"domain":"adas","key":"acc","value":true},{"domain":"adas","key":"accGapSteps","value":2}]}`
- **THEN** `applied` 五条全生效，快照里 `driverSetC 27`、`recirc 外循环`、`media.volume 62`、`adas.acc true / accGapSteps 2`，`controls` 同步回填

### Requirement: 指令生效之后 MUST 重算派生读数

`recomputeDerived(preset, snapshot)`（`:1428-1460`）MUST 在每条指令处理完后统一执行：

| 派生量 | 重算方式 |
| --- | --- |
| `energy.rangeKm` | 电：`soc/100 · 440 · rangeFactor(当前 segment/ambientC)`；油：`fuel%/100 · 55 · 100/max(3, fuelL100)` |
| `energy.batteryC` | 重夹到 `18–42` |
| `charging` | 预设带 `charging` 时 MUST 用新 SOC 重新 `chargingAt(...)`（功率、电压、电流、剩余分钟、已充电度数、账单全部跟着变） |
| `climate.cabinC` | 用**新的** `driverSetC / passengerSetC / powerOn / fanLevel` 重算 `cabinTemperature` |
| `media.volume` / `media.positionSec` | 静音归零 / 夹到曲目时长 |
| `alerts` | 用新快照重新生成（超速、低电量、低油量、胎压、充电提示都会随之变化） |

#### Scenario: 改 SOC 会改写整张充电卡
- **WHEN** `charging` 预设下 `energy.soc = 70`
- **THEN** `charging.powerKw`（按 taper）、`minutesToFull`、`billKwh = (70 − 34)/100 · 78 = 28.1`、`billYuan ≈ 39.90` 一起更新，`alerts` 出现新的「充电中 … 分钟充满」

### Requirement: 部分失败 MUST 可诊断而不是静默

`simControl` MUST 返回 `applied` 与 `errors` 两个列表；非法指令 MUST 只影响自己。
CLI 层 MUST 在 `errors` 非空时 `exit 1` 并在 stderr 列出每条原因（`hmi-sim.ts:1701-1719`）：

```text
hmi-sim: 控制指令没有全部生效
  - climate 没有属性 “seatC”（可用：powerOn / acOn / …）
```

后台层 MUST 把 node 的 JSON 原样透传（`a2ui_console_server.py:1321-1357`）；只有 node 进程本身失败才转成 `HmiError`。

#### Scenario: 未知控制域
- **WHEN** `POST /api/sim/control {"preset":"city-cruise","actions":[{"domain":"brake","key":"pressure","value":1}]}`
- **THEN** node 以退出码 1 结束，后台返回 **HTTP 502**，body 是 `{"error":"模拟器车控指令失败（exit 1）：hmi-sim: 控制指令没有全部生效\n  - 未知模拟控制域 “brake”（可用：climate / media / adas / vehicle / energy）"}`

## 与画面侧的分工

| 侧 | 职责 |
| --- | --- |
| 模拟侧（本能力） | 判定合法性、改快照、重算派生量 |
| 生成侧（`hmi-cli --sim`） | 把快照并进 `data`（显式优先），把卡片写成 `CARD` 块 |
| 渲染侧（`App.tsx applyHmiAction`） | 端上热区只做**本地状态机**（`/state/*`、`next_instruction` 循环 `NAV_STEPS`），MUST NOT 假设服务端已生效 |

端上热区动作与模拟控制域是**两套词表**：`toggle_defrost` / `raise_temp` / `cycle_volume` 等 action 目前不回传后台，模拟控制只能通过 `/api/sim/control` 或 CLI 进入。

## 已知边界

1. `CLIMATE_RANGES` 声明了第三个可选元素（`[number, number, number?]`）但没人用（`:1368-1374`）。
2. `vehicle.gear` 可被指令改成 `R/N`，但快照的 `gear` 仍由车速推导（`speed === 0 ? 'P' : 'D'`）——只有控制过的这一帧保留指令值。
3. `media.title/artist/album` 改的是当前曲目文本，不改 `durationSec`：卡片里的时长仍是预设曲目的时长。
4. `energy` 域不产生 SOC 曲线，只是把某个时刻的 SOC 拨到给定值；之后的 `simSec` 变化仍按预设 `socStart` 计算（指令不写回预设）。
5. 没有 HTTP 层的历史/会话：每次 `/api/sim/control` 都是「从 `at` 时刻的干净快照 + 这批指令」。
