# 能力：按槽位的部件级组装（hmi-slot-assembly）

## Purpose

把「一块烘死的挂件 SVG」换成「底板 + 图标 + 活文字 + 热区」的部件级组装：
每件都由注册表给几何、由数据模型给内容，热区自己声明能改哪条数据。
这是画面能被后续 `updateDataModel` 单独改写的前提，也是「把图片拆成更细粒度的 UI 元素以便组合」这条要求的落地。

主文件：`demo/server/hmi-composer.ts`（509 行）

## 术语

| 术语 | 含义 |
| --- | --- |
| `ComposeContext` | 一次组装的共享状态：`variant / archetype / data(引用) / states / warnings / usedSlots / hiddenAssets / nextId`（`:26-35`） |
| `EMITTERS` | 槽位 → 组装函数的表（`:464-474`），`map` 不在表内 |
| `capacityOf(slot, requested)` | `min(requested, slot.capacity)`，缺 capacity 视为 99（`:136-142`） |
| `hiddenAssets` | 与 `movedAssets` 同一 Set 实例：凡是组装时单独画过的素材，地图层 MUST NOT 再画一遍 |

## 组件工厂的确切形状

```ts
assetComponent   → {id, component:'HmiAsset',   asset, variant, x, y, width, height}      // 且 ctx.hiddenAssets.add(asset)（:53）
textComponent    → {id, component:'HmiText',    text: literal ?? {path}, x, y, size, [align], [font], [color], variant}
hotspotComponent → {id, component:'HmiHotspot', x, y, width, height, action:{event:{name, context}}, variant, [bind:{path}], [label]}
panelComponent   → {id, component:'HmiPanel',   variant, x, y, width, height, fill, radius, [border]}
```

关键约束：`textComponent` 只有在**不传 literal** 时才产出 `{path}` 绑定；传了 literal 就写死文字（`:75-92`）。
`hotspotComponent` 只有传了 `state` 才写 `bind: {path: '/state/<state>'}`（`:96`）。

## 每个槽位产出什么（默认 composed 模式）

