# 能力：生成管线（generation-pipeline）

## Purpose

把「一句场景描述」变成「A2UI 消息序列」。现在只有一条路线（车机 HMI）：

| mode | 中间产物 | 何时用 |
| --- | --- | --- |
| `hmi` | 车机块（17 种，含 `FREE`）+ 槽位组装 | 车机画面（本项目唯一路线） |

通用界面的 `blocks` / `json` 两条路线已整条删除（`server/blocks.ts`、`parseModelOutput`、`buildBlock*` / `buildJson*` 提示词、basic 组件校验都没了）。传 `mode` 也不再看：`plugin.ts` 恒按 `'hmi'` 走。

主文件：`demo/server/generate.ts`（220 行）、`llm.ts`、`prompt.ts`、`catalog.ts`、`plugin.ts`、`hmi-cli.ts`

## 车机路线的事实

| 项 | hmi |
| --- | --- |
| 解析 | `parseHmiBlocks` |
| 编译 | `compileHmiBlocks` |
| LLM 参数 | `temperature 0, maxTokens 900, jsonMode:false` |
| `updateDataModel` | 成功时追加；失败时也**无条件**追加 |
| 失败兜底 | `fallbackHmiComponents`（仍是一张车机画面） |
| surfaceId | `hmi-gen-<base36>`（兜底为 `hmi-fallback-<base36>`） |

重试结构：一条路线也是「最多 2 次尝试」，第 1 次失败后把模型原文（截断 3000 字 / hmi 为 2000 字）+ 前 8 条错误拼成 repair prompt 再问一次；**没有 HTTP 层重试**。每次尝试都记进 `attempts[{attempt, ms, ok, errors}]`。
调用抛错时 `raw` 置为 `<调用失败：…>` 并记 attempt，不中断流程。

free 通道（`channel=free`）的重试口径相同（`demo/server/generate.ts:74` 的 `for (attempt <= 2)`）：第 1 次没写出 `FREE` 行、或自由层带回任何失败码（`fallback.codes` 非空）、或 `normalizeComponents` 有错，都算失败并发 `buildFreeRepairPrompt`（`demo/server/generate.ts:165-172`）；**两次都没过就整屏回退模板**，root 上写 `notice`（`text` 逐字固定、无时间戳，`demo/src/hmi/hmi-catalog.tsx` 渲染成 3 秒 toast），模板通道即使模型自发写了坏 `FREE` 也不受影响（`demo/server/generate.ts:102` 只在 free 通道取 `fallback.codes`）。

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
| `buildHmiSystemPrompt(variant)` | 17 个块名 + 参数说明 + 注入 `promptAssetText(variant)` 的素材表 + 规则「默认挂件已画好，只写要改的」「要删用 `HIDE` 不要省略」「`CONTROL` 只负责可点击，数据类改动必须用 `CLIMATE/MEDIA`」「最多 8 行」 |
| `buildFreeSystemPrompt(variant)` | 只教一行 `FREE {...}`（整行 JSON，不换行）+ 四种元素（`panel/text/asset/hotspot`）字段表 + 该变体 `parts` 素材候选 + 动作白名单（现有动作名 + 允许 `custom:` 前缀）+ 卡片区 `1060×420`、坐标按 8 的倍数、内边距 16、字号 16–60、热区 ≥ 44×44 |
| `build*RepairPrompt` | 原文截断 + 前 8 条错误；free 通道走 `buildFreeRepairPrompt`，把自由层失败码逐条拼进去 |

## HTTP 入口（`plugin.ts`，Vite 中间件）

| 路由 | 行为 |
| --- | --- |
| `POST /api/generate` | body 只认 `{prompt}`；`prompt` 非空串 → 否则 400「prompt 不能为空」；> 2000 字 → 400「prompt 太长（最多 2000 字符）」；请求体里的旧 `mode` 字段已不解析（传 `hmi` / `basic` / 不传都会按车机出，因为通用界面的 `blocks` / `json` 路线已删）；成功 200 + `GenerateResult`（`generateUi` 内部吞掉的失败也是 200 + `ok:false`）；body 非法 JSON 或未捕获异常 → 502 `{error, hint}`。**不读 `channel`**：这条路由的通道恒由 `chooseChannel(request, 'auto')` 自动判定（需求里出现「自定义 / 新界面」类说法，或没命中原型 → free）。控制台后台（8787）有一个**同名**但不同实现的路由，那个读 `channel`，见「通道字段」 |
| `GET /api/health` | `{...checkModel(), baseUrl, timeoutMs}` |
| `GET /api/hmi/assets` | `{registryPath, loaded, catalogId, design, groups, assets[]}`（每条 10 个字段） |
| `POST /api/hmi/compose` | 六族编排（`demo/server/plugin.ts`）：body `{text, environment{gear,speed,mode,time}}`；`text` 非空且 ≤ 400 字否则 400；非 POST → 405；`gear !== 'P'` 或 `speed >= 3` 视为行车，只放行 `voice` / `trip`，其余 409 `{ok:false,gated:true,reason:'drive_policy',family,allowed}`；起 `intent.py --preview --slug=api-<base36>`（45 s 超时，解释器可用 `A2UI_PYTHON` 覆盖）→ 200 `{family,page,title,score,overrides,messages,validation{ok,errors,warnings,components},preview}`；意图未命中六族 → 422 原样回传 `{ok:false,reason:'no_family_match',scores,hint}`；解释器缺失 → 502 |
| 请求体上限 | 64 KB，超限 `请求体过大` 并 `request.destroy()` |

