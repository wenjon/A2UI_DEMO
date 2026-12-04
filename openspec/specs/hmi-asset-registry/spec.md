# 能力：HMI 素材注册表（hmi-asset-registry）

## Purpose

注册表是车机画面**唯一的素材事实来源**：Sketch 原稿里的每个可摆放元素、每个拆出来的部件、每个可点热区、每个界面挂件整块，以及每个「槽位」的几何与容量，都在这一份 JSON 里。
生成侧（编译器、composer、原型）与渲染侧（浏览器 demo、车机 App）都从它取坐标，因此画面一致性由它保证。

主文件：`demo/shared/hmi-registry.json`（88,304 B，顶层键 `generatedAt / generatedBy / source / catalogId / design / groups / slots / assets`，`generatedBy: sketch-tools/gen-hmi-registry.js`）
访问层：`demo/server/hmi-registry.ts`（519 行）。注意 `getHmiRegistry()` 返回的是加工过的对象（`catalogId / design / groups / slots / assets / byKey / loaded`），**不含 `source` 与 `generatedAt`**——追溯字段只在磁盘 JSON 里。

## 当前规模（实测导出）

```text
design      1920 × 1200
catalogId   https://luckplusone.cfifa.com/a2ui/hmi/catalog.json
assets      134 条（variant：3d 77 / 2d 57）
groups      parts 74 / components 16 / controls 11 / map 14 / plates 6 / status-icons 5 / status-glyphs 4 / backgrounds 2 / screens 2
kind 分布   parts(text 30, icon-button 16, shape 14, panel 8, background 6)
            components(bar 2, button-group 2, panel 4, progress 2, gauge 2, status-bar 2, control 2)
            controls(icon-button 8, icon-value 1, value 2)
            map(marker 4, poi 8, route 2) / plates(panel 4, gauge 2) / status-icons(icon 4, text 1) / status-glyphs(icon 4)
slots       10 个
```

`status-glyphs` 是 `finish-asset-variant-coverage` 新增的组：从 2D artboard 的 `Group 29`（层 id `rClNxAfzbwlFwJXNBWzvz`，124,27 425×49）里单独重拆出来的 4 个状态图标，`GROUP_SLOT` 把它们挂到 `status` 槽。

## 槽位表（`slots`，绘制层级 z 越大越靠上）

| slot | rect（x,y,w×h） | z | layout | anchorAsset | capacity |
| --- | --- | --- | --- | --- | --- |
| `status` | 120,30 425×49 | 30 | native | `status-bar-3d` | 7 |
| `nav` | 120,120 442×192 | 20 | native | `nav-instruction-card-3d` | 6 |
| `route` | 120,342 442×72 | 20 | native | `route-info-bar-3d` | 8 |
| `gauge` | 117,447 106×106 | 20 | native | `speedometer-3d` | 4 |
| `buttons` | 120,585 60×220 | 20 | native | `map-buttons-3d` | 3 |
| `zoom` | 120,840 60×120 | 20 | native | `zoom-control-3d` | 3 |
| `progress` | 1764,120 36×685 | 20 | native | `route-progress-3d` | 3 |
| `dash` | 0,1080 1920×120 | 25 | **spread** | `control-bar-3d` | 12 |
| `map` | 0,0 1920×1080 | 0 | native | `map-city-3d` | 12 |
| `hud` | 600,140 1060×420 | 15 | native | **null** | 6 |

事实要点：`hud` 是唯一没有 anchorAsset 的槽位（自由区）；`dash` 是唯一 `layout: spread`（控件按 rect 横向铺开，不做居中对齐）；`map` 覆盖整屏但 z 最低。

## Requirements

### Requirement: 注册表由生成器产出，MUST NOT 手工编辑

`demo/shared/hmi-registry.json` MUST 由 `sketch-tools/gen-hmi-registry.js` 从 Sketch 素材与 manifest 生成，顶层字段 `generatedAt / generatedBy / source`（含 `source.assetCount`）MUST 保留以便追溯。
槽位 rect、capacity、`hit` 触控盒、`slot` 归属都由生成器从几何推导（`demo/server/hmi-registry.ts:29-32` 的注释说明 `slot` 是「生成器从几何推出」）。

