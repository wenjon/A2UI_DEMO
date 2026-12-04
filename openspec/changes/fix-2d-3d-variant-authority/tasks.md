# 任务：fix-2d-3d-variant-authority

> 状态：代码已全部落地，四道门全绿；文档（live spec + 本 delta）已同步。

## 1. 复现与定位

- [x] 1.1 三条 2D 复现（`MAP 状态栏 100 60` / `MAP 进度条` / `CONTROL 除霜`）跑出 3D 素材且 `warnings: []`
- [x] 1.2 定位根因：`withVariantSuffix` 兜底 + `ASSET_ALIASES` 9 条写死 `-3d` 的别名

## 2. 解析层（`demo/server/hmi-registry.ts`，519 行）

- [x] 2.1 删除 `withVariantSuffix`
- [x] 2.2 新增 `swapVariantSuffix`（`:218-223`）、`glyphOwner`（`:226-233`）、`variantSubstitute`（`:235-239`）、`MAP_VARIANT_SUBSTITUTE`（`:247-250`）
- [x] 2.3 新增 `toVariant`（`:256-272`），代价顺序同 design §3
- [x] 2.4 重写 `resolveAssetKey`（`:274-330`）五级顺序；map 组词干匹配限定 `group === 'map'` 且 `stem.length >= 2`
- [x] 2.5 `ASSET_ALIASES`（`:161-215`，53 条）产出词干而不是带变体的 key
- [x] 2.6 `glyphOwner` 取值前加 `typeof own !== 'string'` 守卫（修 TS2538 `hmi-registry.ts(228,34)`）

## 3. 组装层（`demo/server/hmi-composer.ts`，509 行）

- [x] 3.1 `part(variant, name)` 只查 `<variant>-<name>`（`:38-40`）
- [x] 3.2 `composeRoute` 给同变体替代底板 `part(...) ?? hmiAsset('route-info-bar-<variant>-plate')`（`:207-209`）
- [x] 3.3 HUD 高度按真实卡数均分（`:413-427`），`showBody` 不成立时只画标题 + 必发告警（`:423`、`:425`）

## 4. 块层（`demo/server/hmi-blocks.ts`，846 行）

- [x] 4.1 ICON `:385` / POI `:444` / MAP `:491-492` / CONTROL `:548` 四个入口先透出 `resolved.warning`
- [x] 4.2 `MAP` 分支把告警 push 提到 `!resolved.key` 判定之前

## 5. 门禁

- [x] 5.1 `sketch-tools/check-asset-variants.mjs` 增段「部件名解析不许跨变体借用」；全文件 9 段 37 条断言 → `全部通过`
- [x] 5.2 新增 `sketch-tools/check-spec-refs.mjs`（100 行）：修前 18 条 FAIL → 修后「核对 169 条 file:line 引用 / 引用全部指得准」（含 6 份 delta）
- [x] 5.3 `sketch-tools/export-assets.js` 局部重跑护栏：`node sketch-tools/export-assets.js lock-2d` → 退出码 1、提示 `--merge` / `--replace`，`inventory/hmi-demo/manifest.json` 保持 76,326 B 不变

## 6. 四道门一次跑绿（本轮实测）

- [x] 6.1 `node sketch-tools/check-asset-variants.mjs` → 全部通过
- [x] 6.2 `node demo/server/selftest-hmi.ts` → 全部通过（18 节 0..17、167 条断言、221 行输出）
- [x] 6.3 `cd demo; npx tsc --noEmit` → 退出码 0
- [x] 6.4 `node demo/server/gen-example-hmi.ts` → 「共 5 份示例 / 199 个组件 / 0 条 warning」，与 `.bak-examples/` 逐文件哈希比对**零变化**（3D 产物逐字节不变）
- [x] 6.5 `node sketch-tools/check-spec-refs.mjs` → 引用全部指得准

## 7. 实测基线（本轮跑出，写进 live spec 的数字都出自这里）

