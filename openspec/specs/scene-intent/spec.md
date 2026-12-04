# 能力：意图层（scene-intent）

## Purpose

把入口再往前移一格：**一句话 / 一份外部数据 → `scene-v1` SceneSpec → 确定性组件树**。
模型只参与「分类 + 填槽」，不参与布局；同样的输入 MUST 产出逐字节一样的画面。
布局仍由 `hmi-archetypes`（原型）与 `hmi-slot-assembly`（槽位件）决定，本能力只负责
「猜原型、定槽位、填数据、给证据」。

主文件：
- `demo/server/intent.ts`（384 行）：`parseIntent` / `factsToData` / `FACT_PATHS` / `intentSummary`
- `demo/server/scene-spec.ts`（257 行）：`normalizeSceneSpec` / `compileSceneSpec` / `sceneSpecToJson`
- 几何闸在 `demo/server/validate.ts:519`（`validateGeometry`），本能力只负责「编译出来的东西必须过闸」

## 术语

| 术语 | 出处 |
| --- | --- |
| `SceneSpec`（`scene-v1`） | `demo/server/scene-spec.ts:23`：`version / archetype / surface / canvas / variant / slots / data / locale / source?` |
| `SceneSlotValue` | 槽位取值：`true` / `"hidden"` / 具体词汇（`slotValue`，`demo/server/intent.ts:160`） |
| `SceneSurface` | `center / cluster / passenger / hud`（`scene-spec.ts:48`） |
| `SceneIssue` | JSON Pointer 风格的 `{path, message, severity}`（`demo/server/scene-spec.ts:41`） |
| `FACT_PATHS` | 外部数据的白名单路径 + 单位 + 上下限（`demo/server/intent.ts:39`） |
| `parseIntent` | `demo/server/intent.ts:334`：文本 → `{spec, confidence, evidence, warnings}` |
| `intentSummary` | `demo/server/intent.ts:377`：`{archetype, confidence, evidence, warnings}` |
| `slotOverrides` / `slotValue` | `demo/server/intent.ts:194` / `:160`：自然语言加减槽位、槽位取值词汇 |
| `evidence`（证据） | `「输入片段 → 字段路径」` 或 facts 的 `「← 路径」`，逐条可展示 |
| `confidence` | `demo/server/intent.ts:359`：`round(min(0.95, 0.45 + 0.08·证据数 + (非 navigation ? 0.1 : 0)) · 100) / 100` |

## Requirements

### Requirement: 意图层 MUST 规则优先、离线可用、可解释

`parseIntent` MUST 只用正则与查表（不联网、不调模型），输出 MUST 带 `confidence` 与逐条 `evidence`；
输入短于 4 个字符时 MUST 记一条「输入过短」warning，但仍须出画面（靠原型默认值）。

#### Scenario: 小憩 30 分钟
- **WHEN** `parseIntent('小憩 30 分钟')`
- **THEN** `spec.archetype='rest'`、`confidence=0.79`、`evidence` 3 条、`data.rest={minutes:30, countdown:'30:00', note:'车窗已关闭 · 空调保持 24° · 门锁已上锁'}`（实测）

#### Scenario: 短输入不报错只告警
- **WHEN** `parseIntent('热')`
- **THEN** `warnings` 含「输入过短：意图层只能按原型默认值出画面…」，`spec` 仍完整（`archetype` 由 `archetypeFromRequest` 兜底）

### Requirement: SceneSpec MUST 是 scene-v1 契约，缺省字段 MUST 归一

`normalizeSceneSpec` MUST 接受不完整输入并归一：未知 `archetype` → `navigation` + issue；
非法 `surface` → `center`；非法 `variant` → `3d`；缺省 `canvas` → 1920×1200；缺省 `locale` → `zh-CN`。
`source` 是**可选**字段（类型声明为 `source?`，`demo/server/scene-spec.ts:34`）：没有就不写，MUST NOT 补空对象。
未知槽位 MUST 记 issue 并丢弃，MUST NOT 静默塞进 `slots`。