#### Scenario: 追溯一条素材的来源
- **WHEN** 读磁盘 JSON 的顶层
- **THEN** `source` 是 `{file: "D:\\BaiduNetdiskDownload\\HMI概念导航Demo.sketch", manifestGeneratedAt, assetCount: 60}`；顶层 **没有** `assetCount` 这个键，素材数只在 `source.assetCount`
- **AND** `inventory/hmi-demo/manifest.json` 的 `assetCount` 走过 52 → 56 → 60 三段（60 是 `add-2d-semantic-poi-assets` 加的 4 条 2D 地图素材）；注册表 `assets` 共 134 条 = 60 条 artboard 级素材 + 74 条拆解部件

#### Scenario: 改 JSON 后不重启不生效
- **WHEN** 直接改 `hmi-registry.json` 但后台进程未重启
- **THEN** 新素材不可见：`getHmiRegistry()` 只 `readFileSync` 一次并永久缓存（`hmi-registry.ts:65-78`）；必须重启 Vite / 后台 / CLI

### Requirement: 每条素材 MUST 带定位与绘制所需字段

素材条目的实际键集合：`key name group kind variant artboard src rect bleed svg childCount text context hit slot glyph`。
其中 `rect{x,y,width,height}`、`bleed{x,y}`、`svg{width,height,viewBox}`、`src` MUST 存在；`src` 规律为 `/hmi/<group>/<key>.svg`，parts 多一层变体目录（`/hmi/parts/3d/3d-fan-level.svg`），状态字形是 `/hmi/status-glyphs/lock-2d.svg`。

`hit`（至少 56×56 的触控盒）只出现在 74 条 `parts` 上；`context`（语义容器名）出现在其中 48 条上（另 26 条 parts 没有语义容器名）；74 条 parts 的 `svg.viewBox` 全为 `null`。

#### Scenario: 只有三条素材带 bleed
- **WHEN** 扫描全库 `bleed`
- **THEN** 仅 `route-path-2d(7,7)`、`speedometer-2d-plate(3,3)`、`speedometer-3d-plate(3,3)` 非零；后两条 `svg 106×106 / viewBox "-3,-3,106,106"`，因此 `assetBox` 给出 `117,447,106×106`（与 `gauge` 槽 rect 完全一致）

#### Scenario: text 字段的三种形态
- **WHEN** 扫 134 条素材的 `text`
- **THEN** 30 条是数组、103 条是 `null`、只有 `clock` 一条是字符串
- **AND** 服务端类型只声明了 `text: string | null`（`hmi-registry.ts:28`），数组形态在类型里没有建模——读它必须自己判 `Array.isArray`

### Requirement: 素材名解析 MUST 分五级，且 MUST 以请求变体为准

`resolveAssetKey(raw, variant)`（`demo/server/hmi-registry.ts:274-330`）MUST 依次尝试：
① 精确 key（大小写不敏感兜底）；② `ASSET_ALIASES`（53 条中文/英文 → stem，`hmi-registry.ts:161-215`；别名可能只是词干，本身不是素材 key）；
③ 组内前缀匹配（**仅 `group === 'map'` 且同变体**，词干长度 < 2 时 MUST NOT 匹配，否则 `startsWith('')` 会命中该变体全部素材）；
④ `MAP_VARIANT_SUBSTITUTE[variant][别名或词干]`（变体替身，实测只有 2D 一组：`poi-parking / poi-mall / poi-garden → poi-pin-2d`，`hmi-registry.ts:247-250`）——三个语义 POI 现在都有自己的 2D 徽章，正常解析在第②级「换后缀的孪生」就结束了，这张表只在「某词干只剩一个变体」时才够得着（`sketch-tools/check-asset-variants.mjs` 断言每个替身词干都必须有真孪生）；
⑤ 失败返回 `{key: null, warning: '未知素材“X”，可用素材见 MAP/CONTROL 说明'}`。空名 MUST 返回 `素材名为空`。

