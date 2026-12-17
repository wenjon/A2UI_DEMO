# 项目上下文（Project Context）

本文件是 OpenSpec 工作区的根约定文件：先读它，再读 `openspec/specs/**` 里相关能力的 `spec.md`，最后读代码。
`openspec/specs/**` 描述**当前已经实现的真相**（不是愿望），`openspec/changes/**` 描述**一次变更的设计与决策过程**。

## 1. 这个仓库在做什么

把 A2UI（v0.9 协议，`@a2ui/react@0.15.0`）作为车机 HMI 的界面协议：
后台用自然语言场景描述（或模型推理）产出一张 1920×1200 横屏车机画面，
以 A2UI 消息（`createSurface` / `updateComponents` / `updateDataModel`）推送给 MuMu 模拟器里的车机 App，
画面上的数字、文字、卡片、热区全部由**数据模型**驱动，可以被后续消息单独改写。

三段结构：

| 段 | 位置 | 职责 |
| --- | --- | --- |
| 生成 | `demo/server/**` | 场景文字 → 块脚本 → 编译成槽位部件 → 校验 → A2UI 消息；可选并入学车辆模拟读数 |
| 分发 | `android-demo/server/a2ui_console_server.py`（:8787） | HTTP 接口 + SSE `/stream` + 场景历史 + Agent 收件箱 + 模拟器控制转发 |
| 呈现 | MuMu（Android）里的车机 App | SSE 收消息 → A2UI 渲染器 + 自定义 `Hmi*` 组件绘制 → 热区 action 写回数据模型 |

`demo/**` 同时是浏览器版 demo（Vite + React 19），与 App 共用同一套 `Hmi*` 组件语义。

## 2. 目录地图

| 路径 | 内容 |
| --- | --- |
| `demo/server/hmi-registry.ts` + `demo/shared/hmi-registry.json` | 素材注册表（134 条素材 / 10 个槽位），Sketch 原稿与拆解部件的单一事实来源；另读 `demo/shared/hmi-units.json`（38 条六族单元件，只进 `byKey`，不计入 134） |
| `demo/server/hmi-archetypes.ts` | 界面原型（11 个：slots + 默认数据 + 卡片兜底 + 中文别名；`matchArchetype` 区分「命中原型」与「没命中」） |
| `demo/server/hmi-composer.ts` | 按槽位的部件级组装（底板 + 图标 + 活文字 + 热区；含 `player` / `stage` / `rest` 三个整屏槽） |
| `demo/server/hmi-blocks.ts` | 车机块语言（17 种块，含 `FREE`；解析 + 编译 + 纠偏 + 兜底画面） |
| `demo/server/hmi-freeform.ts` | 自由层：`parseFreeElements` / `validateFreeElements` / `compileFreeform` / `cardsZone` / `isKnownAction`（四原语落到卡片区，七个失败码：`free_bad_json` / `free_too_many` / `free_out_of_zone` / `free_bad_size` / `free_overlap` / `free_unknown_asset` / `free_bad_action`） |
| `demo/server/hmi-channel.ts` | 通道决策 `chooseChannel(request, 'auto'\|'template'\|'free')` → `channel` + `reason` |
| `demo/server/hmi-children.ts` | `root.childScenes`：会开界面的热区动作 → 预生成子界面（`OPENS_SCREEN` 6 种动作） |
| `demo/server/intent.ts` | 意图层：一句话 → SceneSpec（`parseIntent` / `factsToData` / `FACT_PATHS` / `intentSummary`） |
| `demo/server/scene-spec.ts` | `scene-v1` 契约：`normalizeSceneSpec` / `compileSceneSpec`（槽位权威、HIDE/SHOW、确定性编译） |
| `demo/server/hmi-sim.ts` | 车辆状态模拟器（8 个预设、解析式快照、并进场景、车控指令） |
| `demo/server/hmi-cli.ts` | 命令行/后台入口：把上面所有东西串成一条 stdout JSON（含 `--intent` / `--scene-spec` 分支） |
| `demo/server/generate.ts` `prompt.ts` `llm.ts` `validate.ts` `catalog.ts` `plugin.ts` | 车机生成链路 + 模型调用 + 组件校验 + Vite 中间件（`plugin.ts` 另有 `POST /api/hmi/compose` 六族编排）；通用界面的 `blocks.ts` 已删除 |
| `demo/server/selftest-hmi.ts` | 离线自检（无需模型、无需设备），当前 22 节（0..21，另有 4b/4c/4d/17b 四个小节）/ 337 条断言 |
| `demo/server/gen-example-hmi.ts` | 用同一台编译器生成 `demo/public/examples/40..49_*.json` 与 `manifest.json`（10 份 / 459 个组件 / 1 条 warning；`manifest.json` 10 条） |
| `inventory/units/**` | 六族界面：单元件生成（`make_units.py`）、版面声明（`families.py` / `panels.py`）、编译（`assemble.py`）、意图路由（`intent.py`）、端上素材表（`make_registry.py`）、接触表与预览 |
| `demo/shared/families/*.json` + `demo/shared/hmi-units.json` + `demo/public/units/**` | 六族 12 份三消息产物、38 条单元件素材表、38 个素材实体 |
| `demo/studio.html` | 六族编排台（`/studio.html`：挡位/车速/时间 + 一句话 → 预览 + 三条消息 + 校验） |
| `demo/src/**` | 浏览器 demo（`App.tsx` 处理 action 回写；`hmi/hmi-catalog.tsx` 实现 `Hmi*` 组件） |
| `android-demo/server/a2ui_console_server.py` | 用户实际在用的后台（:8787），控制台页在 `android-demo/console/index.html` + `app.js` |
| `android-demo/tools/*.py` | `console_push.py`（把场景推给后台）、`console_agent_loop.py`（Agent 收件箱回路）、`hmi_live_viewer.py` |
| `docs/hmi-features-and-sim.md` | 功能清单 + 模拟接口 + 真机实测记录（面向使用者的说明文档） |
| `openspec/**` | 本套规格与设计文档 |