## 通道字段（`channel`）

车机路线多一个登记字段 `channel`，取值只有 `template` / `free`（`demo/server/hmi-channel.ts:3` 的 `HmiChannel`）：

| 位置 | 形态 | 事实 |
| --- | --- | --- |
| 生成结果 | `channel?: 'template' \| 'free'` | `demo/server/generate.ts:33`；成功返回与两次失败后的兜底返回都写 `decision.channel`（`:377`、`:430`） |
| 生成入口 | `generateUi(prompt, {channel})` | `demo/server/generate.ts:213`；缺省 `auto`，交给 `chooseChannel` 判定（显式值覆盖推断） |
| CLI | `--channel free\|template` | 只认这两个值，其它值（含拼错、`auto`）按 `auto`（`demo/server/hmi-cli.ts:448-450`）；只有 `--model` / `--hmi-model` 分支真正消费它（`:455-485`）；`composer` 分支继续走确定性编译路径（`blocksFromPrompt` + `--script`）、不消费 `channel`，`intent` / scene-spec 分支在读到它之前就 return 了 |
| HTTP（demo 的 Vite 中间件，5173） | 不出现 | `POST /api/generate` 的 body 只有 `prompt` / `mode`，通道恒由请求文本自动判定（`demo/server/plugin.ts:55-75`） |
| HTTP（控制台后台，8787） | body `channel` | `POST /api/generate` 只在 `surfaceKind` 为 `hmi` / `hmi-car` / `car` / `车机` 时读它（`android-demo/server/a2ui_console_server.py:1292-1298` 的 `_channel_value`）；`GET /api/hmi/scene` 走 query（`:1143`）；非 hmi 的 surfaceKind 完全不读。两者都经 `run_hmi_cli` 拼成 `--channel`（`:548-549`），`auto` / 拼错 / 缺省都不拼，argv 与改动前一致 |
| HTTP 响应 | 不出现 | 两个后台路由都不回 `channel`；实测同一句「自定义一个新界面」的 prompt（`useModel:true`）：`channel:"template"` → 37 件、零 `free*`；`channel:"free"` → 61 件、`free1..free5` |
| CLI 输出 payload | 不出现 | 模型分支字段清单见上一节；`channel` 只活在 `GenerateResult` 里，不写 stdout |

`channel` MUST NOT 参与端上渲染：端上只认 `messages` 里的 `root.notice` / `root.fallback`。成功率与失败码统计（`free ok` / `fallback(code)`）属于 M2，当前只有自检与日志。

## CLI / 后台入口（`hmi-cli.ts`）

两条分支，同一输出形状：

```text
--hmi-model（或 --model）
  generateUi(prompt)  →  可选「模型块 + 模拟卡块重新编译」→ normalizeComponents → toMessages → 追加 updateDataModel → pinSurfaceId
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
| 确定性（无 `--model`） | `ok archetype archetypeName variant componentCount slots mapAssets warnings sim? messages` |
| 模型 | 上述之外还有 `provider`（`model:<名>` 或 `model→fallback`）`model llmBase surfaceId modelScript attempts usage totalMs errors`；**没有** `data` / `title` / `script` / `raw` 字段 |

意图分支（`--intent` / `--scene-spec <json>` / `--scene-spec-file <path>`，可叠 `--facts <json>`、`--spec-only`）：

```text
parseIntent(prompt) 或 读入现成 SceneSpec（--spec-only 时不再编译成消息）
  → normalizeSceneSpec（归一 + issues）→ compileSceneSpec（槽位权威：原型有而未写 HIDE、多写 SHOW）
  → 几何闸 validateGeometry（越界 / 热区过小 / 文本起点越界 / 文本溢出 / 热区重叠）
  → --spec-only：只输出 {sceneSpec, intentSpec}
  → 否则 toMessages + updateDataModel + pinSurfaceId，provider=intent-compiler / scene-spec-compiler
