# 变更提案：2D 画面的素材必须只属于 2D（fix-2d-3d-variant-authority）

## Why

上一轮 `finish-asset-variant-coverage` 给注册表补了 2D 字形与替身表，但**没有守住「一个变体的画面只能画这个变体的素材」这条不变量**。自查（superpowers 式逐条复核）时把它打出来了：

- `MAP 状态栏 100 60` 在 `SCREEN 2d` 下画出 `status-bar-3d`，`warnings` 是空的。
- `MAP 进度条` 在 2D 下同时解析出 `route-progress-2d` 与 `route-progress-3d`。
- `CONTROL 除霜` 在 2D 下画 `defrost`（3D 素材），`root.hiddenAssets` 里也留下 3D key。

根因不在 composer，而在解析层：`resolveAssetKey` 末尾有个 `withVariantSuffix` 兜底（找不到就凑一个对立变体的 key），而 `ASSET_ALIASES` 里有 9 条中文别名把结果硬写到 `-3d`（状态栏、进度条、路线、放大、缩放、地图按钮、导航卡、时速表、路线条）。也就是说，**变体信息在「名字→素材」这一步就被别名表吃掉了**，后面所有层都以为拿到的是合法 key。

同时发现两类连带问题：
1. 块层（尤其 `MAP`）把解析告警吞在 `if (!resolved.key)` 分支里，替身与跳过两类降级都没有对外说明。
2. 文档里大量 `file:line` 引用随代码漂移，`openspec` 的「当前真相」不可核对；`manifest.json` 的字节数（8,072）也是错的（实测 8,602）。

## What Changes

1. **删掉 `withVariantSuffix` 兜底**，改成有代价顺序的 `toVariant(key, variant)`：同变体 → 换后缀孪生 → 字形表正向 → 字形表倒排找本尊 → 加后缀兄弟 → 变体替身（带告警）。全落空返回 `null` + 「只有 2D 素材…已跳过」。
2. `ASSET_ALIASES` 不再写死变体：别名只到词干，变体由请求决定（53 条别名，`demo/server/hmi-registry.ts:161-215`）。
3. 组前缀匹配限定 `group === 'map'` 且词干长度 ≥ 2，杜绝 `startsWith('')` 命中全组。
4. `part(variant, name)` 只查 `<variant>-<name>`，跨变体借用取消；`composeRoute` 自己给同变体替代底板。
5. `ICON` / `POI` / `MAP` / `CONTROL` 四个块 MUST 先透出解析告警再判 key。
6. HUD 卡高度公式改为按真实卡数均分，装不下正文时 MUST 告警（只画标题）。
7. 新增两条门禁：`sketch-tools/check-asset-variants.mjs`（37 条断言）与 `sketch-tools/check-spec-refs.mjs`（115 条文档引用）。
8. `sketch-tools/export-assets.js` 局部重跑必须显式 `--merge` / `--replace`。

## Impact

- 受影响能力：`hmi-asset-registry`（解析五级 + 部件名）、`hmi-block-language`（告警透出）、`hmi-slot-assembly`（HUD 正文、hiddenAssets）、`hmi-archetypes`（替身表共用口径）、`hmi-validation`（门禁）、`generation-pipeline`（示例快照与导出护栏）、`car-screen-rendering`（端上只加当前变体后缀）。
- 3D 产物：逐字节不变。实测重跑 `gen-example-hmi.ts` 后 7 份示例文件与 `.bak-examples/` 哈希完全一致，5 份 composed 示例仍是 199 个组件、0 条 warning。
- 2D 产物：`41_hmi-navigation-2d.json` 里 `grep -3d` 零命中；composed 2D 场景的 `HmiAsset` / `HmiHotspot` / `root.hiddenAssets` 三处素材 `variant` 全为 `2d`。
- 风险：替身会把语义折叠（2D 里 `poi-pin-2d` 既当停车场又当商场），已记入 `hmi-asset-registry` 的已知边界。
