# 变更片段：hmi-archetypes（add-2d-semantic-poi-assets）

## MODIFIED Requirement: 地图覆盖物 MUST 按变体解析，缺素材时走替身表

去重仍然用 `new Set`，但 2D 下三个语义 POI 不再折叠成同一个 `poi-pin-2d`：它们各有各的 2D 徽章，替身表只在「某词干只剩一个变体」时够得着。

### Scenario: 同一个原型在两个变体下给出两套覆盖物
- **WHEN** `parking` 原型分别编译 `3d` 与 `2d`
- **THEN** `3d` 得 `["poi-parking-3d","location-halo-3d"]`，`2d` 得 `["poi-parking-2d","location-halo-2d"]`
- **AND** `arrival` 同样是 `["poi-parking-2d","location-halo-2d"]`，`media` / `climate` 只有 `location-halo-2d`

## MODIFIED Requirement: 槽位内件数 MUST 按固定清单展开，且键序稳定

- `mapOverlayKeys(variant)`（`hmi-archetypes.ts:147-154`）的 2d 侧从 3 条变 7 条：`route-path-2d poi-parking-2d poi-mall-2d poi-pin-2d poi-garden-2d poi-flag-2d location-halo-2d`（kind rank 再 x 升序不变）

## 本变更引入的已知边界

1. 2D 屏不点名覆盖物时，渲染层会把 2D 的 7 条 map 素材全铺一遍（与 3D 对称），其中 4 条新徽章的位置取的是 3D 画板坐标。
2. 徽章里的 POI 名字烘进 SVG，改名字得回 Sketch 重导，`updateDataModel` 换不掉。
3. `POI 万达广场` / `POI 山河花园` 这类专有名词起初不在 `ASSET_ALIASES` 里、会产生「未知素材」告警；本轮补齐后分别落到 `poi-mall` / `poi-garden`（2D / 3D 都有素材）。
