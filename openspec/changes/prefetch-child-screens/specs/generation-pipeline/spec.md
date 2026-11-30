# 增量规格：generation-pipeline（prefetch-child-screens）

## MODIFIED Requirements

### Requirement: 自检 MUST 可在无模型、无设备环境下跑完

`node demo/server/selftest-hmi.ts` MUST 不访问模型、不访问网络、不依赖 adb，且 MUST 覆盖：块解析与纠偏、原型差异（不同原型必须产出不同组件树）、槽位容量、覆盖物、热区与状态默认、模拟器确定性/单调性、模拟读数并入优先级、模拟卡预算、车控合法性。

#### Scenario: 当前自检规模
- **WHEN** 运行自检
- **THEN** 19 节（0..18）、192 条断言、216 行输出，结尾「全部通过」；第 15/16/17 节分别对应 `vehicle-state-simulation` / 并入优先级 / `vehicle-control-simulation`，第 18 节对应 `car-screen-rendering` 的子界面预生成（每个会开界面的热区都登记进 `root.childScenes`、每张子界面都能独立编译、深度只有一层）

### Requirement: 示例快照 MUST 与编译器同步，MUST NOT 留旧产物在目录里（本轮为子界面清单重跑）

改了 `hmi-composer.ts` / `hmi-blocks.ts` / `hmi-children.ts` 的输出（新增字段、改绑定、改几何、改子界面清单）后 MUST 重跑 `node demo/server/gen-example-hmi.ts`，并用哈希比对确认改动范围。`demo/public/examples/manifest.json` 当前 8,989 B、51 条；7 份 HMI 示例全部出自这台编译器，件数 56 / 56 / 59 / 48 / 41 / 38 / 13（`40` 导航中 3D、`41` 导航中 2D、`42..45` 其余四个原型、`46` 是 `MODE 整块` 即 `assembly: panel`），共 311 个组件；`40..45` 的 `root.childScenes` 各 5 条（导航两份与素材陈列是 `home/route/vehicle/media/phone`，后三份是 `card-0/card-1/vehicle/media/phone`），`46` 为空（`MODE 整块` 只有 1 个音量热区，没有会开界面的按钮）。

#### Scenario: 重跑只动该动的文件
- **WHEN** 新增 `root.childScenes` 后重跑 `node demo/server/gen-example-hmi.ts`，并与重跑前的 7 份 HMI 示例逐文件哈希比对
- **THEN** 有清单的六份变了、`46` 与其余 44 份逐字节相同（`40` 23,688 → 26,660 B、`41` 23,991 → 26,963 B、`42` 24,700 → 27,672 B、`43` 21,519 → 24,462 B、`44` 18,025 → 20,960 B、`45` 17,058 → 19,988 B；`46` 5,157 B 未变，它没有会开界面的热区），`manifest.json` 仍是 8,989 B / 51 条（它只记名字与简介）；输出「共 7 份示例 / 311 个组件 / 0 条 warning」
- **AND** 两份导航例各 56 组件 / 20 热区 / 19 个 `HmiAsset` / 15 个 `HmiText` / 0 个整块挂件，`mapAssets` 不点名（地图层留给渲染层自铺），`41_hmi-navigation-2d.json` 里 `-3d` 与 `"3d"` 都是 0 次；`root.childScenes` 的 5 条在 3D 与 2D 两份里结构相同、`script` 首行的 `SCREEN` 变体跟着父场景走
- **AND** 若某次改动确实换了产物，MUST 在 spec 里写明「哪几个字段变了、为什么」，不能只说「重跑过了」
