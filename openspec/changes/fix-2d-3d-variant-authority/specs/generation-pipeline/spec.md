# 增量规格：generation-pipeline（fix-2d-3d-variant-authority）

## ADDED Requirements

### Requirement: 示例快照 MUST 与编译器同步，MUST NOT 留旧产物在目录里

改了 `demo/server/hmi-composer.ts` / `demo/server/hmi-blocks.ts` 的输出（新增字段、改绑定、改几何）后 MUST 重跑 `node demo/server/gen-example-hmi.ts`，并用哈希比对确认改动范围。当前事实：`demo/public/examples/manifest.json` 8,602 B / 51 条；7 份 HMI 示例件数 9 / 9 / 59 / 48 / 41 / 38 / 13，`assembly` 分别是「空 / 空 / composed ×3 / panel」，`root.hiddenAssets` 19 / 15 / 13 / 12 / 0。

#### Scenario: 变体修复不该动 3D 产物
- **WHEN** 修完变体口径后重跑示例生成，与 `.bak-examples/` 逐文件哈希比对
- **THEN** 输出「共 5 份示例 / 199 个组件 / 0 条 warning」，7 份文件哈希与改前一致；`41_hmi-navigation-2d.json` 里 `grep -3d` 零命中
- **AND** 若某次改动确实换了产物，MUST 在 spec 里写明「哪几个字段变了、为什么」

### Requirement: 局部重拆素材 MUST NOT 写出残缺清单

`sketch-tools/export-assets.js` 只跑部分 key 时 MUST 要求显式选择处理方式：不带 `--merge` / `--replace` 直接退出；`--merge` 读不到旧清单时 MUST 退出而不是写出残缺清单。完整跑（不带 key 参数）不受影响。

#### Scenario: 只点一条 key 却不声明处理方式
- **WHEN** `node sketch-tools/export-assets.js lock-2d`
- **THEN** 打印「只重跑 1 条素材时，必须写明怎么处理旧清单」与两个 flag 的说明，退出码 1，`inventory/hmi-demo/manifest.json` 保持 76,326 B、hash `599F05D1…` 不变

## MODIFIED Requirements

### Requirement: 自检 MUST 可在无模型、无设备环境下跑完

规模改成为：18 节（0..17）、167 条断言、221 行输出（旧文档写「17 节、40+ 断言」是错的）。

#### Scenario: 当前自检规模
- **WHEN** 运行 `node demo/server/selftest-hmi.ts`
- **THEN** 18 节全绿、结尾「全部通过」；第 15 / 16 / 17 节分别对应 `vehicle-state-simulation` / 并入优先级 / `vehicle-control-simulation`
