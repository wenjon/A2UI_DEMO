# 能力：控制台后台与分发（console-backend）

## Purpose

后台是「指令总线」：控制台（浏览器 / CLI 工具）把车机场景生成出来，后台校验后通过一条 SSE 长连接推给连着的所有端（MuMu / 模拟器里的车机页面、Android `HmiViewerActivity` 里的 WebView）。
它同时是模拟器与车控接口的**转发方**——真正的实现在 `demo/server/hmi-sim.ts`，后台只做参数拼装 + 透传。

主文件：`android-demo/server/a2ui_console_server.py`（1528 行，Python 3.12，仅标准库）

## 进程与参数

- `ThreadingHTTPServer` + `BaseHTTPRequestHandler`，`daemon_threads = True`（`:1468`）。
- `--host`（默认 `127.0.0.1`）、`--port`（默认 **8787**）、`--surface`（默认 `web_console`）、`--llm-base`、`--llm-model`（`:1451-1457`，写回 `LLM_SETTINGS`）。
- 模型默认值取自环境变量 `A2UI_LLM_BASE` / `A2UI_LLM_MODEL`，兜底 `http://127.0.0.1:8090` + `qwen3.8-flash-next`（`:99-104`）。
- 启动自检：SSE 地址、HMI 就绪（`shutil.which("node")` + `hmi-cli.ts` 存在）、模拟器在位、模型探针 `probe_llm()`（GET `<base>/v1/models`，3 s，`:477-502`）、以及 `adb reverse tcp:<port> tcp:<port>` 提示。
- `HTTP/1.1`（`:919`），日志前缀 `[console] `。

## 路由总表

| path | 方法 | 输入 | 输出 / 错误 | 行 |
| --- | --- | --- | --- | --- |
| `/`、`/index.html` | GET | — | 控制台 HTML；缺文件 500 | :1053 |
| `/app.js` | GET | — | JS；缺文件 404（body 是 `console.error(...)`） | :1064 |
| `/health` | GET | — | `{ok:true, clients:N}` | :1073 |
| `/api/status` | GET | — | uptime / surfaceId / clients / pushing / messagesSent / model / lastScene / lastPush / **agent** | :1077 |
| `/api/messages` | GET | — | 上一次场景的 `messages`（无则 `[]`） | :1101 |
| `/api/agent/pending` | GET | — | `{items, count}` | :1107 |
| `/api/agent/all` | GET | `?limit` 1..200（默认 20） | `{items, count, limit}` | :1112 |
| `/api/hmi/scene` | GET | `prompt ≤ 4000`、`script`、`model/useModel`、`intent`（默认 1）、`sim`、`sim_at`、`seed` | 车机场景；`HmiError` → 502 | :1122 |
| `/api/sim/presets` | GET | — | `{ok, presets, controlDomains}`；模拟器缺失 → 503 | :1154 |
| `/api/sim/state` | GET | `preset` 必填、`at`、`seed` | `{ok:true, snapshot}` | :1170 |
| `/stream` | GET | `?delay 30..600`、`?replay=0/1` | SSE | :1195 |
| `/favicon.ico` | GET | — | 204 | :1199 |
| `/api/generate` | POST | `prompt ≤ 4000`、`surfaceKind`、`script`、`useModel`、`intent`（默认 true）、`preferLlm`、`sim {preset, at?, seed?, controls?[]}` | 通用或车机场景 dict | :1272 |
| `/api/validate` | POST | `{messages, surfaceId?}` | `{ok, errors, warnings, messageCount, componentCount}` | :1322 |
| `/api/push` | POST | `messages` 非空、`title?`、`delayMs? 30..1200`（默认 160） | `{ok, queued, clients, title, delayMs, warnings, …}` | :1346 |
| `/api/sim/control` | POST | `{preset, at?, seed?, actions?[]}` | 成功：node 原样 `{ok, snapshot, applied, errors}`；失败：502 `{"error":"模拟器车控指令失败（exit 1）：…"}` | :1378 |
| `/api/sim/action` | POST | `preset` 必填、`at?`、`seed?`、`controls?[]`、`action {name, context?}` | 成功：node 原样 `{ok, snapshot, applied, errors, action{controls,note,skipped?}}`；`action.skipped` 不是失败（200） | :1417 |
| `/api/agent/*` | POST | 见 `agent-inbox` | 收件箱记录 | :1459 |
| 其它 | POST | — | 404 | :1205 |