## 3. 工具链与运行方式（已实测）

| 工具 | 版本 / 事实 |
| --- | --- |
| Node | `v25.7.0`，可直接执行 `.ts`（类型剥离），因此自检与 CLI 都是 `node demo/server/xxx.ts` 直跑 |
| TypeScript | `5.9.3`（`demo/` 内 `npx tsc --noEmit`）；写 `.ts` 时避免 `enum` / 装饰器 / 构造器参数属性，以免依赖未开启的编译选项 |
| Python | `3.12.4`（`D:\Python\Python312\python.exe`），后台是标准库 `http.server`，无第三方依赖 |
| 前端 | React 19 + Vite 8 + `@a2ui/react@0.15.0` / `@a2ui/web_core@0.15.0` |
| 版本库 | 无 git 仓库；改动前先备份（仓库里已有 `.bak`、`.tmp-simcheck/`、`.baseline-*.json` 等基线快照） |
| PowerShell | 5.1；`Get-FileHash` 不支持 `Crc32`；单引号里的 JSON 传给 node 会被剥引号（见 §7） |

`demo/package.json` 的脚本：`dev` / `build`（`tsc -b && vite build`）/ `preview` / `typecheck`（`tsc --noEmit`）/ `selftest:hmi`（`node server/selftest-hmi.ts`）/ `example:hmi`（`node server/gen-example-hmi.ts`）。

## 4. 端口与进程约定（不可越界）

| 端口 | 用途 | 约定 |
| --- | --- | --- |
| `8090` | 本地模型服务（Strata，OpenAI 兼容 `/v1/chat/completions`，模型 `qwen3.8-flash-next`） | **不得终止**；实验用别的端口 |
| `8787` | 用户正在用的后台 `a2ui_console_server.py` | 允许由我按需要重启（换代码），不得长期占用为实验端口 |
| `5173` | 用户的 Vite dev server | 不得终止 |
| adb 口（本轮实测 `16384`） | MuMu 的 adb（`D:\Program Files\NetEase\MuMu\nx_main\adb.exe -s 127.0.0.1:<adb_port>`，端口从 `MuMuManager.exe info -v 0` 读；早期引擎是 `7555`，MuMu 15 引擎本轮是 `16384`） | 截图 / `adb reverse` 用；`adb pull` 的 stderr 会造成假的 `[exit code: 1]` |
| 其它 | 任何实验一律用私有端口（例如 8790+） | 不与上面四个端口冲突 |

设备事实：MuMu 单屏 `1600×900`，画面按等比缩放显示 1920×1200 逻辑设计（截图里看不到裁剪）。

## 5. 环境变量（生成侧）

模型 API / Key 统一由 `config/a2ui.properties` 提供（模板 `config/a2ui.example.properties`，本地文件已 gitignore）；环境变量优先于配置文件。