#### Scenario: 坏 spec 全部归一
- **WHEN** `normalizeSceneSpec({archetype:'nope', variant:'5d', surface:'tv', slots:{bogus:'x', status:'status'}})`
- **THEN** 结果 `archetype='navigation'`、`variant='3d'`、`surface='center'`、`slots={status:'status'}`，`issues` 5 条（原型 / surface / variant / `$.slots.bogus` / `$.slots.status2`，实测）

#### Scenario: 没有 source 不硬补
- **WHEN** 输入不含 `source`
- **THEN** 输出的 spec 里**没有** `source` 键（实测 `'source' in spec === false`）

### Requirement: 槽位 MUST 是权威清单（原型有而未写 HIDE，多写 SHOW）

`compileSceneSpec` MUST 把「原型里有、spec 里没写」的槽位发 `HIDE`，把「spec 里多写」的发 `SHOW`；
`slots: {}` MUST 表示「沿用原型默认」，不发任何 HIDE/SHOW。槽位本名（`status` / `nav` / `route` …）
MUST 被块层认得（`SLOT_ALIASES` 同时收中文别名与裸键，`demo/server/hmi-archetypes.ts:43`）。

#### Scenario: 只留状态栏
- **WHEN** `SCREEN 3d parking` + `HIDE status/dash/hud/gauge/buttons`
- **THEN** `root.slots` 只剩 `status`；块层无「不认识挂件」告警（实测 `HIDE status` → `root.slots=["hud","gauge","buttons","dash"]` 的补集即 status 被摘掉）

#### Scenario: 给停车页加回导航卡
- **WHEN** `SCREEN 3d parking` + `SHOW nav`
- **THEN** `root.slots=["status","hud","gauge","buttons","dash","nav"]`，无未知挂件告警（`demo/server/hmi-blocks.ts:362`）

### Requirement: data MUST 支持两种写法并深层合并

`data` 里 `{"speed": 63}`（树）与 `{"/route/time": "18"}`、`{"speed.value": 12}`（JSON Pointer / 点号键）
MUST 等价展开；`facts` 覆盖同路径的抽取值 MUST 是**深合并**（对象合、标量换）。

#### Scenario: 指针与点号键
- **WHEN** `data={"/route/time":"18","speed.value":12}`
- **THEN** 展开成 `{route:{time:"18"}, speed:{value:12}}`（实测）

#### Scenario: facts 压过抽取值
- **WHEN** 文本写「时速 63」且 `facts={"speed":{"value":500}}`
- **THEN** `data.speed.value=300`（夹到上限）并带一条 warning，而不是 63 与 500 并存

### Requirement: 外部数据 MUST 走白名单并夹到边界，单位 MUST 只做标注不换算

`factsToData` MUST 只认 `FACT_PATHS` 里的路径；未登记路径 / 类型不符 / 超上下限 MUST 记 warning，
超限 MUST 夹到边界。**单位现状**：只拼进证据文案，MUST NOT 做换算（写 `mph` 仍按 km/h 处理）。

#### Scenario: 500 km/h 夹到 300
- **WHEN** `facts={"speed":{"value":500,"unit":"km/h"}}`
- **THEN** `data.speed=300`，evidence 写「500km/h ← /speed」并附夹取 warning

#### Scenario: 单位不换算（已知边界）
- **WHEN** `facts={"speed":{"value":500,"unit":"mph"}}`
- **THEN** 仍夹到 300、evidence 仍写 `500km/h`（实测；单位只做标注，不做 mph→km/h 换算）

### Requirement: 编译 MUST 确定性

同一份 SceneSpec（含深拷贝）两次 `compileSceneSpec` MUST 产出逐字节相同的组件树；
11 个原型都必须能编译（没有 `undefined` 槽位/缺数据崩溃）。

#### Scenario: 两次编译一致
- **WHEN** 对「小憩 30 分钟」的 spec 连续编译两次
- **THEN** 两次 `components` 的 `JSON.stringify` 全等（实测；50 个组件）

