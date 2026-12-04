# 实施记录：fix-live-action-surface-lookup

## 1. 端到端先跑通（用户要求的那次自测）

- [x] 1.1 后台在跑：`GET /health` → `{"ok":true,"clients":0}`（设备连上后变 1，Edge 也进来时变 2）
- [x] 1.2 `POST /api/generate {surfaceKind:"hmi"}` 四份场景，逐份 `POST /api/validate`：

  | 场景 | 原型 / 变体 | 组件 | 覆盖物 | 校验 |
  | --- | --- | --- | --- | --- |
  | `2D 平面 找附近的停车场，时速 45` | 找车位 / 2d | 41 | `poi-parking-2d` | `ok:true` 0 errors 0 warnings |
  | `空调调到 22 度，除霜打开` | 空调 / 3d | 37 | `location-halo-3d` | 同上 |
  | `导航中，剩余 12 公里 25 分钟` | 导航中 / 3d | 56 | 未点名（端上自铺 7 层） | 同上 |
  | `只听歌，音量 60` + `sim {preset:"jam",at:2520,seed:7}` | 媒体 / 3d | 41 | `location-halo-3d` | 同上（sim 摘要透传，HUD 多一张「路况·限速」卡） |

  每份都是 3 条消息（`createSurface` / `updateComponents` / `updateDataModel`），`GET /api/hmi/scene?prompt=…` 走 GET 那条路给出同样的 41 组件 / `poi-parking-2d`。
- [x] 1.3 设备订阅长连接：`python -u android-demo/tools/hmi_live_viewer.py --device 127.0.0.1:16384`（默认 7555 对这台 MuMu 15 引擎不对，`adb_port` 从 `MuMuManager.exe info -v 0` 读出来是 16384）→ `/health clients=1`，logcat 出现 `[a2ui live] 已连接`
- [x] 1.4 三次 `POST /api/push`，每次 `clients=1`、端上 `[a2ui live] 已应用 1 条消息` ×3；截图 `.shots/live-1.png`（224,034 B）、`.shots/live-2.png`（259,015 B，2D 七个地图层全在：`P 停车场` / `万达广场` / `山河花园` / 光晕 / 红圈 / 路线 / 箭头）、`.shots/live-3.png`（1,620,317 B，同一连接换成了 3D 座舱空调：主驾 22° 副驾 24° 风量 2 档）

## 2. 抓失败现场

- [x] 2.1 真机 `adb shell input tap 313 868` → logcat：`[a2ui action] toggle_defrost ctl1` 紧跟 `[a2ui action] toggle_defrost 没有对应 surface`
- [x] 2.2 在 `demo/src/App.tsx:371-428` 的 `useMemo` 工厂里临时打印 `surfaceId`、`processor.model.surfacesMap.keys()`、`processor == null` 与实例序号
- [x] 2.3 headless Edge（`--remote-debugging-port=9241`）+ CDP 脚本推场景再点 DOM：`热区=20`、`实时流 已连接`、`surfaceId="hmi"`、`手上这个 processor 的 surface=` 空、`processor 为空= false`、`[qa] 建了第 1 / 第 2 个 processor`

## 3. 改一行

- [x] 3.1 `demo/src/App.tsx:375` 由 `applyHmiAction(processorRef.current, action)` 改成 `applyHmiAction(instance, action)`（同一行尾附一句为什么）
- [x] 3.2 撤掉 2.2 的两处临时打印，文件回到 776 行，行号不漂移

## 4. 验证

- [x] 4.1 `cd demo; npx tsc --noEmit` 退出 0
- [x] 4.2 `node demo/server/selftest-hmi.ts` → 18 段 177 条 ok / 0 FAIL，「全部通过」
- [x] 4.3 `node sketch-tools/check-asset-variants.mjs` → 95 条 ok / 0 FAIL，「全部通过」
- [x] 4.4 `node sketch-tools/check-spec-refs.mjs` → 核对 177 条 `file:line` 引用，「引用全部指得准」
- [x] 4.5 桌面 CDP 复测（Edge，`?fit=1&live=1`，推 2D 导航 56 组件）：点「除霜」前 `aria-pressed=false`、`.hmi-hotspot--on` 计数 0；点后 `className="hmi-abs hmi-hotspot hmi-hotspot--on hmi-hotspot--zone"`、`aria-pressed=true`、计数 1，日志 `[a2ui action] toggle_defrost /state/defrost true`
- [x] 4.6 真机复测（MuMu 127.0.0.1:16384，同一连接先推 2D 导航 56 组件，再按「设计坐标 ×0.75，x 加 80」换算出屏幕坐标点）：
  - `10:20:20` `toggle_defrost hot32` → `/state/defrost true`；`10:20:24` 再点 → `false`（翻转可逆）
  - `10:20:22` / `10:20:53` `next_instruction hot6` → `/state/step 0` → `268 米后 / 进入 / 世纪大道西辅路`，两次后 `/state/step 2` → `450 米后 / 左转 / 人民路`，导航卡文字真变了
  - 截图 `.shots/live-click.png`（259,763 B）、`.shots/live-click2.png`（256,757 B），局部 `.shots/crop-nav-after.png`（导航卡 `450 米后 左转 人民路`）与 `.shots/crop-dash-after.png`（除霜区绿框 + 左上绿点）

## 5. 记录

