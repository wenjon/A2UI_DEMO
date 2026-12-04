# 变更：意图层（自然语言 / 外部数据 → SceneSpec → 界面）（add-scene-intent-layer）

## Why

块语言（`SPEED / CLIMATE / CARD …`）很准，但前提是调用方先懂块语法。意图层把入口再往前挪一格：**一句话或一份外部数据 → SceneSpec → 确定性编译成组件树**，模型只参与「分类 + 填槽」，不画布局。

这块代码已经在仓库里跑起来了（`demo/server/intent.ts` 17,081 B、`demo/server/scene-spec.ts` 9,210 B、自检第 20 节 34 条断言、控制台「意图模式」、文档 `docs/hmi-features-and-sim.md` 第 9 节），但 **openspec 活 spec 里只有 `console-backend` 提到 `intent` 这个请求参数**：SceneSpec 的形状、槽位权威、确定性、几何闸这些会被当成契约用的规则一条都没登记。本变更把它们补成 capability `scene-intent`。

## What Changes

- 意图层：`demo/server/intent.ts`（`parseIntent`、`factsToData`、`FACT_PATHS`、`intentSummary`），规则优先、离线可用，输出 scene-v1 的 SceneSpec 加 `confidence` / `evidence` / `warnings`；外部数据按 `FACT_PATHS` 的单位与上下限夹到边界并留 warning。
- 编译层：`demo/server/scene-spec.ts`（`normalizeSceneSpec` / `compileSceneSpec` / `sceneSpecToJson`）；SceneSpec → 原型 → 槽位 → 组件树，槽位清单是权威的：原型里有、spec 里没写就 `HIDE`，spec 里多写的就 `SHOW`，`slots: {}` 沿用原型默认。
- 校验层：几何闸是第三道闸（`demo/server/validate.ts`）：越界、热区小于 44×44、文本溢出、热区重叠超过较小热区的 25% 都拦。
- 命令行：`--intent` / `--scene-spec` / `--scene-spec-file` / `--spec-only` / `--facts`（`demo/server/hmi-cli.ts:369-395`）。
- 后台：`/api/generate` 与 `/api/hmi/scene` 默认 `intent=1`；带 `script` 或 `use_model` 时后台不追加 `--intent`（`android-demo/server/a2ui_console_server.py:515`），返回里多 `sceneSpec` / `intent` / `sceneIssues` / `geometry` 四个字段（`:645-647`）。
- 控制台：车机模式下默认勾选「意图模式」（`android-demo/console/index.html:713`），右栏显示置信度、证据链、几何结果（`android-demo/console/app.js:1009`）；取消勾选回到旧的 `hmi-composer`。
- 自检：第 20 节（`demo/server/selftest-hmi.ts:839`）8 个原型各跑一遍「意图 → 编译 → 几何」，外加确定性、槽位权威、JSON Pointer、坏数据夹边界、几何闸抓越界 / 抓过小热区。

## Impact

- Affected specs: 新增 `scene-intent`（本变更即新 capability）；`generation-pipeline` 的自检规模已在同一轮里对齐到 268 条；`console-backend` 已有 `intent` 参数条目，不重复写。
- Affected code: 无（本变更只补登记，不改实现）；`docs/hmi-features-and-sim.md` 第 9 节与 `android-demo/README.md` 已有面向使用者的说明，这里是面向实现的契约。
- 不改旧路径：不带 `--intent` 仍是 `hmi-composer`；`use_model` 仍是 `model:*`，且不返回 `sceneSpec`。
- 本轮实测（2026-12-01，服务端重启之后）：`POST /api/generate {"prompt":"小憩 30 分钟","surfaceKind":"hmi","intent":true}` → `provider=intent-compiler`、`confidence=0.79`、3 条证据、`geometry.ok=true`（`checked=49`）、50 个组件；控制台右栏显示「意图置信度 0.79 · 证据 3 条 · 几何 通过（错误 0 / 提示 0）」。
- 运维事实（值得记一笔）：8787 那个实例是 11-30 00:25 起的旧进程，服务端代码 12-01 00:43 改过却没重启，所以意图路径在浏览器里一直是 `hmi-composer`、右栏空着；重启后才对得上文档。以后改 `a2ui_console_server.py` 必须重启 8787。