| 变量 | 配置键 | 模板默认值 | 出处 |
| --- | --- | --- | --- |
| `A2UI_LLM_BASE` | `llm.baseUrl` | `http://127.0.0.1:8090` | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_LLM_MODEL` | `llm.model` | `qwen3.8-flash-next` | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_LLM_API_KEY` | `llm.apiKey` | 空 | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_LLM_TIMEOUT_MS` | `llm.timeoutMs` | `180000` | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_LLM_THINKING` | `llm.thinking` | `false`（关闭思考，请求里带 `chat_template_kwargs.enable_thinking=false`，且仅在 local base 时附加） | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_LLM_MAX_TOKENS` | `llm.maxTokens` | `1200` | `demo/server/config.ts` / `demo/server/llm.ts` |
| `A2UI_ARK_API_KEY` | `ark.apiKey` | 空 | `android-demo/app/build.gradle.kts` |
| `A2UI_ARK_BASE` | `ark.baseUrl` | `https://ark.cn-beijing.volces.com/api/coding/v3` | `android-demo/app/build.gradle.kts` |
| `A2UI_ARK_MODEL` | `ark.model` | `deepseek-v4.1-flash` | `android-demo/app/build.gradle.kts` |
| `A2UI_HMI_REGISTRY` | `demo/shared/hmi-registry.json` | `demo/server/hmi-registry.ts:63-65` |
| `A2UI_PYTHON` | 未设时用写死的 DSH 自带 python（`C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`）；`POST /api/hmi/compose` 起 `intent.py` 用 | `demo/server/plugin.ts:127-128` |

关键模型事实：本地 Qwen 若开思考会「只有 reasoning、没有正文」，生成侧会把这种情况显式报错（`demo/server/llm.ts:73-81`）；关掉思考后同一条 prompt 从 ~21 s 降到 ~2 s。

## 6. 全局不变量（改任何一块都要守住）

1. **画面逻辑尺寸恒为 1920×1200**（`hmi-registry.json` 的 `design`），槽位 rect 与部件坐标都在这个坐标系里。
2. **块写过的数字优先**：用户/模型明确写过的值，模拟数据不得覆盖（覆盖判定粒度与编译器写 data 的粒度一致）。
3. **数据驱动渲染**：画面上的可变文字必须是 `{path}` 绑定，不得写死字面量，否则后续 `updateDataModel` 换不掉它。
4. **同一输入必须可复现**：模拟快照只由 `(preset, simSec, seed)` 决定，不依赖累计 tick；同一输入两次生成产出同样的读数。
5. **不越槽位容量**：卡片区的卡 ≤ 6（模拟最多贡献 2 张、单场景总数 ≤ 3）、地图覆盖物 ≤ 12、车控栏 ≤ 12、组件总数 ≤ 120。
6. **只出车机界面**：通用界面（Basic Catalog）已整条删除，没有 `blocks` / `json` 模式可回退；要恢复只能从 `_publish` 快照取。
7. **后台 → App 的指令通道不能断**：`/api/generate`、`/api/push`、SSE `/stream` 的既有契约保持向后兼容，新增字段只能是可选的。
8. **改注册表 JSON 需要重启进程**（`demo/server/hmi-registry.ts:65-68` 的模块级缓存永不失效）。例外：后台 8787 每个请求新起一个 Node，所以那条链路改完 JSON 立刻生效；长驻的 Vite 中间件与自检进程必须重启。

## 7. 常用命令（可直接复制）