| 槽 | 件数 | 组成（id 前缀） |
| --- | --- | --- |
| `status` | 5 | 4 个 `HmiAsset` 图标（3d：`wechat lock bluetooth cell-signal`；2d：`wechat-2d lock-2d bluetooth-2d cell-signal-2d`，由 `glyphAsset(key, variant)` 选）+ 1 个 `HmiText` 绑定 `/status/text`（盒取 `clock` 的 `assetBox` = `403,43,142×25`，size 26、align center、font num，2d 加 `color #22303F`）；顺带补 `data.status.text ?? '10:21'` |
| `nav` | 6 | 底板 `nav-instruction-card-<variant>-plate` + 转向图标部件 `part(variant,'nav-turn-icon')` + 3 个活文字（`/nav/distance` 308,152,44,num；`/nav/label` 467,182,40,cn；`/nav/road` 308,226,30,cn）+ 1 个覆盖整槽的热区（`action next_instruction`，label `下一条引导`，无 bind） |
| `route` | 9 | 底板部件 `part(variant,'route-bar')` + 6 个 `HmiText`（字面量 `剩余 / 公里 / 分钟`；绑定 `/route/distance` 206,357,30,num、`/route/time` 306,357,30,num、`/route/action` 416,362,24,cn）+ 2 个热区：暂停（`410,352,64×48`，`action toggle_route_pause`，`state routePause`，`context {field:'/route/action', on:'继续', off:'暂停'}`）、退出（`492,352,64×48`，`action exit_navigation`）；顺带写 `data.route.action = '暂停'` |
| `gauge` | 3 | 底板 `speedometer-<variant>-plate`（bleed 3 → `117,447,106×106`）+ `HmiText` 绑定 `/speed`（120,458,46,num）+ 字面量 `KM/H`（120,512,22,num）；2d 两处都带 `color #2180FF`（原稿白盘蓝字） |
| `buttons` | 4 | 整块 `map-buttons-<variant>` + 3 个热区（`120, 585+index*80, 60×60`）：`toggle_compass / toggle_layers / recenter_map`，各自 `state` 同名 → `bind /state/…`，label `指北针 / 图层 / 回车位置`，`context {button: index+1}` |
| `zoom` | 3 | 整块 `zoom-control-<variant>` + 2 个热区（`120, 840+index*60, 60×60`）：`zoom_in`（`context {delta:1}`）、`zoom_out`（`{delta:-1}`）；无 state → 无 bind |
| `progress` | 2 | 整块 `route-progress-<variant>` + 1 个热区 `1764,120,36×685`（`height = rect.height`，整条进度条都是「查看全程」；`action focus_route`） |
| `dash` | 23 | 1 个 `HmiPanel` 铺满槽（`0,1080,1920×120`，`radius 0`，`fill`：3d `rgba(8,14,24,0.86)` / 2d `rgba(250,251,253,0.94)`）+ 8 个 `HmiAsset` 控件图标（2d 走 `glyphAsset` → `2d-*`）+ 3 个活文字（2d `color #22303F`）+ 11 个热区（几何仍按 3D 条目的 `assetBox`，见下） |
| `hud` | 3–4 ×卡数 | 每卡：`HmiPanel`（`x 600`、`width 520`、`height` 见容量一节、`fill rgba(10,18,30,0.78)`、`radius 22`、`border rgba(120,180,255,0.28)`）+ `HmiText` 绑定 `/cards/{i}/title`（`628, top+titleOffset, titleSize, cn`）+ `HmiText` 绑定 `/cards/{i}/body`（`628, top+bodyOffset, bodySize, cn`，只有 `titleOffset + titleSize + 4 + bodySize + 6 ≤ height` 才画，画不出时 MUST 告警）+ 热区（`action select_card`，`context {card: index, group: card.group ?? 'hud'}`，无 bind）。两个变体的卡都是深底白字，卡片文字 MUST NOT 传 `color` |
| `map` | 0 | 无 emitter；地图层由 `HmiScreen` 按 `mapAssets` / `hiddenAssets` 自绘 |

### dash 槽的 11 个控件与热区语义

| 控件素材 | action | state（→ bind） | label | context |
| --- | --- | --- | --- | --- |
| `vehicle-model3` | `open_vehicle` | — | 车辆 | — |
| `defrost` | `toggle_defrost` | `defrost` | 除霜 | — |
| `heater` | `toggle_heater` | `heater` | 加热 | — |
| `seat-driver` | `toggle_seat_heat` | `seatDriver` | 主驾座椅 | — |
| `seat-passenger` | `toggle_seat_heat` | `seatPassenger` | 副驾座椅 | `{side:'passenger'}` |
| `fan-level` | `cycle_fan_level` | `fan` | 风量 | `{max:4}` |
| `temp-driver` | `raise_temp` | `tempDriver` | 主驾温度 | `{side:'driver', delta:1}` |
| `temp-passenger` | `raise_temp` | `tempPassenger` | 副驾温度 | `{side:'passenger', delta:1}` |
| `music` | `open_media` | `media` | 媒体 | — |
| `phone` | `open_phone` | — | 电话 | — |
| `volume` | `cycle_volume` | `volume` | 音量 | `{max:100}` |

活文字（只在 composed 模式写）：`/climate/driver`（777,1119,30,num）、`/climate/passenger`（1075,1119,30,num）、`/climate/fan`（931,1106,26,cn）；**这三项不再画控件图标**，用文字替代图标（`hmi-composer.ts:346-350`）。2d 下三条都带 `color #22303F`。
热区尺寸 = `max(56, box.width+16) × max(56, box.height+16)`，居中于 `assetBox(entry)`（`hmi-composer.ts:398-405`）；2d 的热区几何仍按 **3D 条目**的盒（2D 部件的 `hit` 只有 40×34，直接用会把触控缩到 56 以下）。实测 11 个热区 3d 与 2d 的「标签 + action + 几何」签名完全一致。

