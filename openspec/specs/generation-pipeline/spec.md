# 能力：生成管线（generation-pipeline）

## Purpose

把「一句场景描述」变成「A2UI 消息序列」。三条路线共用同一套校验与消息封装，区别只在中间产物：

| mode | 中间产物 | 何时用 |
| --- | --- | --- |
| `blocks` | 通用界面块（13 种） | 网页 demo 的普通表单/卡片界面 |
| `json` | 模型直出组件 JSONL | 调试模型原始能力、看未纠偏的输出 |
| `hmi` | 车机块（16 种）+ 槽位组装 | 车机画面（本项目主线） |

主文件：`demo/server/generate.ts`（404 行）、`llm.ts`、`prompt.ts`、`catalog.ts`、`plugin.ts`、`hmi-cli.ts`

## 三条路线的差异（事实）

| 项 | blocks | json | hmi |
| --- | --- | --- | --- |
| 解析 | `parseBlocks` | `parseModelOutput`（JSONL 逐行） | `parseHmiBlocks` |
| 编译 | `compileBlocks` | 无（直接校验模型组件） | `compileHmiBlocks` |
| LLM 参数 | `temperature 0, maxTokens 700, jsonMode:false` | `temperature 0, maxTokens 1600`（默认开 JSON mode） | `temperature 0, maxTokens 900, jsonMode:false` |
| `updateDataModel` | 仅当 `data` 非空才追加 | **从不追加**，结果里也没有 `data` 字段 | 成功时追加；失败时也**无条件**追加 |
| 失败兜底 | `fallbackComponents`（普通 Card 提示错误） | 同左 | `fallbackHmiComponents`（仍是一张车机画面） |
| surfaceId | `gen-<base36>` | `gen-<base36>` | `hmi-gen-<base36>`（兜底为 `hmi-fallback-<base36>`） |

重试结构：三条路线都是「最多 2 次尝试」，第 1 次失败后把模型原文（截断 3000 字 / hmi 为 2000 字）+ 前 8 条错误拼成 repair prompt 再问一次；**没有 HTTP 层重试**。每次尝试都记进 `attempts[{attempt, ms, ok, errors}]`。
调用抛错时 `raw` 置为 `<调用失败：…>` 并记 attempt，不中断流程。

## 模型调用层（`llm.ts`）

- `POST {A2UI_LLM_BASE}/v1/chat/completions`，body 键：`model messages temperature max_tokens response_format stream:false`（+ 条件 `chat_template_kwargs`）。
- `response_format: options.jsonMode === false ? undefined : {type:'json_object'}` —— **不传 `jsonMode` 等于开启 JSON mode**，只有显式 `jsonMode:false` 才关。
- `chat_template_kwargs:{enable_thinking:false}` 仅在「未开思考」且「base 是 localhost/127.0.0.1/::1」时附加（远端服务不传，避免被拒）。
- 超时：`AbortSignal.timeout(A2UI_LLM_TIMEOUT_MS)`（默认 180 s），可与调用方 signal 合并。
- 错误语义：非 2xx → `模型服务返回 {status}: {body 前 500 字}`；`content` 为空但有 `reasoning_content` → 明确指出「模型只输出了 N 字思考、没有正文（finish_reason=…）」并给出 `A2UI_LLM_THINKING=1` / 加大 `A2UI_LLM_MAX_TOKENS` 的提示；真·空 → `模型返回了空内容`。
- `checkModel()`：`GET /v1/models`（4 s 超时），`ok = 返回的 models 里含配置模型`，供 `/api/health` 上报。

## 提示词层（`prompt.ts`）

| 构造器 | 关键约束 |
| --- | --- |
| `buildBlockSystemPrompt` | 13 个块名 + 42 个图标白名单 + 字段命名规则 |
| `buildJsonSystemPrompt` | 必须 JSONL、**第一行必须是 `id:"root"`**、禁止 `variant/align/justify/fit` 等额外属性（与校验层的属性剥离一致） |
| `buildHmiSystemPrompt(variant)` | 16 个块名 + 参数说明 + 注入 `promptAssetText(variant)` 的素材表 + 规则「默认挂件已画好，只写要改的」「要删用 `HIDE` 不要省略」「`CONTROL` 只负责可点击，数据类改动必须用 `CLIMATE/MEDIA`」「最多 8 行」 |
| `build*RepairPrompt` | 原文截断 + 前 8 条错误 |

## HTTP 入口（`plugin.ts`，Vite 中间件）