```bash
# 生成一条车机场景（确定性，不调模型）
node demo/server/hmi-cli.ts --prompt "早高峰拥堵，跟着导航去公司" --sim jam --sim-at 2520

# 让本地模型写块（真实流程），并并入模拟读数
node demo/server/hmi-cli.ts --hmi-model --prompt "雨夜里开车，雾灯雨刮开着，音量小一点" --sim rain-night --sim-at 1800

# 模拟器单独使用
node demo/server/hmi-sim.ts --list
node demo/server/hmi-sim.ts --preset jam --at 2520 --pretty
node demo/server/hmi-sim.ts --preset city-cruise --at 600 --control "[{\"domain\":\"climate\",\"key\":\"driverSetC\",\"value\":27}]"

# 全量自检（不需要模型、不需要设备）
node demo/server/selftest-hmi.ts

# 素材侧自检（字形映射 / 变体覆盖物 / 部件名不跨变体 / 进度条热区 / 卡片高度与正文 / 浅色底墨色）
node sketch-tools/check-asset-variants.mjs

# 文档引用自检（openspec 里每条 file:line 必须指到真文件的非空行）
node sketch-tools/check-spec-refs.mjs          # --show 打印每条通过的引用

# 素材流水线（改素材时才跑；局部重跑必须带 --merge）
node sketch-tools/export-assets.js wechat-2d,lock-2d,bluetooth-2d,cell-signal-2d --merge
node sketch-tools/decompose-artboard.js
node sketch-tools/gen-hmi-registry.js         # 134 条素材 + 10 槽位
node sketch-tools/sync-demo-assets.js         # 208 个 SVG → demo/public/hmi
node demo/server/gen-example-hmi.ts           # 重建示例 40–49（改了 composer 就要重跑；收尾行「共 10 份示例 / 459 个组件 / 1 条 warning」，那 1 条是 49 号故意写坏的）

# 六族界面（单元件 + 版面 + 意图路由，需要带 PIL 的 python）
py inventory/units/make_units.py              # 38 个单元件
py inventory/units/make_registry.py           # → demo/shared/hmi-units.json
py inventory/units/assemble.py                # 12 个版面 → demo/shared/families/*.json
node inventory/units/check_messages.ts        # 12/12 过 demo 双闸
py inventory/units/intent.py --audit          # 136 张卡回测路由（134 命中）
py inventory/units/intent.py "副驾靠背调到 110 度，打开通风" --preview

# 类型检查
cd demo; npx tsc --noEmit

# 起后台（用户在用的那个）
python -u android-demo/server/a2ui_console_server.py --port 8787

# 从命令行把场景推给后台
python -u android-demo/tools/console_push.py --hmi --prompt "找附近的停车场" --sim parking-search --sim-at 900

# 设备截图
"D:\Program Files\NetEase\MuMu\nx_main\adb.exe" connect 127.0.0.1:16384
"D:\Program Files\NetEase\MuMu\nx_main\adb.exe" -s 127.0.0.1:16384 shell screencap -p /sdcard/x.png
"D:\Program Files\NetEase\MuMu\nx_main\adb.exe" -s 127.0.0.1:16384 pull /sdcard/x.png D:\Ai\A2UI\.shots\x.png
```

PowerShell 5.1 的坑：给 `--control` 传 JSON 时用 `$json = '{\"domain\":\"climate\",\"key\":\"driverSetC\",\"value\":26}'; … --control "[$json]"`，直接写单引号 JSON 会被剥引号。

## 8. 验收口径（每次改动至少跑）

| 检查 | 命令 | 通过标准 |
| --- | --- | --- |
| 类型 | `cd demo; npx tsc --noEmit` | 无输出、退出码 0 |
| 自检 | `node demo/server/selftest-hmi.ts` | 结尾 `全部通过`，无 `FAIL`（当前 337 条 / 22 节） |
| 素材侧 | `node sketch-tools/check-asset-variants.mjs` | 结尾 `全部通过`（10 段 95 条断言：2D 屏不出现 `variant:'3d'` 素材、2D 语义 POI 必须落到自己的 2D 徽章且无替身告警、单变体素材必须明说没画、`part()` 不跨变体、dash 11 个热区两变体签名一致、卡片区 1..6 张卡正文要么画出来要么有告警） |
| 文档引用 | `node sketch-tools/check-spec-refs.mjs` | 结尾 `引用全部指得准`、退出码 0；出现 `FAIL` 就先修行号或写全路径，不许改代码去迁就行号（当前 325 条引用） |
| 示例快照 | `node demo/server/gen-example-hmi.ts`，再与上一轮快照目录（本轮 `.bak-examples-4041/examples/`）逐文件哈希比对 | 当轮只比了 40/41 两份，其余 42–47 见第 7 节；`共 10 份示例 / 459 个组件 / 1 条 warning`（那 1 条是 49 号故意写坏的自由层动作，属预期产物）；产物有变化时必须在对应 spec 里写明改了哪些字段 |
| 真机 | `console_push.py --hmi …` 后 adb 截图 | 画面出现预期读数，卡数 ≤ 3，无叠屏 |

## 9. OpenSpec 约定（本工作区怎么用）

> 本机未安装 `openspec` CLI，且当前无法联网核对官方文档；目录与写法按 OpenSpec 的通行约定手工维护：`specs/<capability>/spec.md` 是当前真相，`changes/<change-id>/` 是一次变更的提案、任务与设计，验收后把 delta 并进 `specs/`。若之后装了 CLI，用它 `validate` 本目录即可，内容不必重写。

结构：

```text
openspec/
  project.md                      # 本文件
  specs/<capability>/spec.md      # 当前真相：## Purpose / ## 术语 / ### Requirement: X / #### Scenario: Y
  changes/<change-id>/
    proposal.md                   # Why / What Changes / Impact
    tasks.md                      # 已完成的实现清单（勾选状态即事实）
    design.md                     # 技术决策、备选方案、风险与实测证据
    specs/<capability>/spec.md    # 相对当前真相的 delta（## ADDED / ## MODIFIED Requirements）
```