## Requirements

### Requirement: 可变文字 MUST 是数据绑定，MUST NOT 是写死字面量

槽位内的读数文字（导航距离 / 动作 / 路名、剩余距离 / 时间 / 暂停态、车速、状态栏时间、温度 / 风量、卡片标题 / 正文）MUST 通过 `{path}` 绑定产出。
只允许装饰性文字（单位词「公里 / 分钟 / 剩余 / KM/H」）写死。

#### Scenario: 一条 updateDataModel 换掉卡片内容
- **WHEN** 端上收到 `updateDataModel`，把 `/cards/1/body` 改成新文案
- **THEN** 卡片正文立即变化（绑定生效）；此行为由自检项「注入的 CARD 真的开出了 HUD 绑定」守住（`demo/server/selftest-hmi.ts:502`）

#### Scenario: 反例曾经存在过
- **WHEN** `composeHud` 传 `literal: card.title/body`
- **THEN** `textComponent` 不产生 `{path}`，卡片文字写死、`updateDataModel` 换不掉 —— 已修（`hmi-composer.ts:456-461` 无 literal）

### Requirement: 组装 MUST 尊重槽位容量并 MUST 把超出件丢弃而不是越界画满

每个 emitter MUST 用 `capacityOf(slot, requested)` 限制件数：`buttons` 3、`zoom` 2（capacity 3 内）、`dash` 11（capacity 12）、`hud` 6（capacity 6）、`status` 图标 4 + 1 文字。
超出时 MUST 静默丢弃或告警（`dash` 告警，`hud` 静默）。

#### Scenario: HUD 卡高度随卡数收缩（实测）
- **WHEN** 卡数 n = 1 / 2 / 3 / 4 / 5 / 6（`hud` rect 高 420、间距 16）
- **THEN** 卡高 `Math.min(150, Math.floor((420 - (n-1)*16) / n))` = 150 / 150 / 129 / 93 / 71 / 56，`top = 140 + index*(height+16)`，最后一张卡底边 290 / 456 / 559 / 560 / 559 / 556，全部 ≤ 槽底边 560
- **AND** 字号阶梯 `titleSize 34/28/26`、`bodySize 24/18/16`、`titleOffset 22/16`、`bodyOffset 68/52/42`；正文是否画出来由 `titleOffset + titleSize + 4 + bodySize + 6 <= height` 决定（`hmi-composer.ts:438`）——实测 1..5 张卡有正文，第 6 张（卡高 56）没有，并 MUST 附一条「HUD 6 张卡每张只有 56 高，标题加正文放不下，只画标题」告警（`hmi-composer.ts:440`）
- **AND** 自检与 `check-asset-variants.mjs` 逐条核对「卡底边 ≤ 560」与「正文要么画出来、要么有那条告警」

#### Scenario: 进度条整条可点
- **WHEN** `progress` 槽 composed（3d 与 2d）
- **THEN** 热区是 `1764,120,36×685`（`height = rect.height`），不再是 36×120

### Requirement: 槽位字形 MUST 按变体解析

`composeStatus` 的图标与 `composeDash` 的可见字形 MUST 走 `glyphAsset(key, ctx.variant)`（`hmi-registry.ts:153-158`）；`composeDash` 的热区几何 MUST 仍按 3D 条目的 `assetBox(entry)`（2D 部件的 `hit` 盒只有 40×34，直接用会让触控小于 56×56）。

#### Scenario: 2D 状态栏的字形
- **WHEN** 变体 `2d` 组装 `status`
- **THEN** 四个 `HmiAsset` 是 `wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`（各 48×48）；`3d` 时仍是 `wechat / lock / bluetooth / cell-signal`

### Requirement: dash 热区 MUST 满 11 个且两变体签名一致

`composeDash` MUST 产出 11 个 `HmiHotspot`（`hmi-composer.ts:102,396-416`），几何取 `max(56, box.width + 16) × max(56, box.height + 16)`；同一槽位在 `3d` 与 `2d` 下的「标签 + action + 几何」签名 MUST 完全相同 —— 换字形 MUST NOT 改变触控语义。

