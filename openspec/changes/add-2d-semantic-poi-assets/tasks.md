# 任务：补 2D 语义 POI 素材

## 1. 原稿勘察（已完成，结论见 proposal 的实测表）

- [x] 1.1 列出 2D 画板地图区真实存在的层：`Group 35218`、`Group 35212`、`Union` 15.99×14.99 @1407,390
- [x] 1.2 确认 2D 画板没有任何 POI 名称文字层（遍历 2D 画板全部 text 层，逐条列出，无 POI 名）
- [x] 1.3 确认三个语义徽章只在 3D 画板、且为矢量组，读出徽章填充 / 描边 / 内字形 / 名称字号
- [x] 1.4 读出已导出 `poi-parking-3d.svg` 里名称的实际写法（白 24pt 微软雅黑粗体烘进 SVG）
- [x] 1.5 裁剪 2D 截图确认 `Union` 那层长什么样（`D:\Ai\A2UI\.shots\crop-2d-union-marker.png`）

## 2. 导出

- [x] 2.1 `export-assets.js` 的 `SPEC` 增 4 条：`poi-parking-2d` / `poi-mall-2d` / `poi-garden-2d`（复用 3D 的 layer id）与 `poi-flag-2d`（`Union` @1407,390）
- [x] 2.2 `applyDesignFixes` 增 2D POI 标签墨色规则：标签组 `fill="#ffffff"` → `fill="#22303F"`，徽章内白 `P` 不动
  - 实际匹配收在 `fill="#ffffff"…font-family="Microsoft YaHei"` 上，所以 `Group: P`（`Bahnschrift`，白）与 `Group: Subtract`（无 `font-family`）都不受影响
- [x] 2.3 `node sketch-tools/export-assets.js poi-parking-2d,poi-mall-2d,poi-garden-2d,poi-flag-2d --merge` 成功：日志「merge：保留原有 56 条，本次写入 4 条 / wrote 60 assets」，`manifest.json` 76,326 → 81,531 B、`assetCount` 60
  - 中途踩到 `@napi-rs/canvas` 原生绑定缺失（`sketch-tools/node_modules/@napi-rs` 是空目录，Node 回落到 `D:\node_modules` 那份坏拷贝）：备份 lockfile 后 `cd sketch-tools; npm install @napi-rs/canvas --no-save` 修好
- [x] 2.4 逐个读新 SVG：徽章色、描边、下划线、名称墨色、`<text>` 数量与 3D 版对得上
  - `poi-parking-2d`：徽章 `fill="#2180ff" stroke="#707070" stroke-width="1.5"`，白 `P`（Bahnschrift 20 @18.28,30.14），名称 `停车场` 24pt 粗体 `fill="#22303F"` @45,31.4
  - `poi-mall-2d`：`#8461f4 stroke-opacity="0.39" stroke="#000000"` + 白车形 + 名称 `万达广场` + `#8461f4 opacity="0.2"` 下划线
  - `poi-garden-2d`：`#2180ff` 徽章 + `Group: Subtract` 空组 + 名称 `山河花园` + `#2180ff` 下划线
  - `poi-flag-2d`：单条白色路径，`width="15" height="14"`（原稿 15.99×14.99，1 px 取整）
  - 与 3D 版逐组比对，只有名称 `fill` 从 `#ffffff` 变 `#22303F`

## 3. 清单 → 注册表 → 端上素材

- [x] 3.1 `gen-hmi-registry.js` 重跑后注册表 130 → 134 条（88,304 B），4 条新条目 `variant: '2d'`、`group: 'map'`、`slot: 'map'`；map 组 10 → 14，kind 分布 `marker 4 / poi 8 / route 2`
  - 生成器改了一处：`variantOf` 原本先看画板名再看 key 后缀，于是从 `_3D` 画板再导的三份被判成 `3d`。改成**键后缀优先、画板名兜底**（`gen-hmi-registry.js:115-121`）
  - 逐键比对备份：旧 130 条 / 新 134 条 / 新增 4 / 内容变了 0 / 丢了 0
- [x] 3.2 `sync-demo-assets.js` 重跑：日志「copied 208 svg」，磁盘 `demo/public/hmi/**` 实数 208 个 SVG
- [x] 3.3 `npx tsc --noEmit`（工作目录 `demo`）通过（无输出）

## 4. 解析层期望