### Requirement: 几何闸 MUST 拦五类

`validateGeometry`（`demo/server/validate.ts:519`）MUST 拦：越界（error）、热区小于 44×44（error）、
文本起点 x 超出画布（error）、文本溢出（warning）、热区重叠超过较小热区的 25%（warning）；
`HmiAsset` / `HmiPanel` 允许 12 px bleed 容差。

#### Scenario: 小憩页过闸
- **WHEN** `validateGeometry(normalizeComponents(compileSceneSpec(spec).components).components)`
- **THEN** `ok=true`、`checked=49`、`errors=[]`（实测）

#### Scenario: 越界与过小热区
- **WHEN** 组件 `x=1900` 或热区 `30×30`
- **THEN** 几何闸分别报越界 error 与「热区 30×30 小于 44×44」error（`selftest-hmi.ts` 第 20 节覆盖）

### Requirement: CLI MUST 暴露意图与 SceneSpec 入口

`node demo/server/hmi-cli.ts` MUST 支持 `--intent`（只有一句话）、`--scene-spec <json>`、
`--scene-spec-file <path>`、`--facts <json>`、`--spec-only`；响应 MUST 带
`provider`（`intent-compiler` / `scene-spec-compiler`）与 `sceneSpec / intentSpec / sceneIssues / geometry`。

#### Scenario: 只吐 spec
- **WHEN** `--spec-only --intent --prompt "小憩 30 分钟"`
- **THEN** 输出只有 `{sceneSpec, intentSpec}` 两块，不含 `messages`（`demo/server/hmi-cli.ts:400`）

### Requirement: 后台 MUST 默认意图模式且可让位

`/api/generate` 与 `/api/hmi/scene` 的 `intent` 默认开；请求里带 `script` 或 `use_model` 时
后台 MUST NOT 追加 `--intent`（回到 `hmi-composer` / `model` 路线）。响应 MUST 多四个字段
`sceneSpec / intent / sceneIssues / geometry`（与 `console-backend` 交叉引用，不在此复制）。

#### Scenario: 控制台默认意图
- **WHEN** 车机模式下不勾任何选项提交「小憩 30 分钟」
- **THEN** 返回 `provider=intent-compiler`、`confidence=0.79`、`geometry.ok=true`（`checked=49`）；右栏显示置信度/证据/几何

### Requirement: 自检 MUST 覆盖意图全链路

`selftest-hmi.ts` 第 20 节 MUST 覆盖：8 个原型各跑「意图 → 编译 → 几何」、确定性、槽位权威、
JSON Pointer、坏 facts 夹边界、几何闸抓越界 / 抓过小热区。

#### Scenario: 第 20 节
- **WHEN** `node demo/server/selftest-hmi.ts`
- **THEN** 第 20 节 34 条断言全 ok，整轮 268 条 ok / 0 FAIL（实测 321 行输出）

## 已知边界

1. `map` 不是槽位：`slots:{map:'3d'}` 既不进 `root.slots`、也不改 `mapAssets`（实测 `mapAssets` 仍是 `["poi-parking-3d","location-halo-3d"]`）；地图层只由 `MAP` 块与 `hiddenAssets` 控制。
2. `FACT_PATHS` 的单位只做标注：`mph` / `mile` 不换算，按 km/h、km 处理（见上）。
3. `source` 是可选字段：类型声明 `source?`，`parseIntent` 总会写它，手写 spec 可以不带。
4. `slots` 的取值 `"hidden"` 与 `true` 都能压掉槽位；具体词汇（`'status'` / `'3d'` / `['zoom-in','zoom-out','recenter']`）只写进 SceneSpec，块层按「开着还是关着」二值处理。
5. 意图层不校验几何，只保证编译产物「能过闸」：几何闸是独立的一层，`--intent` 链路在 CLI/后台都跑它。
6. 第 20 节覆盖 8 / 11 个原型（缺 `media` / `arrival` / `stargaze`），靠 `hmi-archetypes` 的推断测试补齐。
