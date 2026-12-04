# 车机功能清单与模拟数据接口（v1）

> 目的：把「车机该有哪些功能」整理清楚，并且给每个功能配一个**照真实车机接口形状做的模拟接口**，
> 让后台按场景文字生成场景 JSON 时，画面里的数字是有来源、会随时间变的，而不是写死的样例文字。

## 1. 真实接口依据（不是我们自己编的字段名）

| 依据 | 能拿到什么 |
| --- | --- |
| [AOSP 车辆 HAL `vehicle_value` 联合](https://source.android.google.cn/reference/hal/unionvehicle__value) | `vehicle_speed`、`engine_coolant_temperature`、`is_fuel_level_low` 这类整车信号的原型 |
| [Android `ClimateProfileRequest`](https://developer.android.google.cn/reference/kotlin/androidx/car/app/hardware/climate/ClimateProfileRequest) | 座舱按**分区（zone）**取型：HVAC 功率、风向、车厢温度、分区映射 |
| [Qt IF Android Automotive 车辆属性表](https://doc.qt.io/QtAndroidAutomotive/qtandroidautomotive-vehicle-properties.html) | 一整套属性名：`HVAC_POWER_ON / HVAC_AC_ON / HVAC_MAX_AC_ON / HVAC_DUAL_ON / HVAC_AUTO_ON / HVAC_TEMPERATURE_CURRENT / HVAC_TEMPERATURE_SET / HVAC_FAN_DIRECTION / HVAC_ACTUAL_FAN_SPEED_RPM / HVAC_FAN_SPEED / HVAC_DEFROSTER / HVAC_RECIRC_ON / HVAC_AUTO_RECIRC_ON / HVAC_SEAT_VENTILATION / HVAC_MAX_DEFROST_ON / HVAC_SEAT_TEMPERATURE / HVAC_SIDE_MIRROR_HEAT / HVAC_STEERING_WHEEL_HEAT / HVAC_TEMPERATURE_DISPLAY_UNITS` |
| [OBD-II 命令参考](https://shinylib.net/obd/commands/) | `PID 0x03` 燃油系统状态、`PID 0x11` 节气门绝对开度（线控油门有 12–18% 的地板值）、`PID 0x5A` 相对油门踏板 |
| [车载终端参数表（Ruptela）](https://vehicles.ruptela.com/vehicle/285) | 实际会上报的量：车速 km/h、发动机油耗 L/h、冷却液温度 °C、环境空气温度 °C、蓄电池电压 V / 电流 A、单体电压 min/max/avg |
| [智能电池 SMB 规范](http://ww1.microchip.com/downloads/en/devicedoc/40238b_cn.pdf) | `RelativeStateOfCharge (0x0d)`、`AbsoluteStateOfCharge (0x0e)`、`RemainingCapacity (0x0f)`、`FullChargeCapacity (0x10)`、`MaxError` |
| [Magic Lane 导航指引对象](https://developer.magiclane.com/docs/ios/guides/core/navigation-instructions/) | 实时指引：当前街道、**限速上下文**、剩余时间/距离、**车道指引**、下一个机动动作（区分「导航中动态指引」与「算路后静态路段表」） |
| [Sygic 导航事件流](https://developers.sygic.com/maps-sdk/android/navigation/) | `incidents` 流：测速相机 / 闯红灯相机 / 区间测速 / 学校区 / 事故，每条带 `distance` 与 `recommendedSpeed` |
| [MediaSession（媒体会话）元数据](https://pub.dev/documentation/mpv_audio_kit/latest/mpv_audio_kit/MediaSession-class.html) | 系统级媒体会话字段：`title / artist / album / duration / artwork` + 播放状态，对接蓝牙 AVRCP、耳机按键、音频焦点 |

## 2. 功能清单（按域拆，每行都写「真实来源 → 我们的落点」）

### 2.1 基本 / 仪表

| 功能 | 真实来源 | 我们的落点 |
| --- | --- | --- |
| 车速 | `vehicle_speed` / OBD VSS（km/h） | 槽位 `gauge`（活字 `/speed`），块 `SPEED` |
| 小计里程 / 总里程 | 仪表板计数 | 卡片正文 |
| 转速、瞬时油耗/电耗 | `PID 0x0C`、油耗 L/h | 卡片正文 |
| 冷却液温度（油车） | `engine_coolant_temperature` | 卡片正文 |
| 蓄电池电压 / 电流 | OBD V/A | 卡片正文（诊断卡） |
| 胎压（四轮） | 胎压监测 | 卡片正文 |
| 环境温度 / 时间 | 环境空气温度、系统时钟 | 槽位 `status`，块 `STATUS` |
| 灯光、雨刮、车门/车窗/后备箱 | `LIGHT_*`、`WINDOW_POSITION_*`、`DOOR_*` | 底部 `dash` 热区 + 卡片正文 |
| 驾驶模式、能量回收 | 整车模式 | 卡片正文 |

### 2.2 车控（座舱）

| 功能 | 真实来源（属性名） | 我们的落点 |
| --- | --- | --- |
| 开关 / A/C / MAX A/C / 双区 / 自动 | `HVAC_POWER_ON / AC_ON / MAX_AC_ON / DUAL_ON / AUTO_ON` | 块 `CLIMATE`、槽位 `dash` |
| 分区目标温度 / 实测温度 | `HVAC_TEMPERATURE_SET / HVAC_TEMPERATURE_CURRENT`（按 zone） | `/climate.driver`、`/climate.passenger` |
| 风量（档位 + 实际 RPM）、风向 | `HVAC_FAN_SPEED`、`HVAC_ACTUAL_FAN_SPEED_RPM`、`HVAC_FAN_DIRECTION` | `/climate.fan` |
| 内/外循环、自动循环 | `HVAC_RECIRC_ON`、`HVAC_AUTO_RECIRC_ON` | `/climate.mode` |
| 前挡除霜 / MAX 除霜 / 后窗、后视镜加热 | `HVAC_DEFROSTER`、`HVAC_MAX_DEFROST_ON`、`HVAC_SIDE_MIRROR_HEAT` | 热区 `defrost` + 状态 |
| 座椅加热 / 通风、方向盘加热 | `HVAC_SEAT_TEMPERATURE`、`HVAC_SEAT_VENTILATION`、`HVAC_STEERING_WHEEL_HEAT` | 热区 `seat-driver/seat-passenger` + 卡片区的卡 |
| 温度显示单位 | `HVAC_TEMPERATURE_DISPLAY_UNITS` | 卡正文单位 |

### 2.3 音乐 / 媒体

| 功能 | 真实来源 | 我们的落点 |
| --- | --- | --- |
| 当前曲目元数据 | MediaSession `title / artist / album / duration` | `/media.title`、`/media.artist`、卡正文 |
| 播放状态与进度 | playback state、`position` | `/media.position`（`2:14 / 4:38`） |
| 音量、静音、音源焦点 | 音频流音量、`AudioFocus` | `/media.volume`，块 `MEDIA`，热区 `volume` |
| 音源切换（蓝牙 / USB / 网络 / 本地） | 媒体会话源 | 卡正文 |
| 电台（FM/AM/DAB 频率、台名、节目类型） | 调谐器 | `/media.artist` 里带 `FM 92.1` |
| 播放列表 / 上一曲下一曲 | 队列 | `/media.playlist[]`（整屏播放器三行）、车控栏之外的热区 `prev_track` / `next_track` |

「听音乐 / 播放器」这一类请求落成**整屏播放器**原型 `music`（`player` 槽），不是地图上的媒体卡：封面 / 曲目 / 进度 / 播放控制 / 播放列表都在画面上，导航地图被整屏底板盖掉。美术说明与边界见 `openspec/specs/car-screen-rendering/spec.md` 已知边界第 13 条。

### 2.4 导航

| 功能 | 真实来源 | 我们的落点 |
| --- | --- | --- |
| 下一机动动作（距离、动作、路名） | 指引对象 maneuver | 槽位 `nav`（`/nav/distance|label|road`），块 `NAV` |
| 剩余距离 / 剩余时间 / 预计到达 | remaining distance / time、ETA | 槽位 `route`（`/route/distance|time`），块 `ROUTE` |
| 车道指引、分歧提示 | lane guidance | 卡片正文 |
| 路段限速、当前是否超速 | 限速上下文 | 卡片正文（「限速 80 · 当前 74」） |
| 前方事件：测速 / 事故 / 施工 / 学校区 | `incidents`（`distance`、`recommendedSpeed`） | 卡片正文 + 地图 POI |
| 路况分段（畅通/缓行/拥堵） | 路况 | 卡正文、`SPEED` 取值区间 |
| 途经点 / 目的地 / 充电桩 POI | POI 搜索 | 块 `POI`、地图覆盖物 |
| 附近停车场（车位数、距离、价格） | POI 详情 | `search` 数据 + `CARD` |

### 2.5 能量 / 充电（纯电与混动）

| 功能 | 真实来源 | 我们的落点 |
| --- | --- | --- |
| 电量 SOC、剩余容量 | `RelativeStateOfCharge`、`RemainingCapacity` | 卡片正文、卡「电量偏低」 |
| 续航（CLTC 与实际） | 续航计算 | 卡正文 |
| 充电中：功率、电压/电流、预计充满时间 | 充电桩 + BMS | 卡正文（`charging` preset） |
| 充电站（桩数、功率、单价、距离） | POI 详情 | 卡正文 + `POI` |
| 能量流 / 回收强度 | 整车能量管理 | 卡正文 |
| 油车对照：油量、是否偏低 | `is_fuel_level_low`、燃油液位 | `fuel-city` preset |

## 3. 模拟接口契约 v1

### 3.1 形态

- 模拟器是一个纯计算模块（不联网、不依赖第三方库），**给定预设 + 模拟时刻秒数就能算出同一份快照**（可复现）。
- 快照随时间推进（`tick(dtSec)`），所以「同一句话、不同时刻」画面数字不同，但可复现。
- 模拟接口只负责**状态与读数**；界面怎么拼仍由现有编译器决定（不新增客户端组件类型）。

### 3.2 预设（preset）

| preset | 场景 | 关键取值范围 |
| --- | --- | --- |
| `city-cruise` | 市区巡航 | 45–65 km/h，限速 60，SOC 62–71% |
| `jam` | 市区拥堵 | 6–22 km/h，剩余时间膨胀 1.6–2.4 倍，空调负荷升高 |
| `highway-acc` | 高速 ACC 跟车 | 92–104 km/h，限速 100/120，跟车距离 2 档，车道保持激活 |
| `parking-search` | 找车位 / 就近停车 | 8–25 km/h，停车场 POI 3–5 处（距离、价格、剩余车位） |
| `charging` | 充电中 | 直流 60–140 kW，SOC 上升，预计充满剩余时间递减 |
| `arrival` | 即将到达 | 剩余 < 800 米、< 3 分钟，车速递减，目的地提示 |
| `rain-night` | 雨夜 | 外温 3–8 °C、雨刮开、除霜开、后视镜加热开、照度低 |
| `fuel-city` | 燃油车对照 | 油量 %、冷却液 88–96 °C、转速、瞬时油耗 L/100km |

### 3.3 快照 JSON（字段与单位）

下面这份不是示意值，是 `node demo/server/hmi-sim.ts --preset jam --at 2520` 的真实输出（注释是我加的说明）：

```jsonc
{
  "preset": "jam",
  "label": "市区拥堵",            // 中文标签（后台下拉直接显示这个）
  "clock": "09:23",            // 模拟时刻（HH:MM，24h）
  "simSec": 2520,              // 预设内已经跑了多少秒
  "seed": 7,                   // 噪声种子：同 preset + simSec + seed → 同一份快照
  "geo": {"city": "上海", "road": "河南中路", "speedLimit": 60, "segment": "缓行"},
  "vehicle": {
    "speed": 11,               // km/h：拥堵场景就是走不动，不会给你 70
    "gear": "D",
    "odometerKm": 21447,       // 总里程随 simSec 累加
    "tripKm": 22.4,            // 本次小计里程
    "driverPresent": true,
    "doors": {"driver": "关", "passenger": "关", "rearLeft": "关", "rearRight": "关"},
    "lights": "近光", "wiper": "关", "ambientC": 12,
    "tireBar": [2.42, 2.45, 2.38, 2.43],   // 左前 右前 左后 右后（bar，两位小数）
    "tireWarn": null
  },
  "energy": {
    "kind": "electric",        // electric | combustion
    "soc": 53.5,               // %
    "rangeKm": 202,            // = soc × 满电续航 × 路况系数（拥堵 0.78）
    "consumptionKwh100": 13,
    "batteryC": 23.2,
    "regen": "强",
    "fuelLevelPct": null,      // combustion 时用
    "coolantC": null,
    "rpm": null,
    "fuelL100": null
  },
  "climate": {
    "powerOn": true, "acOn": true, "autoOn": false, "dualOn": true,
    "driverSetC": 24, "passengerSetC": 23, "cabinC": 23.9,   // cabinC 按时间渐近到设定值
    "fanLevel": 4, "fanDirection": "吹面",
    "recirc": "外循环", "defrost": false,
    "seatHeat": {"driver": 0, "passenger": 0}, "steeringWheelHeat": false
  },
  "media": {
    "source": "网络电台",       // 蓝牙 | USB | 网络电台 | 本地 | DAB
    "title": "中山北路", "artist": "港口电台 · FM 92.1",
    "album": "城市侧", "durationSec": 232, "positionSec": 104,   // positionSec 永远 ≤ durationSec
    "playback": "播放中",       // 播放中 | 暂停 | 停止
    "volume": 28, "muted": false,
    "nextTitle": "路况快报"
  },
  "nav": {
    "active": true,
    "maneuver": "右转", "maneuverDistanceM": 448, "road": "河南中路", "nextRoad": "人民路",
    "remainingKm": 6.8, "remainingMin": 39, "eta": "10:02",   // 剩余时间 ≥ 剩余距离 ÷ 限速
    "lanes": ["直行+右转", "右转"], "traffic": "缓行",
    "incidents": [
      {"type": "测速相机", "speedLimit": 60, "distanceM": 248, "recommendedSpeed": 60},
      {"type": "事故", "speedLimit": 60, "distanceM": 3600, "recommendedSpeed": 45}
    ]
  },
  "charging": null,            // charging preset 时非空：站点 / 接口 / 功率 kW / 电压 V / 电流 A / 剩余分钟 / 单价 / 已充电 kWh / 已花电费 / 目标 SOC
  "adas": {
    "acc": false, "accGapSteps": null, "laneKeep": "未激活",
    "frontVehicleKmh": 14, "blindSpot": false, "camera": "关闭"
  },
  "alerts": ["前方 250 米 测速相机 60", "前方 3.6 公里 事故 45"],
  "controls": {}               // 车控指令落在这辆车上的痕迹，例如 {"climate.driverSetC":"26","media.volume":"60"}
}
```

### 3.4 接口

| 接口 | 作用 |
| --- | --- |
| `node demo/server/hmi-sim.ts --list` | 列出预设与说明 |
| `node demo/server/hmi-sim.ts --preset jam [--at 2520] [--seed 7] [--json]` | 取某个时刻的快照（`--at` = 预设内已跑的秒数；默认就输出紧凑 JSON） |
| `node demo/server/hmi-sim.ts --preset jam --control '[{"domain":"climate","key":"driverSetC","value":26}]'` | 命令行发一次车控指令，回 `{"ok":true,"snapshot":…,"applied":[…],"errors":[…]}`；没全生效时 exit 1 并把原因写到 stderr |
| `node demo/server/hmi-cli.ts … --sim jam --sim-at 2520` | 生成场景时把模拟数据并进去（**主要用法**，不带 `--sim` 时输出和以前逐字节一致） |
| `GET /api/sim/presets`（控制台） | 给后台界面用的预设清单 |
| `GET /api/sim/state?preset=jam&at=2520` | 取快照 |
| `POST /api/sim/control` `{preset, at, actions:[{"domain":"climate","key":"driverSetC","value":26}]}` | 模拟「发出一次车控指令」后回最新快照 |
| `node demo/server/hmi-sim.ts --preset jam --action '{"name":"raise_temp","context":{"side":"driver","delta":1}}'` | 把端上热区动作翻成车控指令（可与 `--control` 同给：先套已有车控，再按结果翻译） |
| `POST /api/sim/action` `{preset, at, controls:[…], action:{"name":"toggle_defrost"}}` | 控制台预览里点热区走这条：回最新快照 + `action.note`（换算不到控制域时给 `action.skipped`，仍是 200） |
| `POST /api/generate` 里加 `"sim": {"preset":"jam","at":2520,"seed":7,"controls":[…]}` | 后台输入场景文字 → 推理/组装 → 带模拟数据的场景 JSON；`controls` 是先套这批车控再生成 |

### 3.5 模拟数据怎么进场景 JSON（不改客户端）

- `vehicle.speed` → `/speed`（槽位 `gauge`）
- `nav.maneuverDistanceM / maneuver / road` → `/nav/*`（槽位 `nav`）
- `nav.remainingKm / remainingMin` → `/route/*`（槽位 `route`）
- `clock` → `/status/text`
- `climate` → `/climate`（座舱卡 + 底部车控栏读数）
- `media` → `/media`（媒体卡）
- 其余读数（`energy` / `vehicle.tireBar` / `adas` / `nav.incidents` / `charging`）→ **卡片区里的卡正文**（`data.cards`）。卡标题按域固定（标题不带空格，能直接当 `CARD` 行的标题）：
  `车辆状态`、`电量·续航`、`油量·续航`、`充电`、`胎压`、`路况·限速`、`前方事件`、`媒体`、`附近停车场`、`座舱空调`、`即将到达`。
- 每次最多补 **2 张**模拟卡，画面上卡片区的卡总数 **≤ 3**（原型自带的卡由模拟器接管内容；用户或模型写过的同名卡不重复加）。
  卡正文一行放得下（≤ 30 字，卡片宽 ≤ 520 px）。
- 卡片的标题与正文绑到 `/cards/{i}/title`、`/cards/{i}/body`（`composeHud` 不再写死文字）：之后只发一条 `updateDataModel` 就能换掉卡内容。
- 已有的块永远优先：模型/Agent 写了 `SPEED / NAV / ROUTE / STATUS / CLIMATE / MEDIA / CONTROL / CARD` 时，模拟数据只填**没被写过的**字段，不覆盖显式指令。
  判定粒度跟 `compileHmiBlocks` 的读法对齐：`CLIMATE 26 度` 算显式写了 `/climate/driver`，`副驾 24 度` 算写了 `/climate/passenger`，
  `CONTROL temp-driver … 26度` 也算写了主驾温度；用户点名了歌，就不塞模拟曲库的进度和时长（那张媒体卡改用「音量 N」）。

模拟车控（`simControl` / `POST /api/sim/control`）按域收，非法的直接报错、不猜：

| domain | 能改的 key | 边界与副作用 |
| --- | --- | --- |
| `climate` | `powerOn` `acOn` `autoOn` `dualOn` `defrost` `steeringWheelHeat` / `driverSetC` `passengerSetC` `fanLevel` `seatHeatDriver` `seatHeatPassenger` / `fanDirection` `recirc` | 温度 14–32、风量 0–7、座椅加热 0–3；改完 `cabinC` 按同一套渐近模型重算 |
| `media` | `playback` `source` `muted` `volume` `positionSec` `title` `artist` `album` | 音量 0–100；`positionSec` 收进当前这首歌的长度内 |
| `adas` | `acc` `accGapSteps` `laneKeep` `blindSpot` `camera` | 跟车档位 1–4；ACC 关掉跟车距离与前车车速一起清空 |
| `vehicle` | `lights` `wiper` `gear` `driverPresent` `doorDriver` `doorPassenger` `doorRearLeft` `doorRearRight` | 灯光/雨刮/挡位用枚举；车门写 `开` / `关` |
| `energy` | `soc` `fuelLevelPct` `regen` | 0–100 %；改完 `rangeKm` 按新 SOC / 油量重算；给油车发 `soc` 会被挡下并说明 |

生效的指令记在 `snapshot.controls`（例如 `{"climate.driverSetC":"26","media.volume":"60"}`），CLI 还回 `applied` / `errors` 两个数组；
只要有一条没生效就 exit 1，原因逐条写到 stderr，控制台把它转成 400 + 中文说明。

### 3.6 真实性要求（验收时按这个挑数据）

- 单位与量级要对：胎压 bar 两位小数、SOC 整数 %、续航与 SOC 自洽（`range ≈ soc × 满电续航 × 路况系数`）、
  车速与限速和路况自洽（拥堵不会 70 km/h）、剩余时间 ≥ 剩余距离 ÷ 限速、曲目进度 ≤ 时长、
  充电时 SOC 单调上升且预计充满时间单调下降。
- 路网、限速、充电站、曲目用中国城市常见取值（路名可沿用素材里的上海路网：世纪大道西辅路、中山北路、河南中路、延安高架）。
- 同一 preset 同一 `at` 必须给出同一份快照（可复现，便于回归测试）；`simSec` 变了读数就要变，否则画面看起来是死的。
- 卡片文字绑到数据模型（`/cards/{i}/title|body`），端上后续只发一条 `updateDataModel` 也能换卡内容。
- 回归入口：`node demo/server/selftest-hmi.ts` 的第 15 / 16 / 17 / 17b 节就是照上面这几条写的
  （确定性、单调性、块优先、卡预算 ≤ 2 / 总数 ≤ 3、非法车控逐条报错）。

### 3.7 热区 → 车控：预览里按下去真的会变

画面上的热区动作（`toggle_defrost` / `raise_temp` / `cycle_volume` …）和模拟控制域是**两套词表**：前者是端上「点哪条数据」的声明，
后者是白名单里的属性名。中间必须有一层显式翻译（`hmi-sim.ts` 的 `simActionToControls()`），按**当前快照**算成绝对值再下发：

| 动作（`context`） | 翻成 | 口径 |
| --- | --- | --- |
| `toggle_defrost` / `toggle_heater` | `climate.defrost` / `climate.steeringWheelHeat` 取反 | 跟端上 `applyHmiAction` 同语义 |
| `toggle_seat_heat`（`side`） | `climate.seatHeatDriver/Passenger`：0 → 1，>0 → 0 | 端上只有一个布尔开关 |
| `cycle_fan_level`（`max`） | `climate.fanLevel` = `(当前 % max) + 1` | 默认 4 档循环 |
| `raise_temp`（`side`、`delta`） | `climate.driverSetC/passengerSetC` ± delta | 夹在 16–30（端上范围比白名单 14–32 窄） |
| `cycle_volume`（`max`） | `media.volume` +10，超上限回 10 | 与端上一致 |
| `toggle_play` | `media.playback` = 播放中 ↔ 暂停 | 枚举取白名单原值 |
| `zoom_*` / `select_*` / `open_*` / `next_track` … | 不下发 | 端上只改数据模型，`action.skipped` 会说明原因 |

控制台里的链路（预览是 `srcdoc` iframe，和后台同源）：

1. 点热区 → 预览 `postMessage({kind:'hmi-preview-action', action:{name,context,sourceComponentId,surfaceId}})` 回父窗口；
2. 控制台 `applyPreviewAction()` 带上**已下发过的车控**（`state.simControls`，按 `domain.key` 去重累加）POST `/api/sim/action`；
3. node 先套 `--control` 再翻 `--action`，回 `action.controls` / `action.note`；
4. 控制台把这批车控塞进 `/api/generate` 的 `sim.controls`（`hmi-cli.ts` 的 `--sim-control` 先套再并数据），画面按新快照重新生成。

实测（`city-cruise @300`，控制台预览，CDP 点的是真实热区）：主驾温度 `24° → 25°`；再点一次 `25° → 26°`（累加生效）；
点「媒体」（`open_media`）只提示「这个动作只改端上数据模型，模拟器没有对应控制域」，画面不动。自检第 17b 节 12 条断言覆盖这条翻译。

边界：**车机端 App（WebView）仍然是本地状态机**，热区只改 `data.state` / `/state/*`，不回传后台；
「按下去真的会变」在预览里是真的改了模拟车况，在车机端是端上自己翻状态——两条路都验过，但只有预览这条能让后台重新生成。
## 4. 后台输入示例 → 选哪个预设 → 端上该看到什么

后台输入还是自然语言；预设由推理这步选（Agent 或本地模型），也可以在后台下拉里直接指定。

| 你在后台输入 | preset | 推理应写出的块 | 端上应出现的真实感读数 |
| --- | --- | --- | --- |
| 早高峰拥堵，还剩 6.8 公里 | `jam`（`--at 2520`） | 说了距离就 `ROUTE 6.8 39`，车速 / 机动点 / 事件由模拟填 | 实测：车速 11、`450 米后 右转 人民路`、剩余 6.8 公里 / 39 分钟、ETA 10:02、限速 60、「前方 250 米 测速相机 60」卡 |
| 内环高架 ACC 跟车巡航，前方有车 | `highway-acc` | `SCREEN 3d 巡航` `NAV 1.2公里后 直行 延安高架` `ROUTE 21 17` | 车速 96–104、限速 100/120、ACC 跟车 2 档、车道保持激活、能耗 15 kWh/100km |
| 电量不多了，就近找充电桩充电 | `charging` | `CARD 电量偏低 …` `POI 充电站 …` | 充电卡：特来电 · 外滩 P5 · 直流 · 1.42 元/度，`at=1200` 时 83.8 kW · 5 分钟充满 · 已充 37.4 kWh / 53.11 元，SOC 34→90 单调上升 |
| 找个停车场停车，中央商场附近 | `parking-search` | `SCREEN 3d 找车位` `POI 停车场 poi-parking-3d` | 停车场 3 处（中央商场 180 米 8 元/时、剩余车位）、车速 8–25、胎压卡 |
| 快到了，还有 600 米 2 分钟 | `arrival` | `NAV 600米后 到达 目的地` `ROUTE 0.6 2` | 剩余距离/时间递减、车速下降、到达提示卡 |
| 下雨了，天也黑了，除霜打开 | `rain-night` | `CLIMATE … 除霜` `STATUS 雨夜` | 外温 5 °C、除霜开、后视镜加热开、雨刮间歇、照度低 |
| 放点音乐，音量 60，安静点的 | `city-cruise` | `MEDIA … 音量 60` | 曲目 `夜航 · 港口电台 · FM 92.1 · 2:14 / 4:38`（进度随时间走）、音量 60、下一曲提示 |
| 主驾 26 度，座椅加热开一档 | `city-cruise` | `CLIMATE 主驾 26 风量 2 档 座椅加热 1 档` | 座舱卡 `主驾 26° · 副驾 22°`、座椅加热 1 档、方向盘加热关 |
| 油量不多了，找个加油站（油车） | `fuel-city`（`--at 1500`） | `CARD 油量偏低 …` | 实测：油量 19%、续航 135 km、水温 94.8 °C、转速 1900、瞬时 7.8 L/100km、小计 29.9 km |
| 停车等人，把空调关掉 | `parking-search` | `CLIMATE 关闭` | 空调关、车速 0、座椅/方向盘加热关、车内温度回落 |
| 前方有测速，限速 60 | `jam` | `CARD 前方测速 …` | 「前方 1.2 公里 测速 60」事件卡 + 地图 POI |
| 出远门，看看胎压和续航 | `highway-acc` | `CARD 车辆状态 …` | 胎压 2.42/2.46/2.38/2.41 bar、SOC 71%、实际续航 302 km、小计里程 18.4 km |

约定：**块写过的数字不被模拟数据覆盖**（例如你输入里明确说了「剩余 6.8 公里 26 分钟」，就按你说的显示；没说清的（车速、电量、胎压、曲目进度）才由模拟器填），这样"场景文字优先、其余都有来源"。

## 5. 已经在真机上跑过的组合（MuMu，1920×1200 画面等比缩放到 1600×900）

| 后台输入 | 命令 | 端上实测 |
| --- | --- | --- |
| 市区早高峰拥堵，跟着导航去公司 | `--hmi … --sim jam --sim-at 2520` | 09:23 · 11 km/h · `450 米后 右转 人民路` · 剩余 6.8 公里 39 分钟 · 两张卡（路况·限速 / 前方事件）· 底部 24° / 23° / 4 档 · `.shots/mumu-sim-jam.png` |
| 在特来电充电桩充电，插着充电枪 | `--sim charging --sim-at 1200` | 21:35 · 0 km/h · `200 米后 到达 外滩 P5 充电区` · 充电卡 83.8 kW · 5 分钟充满 · 82% / 303 km · `.shots/mumu-sim-charging.png` |
| 在商圈里找一个空车位停下 | `--sim parking-search --sim-at 900` | 19:55 · 17 km/h · 中央商场 180 米 · 余 12 位 · 8 元/时 · 限速 40 · `.shots/mumu-sim-parking.png` |
| 高速上开着 ACC 跟车 | `--sim highway-acc --sim-at 1800` | 09:35 · 101 km/h（限速 120，不越） · 小计 90.1 km · `.shots/mumu-sim-highway.png` |
| 快到了，靠右准备停车 | `--sim arrival --sim-at 600` | 22:15 · 19 km/h · `200 米后 到达 世纪大道西辅路` · 「即将到达：剩余 200 米 · 22:16 到达」卡 · 剩余 0.2 公里 1 分钟 · `.shots/mumu-sim-arrival2.png` |
| 雨夜里开车，雾灯雨刮开着，前挡除霜打开，音量小一点 | `--hmi-model --prompt … --sim rain-night --sim-at 1800` | 模型写出 `CLIMATE 主驾 26 副驾 24 风量 2 档 内循环` / `MEDIA … 音量 30` / `CONTROL defrost` → 端上座舱卡与底部读数就是模型写的 26° / 24° / 2 档；车速 45、外温 5°、近光+雾灯、曲目进度由模拟补 · `.shots/mumu-model-rain.png` |

到这一步算验证到了三件事：**同一预设同一秒数可复现**、**块写过的数字不被模拟覆盖**、**卡片区的卡不越预算（模拟 ≤ 2 张、总数 ≤ 3）且卡文字绑到数据模型**。

## 6. 画面素材从哪来（3D / 2D 两套变体的现状）

素材全部来自 `D:\BaiduNetdiskDownload\HMI概念导航Demo.sketch`：`sketch-tools/export-assets.js` 按图层 id 导出 artboard 级素材（现 60 条）→ `decompose-artboard.js` 拆成 74 个部件（3D 41 / 2D 33）→ `gen-hmi-registry.js` 出注册表 **134 条**（3d 77 / 2d 57）与 10 个槽位 → `sync-demo-assets.js` 把 **208** 个 SVG 拷到 `demo/public/hmi/**` 由 Vite 伺服。

| 组 | 条数 | 说明 |
| --- | --- | --- |
| parts | 74 | 拆出来的部件，带 `slot / hit / context` |
| components | 16 | 8 个 widget × 2 变体的整块挂件 |
| controls | 11 | 车控栏控件（只有 3D 条目，2D 靠字形映射） |
| map | 14 | 地图覆盖物（3D 7 样 / 2D 7 样：`route-path-2d poi-parking-2d poi-mall-2d poi-pin-2d poi-garden-2d poi-flag-2d location-halo-2d`） |
| plates | 6 | 去字底板（导航卡 / 路线条 / 时速表 × 2 变体） |
| status-icons | 5 | 状态栏图标 + 时钟占位 |
| status-glyphs | 4 | 本轮从 2D 原稿 `Group 29` 重拆的 `wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d` |
| backgrounds / screens | 2 / 2 | 地图底图与整屏截图（整屏那两条不挂槽） |

语义控件的字形按变体取（注册表里的 `glyph: {"3d","2d"}`，16 条）：2D 车控栏用 `2d-vehicle-model 2d-defrost 2d-heater 2d-seat-driver 2d-temp-driver 2d-fan-level 2d-temp-passenger 2d-seat-passenger 2d-music 2d-phone 2d-volume`，状态栏用重拆的四个 2D 字形；只有 `clock` 沿用 3D（2D 原稿的时钟是文字层）。三个语义 POI 现在各有 2D 徽章（同一原稿图层 Group 35366 / 35367 / 35368 再导一份），`MAP_VARIANT_SUBSTITUTE` 只当「某词干只剩一个变体」时的兜底，正常解析走不到它。

2D 原稿是浅色，所以落点决定墨色：状态栏时钟与车控栏温度/风量在 2D 用 `#22303F`，时速表数字用 `#2180FF`，车控栏底板 `rgba(250,251,253,0.94)`；卡片区的卡、导航卡、路线条在两个变体里都是深底白字（原稿如此）。3D 侧产物不写 `color`，逐字节没变。

名字到素材的解析分五级（精确 key → 别名到词干 → map 组前缀 → 变体替身 → 未知素材），命中后还要过一遍 `toVariant` 换到请求变体：同变体 → 换后缀孪生 → 字形表正向 → 字形表倒排找本尊 → 加后缀兄弟 → 替身（必带告警）。全落空就返回「只有 3D/2D 素材…已跳过」——宁可少画一个挂件，也不在 2D 画面叠一层 3D 光栅。三条实测样本：`MAP 状态栏 100 60`（2d）→ `status-bar-2d`；`MAP poi-parking-3d 800 400`（2d）→ `poi-parking-2d`（孪生，无告警）；`MAP location-arrow-3d 900 400`（2d）→ 跳过 + 告警。
门禁：`node sketch-tools/check-asset-variants.mjs`（10 段 95 条，含「2D 屏三处素材引用全为 2d」「2D 语义 POI 必须落到自己的 2D 徽章且无替身告警」「只有单变体的素材必须明说没画」「dash 11 个热区两变体签名一致」「卡片区 1..6 张卡正文要么画出要么有告警」）与 `node sketch-tools/check-spec-refs.mjs`（`openspec/` 全目录 `file:line` 引用逐条可核对，当轮 196 条；收口后 325 条，见下）。示例快照重跑后与 `.bak-2dpoi/examples/` 哈希完全一致（那一轮 52 份文件 / 42–46 共 199 组件 / 0 告警），3D 产物逐字节未变——那一轮 40 / 41 还是手写的整块快照，本轮已把它们并入生成器，见第 7 节末。

口径同步（2026-12-02 收口，覆盖上面那一轮的旧数字）：示例现在是 **10 份 / 459 组件 / 1 条 warning**（40–47 之外加了 48/49；那 1 条 warning 是 49 故意的 `free_bad_action`），`manifest.json` 54 条 / 9,939 字节；自检 **22 节 / 337 条**；`check-spec-refs` **325 条引用**；素材侧仍是 **10 段 95 条**。

| 真机验证（MuMu 1920×1200） | 命令 | 证据 |
| --- | --- | --- |
| 2D 找车位（重拆字形之后） | `python -u android-demo/tools/console_push.py --hmi --prompt "2D 找附近的停车场，时速 45"` | `mapAssets = poi-pin-2d / location-halo-2d`，字形 `2d-*` + `*-2d`，`.shots/mumu-2d-glyphs.png`（字形换了对但白底落在深色栏上，几乎看不见） |
| 同一句话（补上浅色底墨色之后） | 同上 | 白色控制栏 + 深灰字形 + 深色标签、状态栏深灰字形与深色 `10:21`，`.shots/mumu-2d-glyphs2.png`，局部 `.shots/crop-dash-2d-after.png` / `.shots/crop-status-2d-after.png`，对照原稿 `.shots/original-2d.png` |
| 2D 语义 POI 各有徽章（那一轮） | `adb -s 127.0.0.1:16384 shell "am start -n com.example.a2uidemo/.HmiViewerActivity --es url 'http://127.0.0.1:5173/?example=41_hmi-navigation-2d.json&fit=1'"` | `.shots/mumu-2d-poi.png`（1600×900）：`P 停车场`（蓝底白 P）、`万达广场`（紫底白车）、`山河花园`（蓝底、徽章内原稿无字形）三个徽章形状各异，名称是深色 `#22303F`，浅色地图底上读得清；对照 `.shots/mumu-3d-poi.png`（同一台设备的 3D 示例 42，停车场 / 山河花园照旧、`45 KM/H`）。41 本轮换成部件级快照后同一句再看一遍仍然如此：`.shots/ex41-parking-badge.png` / `.shots/ex41-map.png` |

重跑素材时记一条：`node sketch-tools/export-assets.js <key列表> --merge` 只替换被重跑的 key，不带 `--merge` 会把 manifest 写成只剩那几条。
示例 42–46（`demo/public/examples/`）本轮已随编译器重生成：旧文件里卡片的标题/正文还是写死的字面量，现在是 `/cards/{i}/title|body` 绑定，进度条热区也从 `36×120` 变成 `44×685`（原稿条宽 36 低于车载最小可点宽度，热区左右各放宽到 44 并以条中线对齐）。

## 7. 后台输入场景 → 长连接 → 车机画面（这一轮实测）

架构就是「一台服务器，两头长连接」：`android-demo/server/a2ui_console_server.py`（`127.0.0.1:8787`）是中枢，`GET /stream` 是那条长连接，订阅方只有两个 —— 车机页面 `http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787`（MuMu 的 WebView，`HmiViewerActivity` 承载）和 App 里的 Compose「实时流」。发布侧走 HTTP：`POST /api/generate`（node 侧 `demo/server/hmi-cli.ts` 出块并组装，后台只转发）→ `POST /api/push`（后台广播到 `/stream`）。后台每次生成会新起一个 node 进程，所以改了注册表不用重启后台。

| 在后台输入的场景 | 生成的界面 JSON | 推送与端上 |
| --- | --- | --- |
| `2D 平面 找附近的停车场，时速 45` | 原型 `parking(找车位)`、`variant=2d`、41 组件（`HmiScreen 1 / HmiPanel 2 / HmiText 8 / HmiHotspot 15 / HmiAsset 15`）、`mapAssets=["poi-parking-2d"]`、0 告警 | `clients=1`，3 条消息逐条发出，画面 `.shots/live-1.png` |
| `空调调到 22 度，除霜打开` | `climate(空调)`、3d、37 组件、`mapAssets=["location-halo-3d"]`、0 告警 | 同一连接，画面换成 3D 座舱（主驾 22° / 副驾 24° / 风量 2 档），`.shots/live-3.png` |
| `2D 平面 导航中，剩余 12 公里 25 分钟` | `navigation(导航中)`、2d、56 组件、`mapAssets` 未点名 → 端上自铺 7 个 2D 地图层 | `.shots/live-2.png`：`P 停车场` / `万达广场` / `山河花园` 三个徽章 + 光晕 + 红圈 + 路线 + 箭头全在 |
| `只听歌，音量 60` 带 `sim {preset:"jam",at:2520,seed:7}` | `media(媒体)`、3d、41 组件，`sim` 摘要原样透传，卡片区多一张「路况·限速」卡（缓行 · 限速 60 · 当前 11） | 与不带 sim 时字段一致，只多 `sim` / `simRequest` |
| `我要听音乐` | `music(音乐播放)`、3d、66 组件（`HmiScreen 1 / HmiPanel 13 / HmiText 26 / HmiHotspot 14 / HmiAsset 12`）、`slots=["player","status","dash"]`、子界面 3 张（`vehicle / media / phone`；播放器自己不带卡片，但这三张子界面的卡片详情仍会下钻，设备上一共 9 张全部就绪）、0 告警 | 整屏播放器：封面 `♪`、`夜航 / 港口电台 · FM 92.1 / 2:14 / 4:38`、三行播放列表、底部车控栏；`.shots/player-1.png`（3D）与 `.shots/player-2d.png`（`SCREEN 2d music`，同样 66 组件）；真机 `.shots/mumu-player.png`（1600×900，`子界面 9/9 就绪`：3 张一级 + 6 张卡片详情） |
| `空调调到 22 度，开启除霜和座椅加热，音量 8`（参考库路径） | `resolver`、control、屏「空调-后排/座椅」、3 条消息 102 组件、`resolver.tier=library`、置信度 0.89、证据 3 条（`screen:空调-后排/座椅` / `kw:座椅加热` / `kw:除霜`） | `/api/validate` 0 错误 0 提示；控制台预览单屏 |
| `导航中，剩余 12 公里 25 分钟，车速 88`（意图路径） | `intent-compiler`、navigation、3d、56 组件、`sceneSpec.data = {speed:88, route:{distance:"12", time:"25"}}`、0 告警 | 真机 `queued 3 / clients 3`，`.shots/mumu-intent2.png`（268 米后 进入 世纪大道西辅路 / 剩余 12 公里 25 分钟 / 88 KM/H / 车控栏 `24° / 2 档 / 22°`），点「除霜」写 `/state/defrost true`（`.shots/mumu-intent-tap.png`） |

表里前六行是意图/块路径的历史实测（保留作对照）。**12-03 起控制台的纯自然语言默认改走参考库**（`hmi-cli.ts --resolver`，见 `android-demo/README.md`）：
一句话先检索 Excel 真值屏，命中就出库里的版面（例如空调类 → 「空调-后排/座椅」102 组件，不再是导航底图上的气候 HUD 卡），
没命中才回落意图编译并在 `warnings` 里说明。所以同一个空调 prompt 现在得到的是控制面板，不是一屏地图。

同一轮还把**第二层推理接进了控制台**：`hmi_scene()` 先 `probe_llm` 探模型（结果缓存 60 s），可用才追加 `--resolver-llm`；
库没命中时模型只选 12 类骨架之一 + 填槽位，版面仍取预编译模板并锚定回库屏（`tier=inference`，实测 3–9 s），
输出不合法会先自修（最多 3 轮）；探不到模型或 `A2UI_RESOLVER_LLM=0` 时第二层直接跳过。
实测「今天天气怎么样」→ `inference` / `chat` / 锚定「语音-对话」46 组件 3.1 s；「找附近的停车场，时速 60」→ `inference` / `map` / 「导航-POI/卡片」61 组件；
「空调调到 22 度…」这类库里有屏的句子仍 50–190 ms 直接命中，不会白等推理。第一层截图见 `inventory/resolver/shots/after-resolver-climate.png`，
第二层截图见 `inventory/resolver/shots/after-resolver-console-inference.png`（右栏头「第二层 · 推理锚定库屏 · 屏「语音-对话」 · 置信度 0.85 · 证据 1 条」）。

五份 JSON 都再走了一遍后台侧的 `POST /api/validate`：`ok:true`、0 errors、0 warnings；`GET /api/hmi/scene?prompt=…` 这条 GET 路给出同样的 41 组件与 `poi-parking-2d`。设备侧接线：`python -u android-demo/tools/hmi_live_viewer.py --device 127.0.0.1:16384`（这台 MuMu 15 引擎的 `adb_port` 是 16384，脚本默认的 7555 不通），`GET /health` 从 `clients=0` 变 1（Edge 也进来看画面时是 2），logcat 里 `[a2ui live] 已连接` 与每次推送后的 `已应用 1 条消息` ×3。

这一轮在真机上抓到一个空读数问题：没有 `CLIMATE` 块的场景（导航 / 找车位 / 播放器）里，车控栏那三个数字框是空的（`.shots/mumu-intent.png`）——三条活文字每一屏都画，但原型只给了 `nav / route / speed / status / state`，`/climate/*` 没有值。修法是在原型数据后面补初值 `24° / 22° / 2 档`（`hmi-blocks.ts:620-622`），模型写的 `CLIMATE` 行照样覆盖；重推同一句后 `.shots/mumu-intent2.png` 上有值。示例 40–46 的数据模型因此都多了 `climate` 键，已用 `node demo/server/gen-example-hmi.ts` 重生成（仍是「共 7 份示例 / 311 个组件 / 0 条 warning」）。

车机端（`?fit=1`）现在只吃 HMI catalog：如果控制台/模型推来的是 basic catalog 的「执行计划卡」（`Column / Card / List / Button`），`ingest` 会把同一 surfaceId 的后续消息一并丢掉，画面保持上一屏，右上角挂 `通用场景已忽略 · 非车机界面`（`demo/src/App.tsx:479`、`demo/src/App.css:661`），推回 HMI 场景后提示消失。这条规则是给「通用界面」那条路径和 AI 直出计划卡兜底的，不是把 basic catalog 从端上摘掉——桌面预览仍然能看通用卡片。

真机复测（MuMu `127.0.0.1:16384`，11:00）：`POST /api/push` 推一份 basic catalog 的执行计划卡（15 组件，`surfaceId=mumu-basic`）→ 播放器原样留在屏上，右上挂 `通用场景已忽略 · 非车机界面`（`.shots/mumu-guard-basic.png` 1600×900），logcat `11:00:00.865 [a2ui live] 非车机场景（https://a2ui.org/…/basic/catalog.json），整场忽略：mumu-basic`。

控制台中间那块「车机预览」现在是**真画面**，不再是槽位虚线框：`renderHmiPreview` 在 `.surface` 里放一个 iframe，`srcdoc` 里是 `demo/index.html` 的等价结构（`<base>` 指向 5173、先装 Vite 的 React preamble、再挂 `/src/main.tsx`），iframe 的 origin 就是控制台自己（8787），所以组件代码、素材、消息全部可达。预览页走 `demo/src/hmi/hmi-preview.tsx`（由 `?preview=1` 或 `window.__A2UI_PREVIEW_MODE__` 选中），只画 1920×1200 的车机画面；控制台用 `postMessage` 送 `{kind:"hmi-preview", messages}`，预览页 React 挂载后回 `{kind:"hmi-preview-ready"}`，控制台收到才发——避免 load 事件早于监听导致的丢消息。

注意：控制台的「目标界面」切换已经去掉（通用界面下线、`a2ui_generator.py` 删除），生成请求固定带 `surfaceKind:"hmi"`，后台只走 `node demo/server/hmi-cli.ts`。老脚本若还推 basic catalog 的消息（`Column / Card / List / Button`），会被上面这条规则整场丢掉。

复现顺序：`MuMuManager.exe control -v 0 launch` → `adb connect 127.0.0.1:16384` → `hmi_live_viewer.py --device 127.0.0.1:16384` → 后台输入场景（页面或 `python -u android-demo/tools/console_push.py --hmi --prompt "…"`）→ `adb -s 127.0.0.1:16384 shell screencap -p /sdcard/Download/hmi.png` + `adb pull`。

这一轮也在这条链路上抓到一个真 bug 并修掉：点热区时 logcat 是「`toggle_defrost` → 没有对应 surface」，数据模型没写、`aria-pressed` 不变、`.hmi-hotspot--on` 的高亮不出现。根因与修法记在 `openspec/changes/fix-live-action-surface-lookup/`：`<React.StrictMode>` 下开发构建里 `useMemo` 建了两个 `MessageProcessor`，`processorRef` 只留最后那个，而它手上一个 surface 都没有；`demo/src/App.tsx:375` 改成用派发方实例后，真机复测 `10:20:20` 写 `/state/defrost true`、`10:20:24` 再点写回 `false`，连点两次「下一条引导」把导航卡文字改成「450 米后 左转 人民路」（`.shots/live-click2.png`，局部 `.shots/crop-dash-after.png` / `.shots/crop-nav-after.png`）。顺带量到并处理掉的另一件事：示例 40 / 41 原先是手写的整块槽位快照（各 9 组件 / 0 热区），`?example=41_hmi-navigation-2d.json&fit=1` 打开的 2D 屏没有任何可点热区。本轮已把它们并入 `gen-example-hmi.ts`（`SCREEN 3d navigation` / `SCREEN 2d navigation` + `SPEED / NAV / ROUTE / STATUS`），两份各 56 组件 / 20 热区 / 19 个素材 / 15 个活文字 / 0 个整块挂件，其余 49 份快照逐字节没动，总账变成「共 7 份示例 / 311 个组件 / 0 条 warning」；旧的手写快照留在 `.bak-examples-4041/examples/`。真机再看一遍同一张 2D 屏：点除霜写 `/state/defrost true`（绿框加绿点，`.shots/ex41-dash.png`），连点两次「下一条引导」把导航卡改成「1.2 公里后 右转 中山北路」，点「暂停」写 `/state/routePause true` 并把路线条上的字改成「继续」（`.shots/ex41-nav-route.png`），`P 停车场` / `万达广场` / `山河花园` 三张徽章照旧（`.shots/ex41-parking-badge.png` / `.shots/ex41-map.png`）。要看整块挂件的画面就用 `46_hmi-navigation-panel.json`（`MODE 整块`，8 个整块挂件）；要「整块外观 + 能点」的对照用 `47_hmi-navigation-panel-tappable.json`（`MODE 整块 可点`：8 个整块挂件 + 20 个部件级热区 + 5 张子界面，32 件）。可点的实现是 `MODE` 的第二个词：`可点` 时把 `composeSlot` 产出的 `HmiHotspot` 叠在整块挂件上（`demo/server/hmi-blocks.ts:353-358`、`:729-737`），外观仍取原稿。真机（MuMu `127.0.0.1:16384`，13:36）`?example=47_hmi-navigation-panel-tappable.json&fit=1`：画面 `.shots/mumu-ex47.png`（8 个整块挂件、`20º` / `MANUAL` / `38º` 的烘死读数、三个 POI 徽章），点导航卡（设备坐标 336,162）→ logcat `[a2ui action] next_instruction hot13` 与 `/nav/distance 268 米后` / `/nav/road 世纪大道西辅路` 三行绑定照写，卡上出现绿框（`.shots/mumu-ex47-tap.png`）——但整块挂件的文字是烘死的，画面字不跟；要看文字跟着变就用 40 / 41 的部件级屏。

## 8. 局部按钮 → 子界面（预生成、不展示、点了立刻切）

车机画面上有一类按钮不是「改读数」而是「换一屏」：车控栏的车辆 / 媒体 / 电话、卡片区的卡、导航卡上的「全程」、地图上的退出。它们以前的落点是一条 action（`open_media` / `open_phone` / `open_vehicle_menu` / `select_card` / `focus_route` / `exit_navigation`），端上只写了 `/state/<name> true` —— 数据变了，画面没变，看起来就是「点了没反应」。

现在按「任何被看到的局部按钮都先备好它那一屏」处理，时序是**主界面先出、子界面后台补**；而且「被看见的局部按钮」有**两层**：主界面上的局部按钮换到一级子界面，子界面自己的卡片区的卡再换到卡片详情（二级）。

1. 服务端编译场景时，把每个热区动作分两档：`OPENS_SCREEN`（6 个，点了要换一屏）与 `IN_PLACE`（17 个，点了就地改读数：开关 / 音量 / 温度 / 缩放 / 下一条引导 / 播放器上的上一首·播放·下一首 / 返回）。分档表在 `demo/server/hmi-children.ts`，不认识的 action 直接判 FAIL（自检第 18 节）。
2. 会开界面的热区在 `root.childScenes` 里登记一条：`key`（`media` / `vehicle` / `phone` / `home` / `route` / `card-<下标>`）、`label`、`actions`、`hotspots`（触发它的热区 id）、`prompt`、`script`（一段完整的块脚本，第一行 `SCREEN <父场景变体> <原型>`，所以 2D 屏的子界面还是 2D）。
3. 端上 `demo/src/App.tsx` 的 `startPrefetch`（`:750`）按清单**串行**（并发 1）去 `GET /api/hmi/scene?prompt&script` 取（队列 `runQueue` `:714`，单条 `fetchScene` `:647`），取回的消息把 `surfaceId` 改写成 `<父>#<key>`（控制台那条 GET 不带 `--surface`，消息里默认是 `hmi`），再 `processMessages` —— surface 建出来，**但渲染只画当前一屏**，所以画面上看不到。取回一级界面时 `fetchScene` 会读它自己那份 `root.childScenes`：只把「一级清单里没有的 key」（卡片详情）**追加进同一个队列**继续取（深度上限 2，二级 id 如 `hmi-navigation#media#card-0`）；40 号例的计划数因此是 13（5 张一级 + 8 张卡片详情，`route` 是地图、没有卡）。
4. 点按钮时按「热区 id / action 名」先查**当前这一屏**自己的清单，再退到主界面一级清单：已经就绪就 `show`（`:620`）立刻切，还在取就等那一条 promise，一条既没就绪也没在飞任务的会 `ensureScene`（`:796`）现场补取一次。返回按历史栈逐级回（`goBack` `:629`），角标文案跟着深度变：一级 `← 返回主界面`、二级 `← 返回上一级`。子界面车控栏里再点媒体 / 电话 / 车辆是同级切换，不会新起一层。

真机实测（MuMu `127.0.0.1:16384`，坐标 = 设计 `×0.75`、x 加 80；08:42 这一轮）：

| 时刻 | logcat | 画面上 |
| --- | --- | --- |
| `08:42:03.068` | 主界面 `组件 56 / 子界面 5` 已经在；`media 111 ms`、`phone 111 ms` 逐条「就绪（已建 surface，不显示）」 | 一直没变（`.shots/depth-1-main.png`） |
| `03.287` ~ `04.057` | 二级卡详情 `card-0 / card-1` × `home / vehicle / media / phone` 逐条就绪（`107–114 ms`） | 还是主界面；画面上从没出现过任何子界面 |
| `16.784` | `[a2ui action] open_media hot46` → `切到预生成的子界面 media hmi-navigation#media` | `.794` 媒体屏（`组件 42`）；`.shots/depth-2-media.png` 与主界面差 13.54% 像素 |
| `18.276` | 媒体屏点卡片区的卡（`select_card hot6`，屏幕 `725,161`）→ `切到预生成的子界面 card-0 hmi-navigation#media#card-0` | `.284` 卡片详情屏（`组件 40`）；`.shots/depth-3-card.png` 与媒体屏差 0.50%（角标 972 px + 卡片区 6211 px） |
| `19.739` | 点 `← 返回上一级`（`60,26`）→ `回上一级 hmi-navigation#media` | `.747` 媒体屏；`.shots/depth-4-back-media.png` 与 `.shots/depth-2-media.png` 的差异**全在角标区**（7,475 px，`x[24-242] y[24-92]`），画面逐像素一致 |
| `21.222` | 再点 `← 返回主界面` → `回上一级 hmi-navigation` | `.230` 主界面 56 组件；`.shots/depth-5-back-main.png` 与 `.shots/depth-1-main.png` 逐像素 0.00%（文件大小一致 1,638,352 B） |

实时推流路径同样走这套时序（`?live=1&console=http://127.0.0.1:8787`，`POST /api/generate` → `POST /api/push` 推 3D 导航 56 组件）：
`00:42:31.06` `已应用 1 条消息` → `.193` `开始预取 5 个子界面` → `32.118` 一级全部就绪 → `43.682` 点媒体 → `.695` `正在显示 hmi#media | 组件 42` → `46.476` 返回 `hmi | 组件 56`。

**失败了看得见、点角标就能重试**（`demo/src/App.tsx:865` `retryFailed`）：

- 每条失败 `console.warn('[a2ui prefetch] <key> 没能预生成：…')`，同时 `failuresRef` 记着那张屏；角标（`.prefetch-chip`，现在是真的 `button`）显示 `子界面 n/N 就绪 · 失败 k · 点此重试`，`失败 0` 时 `disabled`。
- 点角标只重取失败的那几张，仍然顺序执行，成功后又接着把它们的二级卡详情补进队列（和首推共用 `runQueue`）。
- 桌面 Chrome（CDP）把 `*api/hmi/scene*` 拦掉再推场景，实测：`子界面 0/5 就绪 · 失败 5 · 点此重试`（`disabled === false`）→ 拦截还在时点一次仍是 `失败 5` → 解除拦截再点 → `子界面 13/13 就绪`（`disabled === true`）。
- 不点角标也能点热区：那张屏既没就绪、也没有在飞任务时先 `ensureScene` 现场补取一次，补取也失败才落回就地读数（`applyHmiAction`），不会出现空白屏。

这中间踩到的坑（都进了 `openspec/changes/prefetch-child-screens/`）：

- `childScenes` 是**组件属性**，`normalizeComponents`（`demo/server/validate.ts:360-418`）会删掉 `HmiScreen` 规格里没登记的属性 —— 第一版 7 份示例全都没有清单、且 0 warning，`hmi-registry.ts` 登记后才回来。
- 实时推流把一场戏拆成 `createSurface` / `updateComponents` / `updateDataModel` 三条推（`delayMs: 80`）。第一版预取写在 `useEffect([mainId])` 上：`createSurface` 那条就把 `mainId` 设上，此时 root 还没到、清单为空，effect 直接 return，后面的 `updateComponents` 又不再触发它 —— 实时路径一次都没预取，点了还是旧的就地读数。改成 `ingest` 每条消息都调 `startPrefetch(surfaceId)`、用「场次签名」保证同一场戏只开一次工。
- 控制台 GET 没有 `--surface` 参数（`android-demo/**` 只读），子界面的 surfaceId 只能端上改名。
- 「重试」第一版只重取失败的那几张、不看返回值，于是重试成功后二级卡详情永远补不上（角标停在 `5/5` 而实际只备好 5 张）；改成重试也走 `runQueue`，让 `fetchScene` 的发现结果继续入队（实测重试后是 `13/13`）。

自检口径（第 18 节 15 条断言）覆盖：每场都带清单、key 不重复、每条有 key/label/prompt/script/触发热区、子界面继承父场景变体、会开界面的热区 100% 有子界面、没有既不开界面也不就地改读数的动作、每张子界面能独立编译成完整车机画面、子界面里再点开界面（兄弟动作切同级、卡片动作进第二层、清单里不会冒出 `card-` 以外的怪 key）、子界面上的卡片各有一张 `card-<下标>` 详情、两张卡各一张详情、`MODE 整块` 没有开界面热区时不硬塞；另外三条守在**落盘产物**上：示例里 `root.childScenes` 数量与编译器一致（这条专门防 `normalizeComponents` 再把它剥掉）、清单里不塞 `surfaceId`、每条都带 `prompt` 与 `SCREEN` 脚本。

## 9. 意图层：自然语言 / 外界数据 → SceneSpec → 界面（scene-v1）

前面几节的输入是「界面块」（`SPEED / CLIMATE / CARD …`）。块很准，但需要调用方先懂块语法。
这一层把入口再往前挪一格：**输入一句自然语言或一份外部数据，先得到 SceneSpec，再由确定性编译器出界面**。
模型只参与「分类 + 填槽」，不直接画布局，所以同一份输入每次都能复现同一棵组件树。

### 9.1 三层职责

| 层 | 文件 | 职责 | 有模型吗 |
| --- | --- | --- | --- |
| 意图层 | `demo/server/intent.ts` | 选原型、填槽位、把外部数据按域写进 `data`，输出 `SceneSpec` | 规则优先，离线可用 |
| 编译层 | `demo/server/scene-spec.ts` → `hmi-blocks.ts` | `SceneSpec → 原型 → 槽位 → 组件树`，槽位清单是权威的 | 无 |
| 校验层 | `demo/server/validate.ts` | ① Schema/绑定 ② 语义（素材/动作） ③ 几何（越界、热区 ≥ 44、文本溢出、热区重叠） | 无 |

### 9.2 SceneSpec 形状

```json
{
  "version": "scene-v1",
  "archetype": "parking",
  "surface": "center",
  "canvas": {"width": 1920, "height": 1200},
  "variant": "3d",
  "slots": {"map": "3d", "hud": "cards", "gauge": "speed", "status": "status", "dash": "vehicle-controls"},
  "data": {"speed": 0, "/parking/status": "搜索中", "/search/nearest": "180 米"},
  "locale": "zh-CN",
  "source": {"request": "找附近的停车场，最近 180 米", "confidence": 0.69, "evidence": ["最近车位 180 米 → search.nearest"]}
}
```

- `slots` 是权威清单：原型里有、spec 里没写的槽位会被 `HIDE`；spec 里多出来的会 `SHOW`。空对象表示沿用原型默认。
- `data` 同时接受树形（`{"speed": 63}`）和 JSON Pointer（`{"/route/time": "36"}`）。

### 9.3 命令行

```bash
# 自然语言 → SceneSpec → 界面（规则优先）
node demo/server/hmi-cli.ts --intent --prompt "小憩 30 分钟，14:30 唤醒" --pretty

# 只看意图层结果，不编译组件
node demo/server/hmi-cli.ts --intent --prompt "玩一局赛车游戏，得分 1200" --spec-only

# 手写 / 外部系统下发 SceneSpec
node demo/server/hmi-cli.ts --scene-spec '{"archetype":"climate","slots":{"map":"3d","hud":"cards","gauge":"speed","dash":"vehicle-controls"},"data":{"climate":{"driver":"22°"}}}'

# 外部数据（带单位/范围/时间戳），超范围会夹到边界并告警
node demo/server/hmi-cli.ts --intent --prompt "找附近的停车场" \
  --facts '{"speed":{"value":63,"unit":"km/h","source":"obd"},"climate.driverTemp":{"value":22,"unit":"°C","source":"hvac"}}'
```

返回里多了 `sceneSpec`、`intent`（confidence / evidence / warnings）、`sceneIssues`、`geometry` 四个字段；
不带 `--intent` / `--scene-spec` 时，旧路径的返回字段与以前一致。

控制台（`android-demo/console`）在车机模式下默认打开「参考库优先」：纯自然语言
`POST /api/generate {"surfaceKind":"hmi","intent":true}` 会让后台先追加 `--resolver`（参考库检索，命中的是 Excel 真值屏；
没命中再叠第二层推理（`--resolver-llm`，模型可用时自动开），仍不行才回落 `--intent` 意图编译，并在 `warnings` 里写原因）。
右栏显示参考库层（第一层 · 参考库命中 / 第二层 · 推理锚定库屏）/ 屏名 / 置信度 / 证据 / 说明，
回落时显示置信度、证据链和几何结果。带 `script` 或 `useModel:true` 时两条自然语言路线都不进，
保持块脚本 / 模型写块的旧路径；取消勾选「参考库优先」也能显式回到旧的 `hmi-composer`。

### 9.4 已覆盖的原型

`navigation` / `parking` / `climate` / `media` / `music` / `arrival`（原有）
加上 `game`（游戏）/ `rest`（小憩）/ `cluster`（仪表）/ `adas`（辅助驾驶）。

### 9.5 可验证指标

- `npm run selftest:hmi` 第 20 节：这一节点名跑 8 个原型（`navigation` / `parking` / `climate` / `music` / `game` / `rest` / `cluster` / `adas`；`stargaze` / `arrival` / `media` 不在这一节）各跑一遍「意图 → 编译 → 几何」，并检查同一 SceneSpec 两次编译逐字节一致。自由通道另有第 21 节。
- 几何闸会拦住：越界、热区 < 44×44、文本溢出、热区重叠 > 25%。
- 外部数据超范围（如车速 500）会夹到 300，并在 `warnings` 里说明来源与上限。
- 控制台端到端（无头 Chrome 实测）：输入「小憩 30 分钟」→ `provider=意图编译 · SceneSpec`、原型 `rest`、
  置信度 `0.79`、证据 3 条、几何 0 错误 / 0 提示；同一请求直接 curl 得到 `intent-compiler` + `sceneSpec` + `geometry.ok:true`。
- 旧路径对照：`intent:false` 与带 `script` 的请求仍是 `hmi-composer`；`useModel:true` 仍是 `model:qwen3.8-flash-next`，没有 `sceneSpec`。

## 10. 自由通道：没有现成原型时，让模型自己拼卡片区

11 个原型覆盖了导航、停车、媒体、音乐、空调、到达、游戏、小憩、仪表、辅助驾驶、观星。剩下的「充电等待」「停车缴费」「洗车计时」这类场景没有现成骨架，硬套模板会画出一屏不像的界面。第二阶段的答案是**双通道**：命中原型走模板通道，没命中（或需求里明说「自定义界面 / 设计一屏 / 全新界面」）走自由通道。

### 10.1 两条通道怎么分

| 条件 | 通道 |
| --- | --- |
| `--channel free`，或需求里出现「自定义界面 / 设计一屏 / 全新界面 / 没有现成样式」 | `free` |
| `--channel template` | `template` |
| `matchArchetype(request)` 命中且证据 ≥ 1 条 | `template` |
| 没命中（`matched=false`，`evidence=[]`） | `free` |
| free 两次校验都失败 | `template` + `root.notice` |

`channel` 不参与端上渲染，也不进 CLI stdout / HTTP 响应：`GenerateResult.channel` 记这一轮走了哪条。显式指定有四处：CLI `--channel free|template`、`generateUi(prompt,{channel})`、控制台后台（8787）的 `POST /api/generate` body 里带 `channel`（`android-demo/server/a2ui_console_server.py:1298`）、同一后台的 `GET /api/hmi/scene?channel=…`（`:1143`）——`POST /api/generate` 只在 `surfaceKind` 是 `hmi` / `hmi-car` / `car` / `车机` 时读它（非 hmi 的 surfaceKind 直接忽略）；`POST` 与 `GET` 两处都只有走模型（`useModel:true` / `model=1`）才会真正改变通道。demo 自己的 Vite 中间件 `/api/generate`（5173，`demo/server/plugin.ts:55-75`）只读 `prompt` / `mode`，没有 `channel`。实测对照：同一句写着「自定义一个新界面」的 prompt，`channel:"template"` 得 37 件、零 `free*`；`channel:"free"` 得 61 件、`free1..free5`。

### 10.2 模型写什么

一行整行 JSON，不按空白切分：

```
FREE {"zone":"cards","elements":[{"kind":"panel","x":16,"y":16,"w":360,"h":240,"fill":"#0B1220","radius":20},
{"kind":"text","x":40,"y":40,"w":304,"text":"充电中","size":34,"color":"#FFFFFF"},
{"kind":"text","x":40,"y":96,"w":304,"text":"预计还需 20 分钟","size":26},
{"kind":"hotspot","x":40,"y":168,"w":144,"h":48,"action":"custom:start_charging","label":"开始充电"}]}
```

底板留 240 高是有原因的：热区的 label 画在框上方 28 px（`.hmi-hotspot-label { top: -28px }`），200 高时 label 会压到正文那行；240 高 + 热区 `y=168`（绝对 `308`）正好让 label 落在 `280`、正文止于 `270`。

- 元素只允许四种原语，分别落到 `HmiPanel / HmiText / HmiAsset / HmiHotspot`，端上零新增组件；字段是白名单，不透传任意属性。
- 坐标**相对卡片区左上**（`600,140`，`1060×420`），按 8 pt 吸附，四周 16 px 内边距；单块最多 8 个元素。
- `text` 只写 `text` 字面量；`path` 数据绑定留给服务端 scene-spec（free prompt 明确告诉模型不要写 path）；`hotspot` 的动作可以是现有动作名，也可以 `custom:` 前缀（如 `custom:start_charging`），`bind` 只用 `/state/<小写名>`（系统自动补 `false` 初值，带 `context.max` 时补 `0`）。
- 素材只能用注册表里本变体已有的 key；prompt 里给 `promptAssetText()` 的四组候选（CONTROL / STATUS / MAP / PLATE，3D 26 个 key），不许自创。

### 10.3 成功与失败各是什么样

| | 成功（示例 48） | 失败（示例 49） |
| --- | --- | --- |
| 骨架 | 导航中模板原样（8 个挂件），一件不动 | 同一个模板原样 |
| 卡片区 | 自由层的 4 个组件 `free1..free4`（底板 +「充电中」+「预计还需 20 分钟」+「开始充电」热区） | 一个自由组件都没有，卡片区回到模板（`navigation` 本来没有兜底卡，所以 `data.cards` 不存在） |
| 组件总数 | 60 | 56（与 40 号示例逐件一致） |
| `data.cards` | 不写（自由层接管卡片区，骨架卡让位） | 照旧的卡片装配逻辑 |
| `root.notice` | 不存在 | `{"text":"没识别出这个场景，已用最接近的模板（导航中）"}`，只有 `text`、无时间戳 |
| `root.fallback` | 不存在 | `{"from":"free","codes":["free_bad_action"]}` |
| 端上表现 | 卡片区直接出现新卡 | 顶部弹 3 秒 toast，逐字固定文案「没识别出这个场景，已用最接近的模板（导航中）」 |

失败重试：校验错误一次性全部报出 → 拼进 repair prompt → 最多 2 次尝试；第二次仍失败才回退模板并写 `notice`。所以「重试了一次就把坐标改对」的情况用户看不到 toast。

七个失败码：`free_bad_json`（行不是合法 JSON / 结构不对 / 裸 `FREE`）、`free_too_many`（> 8 个元素）、`free_out_of_zone`（吸附后越界或压内边距）、`free_bad_size`（吸附后宽高 ≤ 0、字号不在 16–60、热区 < 44×44）、`free_overlap`（同层重叠 > 25%，`panel` 当底板不算）、`free_unknown_asset`（素材不在本变体注册表）、`free_bad_action`（动作未登记、`bind` 不是 `/state/…`、`text.path` 不是绝对路径）。一段脚本里多个 `FREE` 块按「全有或全无」：任一失败，整片自由层丢弃、回退模板，避免半套自由层与骨架卡叠画。

### 10.4 怎么复现

```powershell
# 只看编译结果（不需要模型）：手写一行 FREE，直接看组件树与字段
node demo/server/hmi-cli.ts --script 'SCREEN 3d navigation
FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":360,"h":240}]}' --pretty

# 让模型写：显式指定通道
node demo/server/hmi-cli.ts --model --channel free --prompt "充完电等 20 分钟，帮我设计一个充电等待的卡片"

# 走控制台 HTTP（8787）：显式给 channel（只在 surfaceKind=hmi 且 useModel 时生效）
curl -s -X POST http://127.0.0.1:8787/api/generate -H 'content-type: application/json' `
  -d '{"surfaceKind":"hmi","useModel":true,"channel":"free","prompt":"自定义一个新界面：充电等待，显示充电中和预计还需 20 分钟"}'

# 不给 channel 就按需求文本自动判定；demo 自带的 Vite 中间件（5173）没有 channel 字段
curl -s -X POST http://127.0.0.1:8787/api/generate -H 'content-type: application/json' `
  -d '{"surfaceKind":"hmi","useModel":true,"prompt":"设计一屏充电等待界面，20 分钟"}'
```

浏览器 / 真机看两屏落盘样本：

- 成功：`http://127.0.0.1:5173/?example=48_hmi-free-cards.json&fit=1`（`.shots/mumu-ex48.png`）
- 失败：`http://127.0.0.1:5173/?example=49_hmi-free-fallback.json&fit=1`（`.shots/mumu-ex49.png`；toast 只活 3 秒，截图要趁早）

### 10.5 这一轮的实测口径

- 自检第 21 节 **57 个断言点 / 69 条 ok**（总数 337 条 ok）：通道决策（点名关键词 / 命中 / 未命中 / 显式 free）、`FREE` 解析与元素白名单、七个错误码各一例、几何吸附与内边距、多块「全有或全无」、`root.notice` 只有 `text`、`toMessages` 之后 notice 仍在（`/api/push` 能带过去）、scene-spec 的 `freeform` 分支、48/49 落盘逐字段与重编译一致、模板 40–47 不受影响。
- 素材侧门禁 95 条不动（自由层复用既有组件与素材，没有新素材）。
- 真机：MuMu `127.0.0.1:16384`，`HmiViewerActivity` 直接开上面的 URL，48 的卡片区三次读数（「充电中」/「预计还需 20 分钟」/「开始充电」）与 49 的 toast 都在 `.shots/` 里留了证。

已知观感问题（本轮已修）：48 的「开始充电」标签原来压在正文那行底部——`HmiHotspot` 的 label 固定画在热区上方 28 px（`.hmi-hotspot-label { top: -28px }`），而自由卡原先只有 200 高，热区在 `y=276` 时 label 落在 `y≈248`，与正文（236..270）重叠。修法：把 48 的 `panel` 加高到 240、热区下移到 `y=308`（label 顶到 280，正文止于 270），已重生成落盘样本并重拍截图。几何校验只看热区矩形、不查 label 与文字的关系，这条重叠门禁抓不到，所以靠肉眼截图回归。
