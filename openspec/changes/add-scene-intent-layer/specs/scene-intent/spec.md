# scene-intent

> 状态：已合并。本文件是 `add-scene-intent-layer` 当时的增量；当前真相见
> [`openspec/specs/scene-intent/spec.md`](../../../specs/scene-intent/spec.md)（含 2026-12-02 复核的修正与勘误）。
> 两份若冲突，以 `specs/scene-intent` 为准。

## Purpose

自然语言或外部数据先变成 SceneSpec，再由确定性编译器变成车机画面。模型只做分类与填槽，布局由原型和槽位清单决定，因此同一份输入每次都得到同一棵组件树。

## Requirements

### Requirement: 意图层 MUST 规则优先、离线可用

`parseIntent`（`demo/server/intent.ts:325`）MUST 在无模型、无网络时把一句话解析成 scene-v1 SceneSpec，并 MUST 给出 `confidence`（两位小数）与逐条 `evidence`（形如「输入片段 → 字段路径」）。

#### Scenario: 一句话进、SceneSpec 出
- **WHEN** `node demo/server/hmi-cli.ts --intent --prompt "小憩 30 分钟" --spec-only`
- **THEN** 得到 `archetype=rest`、`confidence=0.79`、3 条证据（`小憩 30 分钟 → rest.minutes` / `倒计时 30:00 → rest.countdown` / `小憩环境 → rest.note`）

### Requirement: SceneSpec MUST 是 `scene-v1` 且槽位是权威的

SceneSpec MUST 含 `version` / `archetype` / `surface` / `canvas` / `variant` / `slots` / `data` / `locale` / `source`（`demo/server/scene-spec.ts:23`）。`compileSceneSpec`（`:204`）MUST 按 `slots` 决定槽位显隐：原型里有而 spec 没写 MUST `HIDE`，spec 里多写 MUST `SHOW`，`slots` 为空对象 MUST 沿用原型默认；不认识的槽位 MUST 进 `issues` 而不抛异常。

#### Scenario: 只留三个槽位
- **WHEN** 对 parking 的 spec 传 `slots: {map: '3d', status: 'status', dash: 'vehicle-controls'}`
- **THEN** 根组件 `slots` 只剩 `status` / `dash`，地图槽被 `HIDE`：编译出的组件树里一个 `map` 组件都没有

#### Scenario: data 两种写法等价
- **WHEN** 传 `data: {'/route/time': '18', '/speed': 42}`
- **THEN** 编译后 `data.route.time === '18'` 且 `data.speed === 42`

### Requirement: 编译 MUST 确定性

同一份 SceneSpec（含深拷贝）两次编译出的组件树 MUST 逐字节一致。

#### Scenario: 编译两遍
- **WHEN** `parseIntent('找附近的停车场，最近 180 米，时速 0')` 的 spec 连续编译两次
- **THEN** `JSON.stringify` 后完全相同；自检第 20 节此条断言为 ok

### Requirement: 外部数据 MUST 夹到边界并告警

`factsToData`（`demo/server/intent.ts:95`）MUST 按 `FACT_PATHS`（`:39`）的单位与上下限处理外部数据；超范围 MUST 夹到边界并在 `warnings` 里写明来源与上限，MUST NOT 让坏数据进入 `data`。

#### Scenario: 车速 500
- **WHEN** `--facts '{"speed":{"value":500,"unit":"km/h"}}'`
- **THEN** `data.speed = 300`，`warnings` 有一条「外部数据 “speed”=500 超过上限 300，已夹到 300」

### Requirement: 几何闸 MUST 拦四类

`validateGeometry`（`demo/server/validate.ts:519`）MUST 拦四类：越界与热区小于 `minHotspot`（默认 44，`:525`）MUST 报 error；文本溢出（`:565`）与热区重叠超过较小热区的 25%（`:573`）MUST 报 warning。

#### Scenario: 热区过小
- **WHEN** 热区 30×30
- **THEN** `errors` 里有一条 `hot: 热区 30×30 小于 44×44（车载最小可点尺寸）`，`ok=false`

### Requirement: 入口 MUST 让位给脚本与模型

带 `script` 或 `use_model` 时后台 MUST NOT 追加 `--intent`（`android-demo/server/a2ui_console_server.py:515`）；意图路径的响应 MUST 多带 `sceneSpec` / `intent` / `sceneIssues` / `geometry`（`:645-647`），旧路径响应字段 MUST 与以前一致。

#### Scenario: 三条入口对照
- **WHEN** 分别以 `intent:true`、`intent:false`、`useModel:true` 请求同一句「小憩 30 分钟」
- **THEN** `intent:true` → `provider=intent-compiler` + 四个新字段；`intent:false` → `hmi-composer` 且无 `sceneSpec`；`useModel:true` → `model:*` 且无 `sceneSpec`

### Requirement: 控制台 MUST 默认开意图模式并可见可解释

车机模式下「意图模式」MUST 默认勾选（`android-demo/console/index.html:713`），生成后右栏 MUST 显示置信度、证据链、几何结果（`android-demo/console/app.js:1009`）；取消勾选 MUST 回到旧的 `hmi-composer`。

#### Scenario: 控制台端到端
- **WHEN** 车机模式输入「小憩 30 分钟」并生成
- **THEN** 右栏出现「意图置信度 0.79 · 证据 3 条 · 几何 通过（错误 0 / 提示 0）」与 3 条证据；预览框出真实画面；0 个 JS 异常

### Requirement: 自检 MUST 覆盖意图全链路

`demo/server/selftest-hmi.ts:839` 的第 20 节 MUST 至少覆盖 8 个原型的「意图 → 编译 → 几何」各一条，外加确定性、槽位权威、JSON Pointer、未知槽位、置信度两位小数、外部数据夹边界、几何闸抓越界 / 抓过小热区；该节 MUST 不访问模型与网络。

#### Scenario: 跑第 20 节
- **WHEN** `node demo/server/selftest-hmi.ts`
- **THEN** 第 20 节 34 条断言全 ok，整轮 268 条 / 322 行、0 FAIL