## Requirements

### Requirement: 推送 MUST 经过校验且 MUST 逐条发送

`/api/push` MUST 先 `validate_scene(messages, None)`，有 errors → 400 `{"error":"消息校验失败", errors, warnings}`；
标题取 `title || summary || "控制台场景"` 截 80 字；`delayMs` 夹到 `30..1200`；推送 MUST 在 daemon 线程里跑，消息之间 `sleep(delayMs)`，响应先返回 `{ok, queued, clients, …}`（不等推送完成）。

`Hub.push` MUST 把「消息 × 每个订阅队列」逐条入队，并在 `finally` 累加 `messagesSent`、写 `lastScene` / `lastPush`（含 clients 数）。

#### Scenario: 后台确实在向 App 发指令
- **WHEN** 推一个车机场景且车机页面连着 `/stream`
- **THEN** 后台日志 `push (hmi): <标题> -> N clients`，端上 `console.log('[a2ui live] 已应用', N, '条消息')`

### Requirement: SSE 契约 MUST 保持「只有 data 帧」

`/stream` MUST 发 `data: <紧凑 JSON>\n\n`（无 `event:` / `id:`），连接首帧 `: connected`，每 2 s 无消息时发 `: ping`；
连接时若已有 `lastScene` 且没有推送在跑 MUST 回放上一次场景（间隔 `?delay`）；MUST NOT 依赖 `Last-Event-ID`（不支持断线补发）。

响应头 MUST 含 `Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`、`Connection: keep-alive`。

#### Scenario: 页面刷新后画面不空白
- **WHEN** 车机页面在推送之后才连上 `/stream`
- **THEN** 收到上一次场景的回放（这也是 `?live=1` 页面重启后仍能显示场景的原因）

### Requirement: 车机场景 MUST 由 node 侧生成，后台 MUST 只转发

`run_hmi_cli()` MUST 组 `[node, demo/server/hmi-cli.ts, --prompt, …]`，按需追加 `--script`、`--sim/--sim-at/--seed`、`--model`（并把超时从 60 s 换成 240 s、注入 `A2UI_LLM_BASE` / `A2UI_LLM_MODEL`），`cwd = REPO_DIR`，`encoding utf-8 / errors replace`。

`intent=true`（路由默认值）且**没有 `script`、没有 `useModel`** 时 MUST 追加 `--intent`，走「意图 → SceneSpec → 确定性编译」；
带 `script` 或 `useModel` 时 MUST NOT 追加，保持旧路径。响应 MUST 原样透传 `sceneSpec` / `intent` / `sceneIssues` / `geometry`，
并在实际走意图层时带 `useIntent:true`。

失败 MUST 转成 `HmiError` 并带明确文案（`:540-555`）：超时（>60 s / >240 s）、`未找到 node`、`exit N`（附 stderr 尾 400 字）、stdout 空、JSON 解析失败、`messages` 缺失。
模拟器侧同理（`run_sim_cli` `:280-309`，`SimNotReadyError` → 503 + `hint: node demo/server/hmi-sim.ts --list --json`）。

#### Scenario: 带 sim 的生成
- **WHEN** `POST /api/generate {"prompt":"早高峰拥堵","surfaceKind":"hmi","sim":{"preset":"jam","at":2520}}`
- **THEN** 响应含 `hmi:true`、`sim`（node 摘要）、`simRequest{preset,at,seed}`、`messages`（3 条，末条 `updateDataModel`）

#### Scenario: 模拟器没接上时不静默
- **WHEN** 带 `sim` 但 node 输出里没有 `sim` 摘要
- **THEN** 响应 warnings 追加「已把 --sim X 传给 demo/server/hmi-cli.ts，但输出里没有 sim 摘要…」

#### Scenario: 纯自然语言默认走意图层
- **WHEN** `POST /api/generate {"prompt":"小憩 30 分钟","surfaceKind":"hmi"}`
- **THEN** argv 追加 `--intent`，响应 `provider:"intent-compiler"`、`useIntent:true`、`sceneSpec.archetype:"rest"`、
  `intent.confidence`、`intent.evidence`、`geometry.ok:true`

