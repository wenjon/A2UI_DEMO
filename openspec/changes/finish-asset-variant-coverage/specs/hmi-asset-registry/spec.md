# 增量规格：hmi-asset-registry（finish-asset-variant-coverage）

## ADDED Requirements

### Requirement: 语义控件 MUST 在注册表里给出各变体的字形

每条 `group === 'controls' | 'status-icons'` 的素材 MUST 带 `glyph: {变体: 素材 key}`，且 `glyph[当前变体]` MUST 能在注册表里查到。
字形映射 MUST 由 `sketch-tools/gen-hmi-registry.js` 生成（别名表 + ` stem` 去变体后缀 + `<stem>-2d` / `2d-<stem>` 两种候选），MUST NOT 由 composer 拼字符串猜。

#### Scenario: 2D 车控栏取 2D 字形
- **WHEN** 变体 `2d` 组装 `dash`
- **THEN** 可见字形依次是 `2d-vehicle-model / 2d-defrost / 2d-heater / 2d-seat-driver / 2d-temp-driver / 2d-fan-level / 2d-temp-passenger / 2d-seat-passenger / 2d-music / 2d-phone / 2d-volume`（热区仍按 3D 条目的 `assetBox`，即 48×48 触控盒）

#### Scenario: 3D 路径必须恒等
- **WHEN** 扫全部 16 条语义控件
- **THEN** `glyph['3d'] === entry.key` 恒成立，`glyphAsset(key, '3d')` 返回原条目本身

#### Scenario: 没有 2D 字形时不静默换形
- **WHEN** `clock`
- **THEN** `glyph` 两个变体都指向 `clock`，生成日志把这类控件列成「2D 沿用 3D 字形」（实测只有这 1 条）

### Requirement: 某变体缺地图素材时 MUST 有显式替身表

`hmi-registry.ts` MUST 导出 `MAP_VARIANT_SUBSTITUTE`，并在 `resolveAssetKey` 的「精确 key → 别名 → 组内前缀」三级都失败后、报错之前试一次替身。
`hmi-archetypes.ts` 的 `mapOverlayKey(key, variant)` MUST 复用同一张表：先试 `<stem>-<variant>`，再试替身，都没有才保留原名。

实测替身只有 2D 一组：`poi-parking / poi-mall / poi-garden → poi-pin-2d`。

#### Scenario: 2D 里点名 3D-only 的 POI
- **WHEN** `2D 导航中` + `POI 停车场`
- **THEN** `root.mapAssets = ["poi-pin-2d"]`，且不再产生「未知素材“停车场”」告警

#### Scenario: 原型的写死覆盖物按变体改写
- **WHEN** `parking` 原型（默认 `mapAssets` 写的是 3D 那套）走 `2d`
- **THEN** `root.mapAssets = ["poi-pin-2d", "location-halo-2d"]`；走 `3d` 时仍是 `["poi-parking-3d", "location-halo-3d"]`

## MODIFIED Requirements

### Requirement: 注册表由生成器产出，MUST NOT 手工编辑

（规模与追溯数字更新）`demo/shared/hmi-registry.json` 现为 **86,121 B / 130 条素材 / 10 个槽位**（variant：3d 77 / 2d 53）；组分布 `parts 74 / components 16 / controls 11 / map 10 / plates 6 / status-icons 5 / status-glyphs 4 / backgrounds 2 / screens 2`。

#### Scenario: 追溯一条素材的来源
- **WHEN** 读注册表顶层
- **THEN** `source` 指向 `file: D:\BaiduNetdiskDownload\HMI概念导航Demo.sketch`，`assetCount: 52` 仍是原稿 artboard 级素材数；`inventory/hmi-demo/manifest.json` 的 `assetCount` 为 **56**（52 条原稿 + 4 条重拆的 2D 状态字形），注册表 `assets` 共 130 条（56 + 74 拆解部件）

### Requirement: 素材名解析 MUST 分四级且失败必须给出可用提示

四级顺序不变（精确 key → `ASSET_ALIASES` → 组内前缀（仅 `group === 'map'` 且同变体）→ 失败告警），新增一条：失败之前 MUST 试 `MAP_VARIANT_SUBSTITUTE[variant][别名或词干]`。

#### Scenario: 2d 下找 3d-only 的 POI
- **WHEN** 变体 `2d`，请求 `POI 停车场`
- **THEN** 前三级都拿不到 `poi-parking-2d`，第四级替身给出 `poi-pin-2d`，无告警；请求 `POI 万达广场` 时别名表里没有该词，仍然告警（此时画面靠原型默认覆盖物 `poi-pin-2d`）
