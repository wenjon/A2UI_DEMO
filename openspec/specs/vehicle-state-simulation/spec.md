# 能力：车辆状态模拟（vehicle-state-simulation）

## Purpose

让画面里的数字像真车：车速有起伏、电量单调下降、剩余距离单调变小、充电时功率随 SOC 收、空调关了车内温度回落到环境温度。
同时必须**可复现**：同一 `(preset, simSec, seed)` 永远得到同一份快照，这样自检、回归、演示截图才有可比性。

主文件：`demo/server/hmi-sim.ts`（1739 行，纯计算，无 IO、无网络、无模型）

## 对外接口

| 导出 | 作用 |
| --- | --- |
| `simSnapshot(preset, simSec?, seed?)` | 取快照（`:838-1013`） |
| `simSnapshotText(snapshot)` | 文本摘要（`:1603+`） |
| `SIM_PRESETS` / `SIM_PRESET_NAMES` / `resolveSimPreset()` | 预设表 / 名单 / 中文名归一（`:285-597, 602+`） |
| `simPresetList()` | `--list --json` 用的精简描述（`:610-633`） |
| `explicitFromBlocks(blocks)` | 判定「哪些读数被块显式写过」（`:1043-1105`） |
| `simCardsFor(data, snapshot, opts)` | 生成模拟卡（`:1248+`） |
| `simMergeHmiData(data, snapshot, explicit, opts)` | 把读数并进 `data` 并给出 patch（`:1147+`） |
| `applySimPatch` / `applySimPatchInPlace` | 对象级浅合并（`:1338-1359`） |
| `simControl(preset, simSec, actions, seed)` | 见 `vehicle-control-simulation` |

## 八个预设（全部字段来自 `SIM_PRESETS`）

| preset | 名称 | kind | 路况 | 限速 | 车速带 | 默认 simSec | 起始时刻 | 关键设定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `city-cruise` | 市区巡航 | electric | 畅通 | 60 | 45–65（中心 55） | 1500 | 10:21 | SOC 66→、空调 24/22、网络电台 vol 32、事件「测速相机」 |
| `jam` | 市区拥堵 | electric | 缓行 | 60 | 6–22（中心 14） | 2520 | — | 剩余时间膨胀 1.6–2.4 倍、空调负荷升高 |
| `highway-acc` | 高速 ACC 跟车 | electric | 畅通 | 100 → **120**（`limitAlt.afterSec 720`） | 92–104（中心 98） | 1800 | 09:05 | `acc true / accGapSteps 2 / laneKeep 车道居中 / followFront`，`roadsAlt G50主线`，事件「区间测速」 |
| `parking-search` | 找车位 | electric | 缓行 | 40 | 8–25（中心 16） | 900 | 19:40 | `search.lots` 三处（中央商场 180 m / 8 元 / 12 位；老码头地下库 420 m / 10 元 / 36 位；外滩观景停车库 760 m / 6 元 / 5 位）、camera 360° |
| `charging` | 充电中 | electric | 停车 | 5 | 0（lo=hi=0） | 1200 | 21:15 | `driverPresent false`、SOC 34→90、`station 特来电 · 外滩 P5 / 直流 / 1.42 元/kWh / 78 kWh / 起始 112 kW` |
| `arrival` | 即将到达 | electric | 缓行 | 40 | 中心 30、`decayPerSec 0.02`、8–34 | 600 | 22:05 | `maneuver 到达`、`segmentM 300`、`minKm 0.2`、事件「学校区」 |
| `rain-night` | 雨夜 | electric | 畅通 | 60 | 38–58（中心 48） | 1800 | 23:10 | 外温 5 °C、近光+雾灯、雨刮间歇、除霜开、座椅加热 2/1、方向盘加热开、外循环、风量 4 |
| `fuel-city` | 燃油车对照 | **combustion** | 缓行 | 60 | 28–52（中心 42） | 1500 | 17:35 | 里程表 88412 km、油量 21%→、水温曲线、rpm、蓝牙源 vol 34 |

`PRESET_ALIASES`（`:565-597`）把中文并到这些名字：`市区/巡航→city-cruise`、`拥堵/堵车/早高峰→jam`、`高速/高架/acc→highway-acc`、`停车/找车位→parking-search`、`充电→charging`、`到达/即将到达→arrival`、`雨夜/下雨/夜间→rain-night`、`油车/燃油→fuel-city`。

## 快照形状（`SimSnapshot`，`:958-1009`）

