# 增量规格：car-screen-rendering（fix-2d-3d-variant-authority）

## ADDED Requirements

### Requirement: 端上素材查找 MUST NOT 借对立变体

`HmiAsset` 与 `HmiHotspot` 查注册表只允许「原 key → 加**当前**变体后缀」这一步（`demo/src/hmi/hmi-catalog.tsx:372`、`:450`；`demo/src/hmi/asset-registry.ts:116-122` 同理），MUST NOT 尝试对立变体。跨变体的取舍全部发生在服务端 `resolveAssetKey`，端上拿到的 key 已经是定死的。
`hmiAssetsOfGroup(group, variant)`（`demo/src/hmi/asset-registry.ts:62-66`）MUST 按 `asset.variant === variant` 过滤，地图层因此天然不会把 3D 图铺进 2D 屏。

#### Scenario: 服务端说跳过，端上就不会出现那个挂件
- **WHEN** 变体 `2d` 的场景里 `MAP location-arrow-3d` 被解析层跳过
- **THEN** 画面里没有该 `HmiAsset`，`compiled.warnings` 里有「只有 3D 素材…已跳过」；端上没有任何补救动作，也不该有

#### Scenario: 地图层只铺当前变体
- **WHEN** `HmiScreen` 未点名覆盖物
- **THEN** `hmiAssetsOfGroup('map', variant)`（`demo/src/hmi/hmi-catalog.tsx:108`）只返回该变体的 map 素材，再按 `hiddenAssets` 排除已画过的挂件

## MODIFIED Requirements

### Requirement: 组件实现 MUST 是绝对定位图层，且 MUST 支持数据绑定

引用改全路径与准确行号：缩放逻辑 `demo/src/hmi/hmi-catalog.tsx:79-97`、`VariantContext` 包层 `:163-167`、`HmiText.color` schema `:413` 与落样式 `:435`、2D 标签 class `:485`、`hmiCatalog` 组装 `:550-571`；`deleteSurface` 去重 `demo/src/App.tsx:457-459`、`applyHmiAction` `demo/src/App.tsx:211-313`。

#### Scenario: 文档引用可核对
- **WHEN** 跑 `node sketch-tools/check-spec-refs.mjs`
- **THEN** `App.tsx` 这类重名文件名 MUST 以全路径出现，否则该条引用直接判 FAIL
