# 规格变更：hmi-slot-assembly（add-hmi-slot-assembly）

## ADDED Requirements

### Requirement: 槽位 MUST 有独立的组装器

每个可组装槽位 MUST 有自己的 emitter，MUST NOT 用一份通用循环按名字硬画。
`status / nav / route / gauge / buttons / zoom / progress / dash / hud` 九个 emitter MUST 存在；`map` MUST NOT 有 emitter。

#### Scenario: 关闭某个槽位只是少一批组件
- **WHEN** `HIDE 缩放`
- **THEN** `zoom` 的 3 个组件不再产出，其它槽位件数不变

### Requirement: 槽位内件数 MUST 受容量约束

MUST 用 `capacityOf(slot, requested)` 限制件数；超出 MUST 丢弃多余件，`dash` MUST 告警，`hud` MAY 静默。

#### Scenario: 11 个控件放进 capacity 12 的槽
- **WHEN** `composeDash` 展开 11 个控件
- **THEN** 全部放置且不产生告警

### Requirement: 读数文字 MUST 是数据绑定

槽位与 HUD 卡内的可变读数 MUST 产出 `{path}` 绑定，MUST NOT 写死字面量；装饰文字（单位词）除外。

#### Scenario: 卡片正文可被单独改写
- **WHEN** 收到 `updateDataModel{path:"/cards/0/body"}`
- **THEN** 卡片正文变化，组件树不变

### Requirement: 热区 MUST 声明 bind 与切换语义

带 `state` 的热区 MUST 写 `bind:{path:'/state/<state>'}`；开关 / 循环类 MUST 在 `context` 给出 `field/on/off`、`max`、`side/delta`。

#### Scenario: data.state 的初值
- **WHEN** 3D navigation 原型 composed 编译
- **THEN** `data.state` 含 13 个条目，带 `context.max` 的为 `0`，其余为 `false`

### Requirement: 组装读过的素材 MUST 从地图覆盖物中排除

`assetComponent` MUST 把自身 key 加入 `hiddenAssets`，该 Set MUST 与块层 `movedAssets` 同一实例，最终 MUST 写进 `root.hiddenAssets`。

#### Scenario: composed 画面不重复画挂件
- **WHEN** 3D 导航画面
- **THEN** `root.hiddenAssets` 含导航卡底板、路线条部件、仪表底板、按钮组、缩放、进度条与 11 个控件 key

### Requirement: 三种组装分支 MUST 都产出合法画面

`composed`（默认）/ `panel`（整块）/ `bare` MUST 可用；`panel` 模式 MUST 仍给整块挂件写数据绑定；`bare` MUST 只留导航卡 / 路线条 / 仪表且不写 `slots` / `assembly`。

#### Scenario: 对照组示例
- **WHEN** `SCREEN 3d` + `MODE 整块`
- **THEN** 产出 `demo/public/examples/46_hmi-navigation-panel.json`，8 张整块挂件 + 数据绑定