#### Scenario: 脚本与模型写块保持旧路径
- **WHEN** 同一请求带 `script` 或 `useModel:true`
- **THEN** argv 不追加 `--intent`；provider 为 `hmi-composer` 或 `model:*`，响应里没有 `sceneSpec` / `useIntent`

### Requirement: 端上热区动作 MUST 经 `/api/sim/action` 走一趟模拟器

`POST /api/sim/action {preset, at?, seed?, controls?, action:{name, context?}}` MUST 只做转发：
`hmi-sim.ts --preset <p> [--at <秒>] [--seed <n>] [--control '<已有车控>'] --action '<动作 JSON>'`，
响应 MUST 原样透传 node 的 `{ok, snapshot, applied, errors, action}`。`action.skipped` 表示「这个动作没有对应控制域」——那是 200 不是错误。
`controls` MUST 先套到快照再翻译动作（控制台按 `domain.key` 去重累加，同一个键只留最后一次的值）。

`/api/generate` 与 `/api/hmi/scene` MUST 接受 `sim.controls`（数组），拼成 `hmi-cli.ts --sim-control`，让「改了之后的快照」参与生成；
响应里的 `simRequest` MUST 带上 `controls`（没传就不加这个字段，老响应逐字段不变）。

#### Scenario: 预览里点一下主驾温度
- **WHEN** 控制台选中 `city-cruise`、`at=300` 生成后点预览里的「主驾温度」
- **THEN** 控制台日志 `[console] sim action city-cruise @ 300 · raise_temp`，node 回 `action.note = "主驾温度 25°"`；随后一次 `/api/generate` 的 `sim.controls` 带 `climate.driverSetC = 25`，画面 `/climate/driver` 由 `24°` 变成 `25°`

### Requirement: 后台侧 MUST 有一套独立的车机消息校验

`validate_hmi_messages()`（`:355-460`）只查结构与白名单，MUST NOT 依赖 node：
第一条必须 `createSurface` 且在最前、`version` 必须 `v0.9`、每条只能一个 op、`surfaceId` 必填、`createSurface` 唯一、`updateComponents` 前必须已 create 且 `components` 非空、`updateDataModel.path` 必须以 `/` 开头、无 `value` 视为删除该路径（warning）、最终必须存在 `id="root"`、随后做可达性遍历。
组件名不在 13 个 `Hmi*` 白名单内只算 **warning**（`:410-411`）。

#### Scenario: 两套校验口径不同是有意的
- **WHEN** node 已校验过的消息再走 `/api/validate`
- **THEN** 后台不会重复报坐标/素材级问题（它不看注册表），只保证消息序列合法

## 已知边界

1. **没有 `do_OPTIONS`**：CORS 头由 `end_headers()` 注入（`:935-941`），但预检 OPTIONS 走默认 501。当前调用方都是同源 GET/POST，不触发预检；若前端加自定义头就会撞到这条。
2. `MAX_BODY = 8 MiB`（`:84`）；`/api/push` 的校验对 120 组件上限**没有**镜像（那是 node 侧 `validate.ts` 的规则）。
3. 单条 SSE、无命名事件、无 `Last-Event-ID`：断线后靠端上自己重连（页面 `EventSource` 3 秒重连；Android 端也是页面 EventSource，`StreamClient.kt` 已随 Compose 渲染器删除）。
4. `/api/push` 的 `delayMs` 默认 160，而各工具传的值不同：`app.js` 可选 80/160/300/500、`console_push.py` 默认 120、`console_agent_loop.py` 固定 40、`hmi_live_viewer.py` 固定 120。
5. `MainActivity` / `A2uiCore.kt` / `A2uiCompose.kt` / `StreamClient.kt` / `a2ui_stream_server.py` 都已删除，App 端只剩 `HmiViewerActivity`（WebView）一个 Activity。
6. 模拟器与车控实现在 `demo/`，后台里没有任何模拟逻辑（改模拟器接口要同时改 `sim_cli_args` / `parse_sim_option` / `parse_sim_query`）。
7. `/api/push` 只转发 `messages`（`:1346` 起那段）：意图层编译出的 `sceneSpec`（原型 / 变体 / 证据链）不随推送走，`/stream` 上只有界面消息，所以 App 端拿不到证据链，想看证据得回头查 `/api/generate` 的响应或控制台日志。本轮不扩这个接口（扩了要同时改 SSE 消息形状、`demo/src/App.tsx` 的 ingest 与 Android `StreamClient.kt` 的解码），如实记作边界。