- [x] 4.1 `resolveAssetKey('poi-parking', '2d')` → `poi-parking-2d`，`warning` 为空；`poi-mall` / `poi-garden` 同理
- [x] 4.2 中文词入口命中情况（与原计划不同，如实记下）：`MAP 停车场` / `MAP 商场` / `MAP 公园` 在 2D 下分别拿到 `poi-parking-2d` / `poi-mall-2d` / `poi-garden-2d`，无「替身」告警；**`万达广场` / `山河花园` 不在 `ASSET_ALIASES` 里，仍是「未知素材」**（原稿专名没进别名表，是既有边界，本次没扩别名表）
- [x] 4.3 3D 侧不变：`mapOverlayKey(k,'3d') === k` 对全部原型 `mapAssets` 恒成立，`MAP 停车场` 在 3D 下仍是 `poi-parking-3d`
- [x] 4.4 `poi-pin-2d` 仍只服务它自己：`resolveAssetKey('poi-pin-2d','3d')` 为 null 并告警「只有 2D 素材」；`poi-flag-2d` 同理，且没进替身表
- [x] 4.5 替身表留着但走不到：`MAP_VARIANT_SUBSTITUTE['2d']` 三个词干都已有真孪生，门禁断言「语义 stem 必须解析到自己的 2D 徽章且无替身告警」

## 5. 门禁与自检

- [x] 5.1 `check-asset-variants.mjs` 把旧「变体替身必须说出来」那段换成两段：`== 2D 语义 POI 必须落到自己的 2D 徽章（同一原稿图层再导一份）==`（孪生解析无告警、`variant:'2d' && group:'map' && publicFile()`、3D 侧不变、2D/3D 徽章同尺寸、编译 2D 停车场景三个覆盖物落到三张徽章、`mapOverlayKey('poi-parking-3d','2d') === 'poi-parking-2d'`、替身表逐词干核验）与 `== 只有单变体的素材：不得借用，且必须说清楚 ==`（`MAP location-arrow-3d` 在 2D → 「只有 3D 素材」告警、`万达广场` → 未知素材、3D 侧安静）
- [x] 5.2 `selftest-hmi.ts` 第 11 节：2D 覆盖物期望改成 `status-bar-2d / route-path-2d / route-progress-2d / poi-parking-2d`，新增「单变体素材必须明说没画」断言
- [x] 5.3 全绿：`check-asset-variants.mjs` 10 段 95 条断言 0 失败；`selftest-hmi.ts` 18 节 177 条断言 0 失败
  - 中途 3 条 FAIL 全是旧期望（还认定 2D 只有图钉）而不是回归：改掉旧期望后才全绿
- [x] 5.4 `node sketch-tools/check-spec-refs.mjs` 全绿：177 条 `file:line` 引用「引用全部指得准」
  - 中途 2 条 FAIL：live 规格里指向自检的那条引用成了空行（自检第 11 节的改动把断言往下推了三行）→ 修行号为 `demo/server/selftest-hmi.ts:502`（当时修到 499，此后断言又下移三行）；本文件早期版本写短路径 `specs/.../spec.md` 撞名 → 全部改成全路径。没改代码迁就行号
  - `demo/server/hmi-registry.ts` 的注释改动刻意保持行数不变，`toVariant` / `resolveAssetKey` / `assetBox` / `promptAssetText` / `hmiComponentSpecs` 的行号引用因此没漂

## 6. 例快照

- [x] 6.1 `node demo/server/gen-example-hmi.ts` 重跑：「共 5 份示例 / 199 个组件 / 0 条 warning」
- [x] 6.2 与 `.bak-2dpoi/examples/` 逐文件比对：**52 份示例全部逐字节相同**（manifest sha1 `549a991790`、51 条、8,602 B）。原计划「只有 2D 例因覆盖物 key 变化」没发生——生成的 5 份（42–46）都是 3D 场景，静态那份 2D 例（`41_hmi-navigation-2d.json`）不写 `mapAssets`，新徽章是渲染层自动铺出来的，不进 JSON
  - 备份目录 `.bak-2dpoi/`：`export-assets.js` 17,642 B、`check-asset-variants.mjs` 13,169 B、`selftest-hmi.ts` 36,711 B、`hmi-registry.json` 86,121 B、`manifest.json` 76,326 B、`package-lock.json` 47,975 B、`examples/` 52 份

## 7. 真机（MuMu 本轮实测 adb 口 16384，不是 7555）