命中①②之后 MUST 再过一遍 `toVariant(key, variant)`（`hmi-registry.ts:256-272`），按代价从小到大换到请求变体：同变体 → 换后缀的孪生（`swapVariantSuffix`：`poi-parking-3d → poi-parking-2d`、`speedometer-3d-plate → speedometer-2d-plate`，`:218-223`）→ 字形表正向 `glyph[variant]` → 字形表倒排找本尊（`glyphOwner`：`2d-defrost` 在 3d 画面还原成 `defrost`，`:226-233`）→ 加后缀的兄弟 → 变体替身（`variantSubstitute`，`:235-239`）。
全落空时 MUST 返回 `{key: null, warning: '“X”（key）只有 2D 素材，3D 画面没有可画的对应图层，已跳过'}`：**宁可少画一个挂件，也不得在 2D 画面叠一层 3D 光栅**（反向同理）。
凡走替身 MUST 同时给出 `“X”在 <变体> 画面没有同名素材，已改用变体替身 <key>` 告警；`MAP` / `POI` / `CONTROL` / `ICON` 块 MUST 把解析告警原样透出来，MUST NOT 静默降级。

#### Scenario: 中文控件名命中素材
- **WHEN** `CONTROL 空调 …`
- **THEN** `ASSET_ALIASES` 把「空调」解析为 `temp-driver`，「音量」解析为 `volume`；「导航卡」的别名 key 是 `nav-instruction-card-3d-plate`，但在 `2d` 画面 MUST 被 `toVariant` 换成 `nav-instruction-card-2d-plate`

#### Scenario: 2D 画面点名 3D 名字也换不到 2D 素材
- **WHEN** 变体 `2d`，写 `MAP 状态栏 100 60` 或 `MAP poi-parking-3d 800 400`
- **THEN** 分别得到 `status-bar-2d`（孪生）与 `poi-parking-2d`（孪生，无告警），画面里 `HmiAsset`/`HmiHotspot`/`root.hiddenAssets` 三处素材的注册表 `variant` 全为 `2d`
- **AND** 3D 侧同样写法（`MAP 进度条`）MUST 仍得到 `route-progress-3d`，改前改后的 3D 输出逐件相同

#### Scenario: 2d 下点名语义 POI 用自己的徽章
- **WHEN** 变体为 `2d`，请求 `POI 停车场` / `MAP 商场` / `MAP 公园`
- **THEN** 分别得到 `poi-parking-2d`、`poi-mall-2d`、`poi-garden-2d`，`compiled.warnings` 里 MUST NOT 出现「变体替身」；`parking` 原型的 2D 覆盖物是 `["poi-parking-2d","location-halo-2d"]`
- **AND** 别名表里没有的词（如 `POI 写字楼`）MUST 出现「未知素材“写字楼”」告警，画面靠原型默认覆盖物兜住（原稿专名 `万达广场` / `山河花园` 已在别名表里，不再走这条）
- **AND** 只有单变体的素材仍然如实跳过：`MAP location-arrow-3d` 在 2D 屏得到「只有 3D 素材…已跳过」，不会被借过来画

### Requirement: 语义控件 MUST 在注册表里给出各变体的字形

`group === 'controls' | 'status-icons'` 的 16 条素材 MUST 带 `glyph: {变体: key}`，`glyph['3d'] MUST === entry.key`，`glyph[变体]` MUST 能在注册表查到。
映射 MUST 由 `sketch-tools/gen-hmi-registry.js` 生成：`GLYPH_ALIAS`（`vehicle-model3 → vehicle-model`，2D 原稿那一层叫 `model3-icon`）+ 去变体后缀 + `<stem>-2d` / `2d-<stem>` 两种候选，MUST NOT 由 composer 拼字符串猜。
读法：`glyphAsset(key, variant)`（取不到就回原条目）。生成日志把落到自己身上的控件列成「2D 沿用 3D 字形」——实测只有 `clock`。

