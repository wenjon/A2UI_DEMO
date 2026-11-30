# 设计：车辆状态模拟器（add-vehicle-state-simulator）

## Context

要「呈现不同的数据」有四条完全不同的路：接真车信号（不可能）、随机数（不可复现）、时间驱动（不可控）、状态机积分（有漂移风险）。
同时必须满足：自检能在无模型无设备环境跑完；演示要能重复出同一张画面；用户手写的读数必须赢过模拟读数。

## Goals / Non-Goals

**Goals**

- `(preset, simSec, seed)` 完全决定快照 → 可复现、可回归、可截图对比。
- 数字之间有物理关系（车速→单耗→续航；空调设定→车内温度；SOC→充电功率与账单）。
- 显式指令优先，模拟只补空缺。
- 车控有「之后」的概念（改完要重算派生量）。

**Non-Goals**

- 不做真车 CAN/OBD 接入；不做长期仿真（`simSec` clamp 到 86400）。
- 不做地图层联动（模拟读数不进 `mapAssets`）。
- 不做跨请求状态存储（每次都是「干净快照 + 这批指令」）。

## Decisions

### 1. 解析式而非递推式

快照由 `simSec` **直接算出**（三角波 + 整数哈希噪声 + 1 秒步长累加里程），而不是维护一个随时间演进的对象。
替代方案：递推状态机 + `Math.random()`。被否：同一命令跑两次画面不同，自检与截图对比全部失效。
代价：`traveledMeters` 是 O(simSec) 循环；`simSec = 86400` 时一次调用要迭代 86400 步（可接受，但别放进热路径循环）。

### 2. 整数哈希噪声

`noise(seed, salt)` 用 xorshift + 32 位乘法（`:638-646`），`saltOf(presetName)` 让每个预设的噪声相位不同。
好处：不依赖浮点随机、跨进程稳定；坏处：噪声序列周期性（`simSec % 97` 取模），不是真随机。

### 3. 单调性靠构造，不靠断言补救

- SOC：行驶 `max(socFloor, socStart − drain·t)`、充电 `min(socTarget, socStart + rate·t)` —— 单调是解析式自带的。
- 剩余距离：`max(minKm, startKm − traveledKm)`。
- 机动段距离：`min(…, max(20, remainingKm·1000))`，防止「到了还提示 400 米后右转」。
- 车速：clamp 到当时的 `limitAt`，`highway-acc` 的 `limitAlt.afterSec 720` 让「先高架 100、后主线 120」在同一个预设里出现。

自检断言单调性，而不是事后打补丁。

### 4. 显式优先的粒度必须与编译器一致

`explicitFromBlocks` MUST 复刻 `compileHmiBlocks` 的中文抽取粒度（`主驾/副驾/风量/循环方式` 到具体键）。
这条出过一次事故：模拟读数覆盖了用户写的「主驾 26 度」，画面显示 24°。修法不是「模拟少写点」，而是把判定粒度对齐。
媒体同理：用户写了歌名就不再注入 `media.position`，避免「用户歌名 + 模拟曲目时长」的混搭。

### 5. 卡片必须在编译前存在

HUD 组件数量与 `hud` 槽的开启由 `data.cards` 在编译期决定，因此模拟卡 MUST 以 `CARD` 块的形式注入（`simCardLines`），事后改 `data.cards` 不会新增 HUD 组件。
卡预算：模拟卡 ≤2、总卡 ≤3；原型自带的卡 MUST NOT 被挤掉（`ARCHETYPE_CARD` 映射）。

### 6. 后台只做转发

模拟器实现放在 `demo/`（与生成侧同源），后台只组 argv、透传 JSON、把 node 失败翻成固定文案与状态码（502 / 503）。
替代方案：在 Python 里重实现一套模拟。被否：两处实现必然漂移，且自检只在 node 侧。

### 7. 车控之后 MUST 重算派生量

`recomputeDerived` 统一收口续航 / 车内温度 / 充电 / 静音音量 / 告警。
替代方案：每条指令就地更新自己关心的字段。被否：`energy.soc` 一改，`rangeKm`、`charging.*`、`alerts` 三处都要动，散更新必然漏。

## Risks / Trade-offs

| 风险 | 现状 | 缓解 |
| --- | --- | --- |
| 控制台 UI 硬编码 8 个预设 | 与 `SIM_PRESETS` 可能漂移 | `loadSimPresets()` 用 `/api/sim/presets` 补全；文档写明三处需同步 |
| 模拟读数与真机演示混淆 | 画面没有「这是模拟」的标记 | `sim` 摘要 + 控制台 toast + HUD 卡文案；画面侧尚无水印 |
| 控制指令部分失败被忽略 | CLI `exit 1`，HTTP 502 | 错误逐条列出；调用方 MUST 看 `errors` |
| `jam` 的 segment 是「缓行」而非「拥堵」 | 续航折损失 0.9 档 | 记录为已知边界，需要时改预设 |
| O(simSec) 里程累加 | 极端 `simSec` 慢 | 自检与演示用 ≤2520 秒 |

## Migration

无数据迁移。旧示例 JSON 不含 `sim`；`--sim` 是可选参数，不带时 payload 不变（已用基线文件比对）。
新增文档：`docs/hmi-features-and-sim.md`（功能清单 + 模拟接口 + 实测快照 + 真机跑过的组合）。