写法要求：

- 每个 `### Requirement:` 正文含 MUST / SHALL / MAY 之一，并至少有一个 `#### Scenario:`。
- Scenario 用 `- **WHEN** …` / `- **THEN** …`（可多条 THEN）。
- 每条断言尽量带出处：`（demo/server/hmi-composer.ts:390）` 或 `（实测：jam@2520 → 11 km/h）`。
- 已知缺陷写进 spec 的 `## 已知边界`，不写成待办；待办写进对应 change 的 `tasks.md`。
- 术语统一用中文，代码标识符/路径保持原样。

## 10. 术语表

| 术语 | 含义 |
| --- | --- |
| surface | 一块 A2UI 画面实例，由 `createSurface` 创建、`surfaceId` 标识；车机侧默认钉成 `hmi`（`hmi-cli.ts` 的 `pinSurfaceId`）以免每次推送叠出新画面 |
| 槽位（slot） | 注册表里带 rect / z / capacity 的固定区域：`status nav route gauge buttons zoom progress dash map hud`（10 个）；另有 `player` / `stage` / `rest` 三个**只给原型用的整屏槽**，注册表里没有几何与 capacity |
| 单元件（unit） | 六族界面用的最小素材（`inventory/units/units.json`，38 条：36 矢量结构件 + 2 张实拍主视觉），进注册表 `byKey` 但不占槽位 |
| 版面（page） | 六族的一版构图（`inventory/units/families.py` 的 `FAMILIES`），12 个：6 满屏 + 6 面板态（`*-panel`） |
| 族（family） | 六族界面的分类：`seat / space / guard / voice / swap / trip`，数据根 `/seat/*`…`/trip/*` |
| 部件（part） | 从 Sketch 整块里拆出来的最小可摆放素材（74 条），组装时由 composer 摆放 |
| 整块（composite） | 原稿里烘死文字与图标的一整块挂件（16 条 `components`） |
| 底板（plate） | 去掉文字的挂件底壳（`plates` 组，6 条） |
| 覆盖物（mapAssets） | 地图层按需画的 POI/路径素材，写在 `root.mapAssets`，容量 12 |
| 原型（archetype） | 槽位组合 + 默认数据 + 默认卡片的界面套路（11 个）：`navigation parking media music climate game rest cluster adas arrival stargaze` |
| 意图层 | 一句话/外部数据 → `scene-v1` SceneSpec 的规则层（`demo/server/intent.ts`），不调模型；布局由原型与槽位清单决定 |
| SceneSpec | A2UI 之上的中间契约（`demo/server/scene-spec.ts`）：`archetype / variant / slots / data / canvas / source`，编译成组件树 |
| 块脚本 | 给编译器的 17 种指令行（`SCREEN MODE HIDE SHOW CARD ICON CLIMATE MEDIA SPEED NAV ROUTE STATUS POI MAP CONTROL LABEL FREE`）；`FREE` 的载荷是整行 JSON、不按空白切分 |
| 通道（channel） | 车机生成的两条路线：`template`（命中原型，走槽位组装）与 `free`（没命中原型或显式要求新界面，卡片区自由拼装）；`chooseChannel` 判定，结果写进 `GenerateResult.channel` |
| 自由层（freeform） | `FREE` 块里那批自由元素：最多 8 个 `panel / text / asset / hotspot`，只落在卡片区，坐标按 8 pt 吸附；校验有错则「全有或全无」，整片丢弃并回退模板 |
| 卡片区（`cards`） | 中控屏上的卡片区域（`x600 y140 1060×420`，注册表槽位键仍是 `hud`，只是兼容名）；数据在 `data.cards`，自由元素也落在这里。新代码与文档一律写 `cards` |
| 纠偏 | 服务端把模型/用户写的模糊内容修正成合法且可渲染的产物（补槽位、改枚举、去重、截断） |
| 显式覆盖（explicit） | 用户或模型明确写过的数据键，模拟数据不得覆盖它 |
| 快照（snapshot） | 模拟器对某一时刻这辆车的全部读数（车、能量、空调、媒体、导航、ADAS、告警、充电） |
| 卡片区里的卡 | 卡片区（`hud` 槽）里的卡片：`HmiPanel` + 两条绑定文字 + 一个热区，内容来自 `data.cards`（自由通道的卡还可以是 `FREE` 拼出来的四原语组合） |
| 活文字 | 绑定到数据模型的 `HmiText`（`text: {path}`），改数据即改画面 |