#### Scenario: 2D 状态栏与车控栏换字形
- **WHEN** 变体 `2d`
- **THEN** 状态图标是 `wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`（各 48×48），车控字形是 `2d-vehicle-model / 2d-defrost / 2d-heater / 2d-seat-driver / 2d-temp-driver / 2d-fan-level / 2d-temp-passenger / 2d-seat-passenger / 2d-music / 2d-phone / 2d-volume`

#### Scenario: 3D 侧恒等
- **WHEN** 扫 16 条语义控件的 `glyph['3d']`
- **THEN** 全部等于自身 key，`glyphAsset(key, '3d')` 返回原条目（自检与基线对比都断言过）

### Requirement: 部件名解析 MUST NOT 跨变体借用

`part(variant, name)`（`demo/server/hmi-composer.ts:38-40`）MUST 只查 `<variant>-<name>`；查不到就返回 `undefined`，MUST NOT 回退到对立变体的部件。同变体确实缺部件时，调用方 MUST 显式给出同变体的替代（`composeRoute` 用 `part(variant,'route-bar') ?? hmiAsset('route-info-bar-<variant>-plate')`，`demo/server/hmi-composer.ts:207-209`）。

#### Scenario: 2D 部件名解析
- **WHEN** `part('2d','nav-turn-icon')` / `part('3d','route-bar')` / `part('2d','没有这个部件')`
- **THEN** 分别得到 `2d-nav-turn-icon`、`3d-route-bar`、`undefined`（`sketch-tools/check-asset-variants.mjs` 断言过这三条）

### Requirement: 某变体缺地图素材时 MUST 有显式替身表

`hmi-registry.ts:247-250` MUST 导出 `MAP_VARIANT_SUBSTITUTE`，`hmi-archetypes.ts` 的 `mapOverlayKey(key, variant)`（`demo/server/hmi-archetypes.ts:157-163`）与 `resolveAssetKey` MUST 共用这一张表：先试 `<stem>-<variant>`，再试替身，都没有才保留原名（`mapOverlayKey` 只换 key，不告警；解析层的替身 MUST 告警）。这张表是「某词干只剩一个变体」时的兜底，MUST NOT 被拿来替代真实素材。2D 地图组现在有 7 条：`route-path-2d 650,330 449×454`、`poi-parking-2d 308,715 116×45`、`poi-mall-2d 739,536 140×49`、`poi-pin-2d 1058,295 74×74`、`poi-garden-2d 1392,376 140×48`、`poi-flag-2d 1407,391 16×15`、`location-halo-2d 542,685 199×199`（`mapOverlayKeys('2d')` 就是这个顺序），与 3D 侧的 7 条数量对称。

#### Scenario: 原型写死的覆盖物按变体改写
- **WHEN** `parking` 原型分别走 `3d` 与 `2d`
- **THEN** 得到 `["poi-parking-3d","location-halo-3d"]` 与 `["poi-parking-2d","location-halo-2d"]`；`mapOverlayKey(k,'3d') === k` 对全部原型 `mapAssets` 恒成立
- **AND** `mapOverlayKey('poi-pin-2d','3d') === 'poi-pin-2d'`：通用图钉只有 2D 版本，3D 侧不强换

### Requirement: 每个语义地图覆盖物 MUST 在两个变体里都有真实素材

`poi-parking` / `poi-mall` / `poi-garden` 三个语义 POI MUST 各有 `<stem>-2d` 与 `<stem>-3d` 两条注册表条目，两条 MUST 来自 Sketch 原稿的同一图层（`Group 35366` / `Group 35367` / `Group 35368`，3D 画板），`rect` 与 `svg` 尺寸 MUST 相同。
2D 徽章 MUST NOT 是 3D 光栅图，MUST NOT 由替身表凑数；徽章的填充色、描边、下划线 MUST 照原稿（`#2180ff` / `#8461f4` / `#707070` / `#000000`），唯一允许的加工是名称墨色（见「已知边界」）。
新增这类素材 MUST 走 `sketch-tools/export-assets.js` 的 `SPEC` 表 + `--merge`，然后 `gen-hmi-registry.js` → `sync-demo-assets.js`；渲染层 MUST NOT 为某个新素材加特例代码（`hmiAssetsOfGroup('map', variant)` 自己会画）。

