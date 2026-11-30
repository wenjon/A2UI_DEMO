# 变更提案：按槽位的部件级组装与多界面原型（add-hmi-slot-assembly）

## Why

原稿是 52 张 artboard 级 SVG，整块烘死：改一个数字要重画整块，卡片无处放，2D/3D 与「裸导航」无法切换，HUD 卡写死文字换不掉。
用户明确要求「设法尽量把图片拆成更细粒度的 UI 元素，以便组合」，并要求「多界面原型」「动态状态与交互」。

## What Changes

- 注册表增加 **10 个槽位**（`slots`：rect / z / layout / anchorAsset / capacity）与 `parts` 级素材（74 条，含 `slot` / `hit` / `context`）。
- 新增 `demo/server/hmi-composer.ts`：每个槽位一个 emitter，产出 `HmiAsset + HmiText + HmiHotspot + HmiPanel` 而非整块。
- 新增 `demo/server/hmi-archetypes.ts`：5 个原型（navigation / parking / media / climate / arrival）声明槽位集合、默认读数、默认 HUD 卡、地图覆盖物。
- 块语言新增 `SCREEN / MODE / HIDE / SHOW / CARD / ICON / CONTROL / LABEL / CLIMATE / MEDIA / POI / MAP`，并新增 `needSlot` 自动补槽与 `bare / panel / composed` 三种组装分支。
- 组装时读过的素材 MUST 进 `root.hiddenAssets`，地图层不得重复画。
- 新增 `demo/server/selftest-hmi.ts` 的原型差异、槽位容量、覆盖物、热区与 `data.state` 默认值断言。

**BREAKING（刻意）**：HUD 卡与槽位读数的文字从字面量改为 `{path}` 数据绑定；旧基线里 `text: "附近停车场"` 现在是 `text: {path: "/cards/0/title"}`。

## Impact

- Affected specs: `hmi-asset-registry`、`hmi-block-language`、`hmi-slot-assembly`（新）、`hmi-archetypes`（新）、`hmi-validation`
- Affected code: `demo/shared/hmi-registry.json`、`demo/server/hmi-registry.ts`、`hmi-composer.ts`、`hmi-archetypes.ts`、`hmi-blocks.ts`、`hmi-cli.ts`、`demo/src/hmi/hmi-catalog.tsx`、`demo/src/hmi/asset-registry.ts`、`demo/src/hmi/hmi.css`
- 通用路线（`blocks` / `json`）产物 MUST 逐字节不变；唯一允许的例外即上面的卡文字绑定。
- 组件数量上升：3D 导航 composed 55 件（旧整块模式 9 件），仍低于 120 闸门。
