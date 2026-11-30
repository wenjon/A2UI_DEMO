# 规格变更：console-backend（add-vehicle-state-simulator）

## ADDED Requirements

### Requirement: 后台 MUST 暴露模拟器的三个只读/控制接口

`GET /api/sim/presets`（透传 `--list --json`）、`GET /api/sim/state?preset&at&seed`、`POST /api/sim/control {preset, at?, seed?, actions?}` MUST 存在；模拟器文件缺失 MUST 返回 503 并带 `hint`；node 失败 MUST 返回 502 并带 stderr 尾部。

#### Scenario: 控制台读取预设
- **WHEN** `GET /api/sim/presets`
- **THEN** 返回 `{ok:true, presets:[8 项], controlDomains:[climate, media, adas, vehicle, energy]}`

#### Scenario: 控制指令部分失败
- **WHEN** `POST /api/sim/control` 含非法域
- **THEN** HTTP 502（node 退出码 1），body `error` 以「模拟器车控指令失败（exit 1）：hmi-sim: 控制指令没有全部生效」开头并逐条列出原因

### Requirement: 后台 MUST 把 sim 参数透传给生成侧

`/api/generate`（`surfaceKind:"hmi"`）与 `/api/hmi/scene` MUST 接受 `sim`（preset 名或 `{preset, at, seed}`），MUST 拼成 `--sim/--sim-at/--seed`；非法 `sim` MUST 400。

#### Scenario: 响应里带模拟摘要
- **WHEN** `{"prompt":"早高峰拥堵","surfaceKind":"hmi","sim":{"preset":"jam","at":2520}}`
- **THEN** 响应含 `sim`（摘要）与 `simRequest{preset,at,seed}`

#### Scenario: 摘要缺失不静默
- **WHEN** 带 `sim` 但 node 输出没有 `sim`
- **THEN** warnings 追加「已把 --sim X 传给 demo/server/hmi-cli.ts，但输出里没有 sim 摘要…」

### Requirement: 后台 MUST NOT 自己实现模拟逻辑

模拟器实现 MUST 只在 `demo/server/hmi-sim.ts`；后台 MUST 只做参数拼装、透传与错误文案转换。

#### Scenario: 一处实现
- **WHEN** 新增控制域或属性
- **THEN** 只改 `hmi-sim.ts`（及自检），后台无需改动即可透传