#### Scenario: 2D 语义 POI 各有自己的徽章
- **WHEN** 扫注册表 `group === 'map' && variant === '2d'`
- **THEN** 得到 7 条，其中 `poi-parking-2d 116×45`、`poi-mall-2d 140×49`、`poi-garden-2d 140×48` 与各自 3D 条同尺寸；`resolveAssetKey('poi-parking' | 'poi-mall' | 'poi-garden', '2d')` 分别命中它们且不产生告警（`sketch-tools/check-asset-variants.mjs` 断言过）

#### Scenario: 同一屏写两个不同语义的 POI
- **WHEN** `找附近的停车场` + `POI 商场 900 500` + `POI 公园 1100 600`，变体 `2d`
- **THEN** 42 件里没有任何素材重复（改前是 `poi-pin-2d` 出现两次），三个语义在画面上长得就不一样

#### Scenario: 只有 map 组会被渲染层自己铺满
- **WHEN** status / dash 换了字形
- **THEN** 不存在「同一个字形画两遍」：`demo/src/hmi/hmi-catalog.tsx:89-93` 只对 `hmiAssetsOfGroup('map', variant)` 自动铺层，其余槽位画的都是 composer 点名的 key


### Requirement: 摆放盒 MUST 由 rect 加 bleed 推出，并 MUST 有容量上限

`assetBox(entry, override?)`（`hmi-registry.ts:331-351`）：无 override 时 `width = rect.width + bleed.x*2`、`height = rect.height + bleed.y*2`、`x = rect.x - bleed.x`、`y = rect.y - bleed.y`，四值 `Math.max(1, Math.round(...))`；给了 override 尺寸/坐标就 MUST NOT 再补 bleed。
最终 MUST clamp 原点：`left ∈ [-design.width, design.width*2]`、`top ∈ [-design.height, design.height*2]`。

每个槽位 MUST 有 `capacity`；组装时 MUST 用它限制件数（`capacityOf(name, requested)`，缺 capacity 视为 99，`hmi-composer.ts:136-142`）。

#### Scenario: 车控栏永不出容量告警
- **WHEN** `composeDash` 放 11 个控件，`dash` capacity 12
- **THEN** 不产生 `dash 槽位容量 N 已满，控件“key”未放置` 告警（`hmi-composer.ts:383`）；该告警只有在控件数 > 12 时才可能出现

#### Scenario: 卡片超出容量时数据保留、画面不画
- **WHEN** `data.cards` 有 7 张卡、`hud` capacity 6
- **THEN** 只画 6 张（`hmi-composer.ts:442`），`data.cards` 仍保留 7 条，且不告警（静默丢弃）

#### Scenario: 卡片太矮装不下正文时必须告警
- **WHEN** 卡数 1..6（`hud` capacity 6，槽 `600,140 1060×420`，间隔 16）
- **THEN** 卡高依次 150 / 150 / 129 / 93 / 71 / 56，卡底边 290 / 456 / 559 / 560 / 559 / 556，都在槽内
- **AND** 1..5 张卡的正文都画（`titleOffset + titleSize + 4 + bodySize + 6 ≤ height` 才画，`hmi-composer.ts:432-438`）；6 张卡高 56 装不下，正文 0/6 且 MUST 出现「HUD 6 张卡每张只有 56 高，标题加正文放不下，只画标题」告警

### Requirement: 组件规格 MUST 与服务端校验镜像

`hmiComponentSpecs()`（`hmi-registry.ts:415-514`）MUST 声明 12 个 `Hmi*` 组件及其 props / required / allowedProps，并与 `demo/src/hmi/hmi-catalog.tsx` 的实现语义一致；`getCatalog()`（`demo/server/catalog.ts:28-31`）把它注入同一张 specs 表——这是 `validate.ts` 认得 `Hmi*` 组件的唯一入口。