| 路由 | 行为 |
| --- | --- |
| `POST /api/generate` | body `{prompt, mode}`；`prompt` 非空串 → 否则 400「prompt 不能为空」；> 2000 字 → 400「prompt 太长（最多 2000 字符）」；`mode` 归一为 `json / hmi / blocks`（其它值 → `blocks`）；成功 200 + `GenerateResult`（`generateUi` 内部吞掉的失败也是 200 + `ok:false`）；body 非法 JSON 或未捕获异常 → 502 `{error, hint}` |
| `GET /api/health` | `{...checkModel(), baseUrl, timeoutMs}` |
| `GET /api/hmi/assets` | `{registryPath, loaded, catalogId, design, groups, assets[]}`（每条 10 个字段） |
| 请求体上限 | 64 KB，超限 `请求体过大` 并 `request.destroy()` |

## CLI / 后台入口（`hmi-cli.ts`）

两条分支，同一输出形状：

```text
--hmi-model（或 --model）
  generateUi(prompt,'hmi')  →  可选「模型块 + 模拟卡块重新编译」→ normalizeComponents → toMessages → 追加 updateDataModel → pinSurfaceId
无 --model（确定性，默认）
  blocksFromPrompt(prompt) + (--script 追加行)
    → parseHmiBlocks(ownParsed)                    # 只为算「哪些读数被显式写过」与原型判定
    → 原型 data() → 模拟快照 → 注入 CARD 行        # 卡必须在编译前存在，HUD 槽才会被打开
    → parseHmiBlocks(+CARD) → compileHmiBlocks
    → normalizeComponents（失败则 fallbackHmiComponents + 告警）
    → 把模拟读数并进 data（块写过的键不动）
    → toMessages + updateDataModel + pinSurfaceId
```

输出 payload（`--pretty` 决定是否缩进；`sim` 仅带 `--sim` 时出现）：

| 分支 | 字段 |
| --- | --- |
| 确定性（无 `--model`，`:325-336`） | `ok archetype archetypeName variant componentCount slots mapAssets warnings sim? messages` |
| 模型（`:239-259`） | 上述之外还有 `provider`（`model:<名>` 或 `model→fallback`）`model llmBase surfaceId modelScript attempts usage totalMs errors`；**没有** `data` / `title` / `script` / `raw` 字段 |

## 示例生成（`gen-example-hmi.ts`）

同一台编译器产出 `demo/public/examples/42..46_*.json` + 更新 `manifest.json`。
它带两道硬闸门：校验失败即 `exit(1)`；`archetypeFromRequest(request) !== expectArchetype` 即 `exit(1)` —— 这是「原型推断不能飘」的回归防线。
5 份示例：`42_hmi-cockpit-assets`(navigation)、`43_hmi-parking`(parking，2 卡 + `SHOW 缩放`)、`44_hmi-media`(media，`ICON 商场`)、`45_hmi-climate`(climate，`HIDE 时速表`)、`46_hmi-navigation-panel`(`MODE 整块` 对照)。

## Requirements

### Requirement: 模型不可用时 MUST 仍能产出完整车机画面

确定性路线（`blocksFromPrompt`）MUST 不依赖模型；模型路线失败时 `generate.ts` MUST 用 `fallbackHmiComponents` 并仍发 3 条消息。
后台侧：模型不可达时 `provider=model→fallback` 仍推送一张车机画面（实测过）。

#### Scenario: 断模型跑同一条 prompt
- **WHEN** `8090` 未服务，执行 `hmi-cli.ts --hmi-model --prompt "…"`
- **THEN** 仍产出合法消息，`attempts` 记录失败原因，`raw` 为 `<调用失败：…>`

### Requirement: 通用路线 MUST 保持向后兼容

`blocks` / `json` 模式的既有行为（消息形状、兜底文案、surfaceId 规则、`updateDataModel` 追加条件）MUST NOT 因车机功能改动而变化。

#### Scenario: 基线比对
- **WHEN** 改动后重跑 `.tmp-simcheck/base-*` 三条 prompt
- **THEN** 产物逐字节一致（本轮唯一例外是 HUD 卡文字改成绑定，已作为刻意变更记录在 `hmi-validation` 的 Scenario 里）

### Requirement: 自检 MUST 可在无模型、无设备环境下跑完

`node demo/server/selftest-hmi.ts` MUST 不访问模型、不访问网络、不依赖 adb，且 MUST 覆盖：块解析与纠偏、原型差异（不同原型必须产出不同组件树）、槽位容量、覆盖物、热区与状态默认、模拟器确定性/单调性、模拟读数并入优先级、模拟卡预算、车控合法性。