## 勘误与未覆盖行为（2026-12-02 审计快照）

行号整体漂移：本文档写于 1,528 行版本，当前 `android-demo/server/a2ui_console_server.py` 约 **1,5xx–1,6xx 行**（并行改动中），文档里的行号普遍偏小 50–100 行；下表优先列**行为**偏差。

| 项 | 文档说法 | 实际 |
| --- | --- | --- |
| `GET /api/hmi/scene` 的 `sim.controls` | 「`/api/generate` 与 `/api/hmi/scene` MUST 都接受 `sim.controls`」 | 只有 POST `/api/generate` 的 `sim` 能带 `controls`；GET `/api/hmi/scene` **没有** controls 入口（`parse_sim_query` 第 4 项恒为 `None`） |
| `updateDataModel.path` 校验 | 「`path` 必须以 `/` 开头」 | 只在 `"path" in body` 时校验；node 生成的每条车机场景末条 `updateDataModel` **本来就不带 `path`**，按字面执行会把所有正常场景判错 |
| 13 个 `Hmi*` 组件白名单 | 「组件名不在 13 个白名单内只算 warning」 | 实际条件是 `name not in HMI_COMPONENTS and not name.startswith("Hmi")`：任何以 `Hmi` 开头的名字都不告警，13 项集合**未被真正校验** |
| `/api/status` 的模型来源 | 「`--llm-base/--llm-model` 写进 `LLM_SETTINGS`」 | 状态里的 `model.configured` 来自启动时 `probe_llm()` 的探测结果（`MODEL_STATE`），`name` / `baseUrl` 来自 `LLM_SETTINGS`（`--llm-base` / `--llm-model`）；原来的 `a2ui_generator.model_settings()` 已随该文件删除（`A2UI_LLM_BASE_URL` / `OPENAI_BASE_URL`、`A2UI_LLM_API_KEY`、`AGENT_MODEL`，默认 `gpt-4.1-mini`），与车机 HMI 的 `qwen3.8-flash-next@8090` **不是同一套配置**；启动日志会打印两个不同模型名 |
| 车机场景响应字段 | 只列 `sceneSpec / intent / sceneIssues / geometry / useIntent / sim / simRequest` | 实际还带 `title / summary / notes / provider / warnings / surfaceId / elapsedMs / archetype / archetypeName / variant / slots / mapAssets / hmi / messageCount / componentCount`，并恒带 `useModel`（script 旧路径为 `false`），模型回退时另带 `modelErrors` |
| 推送的 sleep | 「逐条 `sleep(delayMs)`」 | 只有存在订阅者时才 sleep；0 客户端时整批消息无间隔立刻入队 |
| 推送日志 | `push (hmi): <标题> -> N clients` | 实为 `push (hmi): <标题> N messages -> N clients`（多一段消息条数） |
| `simRequest.controls` 缺省 | 「没传就不加字段」 | 用真值判断：显式传 `controls: []` 也被当成「没传」，字段不出现 |
| `SimNotReadyError` 的 hint | `node demo/server/hmi-sim.ts --list --json` | 实为 `node demo/server/hmi-sim.ts --list --json（由 demo 侧实现）` |
| `/api/hmi/scene` 校验顺序 | 只列 4 条 | 还要求 `updateDataModel` 晚于 `createSurface`，并实现 `deleteSurface` 后从 `created` 集合移除 |
| 请求体闸门 | 只在推送一节提 | 全局：无 `Content-Length` 视为 `{}`；超 `MAX_BODY`/非法 JSON/非对象 → 400（三条文案不同） |
| CORS | 「由 `end_headers()` 注入」 | 正确，但 `Allow-Methods` 仍列 `OPTIONS`，而服务端没有 `do_OPTIONS`（落到默认 501） |

另：`HmiError` 的失败文案、`probe_llm()`、`daemon_threads = True`、`HTTP/1.1` 等位置在本轮都向后移了 50–100 行，引用前请重新定位（`grep -n` 即可）。