#### Scenario: 两个变体的热区签名相同
- **WHEN** 分别以 `3d` / `2d` 组装 `dash`，取 11 个热区的 `label|action|x|y|width|height` 拼成签名
- **THEN** 两份签名逐条相等（`sketch-tools/check-asset-variants.mjs` 断言过）

### Requirement: 落在浅色底上的文字与面板 MUST 换墨色，3D MUST NOT 被牵连

`textComponent` MUST 只在显式传 `color` 时把 `color` 写进产物（3D 全部不传，产物逐字节不变）。实测分配：状态栏时钟与车控栏温度 / 风量在 2d 用 `#22303F`，速度表数字与 `KM/H` 在 2d 用 `#2180FF`（与渲染器 `HmiSpeedometer` 同色），HUD 卡 / 导航卡 / 路线条文字两个变体都不传（原稿这三处是深底白字）。`dash` 面板 `fill`：3d `rgba(8,14,24,0.86)`、2d `rgba(250,251,253,0.94)`。

#### Scenario: 3d 产物里没有 color
- **WHEN** 扫 3d 的 navigation 与 parking 场景全部 `HmiText`
- **THEN** 没有任何一条带 `color` 字段；`dash` 面板 `fill` 仍是 `rgba(8,14,24,0.86)`

#### Scenario: 2d 车控栏换浅色底后仍可读
- **WHEN** 变体 `2d` 的 `dash`
- **THEN** 面板浅色、8 个可见字形取 `glyph` 的 2D 条目（深灰 `#27313c` 线条）、三条活文字 `#22303F`，端上标签走 `.hmi-hotspot-label--2d`；真机对照 `.shots/crop-dash-2d-after.png`

### Requirement: 画过的素材 MUST 从地图覆盖物里排除

每个 `assetComponent` MUST 把自身 asset key 加入 `ctx.hiddenAssets`（`hmi-composer.ts:54`），且 `ctx.hiddenAssets` 与块层的 `movedAssets` 是同一个 Set（`hmi-blocks.ts:690`），最终写进 `root.hiddenAssets`（`hmi-blocks.ts:813`）。

#### Scenario: composed 画面必然带 hiddenAssets
- **WHEN** 3d navigation 原型 composed 组装
- **THEN** `root.hiddenAssets` 恰为 19 条：`nav-instruction-card-3d-plate / 3d-nav-turn-icon / 3d-route-bar / speedometer-3d-plate / map-buttons-3d / zoom-control-3d / route-progress-3d` + 8 个 dash 控件 key（`vehicle-model3 defrost heater seat-driver seat-passenger music phone volume`）+ 4 个状态图标（`wechat lock bluetooth cell-signal`）；`temp-driver / temp-passenger / fan-level` 走活文字不画图标，因此不在其中。地图层不会重复画这 19 个挂件

#### Scenario: 2D 屏的 hiddenAssets 也不得含 3D 素材
- **WHEN** `2D 导航中` composed 组装
- **THEN** `HmiAsset` 的 asset、`HmiHotspot` 引用的素材与 `root.hiddenAssets` 三处素材的注册表 `variant` 全为 `2d`（`sketch-tools/check-asset-variants.mjs` 与 `demo/server/selftest-hmi.ts:344` 都断言过）

### Requirement: 热区 MUST 声明自己会改哪条数据

带 `state` 的热区 MUST 写 `bind: {path:'/state/<state>'}`；带开关语义的热区 MUST 在 `context` 里给出切换所需信息（`toggle_route_pause` 给 `field/on/off`，`cycle_*` 给 `max`，`raise_temp` 给 `side/delta`）。
端上的高亮与写回 MUST 以 `bind` 为准（`demo/src/hmi/hmi-catalog.tsx:477`、`demo/src/App.tsx:130-133`）。