```text
preset label clock simSec seed
geo{city road speedLimit segment}
vehicle{speed gear odometerKm tripKm driverPresent doors{4} lights wiper ambientC tireBar[4] tireWarn}
energy{kind soc rangeKm consumptionKwh100 batteryC regen fuelLevelPct coolantC rpm fuelL100}
climate{powerOn acOn autoOn dualOn driverSetC passengerSetC fanLevel fanDirection recirc defrost seatHeat{driver,passenger} steeringWheelHeat cabinC}
media{source title artist album durationSec positionSec playback volume muted nextTitle}
nav{active maneuver maneuverDistanceM road nextRoad remainingKm remainingMin eta lanes[] traffic incidents[]}
charging{station connector powerKw voltageV currentA minutesToFull pricePerKwh billKwh billYuan socTarget} | null
adas{acc accGapSteps laneKeep frontVehicleKmh blindSpot camera}
alerts[string]   controls{}   ← 只有 simControl 会填 controls
```

`incidents[]` 每条：`{type, speedLimit, distanceM, recommendedSpeed}`。

## 关键公式（必须按代码实现记）

- **噪声**：`noise(seed, salt)` 是 xorshift 整数哈希 → `[0,1)`（`:638-646`）；`saltOf(name)` 把预设名哈希到 `hash % 977`（`:721-725`）。**不用 `Math.random()`。**
- **时钟**：`clock = startClock + simSec/60`（跨 0 点回绕，分钟取整）。
- **车速**：`center(可带 decayPerSec·simSec) + amp1·sin(2π·t/period1 + phase) + amp2·sin(2π·t/period2) + 抖动(±jitter)`，取整后 clamp 到 `[lo, min(hi, limitAt)]`（`:703-719`）。
- **限速**：`limitAt(preset, t) = limitAlt && t ≥ afterSec ? limitAlt.limit : speedLimit`；高架 100 → 主线 120。
- **里程**：`traveledMeters` 以 1 秒步长解析累加 `speed/3.6`（`:733-739`）；`odometerKm = 预设里程 + traveledKm`（取整）、`tripKm` 保留 1 位小数。
- **所在道路**：`segmentIndex = floor(traveledM / max(120, segmentM)) % roads.length`（`:697-701`）。
- **剩余距离**：`remainingKm = max(minKm, startKm − traveledKm)`（1 位小数）。
- **机动段距离**：`min(max(20, segmentM − traveledM % segmentM), max(20, remainingKm·1000))` —— 最后一个机动段不会超过剩余路程（`:861`）。
- **剩余时间 / 到达时刻**：`remainingMin = max(1, round(remainingKm / max(8, speed) · 60 · timeFactor))`，`eta = clock + remainingMin`。
- **SOC**：行驶 = `max(socFloor, socStart − drainPerSec·t)`；充电 = `min(socTarget, socStart + chargeRatePerSec·t)`，其中 `chargeRatePerSec = 100·powerKwStart / (capacityKwh·3600)`（`:797-801`）。
- **续航**：电 = `round(soc/100 · FULL_RANGE_KM(440) · rangeFactor)`；油 = `round(fuel%/100 · FUEL_TANK_L(55) · 100/max(3, fuelL100))`。
- **`rangeFactor`**（`:743-751`）：`畅通 .97 / 停车 .88 / 拥堵 .78 / 其它(缓行) .9`；纯电再按外温扣 `≤5 °C −.14`、`≤10 °C −.09`、`≤16 °C −.04`。
- **单耗**：`consumptionKwh100 = consumptionBase + consumptionPerKmh·speed`（充电且车速 0 → `null`）；燃油同理给 `fuelL100`。
- **车内温度**（`:753-760`）：目标 = `(driverSetC + passengerSetC)/2 + (fanLevel ≥ 4 ? 0.4 : 0)`；开空调 `ambient + (target−ambient)·(1 − e^(−t/420))`，关空调 `ambient + (target−ambient)·e^(−t/900)`。
- **电池温度**：`clamp(22 + speed·0.04 + (充电? soc·0.14 : 0) + 噪声, 18, 42)`；**水温** `88 + 6·(1 − e^(−t/420)) + speed·0.02`；**转速** `round((800 + speed·22 + 噪声)/50)·50`。
- **胎压**：`clamp(base + speed·0.0012 + t·0.000004 + 噪声·0.03, 1.9, 2.8)`，任一轮 `≤ 2.05 bar` 生成 `tireWarn`。
- **媒体**：曲目时长求和取模，`positionSec = (startOffsetSec + t) % total` 落到具体曲目并 clamp 到 `durationSec`；非「播放中」时 `positionSec` 用起始偏移；`nextTitle` = 下一首曲名。
- **事件距离**：`(startM − traveledM % loopM) mod loopM`，`< 80 m` 时改回 `loopM`（避免事件贴脸）。
- **充电**（`:796-833`）：`taper = soc < 68 ? 1 : max(0.5, 1 − (soc−68)·0.018)`，功率 `clamp(powerKwStart·taper + 电网波动(±3 kW 每 120 秒一档), 45, 140)`；`voltageV = 402 + (soc−50)·0.16`；`currentA = 1000·kW / V`；`minutesToFull = ceil(剩余 kWh / max(6, kW) · 60)`；`billKwh = (soc − socStart)/100 · capacityKwh`、`billYuan = billKwh · pricePerKwh`。
- **告警**（`:1019-1038`）：事件 `前方 <距离> <类型> <建议速度>`；超速 `超过限速 X（当前 Y）`；`soc ≤ 20` → `电量 N% · 就近补电`；油量 ≤ 20 → `油量偏低 N% · 就近加油`；胎压告警；`充电中 X kW · Y 分钟充满`。

