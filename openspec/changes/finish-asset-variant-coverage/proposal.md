# 变更提案：补齐素材侧的变体覆盖（finish-asset-variant-coverage）

## Why

`add-hmi-slot-assembly` 把画面拆到部件级之后，剩下的问题全在素材侧，三条已知边界各自让 2D 画面失真：

1. `controls`（11）与 `status-icons`（5）只有 3D 素材：2D 画面的车控栏和状态栏仍在画 3D 字形，`root.hiddenAssets` 里出现 `vehicle-model3 / defrost / …`，与 2D 原稿不是同一套形状。
2. 2D 原稿的地图只有 `poi-pin-2d / location-halo-2d / route-path-2d` 三样：原型写死的覆盖物是 3D 那套（`poi-parking-3d`），2D 画面要么画 3D 图钉，要么掉到光晕并带「未知素材」告警。
3. `composeProgress` 的热区只有 120 px 高（槽 rect 是 36×685）：整条进度条只有顶部一小截可点。
4. HUD 卡高度公式把分母夹在 3：卡数 ≥4 时高度不再收缩，第 4 张卡排到槽底边之下（实测卡底边 710 > 槽底 560）。

用户口径：「素材侧的你打算怎么做」→ 选「全套（含从 .sketch 重拆）」，并要求「跑 2D 对照截图」。

## What Changes

- `sketch-tools/export-assets.js` 的 `SPEC` 增加 4 条 2D 状态字形（组 `status-glyphs`）：从 `.sketch` 原稿 `Group 29` 里重拆 `wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`（各 48×48）。新增 `--merge` 局部重跑模式，只替换被重跑的 key，不覆盖 manifest 其余条目。
- `sketch-tools/gen-hmi-registry.js`：`GROUP_SLOT` 增加 `status-glyphs → status`；给全部 `controls` + `status-icons` 素材写 `glyph: {"3d": <原名>, "2d": <2D 字形 key>}`（16 条里 15 条命中真 2D 字形，只有 `clock` 沿用 3D）。
- `demo/server/hmi-registry.ts`：`HmiAssetEntry.glyph` 字段 + 新导出 `MAP_VARIANT_SUBSTITUTE`（2D 语义 POI → `poi-pin-2d`）；`resolveAssetKey` 在四级解析失败前先试变体替身。
- `demo/server/hmi-archetypes.ts`：新导出 `mapOverlayKey(key, variant)`，原型的 `mapAssets` 与块里点名的覆盖物都按变体解析。
- `demo/server/hmi-composer.ts`：`glyphAsset(key, variant)` 取字形；`composeStatus` / `composeDash` 按变体取 2D 字形；HUD 高度按实际卡数均分；`composeProgress` 热区铺满整槽；2D 浅色底（控制栏 / 速度表 / 状态栏）换成原稿的深色文字与浅色面板。
- `demo/src/hmi/hmi-catalog.tsx` + `hmi.css`：`HmiText` 的 `color` 落到内联样式（规格里本来就有这个 prop），`HmiHotspot` 标签在 2D 下用 `.hmi-hotspot-label--2d`（深色）。
- `demo/server/selftest-hmi.ts` 的「只有整屏截图没有槽位」断言仍然只允许 `hmi-2d-screen / hmi-3d-screen` 两条。

**没有** 变更：3D 画面的任何输出、通用路线（`blocks` / `json`）、槽位几何与 capacity、块语言。

## Impact

- Affected specs: `hmi-asset-registry`、`hmi-slot-assembly`、`hmi-archetypes`、`car-screen-rendering`
- Affected data: `inventory/hmi-demo/manifest.json`（52 → 56 条）、`inventory/hmi-demo/svg/status-glyphs/*`（4 个新 SVG）、`demo/shared/hmi-registry.json`（126 → 130 条，86,121 B）、`demo/public/hmi/**`（同步后 204 个 SVG）
- Affected code: `sketch-tools/export-assets.js`、`sketch-tools/gen-hmi-registry.js`、`sketch-tools/sync-demo-assets.js`、`demo/server/{hmi-registry,hmi-archetypes,hmi-blocks,hmi-composer}.ts`、`demo/src/hmi/{hmi-catalog.tsx,hmi.css}`
- 验证：`npx tsc --noEmit` = 0；`node demo/server/selftest-hmi.ts` = 全部通过（17 节）；3D 场景与改动前恒等；真机 2D 对照截图 [.shots/mumu-2d-glyphs2.png](../../../.shots/mumu-2d-glyphs2.png)。
- 上一个变更的「素材侧待办」6.1 / 6.2 / 6.3 全部关闭。