- [x] 7.1 注册表 130 条素材 / 10 槽位 / `demo/shared/hmi-registry.json` 86,121 B；`hit` 覆盖 74 个部件、`context` 48 个、`viewBox` 全为 null
- [x] 7.2 `text` 字段三种形态：30 条数组 / 99 条 null / 1 条字符串（`clock`）
- [x] 7.3 `demo/public/hmi` 204 个 SVG；`demo/public/examples/manifest.json` 8,602 B / 51 条
- [x] 7.4 五个原型 composed 件数 56 / 40 / 36 / 36 / 49；示例 42–46 件数 59 / 48 / 41 / 38 / 13，`hiddenAssets` 19 / 15 / 13 / 12 / 0
- [x] 7.5 HUD 1..6 张卡卡高 150 / 150 / 129 / 93 / 71 / 56，底边 290 / 456 / 559 / 560 / 559 / 556；正文在 1..5 张画出，第 6 张只出告警
- [x] 7.6 `MODE 整块`：9 个组件、`assembly=panel`、0 个 `HmiAsset`
- [x] 7.7 进度热区 `1760,120,44×685`（该轮是 `36×685 @1764,120`，后续按最小可点宽度放宽）

## 8. 文档

- [x] 8.1 live `hmi-asset-registry`：五级解析要求、部件名不跨变体要求、替身表口径、HUD 高度场景、`text` 三形态、追溯场景（`source.assetCount: 56`，顶层没有 `assetCount`）、新增边界 10–12
- [x] 8.2 live `hmi-slot-assembly`：术语表与工厂锚点重锚、HUD 行、hiddenAssets 19 条 key 全列、2D 屏不含 3D 素材场景、边界 5–8 重写
- [x] 8.3 live `hmi-archetypes`：`controlKeys` / `statusIconKeys` / `SLOT_ORDER` / `archetypeSlots` / `EMITTERS` / `archetypeCards` / `ARCHETYPE_HINTS` 全部重锚
- [x] 8.4 live `hmi-block-language`：新增「解析结果必须如实反映在告警里」要求；边界 4/5 修正
- [x] 8.5 live `hmi-validation`：新增「变体正确性与文档引用必须独立门禁」要求；边界 3/4/7 修正
- [x] 8.6 live `generation-pipeline`：新增「示例快照必须与编译器同步」与「局部重拆不得写残缺清单」；自检规模改成为 18 节 / 167 条
- [x] 8.7 live `car-screen-rendering`：`App.tsx` 等引用写全路径、新增端上墨色要求与边界 7–8
- [x] 8.8 `openspec/project.md`：`A2UI_HMI_REGISTRY` 锚点 `:61-63`、缓存不变量 `:65-68`、常用命令与验收口径补两条门
- [x] 8.9 `openspec/changes/finish-asset-variant-coverage`：delta 标题对齐 live、补 `hmi-archetypes` delta、8,072 B → 8,602 B、登记未复核的基线结论
- [x] 8.10 `README.md` / `demo/README.md` 的 2D 段落补上「部件名不跨变体」（`README.md` 的 §拆解→槽位→组装、`demo/README.md` 的注册表小节；live spec 与 README 现在一致）

## 9. 没做（记进 live spec 的已知边界）

- [x] 9.1 已解决（2D 语义 POI 那轮）：停车场 / 万达广场 / 山河花园 各有一枚 2D 徽章（`poi-parking-2d / poi-mall-2d / poi-garden-2d`），`poi-pin-2d` 只做「替身兜底」，真机 `.shots/mumu-2d-poi.png` 可见三者形状各异
- [x] 9.2 `promptAssetText('2d')` 列 2D 控件名（`2d-defrost` 等 11 件），并且 `2d-defrost` 在 3D 画面能换回 `3d-defrost`（自检第 0 节）
- [x] 9.3 `地标` 有别名（`ASSET_ALIASES` 里 `地标 → poi-pin`）：2D 画面落到 `poi-pin-2d`；3D 没有图钉素材，仍是明确的「未知素材」而不是乱指（自检第 0 节 2 条断言）
- [x] 9.4 现已走不到这条折叠：`MAP_VARIANT_SUBSTITUTE['2d']` 的每个词干都有真孪生（`poi-parking` / `poi-mall` / `poi-garden`），门禁 `check-asset-variants.mjs` 的「替身表留着但必须走不到：每个替身词干都得有真孪生」在守；真走到替身时画面也只有一枚图钉 + 告警说明，不会有「两个一样的替身」同时画出来
