# 设计：变体权在「名字→素材」那一步，不在渲染层

## 1. 先把漏洞复现出来，再谈修法

三条最小复现（都在 `SCREEN 2d` 下）：

| 块 | 当时实际拿到的 key | 应有的 key | `warnings` |
| --- | --- | --- | --- |
| `MAP 状态栏 100 60` | `status-bar-3d` | `status-bar-2d` | 空 |
| `MAP 进度条` | `route-progress-2d` **和** `route-progress-3d` | 只有 `-2d` | 空 |
| `CONTROL 除霜` | `defrost`（3D） | `2d-defrost` | 空 |

这一步没有告警，说明「解析层自己造 key」的行为对下游完全不可见 —— 后面无论加多少渲染层断言都拦不住。

## 2. 根因是两处，不是一处

- `resolveAssetKey` 结尾的 `withVariantSuffix(key, variant)`：本变体没有就试对立变体的后缀。等于「找不到 2D 就拿 3D 顶上」。
- `ASSET_ALIASES` 把中文词直接映射到带变体的 key：`状态栏 → status-bar-3d`、`进度条 → route-progress-3d`、`路线 / 放大 / 缩放 / 地图按钮 / 导航卡 / 时速表 / 路线条` 同理（旧表 9 条）。别名本身就是 3D key，变体判定根本没机会参与。

只改 composer 或只改渲染层都是治标：别名出来的 key 已经是错的。

## 3. 决定：别名只到词干，变体由请求决定

`ASSET_ALIASES`（`demo/server/hmi-registry.ts:161-215`，53 条）现在的产出是**词干**（`temp-driver`、`status-bar`、`route-progress`），是否加变体、加哪个变体，全部交给 `toVariant`。

`toVariant(key, variant)`（`hmi-registry.ts:256-272`）按代价从小到大：

1. `entry.variant === variant` —— 什么都不做（3D 路径全部走这一步就结束，所以 3D 产物逐字节不变）。
2. `swapVariantSuffix`（`:218-223`）：`poi-parking-3d → poi-parking-2d`、`speedometer-3d-plate → speedometer-2d-plate`。
3. `entry.glyph?.[variant]`：语义控件的字形表正向。
4. `glyphOwner`（`:226-233`）：字形表倒排，`2d-defrost` 在 3D 画面还原成 `defrost`。注册表里 `glyph` 的类型是可选对象，取值前 MUST 过 `typeof own !== 'string'` 检查（这里曾经触发 TS2538）。
5. `${key}-${variant}` 兄弟 key。
6. `variantSubstitute`（`:235-239`）：`MAP_VARIANT_SUBSTITUTE`，命中 MUST 附告警。
7. 全部落空 → `{key: null, warning: '“X”（key）只有 2D 素材，3D 画面没有可画的对应图层，已跳过'}`。

取舍写死成一句话：**宁可少画一个挂件，也不得在 2D 画面叠一层 3D 光栅**。

被否掉的两个方案：
- 「给 2D 补齐全部素材」：原稿里没有的图层造不出来，硬造只会引入一批不属于原稿的视觉。
- 「渲染层再判一次变体」：端上拿到的 key 已经定死，判不出「服务端本来想要 2D」，只会把同一个错误挪个地方。

## 4. 词干前缀匹配只留给 map 组

`resolveAssetKey` 的第③级用 `startsWith(stem)`。修完别名后出现过一次回归：`aliasStem = (alias ?? '')…` 让 `startsWith('')` 恒真，`万达广场` 被解析成 `location-halo-2d` / `location-arrow-3d`。现在 `const stems = [stem, aliasStem].filter((s): s is string => !!s && s.length >= 2)`，且只在 `group === 'map'` 生效（`hmi-registry.ts:274-330`）。非 map 组的中文词老老实实走「未知素材」告警。

## 5. 告警必须对外，但不参与重试

块层四个入口 MUST 先 `warnings.push(resolved.warning)` 再判 `!resolved.key`：`hmi-blocks.ts:385`（ICON）、`:444`（POI）、`:491-492`（MAP）、`:548`（CONTROL）。
`MAP` 当时是「先判 key，再在失败分支里塞告警」，替身成功的那条路径把告警整条丢掉。

重试口径不变：只有 `compileHmiResult.ok === false` 或 `normalizeComponents(...).errors` 非空 会触发重问模型（`demo/server/generate.ts:320-333`）。因此替身告警永远不会把一次正常生成打成失败 —— 这条边界 MUST 保持，否则 2D 场景会因为「合法但用了替身」白白重试。

## 6. HUD 正文：装不下就说装不下

卡高 `height = Math.min(150, Math.floor((rect.height - (budget-1)*gap) / budget))`（`demo/server/hmi-composer.ts:428-431`）。1..6 张卡实测 150 / 150 / 129 / 93 / 71 / 56，卡底边 290 / 456 / 559 / 560 / 559 / 556，都在槽 `600,140 1060×420` 内。
`showBody = titleOffset + titleSize + 4 + bodySize + 6 <= height`（`:438`）不成立时 MUST 只画标题并 push 一条「HUD 6 张卡每张只有 56 高，标题加正文放不下，只画标题」，MUST NOT 静默裁掉文字。

## 7. 门禁而不是断言

`sketch-tools/check-asset-variants.mjs`（180 行、9 段、37 条断言）里的关键几条：
- 遍历 9 条 2D / 3 条 3D prompt 的全部组件，断言 `asset` / 热区引用 / `root.hiddenAssets` 三处的注册表 `variant` 一致。
- `resolveAssetKey('poi-pin-2d','3d') === null` 且告警含「只有 2D 素材」。
- `compile('导航中\nMAP poi-pin-2d 800 400').variant === '2d'`（变体由请求文本决定）。
- `mapOverlayKey('poi-pin-2d','3d') === 'poi-pin-2d'`（原型侧不强换）。
- `part('2d','没有这个部件') === undefined`。
- dash 11 个热区在 3D / 2D 下的「标签 + action + 几何」签名完全一致。
- HUD 1..6 张卡：正文要么画出来，要么有那条告警，二者必居其一。

`sketch-tools/check-spec-refs.mjs`（100 行）核查 `openspec/**/*.md` 里每条 `file:line`：路径必须唯一可解析（`App.tsx` 这类重名必须写全路径），范围必须在文件内、不得指向空行，紧邻引用的代码名必须真的出现在那段代码里。本轮修前 18 条 FAIL，修后「核对 169 条引用 / 引用全部指得准」。

## 8. 风险与留下的口子

- 替身折叠语义：2D 里停车场 / 商场 / 公园共用 `poi-pin-2d`，一次 42 组件的 2D 场景里同一个图钉被画两次。
- 变体来自请求文本：`导航中` + `MAP poi-pin-2d 800 400` 会把整屏翻成 `2d`。这是既有口径，写进 `hmi-asset-registry` 已知边界。
- `extraIcons[].slot` 仍是死代码；`partsIn()` / `composeSlot` 仍无外部调用者。
- 端上 ``hmiAssetEntry(raw) ?? hmiAssetEntry(`${raw}-${variant}`)`` 只加当前变体后缀（`demo/src/hmi/hmi-catalog.tsx:372`、`:450`），与解析层是两套实现，规则靠门禁保持一致。