#### Scenario: 当前自检规模
- **WHEN** 运行自检
- **THEN** 19 节（0..18）、192 条断言、216 行输出，结尾「全部通过」；第 15/16/17 节分别对应 `vehicle-state-simulation` / 并入优先级 / `vehicle-control-simulation`，第 18 节对应 `car-screen-rendering` 的子界面预生成（每个会开界面的热区都登记进 `root.childScenes`、每张子界面都能独立编译、深度只有一层）

### Requirement: 示例快照 MUST 与编译器同步，MUST NOT 留旧产物在目录里

改了 `hmi-composer.ts` / `hmi-blocks.ts` / `hmi-children.ts` 的输出（新增字段、改绑定、改几何、改子界面清单）后 MUST 重跑 `node demo/server/gen-example-hmi.ts`，并用哈希比对确认改动范围。`demo/public/examples/manifest.json` 当前 8,989 B、51 条；7 份 HMI 示例全部出自这台编译器，件数 56 / 56 / 59 / 48 / 41 / 38 / 13（`40` 导航中 3D、`41` 导航中 2D、`42..45` 其余四个原型、`46` 是 `MODE 整块` 即 `assembly: panel`），共 311 个组件；`40..45` 的 `root.childScenes` 各 5 条（导航两份与素材陈列是 `home/route/vehicle/media/phone`，后三份是 `card-0/card-1/vehicle/media/phone`），`46` 为空（`MODE 整块` 只有 1 个音量热区，没有会开界面的按钮）。

#### Scenario: 重跑只动该动的文件
- **WHEN** 新增 `root.childScenes` 后重跑 `node demo/server/gen-example-hmi.ts`，并把 7 份 HMI 示例与 44 份基础示例逐文件哈希比对
- **THEN** 有子界面的六份变了（`40` 23,688 → 26,660 B、`41` 23,991 → 26,963 B、`42` 24,700 → 27,672 B、`43` 21,519 → 24,462 B、`44` 18,025 → 20,960 B、`45` 17,058 → 19,988 B），`46` 5,157 B 与其余 44 份逐字节相同（`46` 没有会开界面的热区）；`manifest.json` 仍是 8,989 B / 51 条；输出「共 7 份示例 / 311 个组件 / 0 条 warning」
- **AND** 两份导航例各 56 组件 / 20 热区 / 19 个 `HmiAsset` / 15 个 `HmiText` / 0 个整块挂件，`mapAssets` 不点名（地图层留给渲染层自铺），`41_hmi-navigation-2d.json` 里 `-3d` 与 `"3d"` 都是 0 次；`root.childScenes` 的 5 条在 3D 与 2D 两份里结构相同、`script` 首行的 `SCREEN` 变体跟着父场景走
- **AND** 若某次改动确实换了产物，MUST 在 spec 里写明「哪几个字段变了、为什么」，不能只说「重跑过了」

### Requirement: 局部重拆素材 MUST NOT 写出残缺清单

`sketch-tools/export-assets.js` 在只跑部分 key 时 MUST 要求显式选择处理方式：不带 `--merge` / `--replace` 直接退出（实测退出码 1、`inventory/hmi-demo/manifest.json` 一个字节未改）；`--merge` 读不到旧清单时 MUST 退出而不是写出残缺清单。完整跑（不带 key 参数）不受影响。

#### Scenario: 只点一条 key 却不声明处理方式
- **WHEN** `node sketch-tools/export-assets.js lock-2d`
- **THEN** 打印「只重跑 1 条素材时，必须写明怎么处理旧清单」与两个 flag 的说明，退出码 1，manifest 保持 76,326 B / hash 不变

## 已知边界

1. `GenerateResult.script` 与 `raw` 是同一份模型原文，客户端只用其中一个。
2. `attempts` 不去重，`warnings` 去重（`uniqueWarnings`）。
3. `A2UI_LLM_MAX_TOKENS` 当前无人读取；改它不会改变实际 `max_tokens`。
4. `plugin.ts` 的 404 分支实际不可达（`request.url.startsWith('/')` 对挂在该路由的中间件恒真）。
5. `demo/server/experiment.mjs` 是遗留脚本（硬编码 `127.0.0.1:8000` / `qwen3.5:4b` / 13 个图标白名单），与当前配置不一致，勿作为参考。
6. `hmi-cli.ts` 头部注释里的默认模型地址/模型名已过期（写的是 `8000` / `qwen3.5:4b`），事实以 `llm.ts:4-5` 为准。