## Requirements

### Requirement: 快照 MUST 只由 `(preset, simSec, seed)` 决定

MUST NOT 使用 `Math.random()`、当前时间、进程状态。`simSec` MUST clamp 到 `[0, 86400]`，缺省用预设的 `defaultSimSec`；`seed` 缺省 `7`（`DEFAULT_SEED`，`:169`；非有限值也回落到 7）。

#### Scenario: 同参数两次完全一致
- **WHEN** 连跑两次 `node demo/server/hmi-sim.ts --preset jam --at 2520 --seed 7 --pretty`
- **THEN** 两份 JSON 逐字段相同（自检第 15 节断言）

### Requirement: 随时间推进的量 MUST 单调

`simSec` 增大时：行驶中 `soc` MUST 不升、`rangeKm` MUST 不升（同一 preset/seed）；`remainingKm`、`remainingMin` MUST 不增；`odometerKm`、`tripKm` MUST 不降；充电中 `soc` MUST 不降、`minutesToFull` MUST 不增；`positionSec ≤ durationSec`；`speed ≤ 当时限速`。

#### Scenario: 拥堵 42 分钟后的实测读数（`jam @ 2520`，seed 7）
- **THEN** `clock 09:23`、`河南中路 / 限速 60 / 缓行`、`speed 11`、`odometer 21447 / trip 22.4`、`soc 53.5% / 续航 202 km / 13 kWh/100km`、`cabinC 23.9`、`nav 448 米后 河南中路 → 人民路 / 剩余 39 分钟 / ETA 10:02`、事件 `248 m 测速相机`、`3600 m 事故`、`charging null`、`controls {}`

#### Scenario: 高速 30 分钟
- **WHEN** `highway-acc @ 1800`
- **THEN** 车速 `101 km/h`、当时限速 `120`（已过 `afterSec 720`）、小计里程约 `90.1 km`

#### Scenario: 燃油对照
- **WHEN** `fuel-city @ 1500`
- **THEN** `fuelLevelPct 19.2%`、续航 `135 km`、`coolantC 94.8 °C`、`rpm 1900`、`fuelL100 7.8 L/100km`

### Requirement: 模拟读数 MUST 让位于块里的显式指令

`explicitFromBlocks` MUST 与 `compileHmiBlocks` 同粒度地识别「块写过哪些读数」：`SPEED/NAV/ROUTE/STATUS/CARD` 记整域；`CLIMATE` 按 `主驾|驾驶员|左边`、`副驾|乘客|右边`、`风量|风速|\d档`、`内循环|外循环|自动|制冷|制热` 记到**具体键**；`MEDIA` 按 `音量|volume` 记 `volume`、剩余文字记 `title/artist`；`CONTROL` 的 `temp-driver/temp-passenger/fan/volume` 也记为显式。
`simMergeHmiData` MUST 跳过这些键（`maxCards` 缺省 2）。

#### Scenario: 「空调主驾 26 度」不被模拟覆盖
- **WHEN** `--sim rain-night --prompt "下雨晚上开车，空调主驾 26 度"`
- **THEN** 画面温度是 26°，不是预设的 24°/23°；同一条里的风量、循环方式仍来自模拟

#### Scenario: 用户写的歌名不被换歌
- **WHEN** `MEDIA 夜航` + `--sim jam`
- **THEN** 卡片标题是「夜航」，且不注入 `media.position`（避免「用户歌名 + 模拟曲目时长」混搭，缺时长时卡片退回「音量 30」口径）

### Requirement: 模拟卡 MUST 有预算与优先级

卡标题固定（`CARD_TITLES`，`:1108-1120`）：`车辆状态 / 电量·续航 / 油量·续航 / 充电 / 胎压 / 路况·限速 / 前方事件 / 媒体 / 附近停车场 / 座舱空调 / 即将到达`。
每个预设给一个偏好顺序（`CARD_ORDER`，`:1122-1131`，例如 `jam: road, incidents, electric, media, vehicle, tire`）；原型自带的卡（`ARCHETYPE_CARD`，`:1134-1140`：parking→`附近停车场`、media→`媒体`、climate→`座舱空调`、arrival→`即将到达`、navigation→无）MUST NOT 被模拟卡挤掉。

