# 增量规格：generation-pipeline（fix-live-action-surface-lookup）

## MODIFIED Requirements

### Requirement: 示例快照 MUST 与编译器同步，MUST NOT 留旧产物在目录里

改了 `hmi-composer.ts` / `hmi-blocks.ts` 的输出（新增字段、改绑定、改几何）后 MUST 重跑 `node demo/server/gen-example-hmi.ts`，并用哈希比对确认改动范围。`demo/public/examples/manifest.json` 当前 8,989 B、51 条；7 份 HMI 示例全部出自这台编译器，件数 56 / 56 / 59 / 48 / 41 / 38 / 13（`40` 导航中 3D、`41` 导航中 2D、`42..45` 其余四个原型、`46` 是 `MODE 整块` 即 `assembly: panel`），共 311 个组件。

#### Scenario: 重跑只动该动的文件
- **WHEN** 把 `40_hmi-navigation.json` / `41_hmi-navigation-2d.json` 也纳入生成器后重跑，并与重跑前的 `examples/` 逐文件比对
- **THEN** 只有那两份与 `manifest.json` 变了（1,562 → 23,688 B、1,494 → 23,991 B、8,602 → 8,989 B），其余 49 份逐字节相同；输出「共 7 份示例 / 311 个组件 / 0 条 warning」
- **AND** 两份导航例各 56 组件 / 20 热区 / 19 个 `HmiAsset` / 15 个 `HmiText` / 0 个整块挂件，`mapAssets` 不点名（地图层留给渲染层自铺），`41_hmi-navigation-2d.json` 里 `-3d` 与 `"3d"` 都是 0 次
- **AND** 若某次改动确实换了产物，MUST 在 spec 里写明「哪几个字段变了、为什么」，不能只说「重跑过了」

## 说明

被替换掉的那条 Scenario 是「变体修复不该动 3D 产物」，它当时的读数是「共 5 份示例 / 199 个组件 / 0 条 warning」——那是 `40/41` 还在生成器外面时的口径（`fix-2d-3d-variant-authority` 与 `add-2d-semantic-poi-assets` 两个变更记录里的 199 保持原样，作为时间点数字）。不变式本身没变：未被点名的快照 MUST 逐字节不动，2D 例里 MUST NOT 出现 `-3d`。
