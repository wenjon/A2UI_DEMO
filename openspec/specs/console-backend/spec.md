# 能力：控制台后台与分发（console-backend）

## Purpose

后台是「指令总线」：控制台（浏览器 / CLI 工具）把场景生成出来，后台校验后通过一条 SSE 长连接推给连着的所有端（MuMu 里的车机页面、Android Compose 页面）。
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
| `/`、`/index.html` | GET | — | 控制台 HTML；缺文件 500 | :1003 |
| `/app.js` | GET | — | JS；缺文件 404（body 是 `console.error(...)`） | :1014 |
| `/health` | GET | — | `{ok:true, clients:N}` | :1023 |
| `/api/status` | GET | — | uptime / surfaceId / clients / pushing / messagesSent / model / lastScene / lastPush / **agent** | :1027 |
| `/api/messages` | GET | — | 上一次场景的 `messages`（无则 `[]`） | :1051 |
| `/api/agent/pending` | GET | — | `{items, count}` | :1057 |
| `/api/agent/all` | GET | `?limit` 1..200（默认 20） | `{items, count, limit}` | :1062 |
| `/api/hmi/scene` | GET | `prompt ≤ 4000`、`script`、`model/useModel`、`intent`（默认 1）、`sim`、`sim_at`、`seed` | 车机场景；`HmiError` → 502 | :1094 |
| `/api/sim/presets` | GET | — | `{ok, presets, controlDomains}`；模拟器缺失 → 503 | :1102 |
| `/api/sim/state` | GET | `preset` 必填、`at`、`seed` | `{ok:true, snapshot}` | :1118 |
| `/stream` | GET | `?delay 30..600`、`?replay=0/1` | SSE | :1143 |
| `/favicon.ico` | GET | — | 204 | :1147 |
| `/api/generate` | POST | `prompt ≤ 4000`、`surfaceKind`、`script`、`useModel`、`intent`（默认 true）、`preferLlm`、`sim` | 通用或车机场景 dict | :1244 |
| `/api/validate` | POST | `{messages, surfaceId?}` | `{ok, errors, warnings, messageCount, componentCount}` | :1268 |
| `/api/push` | POST | `messages` 非空、`title?`、`delayMs? 30..1200`（默认 160） | `{ok, queued, clients, title, delayMs, warnings, …}` | :1289 |
| `/api/sim/control` | POST | `{preset, at?, seed?, actions?[]}` | 成功：node 原样 `{ok, snapshot, applied, errors}`；失败：502 `{"error":"模拟器车控指令失败（exit 1）：…"}` | :1321 |
| `/api/agent/*` | POST | 见 `agent-inbox` | 收件箱记录 | :1361 |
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
3. 单条 SSE、无命名事件、无 `Last-Event-ID`：断线后靠端上自己重连（页面 `EventSource` 3 秒重连；Android `StreamClient.kt` 不重连）。
4. `/api/push` 的 `delayMs` 默认 160，而各工具传的值不同：`app.js` 可选 80/160/300/500、`console_push.py` 默认 120、`console_agent_loop.py` 固定 40、`hmi_live_viewer.py` 固定 120。
5. `MainActivity` 的实时流说明文字仍写旧文件 `server/a2ui_stream_server.py`（`MainActivity.kt:375`）。
6. 模拟器与车控实现在 `demo/`，后台里没有任何模拟逻辑（改模拟器接口要同时改 `sim_cli_args` / `parse_sim_option` / `parse_sim_query`）。