注入方式 MUST 是**编译前追加 `CARD` 块**（`hmi-cli.ts` 的 `simCardLines`），因为 HUD 槽与卡片数在 composer 里由 `data.cards` 决定；事后改 `data.cards` 不会新增 HUD 组件。

#### Scenario: 卡数闸门
- **WHEN** `--sim` 且没有手写 `CARD`
- **THEN** 模拟卡 ≤ 2 张、总卡 ≤ 3 张；`hmi-cli` 带 warning「模拟预设 X（simSec N）：并入 K 张 HUD 卡」

### Requirement: CLI MUST 能在无后台的情况下独立验证模拟

```text
node demo/server/hmi-sim.ts --list                          文本表
node demo/server/hmi-sim.ts --list --json                   {ok, presets, controlDomains}
node demo/server/hmi-sim.ts --preset jam --at 2520 --seed 7 [--json|--text]
node demo/server/hmi-sim.ts --preset charging --control '[{"domain":"energy","key":"soc","value":70}]'
```

`--at` / `--seed` 非整数 MUST 直接 `hmi-sim: …` 并 `exit 1`（`:1690-1699`）；未知预设名 MUST 报错并列出可用名（`specFor`，`:688-694`）。

#### Scenario: 摘要字段
- **WHEN** `hmi-cli --sim` 成功
- **THEN** payload 的 `sim` 摘要含 `{preset, simSec, clock, speed, soc, cardsAdded, alerts}`

## 已知边界

1. `traveledMeters` 是 1 秒一步的循环累加，`simSec = 86400` 时一次调用要迭代一天步长（可复现但不廉价）。
2. 模拟读数不改地图层：`nav incidents` / `search.lots` 只进卡片区的卡与 `data`，不会自动变成 `root.mapAssets` 里的 POI（覆盖物仍由 `POI/MAP` 块或原型决定）。
3. `data.media` 没有服务端文字绑定路径（车控栏只绑 `/climate/*`、`/speed`、`/status/text`），媒体读数只通过卡片区的卡呈现。
4. `jam` 的 `segment` 是「缓行」而不是「拥堵」，因此 `rangeFactor` 走 0.9 档而不是 0.78。
5. `charging` 预设 `speed.lo == speed.hi == 0` → `speedAt` 直接返回 0、`gear` 为 `P`。
6. 控制台 UI 的预设下拉硬编码了同样 8 项（`console/app.js:711-723`），新增预设 MUST 同步 `SIM_PRESETS`、UI 硬编码、`docs/hmi-features-and-sim.md` 三处。

## 勘误与未覆盖行为（2026-12-02 审计快照）

- 主文件 `demo/server/hmi-sim.ts` 当前 **1,870 行**（文档旧值 1,739）；`SIM_PRESET_NAMES` 的 8 个预设名与文档一致（`city-cruise / highway / rain-night / fuel-city / charging / quiet-night / holiday / jam`，以 `node demo/server/hmi-sim.ts --list --json` 为准）。
- 拥堵预设的时间倍率实测是 **1.05**，不是文档写的 1.6–2.4；「剩余分钟」这类派生量在拥堵段按 1.05 推进。
- `cabinC` 的主开关是 `climate.powerOn`（`acOn` 不参与）；只改 `acOn` 不会让车内温度曲线动。
- 「`remainingMin` 单调递减」这条断言在实现上**不可满足**（同一趟里空调开/关会改变能耗，进而让剩余时间回升）；文档保留这条断言会误导后续校验，应改成「同参数下单调」。
- `snapshot.controls` 只为车控指令回填原值（见 `vehicle-control-simulation` 勘误），不是最终派生值；用快照 + `controls` 复现同一时刻不保证一致。
- 媒体标题/艺人/专辑的「40 字」按字计（`[...text].length`），其余长度闸（提示词、场景文字）仍按 UTF-16 计。
- `MEDIA` 块的「剩余文字」= 剥掉 `播放 / 听 / 放 / 音乐 / 媒体 / 电台 / 收音机 / 下一首 / 上一首 / 暂停 / 停止 / 静音 / 蓝牙 / USB / 本地` 之后剩下的文字；这是标题兜底的实际规则，不是「取第一个非数字词」。
- `simSnapshotText(snapshot)` 是给控制台/CLI 的一行摘要（车速 · 挡位 · 剩余 · 空调 · 媒体），文档此前未登记。
