# 任务清单：add-vehicle-state-simulator

## 1. 模拟内核（`demo/server/hmi-sim.ts`）

- [x] 1.1 8 个预设 + 中文别名 + `simPresetList()`
- [x] 1.2 `simSnapshot(preset, simSec, seed)`：纯计算、`clamp(0, 86400)`、`DEFAULT_SEED = 7`
- [x] 1.3 整数哈希噪声与 `saltOf(presetName)`
- [x] 1.4 车速 / 限速（含 `limitAlt`）/ 里程 / 道路推进 / 剩余距离与 ETA
- [x] 1.5 电量与续航（`rangeFactor` 含低温折损）/ 燃油对照（油量、水温、转速、瞬时油耗）
- [x] 1.6 空调与车内温度曲线（开 / 关两条指数路径）
- [x] 1.7 媒体曲目轮播与 `positionSec` 夹取
- [x] 1.8 事件距离循环、告警生成、胎压与 `tireWarn`
- [x] 1.9 充电：taper 功率、电压电流、剩余分钟、已充电度数与账单
- [x] 1.10 CLI：`--list [--json] / --preset / --at / --seed / --text / --pretty / --control`

## 2. 并进场景 JSON

- [x] 2.1 `explicitFromBlocks`（与 `compileHmiBlocks` 同粒度）
- [x] 2.2 `simMergeHmiData` / `applySimPatch(InPlace)`
- [x] 2.3 `simCardsFor`：卡标题固定、`CARD_ORDER` 偏好、原型卡不被挤掉
- [x] 2.4 `hmi-cli.ts` 编译前注入 `CARD`（`simCardLines`）+ `sim` 摘要 + warning
- [x] 2.5 显式歌名时不注入 `media.position`

## 3. 模拟车控

- [x] 3.1 5 个控制域白名单与属性表（布尔 / 枚举 / 数值区间）
- [x] 3.2 值解析宽容（开/关/on/off/1/0）
- [x] 3.3 域连带语义（`acc` ↔ `accGapSteps`、`soc` 只对纯电、`muted` → 音量 0）
- [x] 3.4 `recomputeDerived`：续航 / 车内温度 / 充电 / 告警
- [x] 3.5 `applied` + `errors` + `snapshot.controls` 回填；部分失败 `exit 1`

## 4. 分发链路

- [x] 4.1 后台 `GET /api/sim/presets` / `GET /api/sim/state` / `POST /api/sim/control`
- [x] 4.2 后台车机生成路径接受 `sim / sim_at / seed` 并透传，缺摘要时给 warning
- [x] 4.3 控制台「模拟车况」下拉（8 预设 + 空值）
- [x] 4.4 `console_push.py --sim / --sim-at / --seed` 与互斥校验
- [x] 4.5 UI 选择预设时同时允许指定 `at` / `seed`（`#simAt` / `#simSeed`，只填空就按预设默认；改任一项会清空已下发车控，避免「按了 25° 又跑回 24°」）
- [x] 4.6 端上热区 action → 后台 `/api/sim/action`（node 侧 `simActionToControls` 把 `toggle_defrost` / `raise_temp` / `cycle_volume` 等翻成绝对值指令，预览据此带 `sim.controls` 重新生成；车机端 App 仍走本地状态机，两条路各验一遍）

## 5. 验证

- [x] 5.1 自检第 15 节：确定性 + 单调性 + 预设差异
- [x] 5.2 自检第 16 节：读数并入优先级 + 卡预算 + HUD 绑定存在
- [x] 5.3 自检第 17 节：合法控制生效、非法控制报错、派生量重算
- [x] 5.4 `npx tsc --noEmit` 通过
- [x] 5.5 基线比对：不带 `--sim` 时产物不变
- [x] 5.6 真机验证：`jam / charging / parking-search / highway-acc / arrival / rain-night`（`.shots/mumu-sim-*.png`、`.shots/mumu-model-rain.png`）
- [x] 5.7 文档 `docs/hmi-features-and-sim.md` 换成实测快照
