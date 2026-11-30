# 能力：Agent 收件箱（agent-inbox）

## Purpose

让「场景文字」先进一个可见的队列，由会话里的 Agent（也就是我）认领、推理成块、提交生成、再回报结果。
后台刻意**不生成、不推理、不推送**：它只是把待办事实在地存下来并提供状态接口，推理发生在 Agent 侧。

主文件：`android-demo/server/a2ui_console_server.py`（`AgentInbox` `:711-915`、HTTP 侧 `:1361-1446`）
CLI 侧：`android-demo/tools/console_agent_loop.py`（184 行）
数据文件：`android-demo/console/agent-inbox.jsonl`

## 存储契约

- 追加式 JSONL：每次状态变化追加一行紧凑 JSON（`_append` `:776-784`），**绝不整文件重写**；读回时同 id 后写覆盖先写（`:757-762`）。
- 只有 `clear_finished`（`/api/agent/clear`）会压缩文件：临时文件 + `os.replace`（`:786-801`），且只删 `done` / `failed`。
- 记录：`{id, text, note, status, createdAt, updatedAt, result, claimedAt?}`，`id = ag-<毫秒 hex>-<4 位随机 hex>`。
- 状态机：`pending → working → done | failed`（`claim` 只在 `pending` 时成功，否则 409 并回带 item）。
- 长度闸门：`text ≤ 4000`、`note ≤ 1000`、`blocks ≤ 20000`、状态列表回显最多 8 条 / 每条 220 字。

## 接口

| path | 方法 | 行为 | 错误 |
| --- | --- | --- | --- |
| `/api/agent/pending` | GET | 待办（`createdAt` 升序） | — |
| `/api/agent/all` | GET | 最近的在前，`limit 1..200` | — |
| `/api/agent/request` | POST `{text, note?}` | 新建 pending | 空 text → 400；超长 → 400 |
| `/api/agent/claim` | POST `{id}` | 置 working、写 `claimedAt` | 缺 id → 400；不存在 → 404；非 pending → 409 |
| `/api/agent/done` | POST `{id, provider?, archetypeName?, componentCount?, title?, blocks?, notes?}` | 置 done，`result` 归一化（provider/archetypeName 80 字、title 120 字、blocks 20000 字、notes 最多 12 条各 300 字、`finishedAt`） | 不存在 → 404 |
| `/api/agent/fail` | POST `{id, error?}` | 置 failed，`result.error`（截 600 字，默认「Agent 处理失败（没给原因）」） | 不存在 → 404 |
| `/api/agent/clear` | POST `{}` | 删除 done/failed，回 `{ok, removed, agent}` | — |
| `/api/status` 的 `agent` 字段 | GET | `pending / working / latest / items(最近 8) / done / failed / total / file` | — |

## Agent 侧的标准流程（`console_agent_loop.py`）

```text
--request "早高峰拥堵…"          → POST /api/agent/request
--claim-next                     → GET /api/agent/pending 取最早一条 → POST /api/agent/claim
（在会话里把场景推理成块文本）
--submit <id> --script "SCREEN 3d …"
   → GET /api/agent/all?limit=50 找回原文
   → POST /api/generate {prompt: 原文, surfaceKind: "hmi", script: 块}
        失败 → POST /api/agent/fail 并停
   → POST /api/push {messages, title: 标题 or "车机 · <archetypeName>", delayMs: 40}
        失败 → POST /api/agent/fail
   → POST /api/agent/done {provider, archetypeName, componentCount, title, blocks, notes:["推送 clients=…"]}
--clear                          → 清理已处理
```

`--no-push` 时跳过推送；工具本身不碰 adb（画面切换用 `hmi_live_viewer.py`）。

## Requirements

### Requirement: 后台 MUST NOT 在收件箱路径上自动生成或推送

`handle_agent`（`:1361-1446`）MUST 只做记录与状态流转；生成与推送 MUST 由 Agent 显式调用 `/api/generate` + `/api/push`（`console_agent_loop.py --submit` 就是这条显式路径）。

#### Scenario: 控制台上的「交给 Agent」按钮
- **WHEN** 车机模式下点「⇢ 交给 Agent（这个会话来推理）」
- **THEN** 只产生一条 pending 记录，toast 明确「已进收件箱 · 没有生成、没有推送」，画面不变

### Requirement: 认领 MUST 防并发

`claim` MUST 在状态不是 `pending` 时返回 409 并回带当前 item，让第二个认领者知道自己抢晚了。

### Requirement: 结果 MUST 可追溯

`done` 的 `result` MUST 保留 `provider`（`model:qwen3.8-flash-next` 或 `fallback`）、`archetypeName`、`componentCount`、`title`、以及**提交时用的块文本**（`blocks`），这样后续复盘能重现那次推理。

## 已知边界

1. 后台**没有自动轮询**：没有定时器、没有「有新待办就通知我」。捞任务靠人（或我）跑 `console_agent_loop.py --list` / `--claim-next`。这是当前刻意选择（不建定时任务）。
2. `agent-inbox.jsonl` 目前是 0 字节：所有历史请求已被 `/api/agent/clear` 清掉，历史不留档。
3. 控制台前端靠 3 秒轮询 `/api/status` 显示收件箱状态，没有 SSE 通知；`agent` 状态与 App 连接数共用同一次轮询。
4. `console_agent_loop.py --submit` 走的是 `surfaceKind:"hmi"` 且 `script` = Agent 写的块 —— 这条路径**绕过了模型**（服务端直接按块组装），与 `useModel` 路径不同。
5. 收件箱记录不区分「哪个画面该出现」，只存文字与结果；真要批量编排需要额外的场景清单。
