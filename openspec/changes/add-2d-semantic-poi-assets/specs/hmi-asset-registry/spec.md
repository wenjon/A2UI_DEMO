# 变更片段：hmi-asset-registry（add-2d-semantic-poi-assets）

## ADDED Requirement: 每个语义地图覆盖物 MUST 在两个变体里都有真实素材

`poi-parking` / `poi-mall` / `poi-garden` 三个语义 POI MUST 各有 `<stem>-2d` 与 `<stem>-3d` 两条注册表条目，两条 MUST 来自 Sketch 原稿的同一图层（`Group 35366` / `Group 35367` / `Group 35368`，3D 画板），`rect` 与 `svg` 尺寸 MUST 相同。
2D 徽章 MUST NOT 是 3D 光栅图，MUST NOT 由替身表凑数；徽章的填充色、描边、下划线 MUST 照原稿（`#2180ff` / `#8461f4` / `#707070` / `#000000`），唯一允许的加工是名称墨色。
新增这类素材 MUST 走 `sketch-tools/export-assets.js` 的 `SPEC` 表 + `--merge`，然后 `gen-hmi-registry.js` → `sync-demo-assets.js`；渲染层 MUST NOT 为某个新素材加特例代码。

### Scenario: 2D 语义 POI 各有自己的徽章
- **WHEN** 扫注册表 `group === 'map' && variant === '2d'`
- **THEN** 7 条：`route-path-2d`、`poi-parking-2d 116×45`、`poi-mall-2d 140×49`、`poi-pin-2d`、`poi-garden-2d 140×48`、`poi-flag-2d`、`location-halo-2d`
- **AND** `resolveAssetKey('poi-parking' | 'poi-mall' | 'poi-garden', '2d')` 分别命中各自徽章且 `warning` 为空

### Scenario: 同一屏写两个不同语义的 POI
- **WHEN** `找附近的停车场` + `POI 商场 900 500` + `POI 公园 1100 600`，变体 `2d`
- **THEN** 42 件里没有素材重复（改前 `poi-pin-2d` 出现两次）

## MODIFIED Requirement: 素材名解析 MUST 分五级，且 MUST 以请求变体为准

第④级 `MAP_VARIANT_SUBSTITUTE[variant][别名或词干]`（`hmi-registry.ts:247-250`）现在只是「某词干只剩一个变体」时的兜底：三个语义 POI 在第②级「换后缀的孪生」就被换到 2D 徽章上了。

### Scenario: 2D 画面点名 3D 名字也换不到 2D 素材
- **WHEN** 变体 `2d`，写 `MAP 状态栏 100 60` 或 `MAP poi-parking-3d 800 400`
- **THEN** 分别得到 `status-bar-2d` 与 `poi-parking-2d`，都是孪生、都不告警

### Scenario: 2d 下点名语义 POI 用自己的徽章
- **WHEN** 变体 `2d`，请求 `POI 停车场` / `MAP 商场` / `MAP 公园`
- **THEN** 得到 `poi-parking-2d` / `poi-mall-2d` / `poi-garden-2d`，`compiled.warnings` 里 MUST NOT 有「变体替身」
- **AND** 只有单变体的素材（`MAP location-arrow-3d`）仍然如实跳过并告警

## MODIFIED Requirement: 某变体缺地图素材时 MUST 有显式替身表

替身表 MUST 保留，但 MUST NOT 被拿来替代真实素材。2D 地图组实测 7 条（见 `mapOverlayKeys('2d')` 的口径），与 3D 侧 7 条数量对称。

### Scenario: 原型写死的覆盖物按变体改写
- **WHEN** `parking` 原型分别走 `3d` 与 `2d`
- **THEN** 得到 `["poi-parking-3d","location-halo-3d"]` 与 `["poi-parking-2d","location-halo-2d"]`

## MODIFIED Requirement: 提示词里的素材清单 MUST 按变体过滤

### Scenario: 2d 画面里模型看不到车控按钮名
- **WHEN** `variant = 2d`
- **THEN** 提示词第 1 行是 `POI / MAP 地图覆盖物：location-halo-2d, poi-flag-2d, poi-garden-2d, poi-mall-2d, poi-parking-2d, poi-pin-2d, route-path-2d`

## 本变更引入的已知边界

1. 2D 徽章的名称是烘进 SVG 的 `<text>`，不是活文字；名称墨色由白 `#ffffff` 改成本项目 2D 浅色底口径 `#22303F`，这是我们的决定，不是原稿事实（原稿白墨色在白底地图主色 `#cdd7ec` 上看不见）。徽章内的白 `P` 与白色车形照原稿。
2. 新 2D 徽章的坐标沿用原稿 3D 画板（`308,715` / `739,536` / `1392,376` / `1407,391`）；2D 画板上没有这些层。
3. `poi-flag-2d`（外白内灰 `#c4c4c4`，16×15）原稿就是低对比度挂件，只进清单，不进替身表。
4. 山河花园 2D 徽章内部是空的（原稿 `Subtract` 0×0），没有替原稿补画字形。
5. `variantOf`（`sketch-tools/gen-hmi-registry.js:115-121`）改为键后缀优先、画板名兜底；本次实测旧 130 条注册表条目内容 0 变化。