- [x] 7.1 MuMu 需要现场启动：`MuMuManager.exe control -v 0 launch` → `{"errcode":0}`，`info -v 0` → `player_state: start_finished`、`adb_port: 16384`；`adb connect 127.0.0.1:16384` → connected，`reverse tcp:5173`、`user_rotation 1`（900×1600 → 1600×900）
  - `control -v 0 start` 这个动词本版本不认（`{"errcode": -1, "errmsg": "not handle cmd"}`），`launch` 才对
- [x] 7.2 2D 画面：`am start -n com.example.a2uidemo/.HmiViewerActivity --es url 'http://127.0.0.1:5173/?example=41_hmi-navigation-2d.json&fit=1'` → `.shots/mumu-2d-poi.png`（1600×900，222,219 B）：`P 停车场`（蓝底白 P）、`万达广场`（紫底白车）、`山河花园`（蓝底、徽章内空）三张徽章形状与颜色各异，名称是深色 `#22303F`，浅色地图底上读得清；`poi-flag-2d` 在白底上几乎看不见（原稿就是外白内灰）
- [x] 7.3 3D 对照（同一台设备、同一 fit）：`?example=42_hmi-cockpit-assets.json&fit=1` → `.shots/mumu-3d-poi.png`（1,631,006 B）：`P 停车场`、`山河花园` 照旧，`45 KM/H`，3D 侧画面没被这次改动碰到
  - 说明：本轮没走 console 8787 的 prompt 路线，走的是「已发布示例 + WebView」路线。静态 2D 例不写 `mapAssets`，渲染层按变体自动铺 7 层 2D 地图素材，正好把新徽章照出来

## 8. 文档

- [x] 8.1 live `openspec/specs/hmi-asset-registry/spec.md`：规模计数（134 / 134 条 text 分布 / map 14）、五级解析④的口径、替身 Requirement、两条 Scenario、新增 Requirement「每个语义地图覆盖物 MUST 在两个变体里都有真实素材」+ 两条 Scenario、提示词 Scenario、已知边界 2 / 8 / 9 / 12 / 13 / 14 / 15 条
- [x] 8.2 live `openspec/specs/hmi-archetypes/spec.md`：覆盖物 Requirement 的去重口径、`parking` 两变体 Scenario、`mapOverlayKeys` 的 2d 七条清单、已知边界 6
- [x] 8.3 `openspec/README.md` 增本次变更行，`hmi-asset-registry` 那行计数改 134
- [x] 8.4 `README.md`（覆盖物映射 + 208 SVG）/ `docs/hmi-features-and-sim.md`（规模、map 组、替身口径、三条解析样本、真机表新增一行）/ `openspec/project.md`（134 / 208、门禁 10 段 95 条、adb 口 16384）/ `inventory/hmi-demo/README.md`（map 表新增 4 行）同步；`openspec/specs/car-screen-rendering/spec.md`（208 个 SVG + 2D 地图清单）与 `hmi-block-language` / `hmi-validation` 的相关 Scenario 同步
  - `demo/README.md` 本轮没有素材计数需要同步（未出现 204 / 130 这类数字）
- [x] 8.5 delta 目录：`specs/hmi-asset-registry/spec.md`（1 条 ADDED + 3 条 MODIFIED + 本次边界）、`specs/hmi-archetypes/spec.md`（2 条 MODIFIED + 边界）

## 9. 留给下一轮

- [x] 9.1 原稿专名已进 `ASSET_ALIASES`：`万达广场 → poi-mall`、`山河花园 → poi-garden`（两变体都有素材，自检第 0 节 2 条断言守着）；其余语义词（`停车场 / 商场 / 公园 / 花园 / 绿地 / 地标`）保持不动
- [x] 9.2 决定不做「徽章与文字分离导出」：名字是 Sketch 里的成组文字，拆开导出会把一枚徽章变成「形状 + 独立文字」两件，热区与对齐都要重新标；改名仍走 `LABEL` 或回 Sketch 重导。这个代价记在 `hmi-asset-registry` 已知边界第 2 条
- [x] 9.3 决定不改：`poi-flag-2d` 是两个变体都有的形状徽章，墨色按原稿保留（白旗与其描边）；改它等于让同一语义在 2D / 3D 上分成两套墨色，偏离原稿更多，收益只是白底上更亮一点。要更好看的对照得等新一轮设计稿
- [x] 9.4 已作为边界记进 `hmi-asset-registry` 已知边界第 16 条：2D 画板没有 POI 图层，只重导了徽章形状，所以默认摆放沿用 3D 画板数值，两个变体位置一致——这是数据来源的边界，不是 bug
