# 增量规格：hmi-asset-registry（fix-2d-3d-variant-authority）

## MODIFIED Requirements

> 改名说明：这条要求原称「素材名解析 MUST 分四级且失败必须给出可用提示」，并入 live spec 时标题改为下面这个（级数从 4 变 5，并新增「以请求变体为准」）。live 里只保留新标题。

### Requirement: 素材名解析 MUST 分五级，且 MUST 以请求变体为准

`resolveAssetKey(raw, variant)`（`demo/server/hmi-registry.ts:274-330`）MUST 依次尝试：
① 精确 key（大小写不敏感兜底）；② `ASSET_ALIASES`（53 条中文/英文 → **词干**，`demo/server/hmi-registry.ts:161-215`；别名 MUST NOT 携带变体后缀）；
③ 组内前缀匹配（**仅 `group === 'map'` 且同变体**，词干长度 < 2 时 MUST NOT 匹配，否则 `startsWith('')` 会命中该变体全部素材）；
④ `MAP_VARIANT_SUBSTITUTE[variant][别名或词干]`（`hmi-registry.ts:247-250`）；
⑤ 失败返回 `{key: null, warning: '未知素材“X”，可用素材见 MAP/CONTROL 说明'}`。空名 MUST 返回 `素材名为空`。

命中①②之后 MUST 再过一遍 `toVariant(key, variant)`（`hmi-registry.ts:256-272`），按代价从小到大换到请求变体：同变体 → 换后缀孪生（`swapVariantSuffix` `:218-223`）→ 字形表正向 `glyph[variant]` → 字形表倒排找本尊（`glyphOwner` `:226-233`）→ 加后缀的兄弟 → 变体替身（`variantSubstitute` `:235-239`）。
全落空时 MUST 返回 `{key: null, warning: '“X”（key）只有 2D 素材，3D 画面没有可画的对应图层，已跳过'}`：**宁可少画一个挂件，也不得在 2D 画面叠一层 3D 光栅**（反向同理）。
凡走替身 MUST 同时给出 `“X”在 <变体> 画面没有同名素材，已改用变体替身 <key>` 告警。

被删除的旧行为：`withVariantSuffix` —— 本变体查不到就凑一个对立变体的 key。这条兜底 MUST NOT 恢复。

#### Scenario: 2D 画面点名只有 3D 版本的素材
- **WHEN** 变体 `2d`，写 `MAP 状态栏 100 60` 或 `MAP poi-parking-3d 800 400`
- **THEN** 分别得到 `status-bar-2d`（孪生）与 `poi-pin-2d`（替身，带告警），画面里 `HmiAsset` / `HmiHotspot` / `root.hiddenAssets` 三处素材的注册表 `variant` 全为 `2d`
- **AND** 3D 侧同样写法（`MAP 进度条`）MUST 仍得到 `route-progress-3d`，改前改后的 3D 输出逐件相同（示例 42–46 与 `.bak-examples/` 哈希一致）

#### Scenario: 词干匹配不得吞掉整组
- **WHEN** 变体 `2d`，请求 `POI 万达广场`（别名表里没有这个词）
- **THEN** 返回「未知素材“万达广场”」告警；MUST NOT 因为 `startsWith('')` 落到 `location-halo-2d` 之类的 map 素材上

#### Scenario: 变体判定来自请求文本
- **WHEN** 输入 `导航中` + `MAP poi-pin-2d 800 400`
- **THEN** 整个场景的变体翻成 `2d`（`compile(...).variant === '2d'`），`poi-pin-2d` 照常画；同一句在 3D 请求里会得到「只有 2D 素材…已跳过」

## ADDED Requirements

### Requirement: 部件名解析 MUST NOT 跨变体借用

`part(variant, name)`（`demo/server/hmi-composer.ts:38-40`）MUST 只查 `<variant>-<name>`；查不到就返回 `undefined`，MUST NOT 回退到对立变体的部件。同变体确实缺部件时，调用方 MUST 显式给出同变体的替代（`composeRoute` 用 `part(variant,'route-bar') ?? hmiAsset('route-info-bar-<variant>-plate')`，`demo/server/hmi-composer.ts:207-209`）。

#### Scenario: 2D 部件名解析
- **WHEN** `part('2d','nav-turn-icon')` / `part('3d','route-bar')` / `part('2d','没有这个部件')`
- **THEN** 分别得到 `2d-nav-turn-icon`、`3d-route-bar`、`undefined`（`sketch-tools/check-asset-variants.mjs` 断言过这三条）

### Requirement: 替身表 MUST 被两条链路共用且折叠语义必须可见

`mapOverlayKey`（`demo/server/hmi-archetypes.ts:157-163`）与 `resolveAssetKey` MUST 共用 `MAP_VARIANT_SUBSTITUTE`（`demo/server/hmi-registry.ts:247-250`）这一张表：`mapOverlayKey` 只换 key、不告警；解析层的替身 MUST 告警。2D 侧实测只有 3 条替身（`poi-parking / poi-mall / poi-garden → poi-pin-2d`）。

#### Scenario: 替身折叠语义必须可见
- **WHEN** 2D 场景同时点名停车场与商场
- **THEN** 两个语义都落到 `poi-pin-2d`，各带一条「已改用变体替身」告警；`root.mapAssets` 经 `new Set` 去重后只留一个（`demo/server/hmi-blocks.ts:783-793`）