12 个组件：`HmiScreen`（`children` 必填；props 含 `variant / hiddenAssets / mapAssets / slots / assembly`）、`HmiNavInstruction`（`distance road label`）、`HmiRouteInfo`（`remainingDistance remainingTime`）、`HmiSpeedometer`（`speed`）、`HmiStatusBar`、`HmiMapButtons`、`HmiZoomControl`、`HmiRouteProgress`、`HmiControlBar`、`HmiAsset`（`asset` 必填，`x y width height anchor`）、`HmiText`（`text x y` 必填，`width size color align font bold anchor`）、`HmiHotspot`（`action` 必填，`asset label bind x y width height`）、`HmiPanel`（`x y width height` 必填，`fill radius border opacity`）。

公共属性 `id component weight accessibility` MUST 恒在 allowedProps 内（`hmi-registry.ts:372`）。

#### Scenario: 枚举默认值决定纠偏结果
- **WHEN** 组件写了 `variant: "2.5D"` 或 `assembly: "auto"`
- **THEN** `checkEnums`（`validate.ts:168-188`）按 spec 的 `defaultValue`/首枚举改写成合法值并告警（`variant → 3d`，`assembly → composed`，`align → left`，`font → cn`）

### Requirement: 提示词里的素材清单 MUST 按变体过滤

`promptAssetText(variant)`（`hmi-registry.ts:355-378`）MUST 按变体过滤这四个候选组：`controls → CONTROL 车控按钮`、`status-icons → STATUS 状态图标`、`map → POI / MAP 地图覆盖物`、`plates → MAP 无字底板（配 LABEL 自己写字）`；排除对立变体后没有 key 的组不输出行。
2D 的画面只有 3 行：`controls` / `status-icons` 两组 3D 素材被整组过滤掉，剩下 MAP、PLATE 两组，外加一行 `CONTROL 2D 控件：…`（`parts` 组里 `slot === 'dash'` 且 kind 为 `icon-button` / `text` 的 11 件，`2d-defrost` 这类名字），因为 2D 控件件不在 `controls` 组里。

#### Scenario: 2d 画面的提示词给 2D 控件名
- **WHEN** `variant = 2d`
- **THEN** 提示词有 3 行：`POI / MAP 地图覆盖物：location-halo-2d, poi-flag-2d, poi-garden-2d, poi-mall-2d, poi-parking-2d, poi-pin-2d, route-path-2d`、`MAP 无字底板…：nav-instruction-card-2d-plate, route-info-bar-2d-plate, speedometer-2d-plate`、`CONTROL 2D 控件（写这些名字，或直接写 3D 名）：2d-defrost, 2d-fan-level, …`（11 件，不含整条底板 `2d-main-control-bar-light`）；`controls` / `status-icons` 两组素材全为 3d，仍被完全过滤掉（3d 侧是 4 行）
- **AND** 模型写 `2d-defrost` 时 `resolveAssetKey` 在 3d 画面 MUST 换回 `3d-defrost`（字形表倒排），2d 画面 MUST 就是 `2d-defrost`

## 已知边界

