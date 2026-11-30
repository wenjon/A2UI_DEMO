# 变更：给 2D 画面补语义 POI 素材

## Why

2D 画面上停车场 / 商场 / 公园三个语义覆盖物目前全部折叠到同一个 `poi-pin-2d`：`MAP_VARIANT_SUBSTITUTE` 里三条替身（`poi-parking`、`poi-mall`、`poi-garden` → `poi-pin-2d`）把「这个点在讲什么」压成一个红环图钉，语义只能靠旁边的文字猜。上一个变更把这件事写进已知边界，当时的理由是「原稿里没有的图层造不出来，硬造只会引入一批不属于原稿的视觉」。

这次回原稿实测，那句理由说得太粗：**徽章几何在原稿里是存在的，只是挂在 3D 画板上，而且是纯矢量层**。缺的不是形状，是「2D 变体没有导出过」。

## 实测（直接读 `D:\BaiduNetdiskDownload\HMI概念导航Demo.sketch` 内 `pages/ug7GOK8to56aCa5Zb1djD.json`）

2D 画板 `HMI概念导航Demo_2D` 地图区里真实存在的标记只有三样：

| 原稿层 | 尺寸与位置 | 颜色 | 现状 |
| --- | --- | --- | --- |
| `Group 35218` | 74×74 @1058,295 | 外环 `#ff674e`、中心 17×17 `#2180ff` + 白描边 w3 | 已导出为 `poi-pin-2d` |
| `Group 35212` | 198.96×198.96 @542,685 | 全 `#2180ff`，内含 49.34×69.08 车标 | 已导出为 `location-halo-2d` |
| `Union` | 15.99×14.99 @1407,390 | 外 `#ffffff`、内 `#c4c4c4`（截图上是一面小旗） | **清单里没有** |

语义徽章只在 3D 画板上，三个都是矢量组，徽章本体是同一个 `Group 35365` 45.28×45.28（`Union` 32.02×32.02 加一个 16.01×16.01 缺口）：

| 原稿层 | 组尺寸 | 徽章填充 / 描边 | 徽章内字形 | 名称文字 |
| --- | --- | --- | --- | --- |
| `Group 35366` 停车场 | 116×45.28 | `#2180ff` / `#707070` w1.5 | 白 `P`，Bahnschrift 20pt | 「停车场」71×34 |
| `Group 35367` 万达广场 | 140×49 | `#8461f4` / `#000000` w1.5 | 白色车形 `Subtract` 14.31×13 | 「万达广场」95×34 + 16×5 下划线 `#8461f4` |
| `Group 35368` 山河花园 | 140×48 | `#2180ff` / `#707070` w1.5 | `Subtract` 尺寸为 **0×0（原稿就没画字形）** | 「山河花园」95×34 + 16×5 下划线 `#2180ff` |

已导出的 `poi-parking-3d.svg` 里名称是 `<text fill="#ffffff" font-family="Microsoft YaHei" font-weight="bold" font-size="24">停车场</text>` —— 白字烘在素材里，搬到 2D 浅底（底图主色实测 `#cdd7ec` 一族）就看不见。

## What Changes

1. `sketch-tools/export-assets.js` 的 `SPEC` 增 4 条：`poi-parking-2d` / `poi-mall-2d` / `poi-garden-2d`（layer id 与各自 3D 条相同）与 `poi-flag-2d`（原稿那个 `Union` @1407,390）。
2. `applyDesignFixes` 增一条 2D POI 规则：只把标签组的墨色 `#ffffff` 换成本项目 2D 浅色底口径 `#22303F`；徽章本体色、描边、下划线、徽章内白 `P` 一律照原稿。
3. 清单 56 → 60 条；注册表 130 → 134 条；`demo/public/hmi/**` 204 → 208 个 SVG。
4. 解析结果变了：`toVariant` 第②步孪生命中，2D 语义 POI 不再走替身，`MAP_VARIANT_SUBSTITUTE` 那三条退成不可达的保险。
5. `sketch-tools/check-asset-variants.mjs` 新增一段守这条；`demo/server/selftest-hmi.ts` 里 2D 地图覆盖物的期望值随之更新。
6. 渲染层不改。`gen-hmi-registry.js` 改了一处（原计划说「不改」，实施时被实测推翻）：`variantOf` 先看画板名、后看 key 后缀，于是从 `_3D` 画板再导的三份被判成 `3d`；改成**键后缀优先、画板名兜底**（`sketch-tools/gen-hmi-registry.js:115-121`）。

## Impact

- 3D 产物逐字节不变：新增 4 条全是 2D 变体，`toVariant` 第①步就结束。
- 例快照逐字节没变：52 份示例与 `.bak-2dpoi/examples/` 哈希全同（生成的 5 份 42–46 都是 3D 场景，静态那份 2D 例 `41_hmi-navigation-2d.json` 不写 `mapAssets`，新徽章是渲染层按变体自动铺出来的，不进 JSON）。
- 新增素材的名称墨色是新决定，不是原稿事实，必须写在 `hmi-asset-registry` 的已知边界里。
- 2D 画面新增可见元素：一次 2D 导航场景里「停车场」「万达广场」「山河花园」三个覆盖物形状与文字都不同。
