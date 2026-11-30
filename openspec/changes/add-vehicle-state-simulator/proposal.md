# 变更提案：车辆状态模拟器与模拟车控（add-vehicle-state-simulator）

## Why

用户要求的链路是：「我在后台输入各个场景文字 → 后台推理生成场景界面 JSON → 通知 MuMu 里的应用跟随改变界面，呈现不同的数据」。
此前画面里的数字是**示意值**（原型写死的 `268 米后 / 20 公里 / 63`），推第二次和推第一次没区别，也没有充电、油量、胎压、ADAS 这些真车读数，更没有「按下一个控件之后整车状态怎么变」。

## What Changes

- 新增 `demo/server/hmi-sim.ts`：8 个预设、纯计算快照、可复现噪声、单调性保证（`vehicle-state-simulation`）。
- 新增模拟车控：`simControl(preset, simSec, actions, seed)`，5 个控制域白名单 + 派生量重算（`vehicle-control-simulation`）。
- `hmi-cli.ts` 接通 `--sim / --sim-at / --seed`：快照 → 编译前注入 `CARD` 块 → 读数并进 `data`（显式优先）→ payload 带 `sim` 摘要。
- 后台（`a2ui_console_server.py`）新增 3 个接口：`GET /api/sim/presets`、`GET /api/sim/state`、`POST /api/sim/control`，车机生成路径新增 `sim` 参数透传。
- 控制台 UI 新增「模拟车况」下拉（8 预设）；`console_push.py` 新增 `--sim / --sim-at / --seed`。
- 自检新增 3 节（模拟器确定性/单调性、读数并入优先级、模拟车控合法性）。
- 真机验证：`jam / charging / parking-search / highway-acc / arrival / rain-night` 六次在 MuMu 上推过并截图。

无破坏性变更：不带 `--sim` 时行为与之前完全一致（payload 不含 `sim` 键）。

## Impact

- Affected specs: `vehicle-state-simulation`（新）、`vehicle-control-simulation`（新）、`generation-pipeline`、`console-backend`、`hmi-slot-assembly`（HUD 卡来源）
- Affected code: `demo/server/hmi-sim.ts`、`demo/server/hmi-cli.ts`、`demo/server/selftest-hmi.ts`、`android-demo/server/a2ui_console_server.py`、`android-demo/console/app.js`、`android-demo/tools/console_push.py`、`docs/hmi-features-and-sim.md`
- 新增运行时依赖：无（模拟器是纯 TS 计算；后台仍只用标准库）