#### Scenario: data.state 的默认值
- **WHEN** navigation 原型 composed 编译完成
- **THEN** `data.state = {routePause:false, toggle_compass:false, toggle_layers:false, recenter_map:false, defrost:false, heater:false, seatDriver:false, tempDriver:false, fan:0, tempPassenger:false, seatPassenger:false, media:false, volume:0}`（规则：有 `context.max` → `0`，否则 `false`；`hmi-blocks.ts:692-704`）

### Requirement: 三种组装分支 MUST 都能出合法画面

| 分支 | 触发 | 产物 |
| --- | --- | --- |
| composed（默认） | 默认 | `composeScreenSlots(activeSlots)`，按 `SLOT_ORDER` 遍历 |
| panel（整块） | `SCREEN panel` / `MODE 整块` | 8 张整块挂件（`HmiStatusBar / HmiNavInstruction / HmiRouteInfo / HmiSpeedometer / HmiMapButtons / HmiZoomControl / HmiRouteProgress / HmiControlBar`，只有 `{id, component, variant}`）+ 有卡时再追加 HUD |
| bare | `SCREEN bare` | 只推 `nav / routeInfo / speed` 三个整块，root 不带 `slots/assembly` |

#### Scenario: 整块模式下活文字改由绑定层承担
- **WHEN** `MODE 整块`
- **THEN** 挂件本身带烘死文字，但 `hmi-blocks.ts:780-801` MUST 给所有 `HmiNavInstruction / HmiRouteInfo / HmiSpeedometer` 写 `distance/label/road/remainingDistance/remainingTime/speed` 绑定；`dash` 改画 `control-bar-<variant>` 整块且不写活文字（`options.showCompositeBar` 时 `hmi-composer.ts:337` / `:390` 跳过，panel 分支在 `hmi-composer.ts:656` 传 `{showCompositeBar: true}`）

## 实测件数（3d navigation，composed）

```text
HmiScreen 1 / HmiAsset 19 / HmiText 15 / HmiHotspot 20 / HmiPanel 1 = 56 件
parking 原型 + 7 张 CARD → HmiAsset 14 / HmiText 18 / HmiHotspot 20 / HmiPanel 7（data.cards 7 条，画面 6 张）
```

同一台编译器对五句原型话的实测件数：「导航中」56、「找附近的停车场」40、「播放音乐」36、「座舱温度 主驾 22」36、「即将到达」49。

## 已知边界

1. `composeHud` 的卡热区带 `label: card.title`，于是卡标题被画两遍：卡在卡内（`/cards/{i}/title`）、卡在卡上方 28 px（`.hmi-hotspot-label`）。画面可读但重复，尚未处理。
2. `composeGauge`（`hmi-composer.ts:251-261`）的 `KM/H` 走 literal，同一行传的 `path: '/speed'` 被忽略。
3. `composeRoute`（`hmi-composer.ts:206-231`）函数上方注释写「底板 + 7 段活文字」，实际产出 6 个 `HmiText`。
4. `zoom` 与 `progress`、`nav` 的热区无 `bind`：端上可以响应 action，但不会有「点亮」状态，也不会写 `data.state`。
5. `partsIn()`（`hmi-composer.ts:42-44`）与 `composeSlot`（`hmi-composer.ts:640`）当前无外部调用者；`ctx.states` / `ctx.usedSlots` 未被消费。
6. 部件名解析 `part(variant, name)` 只查 `<variant>-<name>`（`hmi-composer.ts:38-40`），跨变体借用已取消；因此 2D 屏只可能画到 `2d-*` 部件，本变体缺部件时那一格就空着（由调用方给同变体替代底板）。
7. 墨色是按落点硬编码的三处调用（状态栏 / 车控栏 / 速度表），不是一张主题表：新增「浅色底上的文字」时必须显式传 `color`，否则默认白字。
8. HUD 到第 6 张卡时卡高只剩 56，标题+正文放不下，正文一律不画并改为一条告警。想让 6 张卡都带正文得改布局（两列、缩小字号或允许卡片溢出槽位），目前没有做。
