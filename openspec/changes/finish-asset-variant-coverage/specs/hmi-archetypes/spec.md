# 增量规格：hmi-archetypes（finish-asset-variant-coverage）

> 补记：这条要求当时已经写进了 live spec（`openspec/specs/hmi-archetypes/spec.md`），但本变更目录里漏了对应的 delta 文件。下面是当时并入的原文（行号已按当前代码复核）。

## ADDED Requirements

### Requirement: 原型写死的地图覆盖物 MUST 按变体换算

`mapOverlayKey(key, variant)`（`demo/server/hmi-archetypes.ts:139-145`）MUST 先试 `<词干>-<variant>`，再试 `MAP_VARIANT_SUBSTITUTE[variant][词干或别名]`（表在 `demo/server/hmi-registry.ts:247-250`），都拿不到才保留原名。
`mapOverlayKeys(variant)`（`demo/server/hmi-archetypes.ts:130-136`）按 kind rank（`route→0`、`poi→1`、其余→2）再 x 升序给出该变体的默认覆盖物清单。
块层最后把「原型默认」与「`POI` 点名」两批 key 一起过这张表并去重（`demo/server/hmi-blocks.ts:783-793`），`POI` 解析结果先落进 `explicitMapAssets`（`hmi-blocks.ts:478`、`:509`）。

#### Scenario: 同一个原型在两个变体下给出两套覆盖物
- **WHEN** `parking` 原型分别编译 `3d` 与 `2d`
- **THEN** `3d` 得 `["poi-parking-3d","location-halo-3d"]`，`2d` 得 `["poi-pin-2d","location-halo-2d"]`
- **AND** `mapOverlayKey(k, '3d') === k` 对五个原型的全部 `mapAssets` 恒成立（`hmi-archetypes.ts:173/180/190/200/210`），3D 产物逐字节不变