- [x] 5.1 实时规格 `openspec/specs/car-screen-rendering/spec.md`：action 那条 Requirement 补 MUST，新增真机场景，已知边界补第 9 / 10 条
- [x] 5.2 `docs/hmi-features-and-sim.md`：真机表补这一轮的行，另起一小节记「后台 → SSE → 车机」这条链路的实测数字
- [x] 5.3 `openspec/README.md` 变更表加一行
- [x] 5.4 重生成之后又同步了：`openspec/specs/generation-pipeline/spec.md`（示例件数 + 那条 Scenario 换成「重跑只动该动的文件」）、`openspec/project.md` 门禁表（`共 7 份示例 / 311 个组件 / 0 条 warning`）、`README.md` 两处、`demo/README.md` 示例表拆成 40 / 41 两行、`docs/hmi-features-and-sim.md` §6 那行与 §7 末段、`sketch-tools/patch-manifest.js` 里 40 / 41 的名称与说明

## 6. 示例 40 / 41 按部件级重生成（用户点头后接着做）

- [x] 6.1 先备份：`demo/public/examples/` 整目录 52 份与 40 / 41 / `manifest.json` 拷进 `.bak-examples-4041/`（40 是 1,562 B / sha1 `67c57967e365`，41 是 1,494 B / sha1 `f78c97c919cc`，manifest 8,602 B / sha1 `549a99179054`）
- [x] 6.2 `demo/server/gen-example-hmi.ts` 的 `EXAMPLES` 前面加两条：`40` 用 `SCREEN 3d navigation`、`41` 用 `SCREEN 2d navigation`，都配 `SPEED 45 / NAV 268米后 进入 世纪大道西辅路 / ROUTE 8 19 / STATUS 10:21`，surfaceId 沿用 `hmi-navigation` / `hmi-navigation-2d`，覆盖物不点名（留给渲染层自铺）
- [x] 6.3 重跑 → 「共 7 份示例 / 311 个组件 / 0 条 warning」；40 与 41 各 56 件（`HmiAsset 19 / HmiText 15 / HmiHotspot 20 / HmiPanel 1`，整块挂件 0）；逐文件比对**只有 3 份变化**（40 1,562 → 23,688 B、41 1,494 → 23,991 B、manifest 8,602 → 8,989 B），其余 49 份逐字节相同
- [x] 6.4 快照体检：40 `variant=3d`、`-3d` 出现 10 次（都是 `nav-instruction-card-3d-plate` / `3d-nav-turn-icon` 这类合法 3D key）；41 `variant=2d`、`-3d` 与 `"3d"` 均 **0 次**，19 个素材名全为 `2d-*` / `*-2d`，13 个组件带 `bind`
- [x] 6.5 真机复测 `?example=41_hmi-navigation-2d.json&fit=1`（`hmi_live_viewer.py --device 127.0.0.1:16384 --url …`）：
  - `11:52:25` `toggle_defrost hot32` → `/state/defrost true`（画面上绿框加左上绿点，`.shots/ex41-dash.png`）
  - `11:52:27` / `11:52:28` `next_instruction hot6` → `/state/step 0`、`/state/step 1` → 导航卡变成「1.2 公里后 右转 中山北路」
  - `11:52:30` `toggle_route_pause hot14` → `/state/routePause true` 与 `/route/action 继续` → 路线条上那个热区的字真的从「暂停」变成「继续」（`.shots/ex41-nav-route.png`）
  - 整屏 `.shots/ex41-new.png`（253,511 B），局部 `.shots/ex41-parking-badge.png` / `.shots/ex41-map.png` 证明三个 2D 徽章与七个地图层照旧
- [x] 6.6 生产构建产物也刷新：`cd demo; npx tsc -b && npx vite build` 退出 0（`demo/dist/examples/` 里 40 / 41 之前还是 11-05 / 11-06 的 1,562 B 与 1,494 B 旧件）
- [x] 6.7 门禁重跑：`npx tsc --noEmit` 退出 0、selftest 18 段 177 条 0 FAIL、变体门 95 条 0 FAIL、`check-spec-refs.mjs` 196 条引用全对

## 7. 留给下一轮

- [x] `processorRef` 已经没人用了，也早就删了：`prefetch-child-screens` 7.1 删掉它（只声明 + 赋值、从不读），本轮 `rg processorRef demo/src` 零命中；`check-spec-refs.mjs` 266 条引用里也没有指向它的
- [x] 整块挂件现在有两份对照：`46_hmi-navigation-panel.json`（13 件 / 1 热区，只开音量）与 `47_hmi-navigation-panel-tappable.json`（`MODE 整块 可点`：8 个整块挂件 + 20 个部件级热区 + 5 张子界面，32 件）。实现是 `MODE` 的第二个词：`可点` 时把 `composeSlot` 产出的 `HmiHotspot` 叠在整块挂件上（`hmi-blocks.ts:353-358`、`:729-737`），外观仍取原稿；自检第 7 节 3 条断言守「8 挂件还在 / 热区 ≥15 / 子界面清单照样登记」，门禁与示例快照都重跑过（共 8 份 / 343 组件）。真机 `?example=47_hmi-navigation-panel-tappable.json&fit=1`（MuMu 13:36）：点导航卡（设备 336,162）→ logcat `[a2ui action] next_instruction hot13`、`/nav/distance 268 米后` 等绑定照写，卡上出现绿框（`.shots/mumu-ex47-tap.png`）；但整块挂件的文字是**烘死在 SVG 里的**，所以画面字不跟（这一点是整块模式的固有代价，要文字跟着变就用 40/41 部件级）。
- [x] `openspec/specs/generation-pipeline/spec.md:160` 的自检规模已核到实跑：22 节（另有 4b/4c/4d/17b 小节）、337 条断言、392 行输出（原文的 167 条 / 221 行是上一轮的旧数字；这一轮加了第 21 节自由通道后从 268 条 / 322 行涨到现在的数）