1. `clock` 是唯一没有 2D 字形的语义控件（`glyph['2d'] === glyph['3d']`）：2D 原稿的时钟是文字层 `10:21`，不是图标层，所以 2D 状态栏仍取 3D 的 `clock` 素材当占位盒，只把文字改成深色 `#22303F`。
2. 2D 语义 POI 的名字是**烘进 SVG 的文字**，不是活文字：`poi-parking-2d / poi-mall-2d / poi-garden-2d` 的名称（停车场 / 万达广场 / 山河花园）写死在 `<text>` 里，`updateDataModel` 换不掉，改名得回 Sketch 重导。原稿名称墨色是白 `#ffffff`（3D 深色底用的），在白底 2D 地图（实测主色 `#cdd7ec`）上看不见，所以 `sketch-tools/export-assets.js` 的 `applyDesignFixes` 把这三条的名称墨色改成本项目 2D 浅色底口径 `#22303F` —— **这是我们的决定，不是原稿事实**；匹配范围收在带 `font-family="Microsoft YaHei"` 的标签组上，徽章内部的白 `P`（`Bahnschrift`）与白色车形照原稿不动。
3. `promptAssetText('2d')` 现在能列 2D 控件名（3 行里的最后一行从 `parts` 组挑 `slot === 'dash'` 的 `icon-button` / `text`），但 `controls` / `status-icons` 两组素材本身仍是 3d，仍被变体过滤掉；`2d-defrost` 这类名字靠 `resolveAssetKey` 的字形表倒排与 3D 名互换（写错变体也不会崩，只会换件）。
4. `assetBox` 只 clamp 原点，不 clamp 尺寸与右下越界；`HmiText` / `HmiPanel` 的 x/y 也不做边界校验（`validate.ts:275-278, 302-303`）。`backgrounds.map-flat-2d` 的 rect 为 `-216,-221 2302×1592`（超出画布），靠渲染层裁剪。
5. `artboard` 字段存在于 JSON 但未在 `HmiAssetEntry` 类型里声明（`hmi-registry.ts:17-37`）。
6. `/api/hmi/assets` 只暴露 10 个字段（`key name group kind variant src rect bleed text` + `loaded`），**不暴露 `svg childCount slot hit context glyph`**（`demo/server/plugin.ts:91-101`），所以外部工具无法从该接口读出槽位、热区与字形映射。
7. 全库只有 2 条素材 `slot` 为 `null`：`hmi-2d-screen` / `hmi-3d-screen`（整屏原稿，不参与槽位组装）。
8. 命名规律（写新素材时必须遵守）：`components` = `<widget>-{2d,3d}`，widget 全集 8 个（`control-bar map-buttons nav-instruction-card route-info-bar route-progress speedometer status-bar zoom-control`）；`plates` 只有 3 个 widget 有去字底板（`nav-instruction-card` / `route-info-bar` / `speedometer`）；`parts` = `<variant>-<Sketch 层名>`，含中文层名（`3d-分钟`、`2d-剩余`）与自动泛名（`2d-part-4`）；`status-glyphs` = `<语义名>-2d`（`wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`）；`map` = `<语义>-{2d,3d}`（`poi-parking / poi-mall / poi-garden / location-halo / location-arrow / route-path`），只有 2D 的是 `poi-pin-2d` 与 `poi-flag-2d`，只有 3D 的是 `location-arrow-outline-3d`。
9. `sketch-tools/export-assets.js` 局部重跑 MUST 表明怎么处理旧清单：不带 `--merge` 也不带 `--replace` 时直接退出（实测 `node sketch-tools/export-assets.js lock-2d` → 退出码 1、打印「只重跑 1 条素材时，必须写明怎么处理旧清单」、`inventory/hmi-demo/manifest.json` 一个字节都没动）；`--merge` 读不到旧 `manifest.json` 时 MUST 退出而不是写出残缺清单。`--merge` 的保留语义实测过两次：4 条 2D 状态字形重拆那轮把 `assetCount` 从 52 推到 56，其余 52 条原样；4 条 2D 地图徽章那轮把 `assetCount` 从 56 推到 60，日志是「merge：保留原有 56 条，本次写入 4 条」。
10. 词干前缀匹配只对 `group === 'map'` 生效，其它组要靠精确 key 或别名表。别名表里有 `地标 → poi-pin`，以及原稿专名 `万达广场 → poi-mall`、`山河花园 → poi-garden`（2D / 3D 两套素材都有），2D 画面落到 `poi-pin-2d`；3D 没有图钉素材，所以 `resolveAssetKey('地标','3d')` 老实返回「未知素材」（要 3D 就写 `poi-parking` / `poi-mall` / `poi-garden`），而不是乱指一个相近件。
11. 判定变体靠的是**请求文字**里出现 `2d`/`3d`（`variantFromRequest`），不是块里的素材名：`导航中` 加一行 `MAP poi-pin-2d 800 400` 会把整屏判成 `2d`。想在 3D 屏点名 2D 独有素材是点不出来的（注册表层仍会如实告警 `只有 2D 素材…已跳过`）。
12. 2D 屏不点名覆盖物时，渲染层照旧把该变体的 map 素材全铺一遍：2D 现在也是 7 层（与 3D 对称），其中 4 个新徽章/标记的坐标取的是**原稿 3D 画板**上的位置（`308,715`、`739,536`、`1392,376`、`1407,391`）——2D 画板上并没有这些层，所以「2D 地图上 POI 摆在哪」沿用的是 3D 的排布。
13. `poi-flag-2d` 只是把 2D 画板上那个从没进过清单的小标记（`Union` 15.99×14.99 @1407,390，外白内灰 `#c4c4c4`）补进注册表凑齐 map 组，原稿本身就是低对比度挂件：它 MUST NOT 进 `MAP_VARIANT_SUBSTITUTE`，也别指望它在白底地图上显眼。
14. 山河花园的 2D 徽章内部是空的：原稿 `Group 35368` 的 `Subtract` 尺寸 0×0，Sketch 里就没画字形，导出后是个 `fill="none"` 的空组。我们没有替原稿补画图形，只保证徽章、下划线与名称一致。
15. `variantOf(key, artboard)`（`sketch-tools/gen-hmi-registry.js:115-121`）现在是**键上的变体后缀优先**，画板名只兜底：`poi-parking-2d` 用的图层在 `_3D` 画板上，但它是给 2D 画面用的素材。改这条顺序时 MUST 逐键比对旧注册表（本次实测 130 条旧条目内容 0 变化）。
16. 2D 语义覆盖物没有自己的坐标：2D 画板（`HMI概念导航Demo_2D`）里没有 POI 图层，只有徽章形状被重导出来，所以原型默认摆放沿用 3D 画板的数值（`308,715` 停车场 / `739,536` 万达广场 / `1392,376` 山河花园），模型/脚本不给坐标时两个变体的 POI 位置一致。

