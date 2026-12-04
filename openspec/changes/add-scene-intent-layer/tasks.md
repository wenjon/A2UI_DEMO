# 任务：意图层（add-scene-intent-layer）

## 1. 意图层

- [x] 1.1 `parseIntent`（`demo/server/intent.ts:325`）：一句话 → 原型 + 槽位 + `data` + `source`（`confidence` 两位小数、`evidence` 逐条形如「输入片段 → 字段路径」）
- [x] 1.2 `FACT_PATHS`（`:39`）声明可注入字段的 path / 单位 / 上下限
- [x] 1.3 `factsToData`（`:95`）超范围夹到边界并留 warning（`:125`、`:129`）；`--facts` 非对象直接退出 1
- [x] 1.4 覆盖 10 个原型：`navigation / parking / media / music / climate / game / rest / cluster / adas / arrival`（`demo/server/hmi-archetypes.ts`）

## 2. 编译层

- [x] 2.1 `normalizeSceneSpec`（`demo/server/scene-spec.ts:84`）：缺字段补默认、认不出的槽位进 `issues` 不崩
- [x] 2.2 `compileSceneSpec`（`:204`）：SceneSpec → 原型 → 槽位 → 组件树，槽位权威（原型有而未写 = `HIDE`，多写 = `SHOW`，空对象 = 沿用默认）
- [x] 2.3 `data` 同时接受树形与 JSON Pointer（自检第 20 节有两条断言钉住）
- [x] 2.4 确定性：同一 SceneSpec 两次编译组件树逐字节一致（自检断言）

## 3. 几何闸

- [x] 3.1 越界（左上为负 / 右下超出画布）报 error（`demo/server/validate.ts`）
- [x] 3.2 热区小于 `minHotspot`（默认 44）报 error（`:639`）
- [x] 3.3 热区重叠超过较小热区 25% 报 warning（`demo/server/validate.ts`）
- [x] 3.4 文本溢出这条闸只按估算宽度判（`textWidthOf`：CJK 1em / 其它 0.55em × `size`），已作为边界写进 `hmi-validation` 已知边界第 4 条，没拿真实字形或真机截图逐条量过——本轮如实记着，不假装覆盖

## 4. 入口（CLI / 后台 / 控制台）

- [x] 4.1 `--intent` / `--scene-spec` / `--scene-spec-file` / `--spec-only` / `--facts`（`demo/server/hmi-cli.ts:369-395`）
- [x] 4.2 后台默认 `intent=1`，带 `script` 或 `use_model` 不追加 `--intent`（`android-demo/server/a2ui_console_server.py:515`）
- [x] 4.3 返回多 `sceneSpec` / `intent` / `sceneIssues` / `geometry`（`:645-647`）；旧路径字段不变
- [x] 4.4 控制台默认勾选意图模式（`android-demo/console/index.html:713`），右栏显示置信度 / 证据 / 几何（`android-demo/console/app.js:1009`），请求带 `intent`（`:2002`）
- [x] 4.5 `/api/push` 只转发 `messages`，`sceneSpec` 不随推送走，端上拿不到证据链——按现状记作边界（`console-backend` 已知边界第 7 条），不扩接口：扩了要同时改 SSE 消息形状、`demo/src/App.tsx` 的 ingest 与 Android `StreamClient.kt` 的解码，超出本轮范围

## 5. 验证

- [x] 5.1 自检第 20 节（`demo/server/selftest-hmi.ts:839`）34 条断言：8 原型 ×（原型命中 / 编译过 / 几何过）+ 确定性 + 槽位权威 + JSON Pointer + 未知槽位 + 置信度两位小数 + facts 夹边界 ×2 + facts 并入 + 几何闸 ×2
- [x] 5.2 全量自检 21 节 / 268 条 / 322 行、0 FAIL；`check-spec-refs.mjs` 全绿
- [x] 5.3 控制台端到端（CDP，2026-12-01）：输入「小憩 30 分钟」→ 原型 `rest`、置信度 0.79、证据 3 条、几何 通过；预览框出真实画面、0 异常
- [x] 5.4 服务端重启后 `POST /api/generate {"intent":true}` 直接 curl：`provider=intent-compiler`、`geometry.checked=49`
- [x] 5.5 真机（MuMu `127.0.0.1:16384`，13:21 这一轮）复测意图路径：`am start -n com.example.a2uidemo/.HmiViewerActivity --es url "http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787"` → `console_push.py --hmi --prompt "导航中，剩余 12 公里 25 分钟，车速 88"`（`intent-compiler / 3 条消息 / 56 组件 / 110 ms`，证据三条：车速 88 → speed、剩余 12 公里 → route.distance、剩余 25 分钟 → route.time；原型 navigation、3D）→ `queued 3 / clients 3`，logcat `[a2ui live] 已应用 1 条消息` ×3、`[a2ui prefetch] … 13/13 就绪`，画面 `.shots/mumu-intent2.png`（268 米后 进入 世纪大道西辅路 / 剩余 12 公里 25 分钟 / 88 KM/H / 三个 POI 徽章）；点车控栏「除霜」（设备坐标 309,834）→ logcat `[a2ui action] toggle_defrost /state/defrost true`、画面高亮 `.shots/mumu-intent-tap.png`。顺带抓到并修掉一个真问题：没有 `CLIMATE` 块的场景车控栏三个读数是空的（`.shots/mumu-intent.png`），已在 `hmi-blocks.ts:620-622` 给原型补初值 `24°/22°/2 档`，重推后 `.shots/mumu-intent2.png` 上有值
