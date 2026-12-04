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

## 勘误与未覆盖行为（2026-12-02 审计快照）

| 项 | 文档说法 | 实际 |
| --- | --- | --- |
| CLI 的块文本参数 | `--submit <id> --script "SCREEN 3d …"` | CLI **没有** `--script`；块文本只能 `--blocks "…"` 或 `--blocks-file <path>`。照文档抄命令会 argparse 报错（exit 2） |
| done 的 `result.provider` | MUST 是 `model:qwen3.8-flash-next` 或 `fallback` | `--submit` 走 `surfaceKind=hmi` + `script` 的 composer 分支，node 不返回 `provider`，服务端回填 **`hmi-composer`**；模型失败的实际值是 `model→fallback`；provider 无校验，缺省落库为空串 |
| 状态机 | `pending → working → done \| failed` | 只有 `claim` 做前置校验；`complete()` / `fail()` 不校验前置状态：pending 可直接 done、done 可再 fail、failed 可再 done |
| 块文本上限 | 「MUST 保留提交时用的块文本」+ `blocks ≤ 20000` | 超 20000 **静默截断**，无告警、无长度回执；两条断言在实际使用里自相矛盾 |
| `agent-inbox.jsonl` | 「目前是 0 字节」 | 实测 **160 字节 / 1 行 pending**（`ag-1a2323bcae6-2ae9` / “我要休息了” / 2026-12-01 23:31:49）；`clear` 只删不归档 |
| `/api/agent/all` 排序 | 「最近的在前」 | 实为 `createdAt` 倒序；刚 done 的老请求仍排在后面 |
| 摘要截断 | 「每条 220 字」 | 220 只截 `text`；`note` 原样返回（最长 1000）；`result.blocks` 被替换成 `result.blockChars`（只给长度） |
| 启动归一化 | （未写） | 启动 load 时：非法 status 归 `pending`、缺失/非法时间戳补当前时间、非数字 `claimedAt` 丢弃、坏行跳过并打印条数 |
| id 生成 | （未写） | `_new_id` 在同一毫秒内循环重试，直到 4 位随机 hex 不撞库；现存 id 的毫秒段与 `createdAt` 毫秒完全相等 |
| 追加失败 | （未写） | `_append` 遇 `OSError` 只打日志并返回 `False`，记录留在内存、重启即丢（无重试/降级） |
| compact 失败 | （未写） | 回滚（内存不删、删除 tmp）；此时 `clear` 返回 `removed:0`，前端 toast「没有已处理的记录」语义误导 |
| GET 响应壳 | （未写） | pending 为 `{items,count}`；all 为 `{items,count,limit}`，**默认 `limit=20`**，clamp 1..200 |
| done 入参强转 | （未写） | `componentCount`：bool→null、数字→int、字符串解析失败→null；`notes` 字符串当 1 条、非 list→`[]`、空串剔除、各 300 字最多 12 条 |
| done / fail 的 `result` | （未写） | done **整体覆盖** `result`；fail 把 `error` **合并**进旧 `result`（保留 provider/blocks） |
| 前端上限 | （未写） | 前端又把 `agent.items` 截到 10 条（后端只发 8），无害但不一致 |

`agent-inbox` 的核心存储契约（追加写、后写覆盖、`clear` 才 compact）、记录字段/id 格式、7 个接口与错误码、4000/1000/20000/8×220 与 done/fail 归一化阈值都与实现一致；偏差集中在 CLI 参数、provider 取值、状态机前置校验、jsonl 现状与一处失效的行号引用。