## 勘误与未覆盖行为（2026-12-02 审计快照）

- 主文件 `demo/server/hmi-registry.ts` 当前 **545 行**（文档旧值 519）；`ASSET_ALIASES` 55 条、`hmiComponentSpecs()` 13 个组件、`slots` 10 个。
- 注册表现在读**两份**素材表：`demo/shared/hmi-registry.json`（134 条素材 + 10 槽位）与 `demo/shared/hmi-units.json`（38 条六族单元件）。合并结果实测 `assets=134 / units=38 / byKey=172 / slots=10`；`units` 的 `group` 被强制成 `units`、`variant:null`，**不计入** `assetCount`，**不占**槽位（`demo/server/hmi-registry.ts:95-103`、`:120-128`；浏览器侧同款在 `demo/src/hmi/asset-registry.ts:51-54`）。
- `ICON` 的「没有对应素材」告警现在会透出到 `root`/`data.warnings`（此前被吞）；素材解析失败仍然只跳过该块，不崩。
- `CONTROL` 的兜底控件池已按变体过滤（`hmiAssetsOfGroup('controls', variant)`），2D 屏不会再画出 3D 的 `defrost`；缺池时告警是「控件“X”没有可用素材，已跳过」。
- 容量是**手写在槽位**里的，只有 `buttons` / `zoom` / `dash` / `hud` 四个槽真正消费 `capacity`；`status` / `nav` / `route` / `gauge` / `progress` 没有容量约束（不是「全部槽位都按 capacity 切」）。
- 卡片装不下时**会告警**（「HUD 卡 7 张超过槽位容量 6，多出的 1 张没画」），不是静默丢卡。
- `MAP_VARIANT_SUBSTITUTE` 的「变体替身」分支实测 0 次触发（同名孪生/词干匹配先命中）；规格里「不得出现变体替身」那条场景是空断言，可保留作回归守卫，但不要当成会发生的路径（未复核）。
- `energy.regen` 在燃油预设也接受（`demo/server/hmi-sim.ts` 的控制白名单不分动力类型），属模拟器侧口径，不属本能力的替身表。