```

参考库分支（`--resolver`，可叠 `--resolver-llm` / `--gear <P|D|R>` / `--speed <n>`）：

```text
resolveIntent(prompt, {gear, speed, driving, llm})       ← demo/server/hmi-resolver.ts（版面来自 shared/hmi-resolver.json）
  → pinSurfaceId（统一 surfaceId）
  → 可能为空：Excel 标为「无车机界面」（genre=none）
```

第二层推理由调用方决定默认值：8787 控制台（`a2ui_console_server.py · hmi_scene`）先用 `probe_llm` 探模型（结果缓存 60 s），
可用才给 `hmi-cli.ts` 追加 `--resolver-llm`，`A2UI_RESOLVER_LLM=0` 可一键关掉；5173 生成面板（`demo/server/plugin.ts` 的
`POST /api/generate`）直接 `resolveIntent(prompt, {llm:true})`，`tier=library / inference` 且消息非空就返回库里的屏
（`provider:"resolver"`，另带 `resolver{...}`，字段与 `GenerateResult` 对齐），`fallback` / 空结果才走下面的模型写块。
推理层只输出 `{genre,title,subtitle,slots}`，版面取预编译的 `fallbackTemplates[genre]` 并锚定回库屏（`inferred_name` 留模型原话）；
槽位缺口按约定显示 `—`，模板替换是整棵消息树扫哨兵（热区 `label` / `action.event.name` 一起换）。

输出 payload：`ok provider("resolver") surfaceId archetype(=genre) archetypeName(=screen) variant componentCount slots mapAssets`
`resolver{tier,screen,genre,confidence,degraded,evidence,reasons,components,env}` `warnings(=reasons) errors messages`。
`tier` 是 `library` / `inference` / `fallback`；控制台 `POST /api/generate`（纯自然语言、不带 `sim`）默认先走这个分支（控制台还会叠第二层推理），
`tier=fallback` 或空结果时回落下面的意图分支。`--hmi-model` 是 `--model` 的别名（两者等价，都走模型块路线）；不带两者即确定性路线。

## 示例生成（`gen-example-hmi.ts`）

同一台编译器产出 `demo/public/examples/40..49_*.json` + 更新 `manifest.json`
（实测目录 10 份 JSON / 459 个组件 / 1 条 warning；`manifest.json` 10 条，4.3 KB 上下）。
它带两道硬闸门：校验失败即 `exit(1)`；`archetypeFromRequest(request) !== expectArchetype` 即 `exit(1)` —— 这是「原型推断不能飘」的回归防线。
10 份 HMI 示例（组件数实测）：`40_hmi-navigation`(navigation) 56、`41_hmi-navigation-2d` 56、`42_hmi-cockpit-assets` 59、`43_hmi-parking`(parking，2 卡 + `SHOW 缩放`) 48、`44_hmi-media`(media，`ICON 商场`) 41、`45_hmi-climate`(climate，`HIDE 时速表`) 38、`46_hmi-navigation-panel`(`MODE 整块` 对照) 13、`47_hmi-navigation-panel-tappable`(`MODE 整块 可点` 对照：8 个整块挂件 + 20 个部件级热区) 32、`48_hmi-free-cards`(自由通道成功：骨架不变 + 4 个自由组件接管卡片区) 60、`49_hmi-free-fallback`(自由通道失败：0 个自由组件、整屏回退 + `root.notice`) 56。生成器自己的收尾行实测是「共 10 份示例 / 459 个组件 / 1 条 warning」（那条 warning 是 49 号故意写坏 `free_bad_action` 留下的，属预期产物）。

## Requirements

### Requirement: 模型不可用时 MUST 仍能产出完整车机画面

确定性路线（`blocksFromPrompt`）MUST 不依赖模型；模型路线失败时 `generate.ts` MUST 用 `fallbackHmiComponents` 并仍发 3 条消息。
后台侧：模型不可达时 `provider=model→fallback` 仍推送一张车机画面（实测过）。

#### Scenario: 断模型跑同一条 prompt
- **WHEN** `8090` 未服务，执行 `hmi-cli.ts --hmi-model --prompt "…"`
- **THEN** 仍产出合法消息，`attempts` 记录失败原因，`raw` 为 `<调用失败：…>`

### Requirement: 通用路线 MUST 保持向后兼容

(已删除) 通用界面 `blocks` / `json` 两条路线的行为不再维护：代码删掉后没有回滚余地，要恢复得从 `_publish` 快照里拿。

#### Scenario: 基线比对
- **WHEN** 改动后重跑 `.tmp-simcheck/base-*` 三条 prompt
- **THEN** 产物逐字节一致（本轮唯一例外是卡片文字改成绑定，已作为刻意变更记录在 `hmi-validation` 的 Scenario 里）

### Requirement: 自检 MUST 可在无模型、无设备环境下跑完

`node demo/server/selftest-hmi.ts` MUST 不访问模型、不访问网络、不依赖 adb，且 MUST 覆盖：块解析与纠偏、原型差异（不同原型必须产出不同组件树）、槽位容量、覆盖物、热区与状态默认、模拟器确定性/单调性、模拟读数并入优先级、模拟卡预算、车控合法性、自由通道（通道决策 / `FREE` 块 / 七个失败码 / 回退 notice 与 messages 透传）。

#### Scenario: 当前自检规模
- **WHEN** 运行自检
- **THEN** 22 节（0..21，另有 4b/4c/4d/17b 四个小节）、337 条断言、392 行输出，结尾「全部通过」；第 15/16/17 节分别对应 `vehicle-state-simulation` / 并入优先级 / `vehicle-control-simulation`，第 18 节对应 `car-screen-rendering` 的子界面预生成（每个会开界面的热区都登记进 `root.childScenes`、每张子界面都能独立编译、深度只有一层），第 19 节是整屏播放器原型（`player` 槽），第 20 节是意图层 / SceneSpec / 几何闸，第 21 节是自由通道（通道决策 / `FREE` 块 / 失败码 / 回退与 notice / prompt 示例零 issue / 48-49 落盘样本）

### Requirement: 示例快照 MUST 与编译器同步，MUST NOT 留旧产物在目录里

改了 `hmi-composer.ts` / `hmi-blocks.ts` / `hmi-children.ts` / `hmi-freeform.ts` 的输出（新增字段、改绑定、改几何、改子界面清单、改自由层坐标或回退文案）后 MUST 重跑 `node demo/server/gen-example-hmi.ts`，并用哈希比对确认改动范围。`demo/public/examples/manifest.json` 当前 9,939 B、54 条；10 份 HMI 示例全部出自这台编译器，件数 56 / 56 / 59 / 48 / 41 / 38 / 13 / 32 / 60 / 56（`40` 导航中 3D、`41` 导航中 2D、`42..45` 其余四个原型、`46` 是 `MODE 整块` 即 `assembly: panel`、`47` 是 `MODE 整块 可点`、`48`/`49` 是自由通道的成功/失败两支），共 459 个组件；`40..45`、`47`、`48`、`49` 的 `root.childScenes` 各 5 条（导航两份与素材陈列是 `home/route/vehicle/media/phone`，后三份是 `card-0/card-1/vehicle/media/phone`；`48`/`49` 走的是 navigation 骨架，所以也是这 5 条），`46` 为空（`MODE 整块` 只有 1 个音量热区，没有会开界面的按钮）。

#### Scenario: 重跑只动该动的文件
- **WHEN** 重跑 `node demo/server/gen-example-hmi.ts`，并把 40–49 十份 HMI 示例与 44 份基础示例逐文件哈希比对
- **THEN** 除非本轮确实改了编译器输出，40–49 与上一轮快照逐字节不变；`manifest.json` 仍是 10 条（44 份官方 basic 示例已删）；生成器收尾行是「共 10 份示例 / 459 个组件 / 1 条 warning」（那 1 条是 49 号故意写坏 `free_bad_action` 的产物，MUST NOT 当成回归去「修」掉）
- **AND** 两份导航例各 56 组件 / 20 热区 / 19 个 `HmiAsset` / 15 个 `HmiText` / 0 个整块挂件，`mapAssets` 不点名（地图层留给渲染层自铺），`41_hmi-navigation-2d.json` 里 `-3d` 与 `"3d"` 都是 0 次；`root.childScenes` 的 5 条在 3D 与 2D 两份里结构相同、`script` 首行的 `SCREEN` 变体跟着父场景走
- **AND** 48 号比 49 号多 4 个自由组件（`free1` `HmiPanel` + `free2`/`free3` `HmiText` + `free4` `HmiHotspot`，卡片区 600/140 偏移 + 8 pt 吸附后的绝对坐标），49 号一个自由组件都没有、`root` 却带 `notice`（只有 `text` 一个键）——`componentCount` 60 / 56 的差就是这 4 件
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
