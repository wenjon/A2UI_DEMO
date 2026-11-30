# 能力：界面原型（hmi-archetypes）

## Purpose

原型 = 「一类场景该开哪些槽位 + 该有哪些默认读数 + 没写卡片时兜底哪张卡」。
它让服务端在**模型什么都没写**的情况下也能出一张像样的车机画面，也让「场景文字 → 界面套路」的推断成为可测试的规则，而不是散在各处的 if。

主文件：`demo/server/hmi-archetypes.ts`（312 行）

## 术语

| 术语 | 出处 |
| --- | --- |
| `SlotName`（13 个） | `hmi-archetypes.ts:12-25` |
| `SLOT_ORDER`（绘制序） | `:27-41`：`map, player, stage, rest, hud, nav, route, gauge, buttons, zoom, progress, dash, status` |
| `SLOT_ALIASES`（中文槽位别名） | `:43-90`，例如 `状态栏→status`、`导航卡→nav`、`时速表→gauge`、`车控栏→dash`、`卡片/自由区→hud` |
| `ARCHETYPES`（10 个） | `:186-306` |
| `archetypeCards`（默认卡） | `:371-406` |
| `archetypeFromRequest` / `resolveArchetype` | `:409-414` / `:416-423` |

## 十个原型（实测导出）

| key | 名称 | slots（声明序） | mapAssets | 额外默认数据 | 默认 HUD 卡 |
| --- | --- | --- | --- | --- | --- |
| `navigation` | 导航中 | map, status, nav, route, gauge, buttons, zoom, progress, dash | `[]` | 仅 `DEFAULT_DATA` | 无 |
| `parking` | 找车位 | map, status, hud, gauge, buttons, dash | `poi-parking-3d, location-halo-3d` | `search{title,count,nearest,lots}` | `附近停车场` / `3 处 · 最近 180 米` |
| `media` | 媒体 | map, status, hud, gauge, dash | `location-halo-3d` | `media{title,artist,volume,position}` | `夜航` / `港口电台 · FM 92.1 · 2:14 / 4:38 · 音量 42` |
| `music` | 音乐播放 | player, status, dash | `[]` | `media{title,artist,album,position,volume,playlist}` | 无 |
| `climate` | 空调 | map, status, hud, gauge, dash | `location-halo-3d` | `climate{driver:'22°',passenger:'24°',fan:'2 档',mode:'内循环'}` | `座舱空调` / `主驾 22° · 副驾 24° · 风量 2 档` |
| `game` | 游戏 | stage, status, hud, dash | `[]` | `game{title,score,best,paused,hint}` | `本局目标` / `得分 0 · 最高 12800` |
| `rest` | 小憩 | rest, status, hud, dash | `[]` | `climate{24°/24°/1 档}` + `rest{countdown,minutes,wake,seat,note}` | `小憩中` / `30:00 后唤醒 · 靠背 120°` |
| `cluster` | 仪表 | stage, status, gauge, hud, dash | `[]` | `cluster{gear,range,trip}` | `行程` / `续航 420 公里 · 小计 126.4 公里 · 挡位 D` |
| `adas` | 辅助驾驶 | map, status, nav, gauge, hud, dash | `location-halo-3d` | `adas{mode,active,distance,lane}` | `ACC 已激活` / `跟车 2 格 · 车道保持 开启` |
| `arrival` | 即将到达 | map, status, nav, route, gauge, progress, dash | `poi-parking-3d, location-halo-3d` | `arrival{title,note}` | `已到达目的地附近` / `世纪大道西辅路 · 建议靠右停车` |

`DEFAULT_DATA()`（`:179-184`）：`nav{distance:'268 米后', label:'进入', road:'世纪大道西辅路'}`、`route{distance:'20', time:'36'}`、`speed:63`、`status{text:'10:21'}`。

## Requirements

### Requirement: 原型 MUST 用槽位集合表达界面套路，MUST NOT 依赖烘死整块

每个原型 MUST 只声明 `slots`（哪些区域开着）与 `mapAssets`（地图层要按需画哪些覆盖物）。
默认的部件级组装由 composer 负责（见 `hmi-slot-assembly` 能力）；整块模式只是对照组，MUST 通过 `MODE 整块` / `SCREEN panel` 显式请求（见 `hmi-block-language`）。

#### Scenario: 找车位场景没有导航卡
- **WHEN** 原型为 `parking`
- **THEN** `slots` 里不含 `nav` / `route` / `progress`；若块里写了 `NAV …`，`needSlot` 会把 `nav` 自动加回并告警（`hmi-blocks.ts:637-649`）

#### Scenario: 导航原型不指定覆盖物
- **WHEN** 原型 `navigation` 的 `mapAssets: []`
- **THEN** `root.mapAssets` 不写（空数组走「原型未指定」分支，`hmi-blocks.ts:820-824`），渲染层按变体画该 variant 的全部 map 素材（`demo/src/hmi/hmi-catalog.tsx:108`）

### Requirement: 原型选择 MUST 是确定且可测试的

`archetypeFromRequest(request)` MUST 按 `ARCHETYPE_HINTS`（`hmi-archetypes.ts:356-368`）的**声明顺序**优先匹配，都不命中时为 `navigation`（`hmi-archetypes.ts:409-414`）。
`resolveArchetype(raw)` MUST 先精确 key、再中文别名（`ARCHETYPE_ALIASES` `hmi-archetypes.ts:308-354`），未命中返回 `{key:'navigation', warning:'界面原型“X”不存在，已用 navigation'}`（`hmi-archetypes.ts:416-423`；该 warning 只被 `SCREEN` 的显式原型判定使用，`hmi-blocks.ts:328-331`）。

优先级（当前实现顺序即优先级）：

| 顺序 | 正则（大小写不敏感） | 结果 |
| --- | --- | --- |
| 1 | `到达\|终点\|抵达\|快到了\|靠右停车\|arrival` | `arrival` |
| 2 | `停车\|车位\|parking` | `parking` |
| 3 | `音乐\|歌\|媒体\|电台\|收音机\|music\|radio\|播放` | `media` |
| 4 | `空调\|温度\|除霜\|风扇\|加热\|climate\|hvac` | `climate` |
| — | 都不命中 | `navigation` |

#### Scenario: 实测的原型判定
- **WHEN** 依次输入 `早高峰拥堵，跟着导航去公司` / `在商圈里找一个空车位停下` / `听歌` / `把空调打开` / `快到了，靠右准备停车` / `到了，把空调打开` / `停车等人，把空调关掉`
- **THEN** 依次为 `navigation` / `parking` / `media` / `climate` / `arrival` / `climate` / `parking`
- **AND** 「快到了，靠右准备停车」判为 `arrival` 而不是 `parking`，是本轮把 arrival 提到 parking 之前的直接结果（`到达` 与 `快到了` 命中，`到了` 单独不命中，故「到了，把空调打开」仍是 `climate`）

### Requirement: 模型没写卡片时 MUST 由原型兜底一张卡

`archetypeCards(key, data)` MUST 只在没有 `CARD` 块时被调用（`hmi-blocks.ts:642-646`：`if (cards.length) data.cards = cards; else archetypeCards(...)`），并 MUST 把卡归到 `group: 'hud'`。

兜底公式（`hmi-archetypes.ts:371-406`）：

| 原型 | title | body |
| --- | --- | --- |
| `parking` | `search.title \|\| '附近停车场'` | `${search.count\|\|'3 处'} · 最近 ${search.nearest\|\|'180 米'}` |
| `media` | `media.title \|\| '正在播放'` | `${media.artist} · ${media.position} · 音量 ${media.volume}` |
| `climate` | 固定 `座舱空调` | `主驾 ${driver\|\|'22°'} · 副驾 ${passenger\|\|'24°'} · 风量 ${fan\|\|'2 档'}` |
| `game` | `game.title \|\| '本局目标'` | `得分 ${game.score\|\|'0'} · 最高 ${game.best\|\|'12800'}` |
| `rest` | 固定 `小憩中` | `${rest.countdown\|\|'30:00'} 后唤醒 · 靠背 ${rest.seat\|\|'120°'}` |
| `cluster` | 固定 `行程` | `续航 ${cluster.range\|\|'420 公里'} · 小计 ${cluster.trip\|\|'126.4 公里'} · 挡位 ${cluster.gear\|\|'D'}` |
| `adas` | `${adas.mode\|\|'ACC'} 已激活` | `跟车 ${adas.distance\|\|'2 格'} · 车道保持 ${adas.lane === false ? '关闭' : '开启'}` |
| `arrival` | `arrival.title \|\| '已到达目的地附近'` | `arrival.note \|\| '建议靠右停车'` |
| 其它（含 `navigation`） | 返回 `[]` | |

#### Scenario: 卡片优先级
- **WHEN** 模型写了任意一条 `CARD …`
- **THEN** 原型兜底卡不出现；HUD 卡完全由 `data.cards` 决定（这也是模拟卡必须**在编译前**写成 `CARD` 行的原因，见 `vehicle-state-simulation`）

### Requirement: 地图覆盖物 MUST 按变体解析，缺素材时走替身表

`mapOverlayKey(key, variant)`（`hmi-archetypes.ts:157-163`）MUST 先试 `<词干>-<variant>`，再试 `MAP_VARIANT_SUBSTITUTE[variant][词干或别名]`（来自 `hmi-registry.ts:247-250`），都拿不到才保留原名。
块层的两个入口都走它：原型默认 `mapAssets` 与 `POI …` 点名的覆盖物在最后一起过这张表并用 `new Set` 去重（`hmi-blocks.ts:820-824`；`POI` 解析出的 key 先落进 `explicitMapAssets`，`hmi-blocks.ts:479`、`:510`）。三个语义 POI 现在各有各的 2D 徽章，2D 下不再把它们折叠成同一个 `poi-pin-2d`；替身表只兜「某词干只剩一个变体」的情况。
`resolveAssetKey` 与 `mapOverlayKey` MUST 共用这张表：前者负责「块里点名的素材」并 MUST 告警，后者只负责「原型写死的默认覆盖物」换算，不告警。

#### Scenario: 同一个原型在两个变体下给出两套覆盖物
- **WHEN** `parking` 原型分别编译 `3d` 与 `2d`
- **THEN** `3d` 得 `["poi-parking-3d","location-halo-3d"]`，`2d` 得 `["poi-parking-2d","location-halo-2d"]`（改前 2d 是 `poi-pin-2d`）
- **AND** `mapOverlayKey(k, '3d') === k` 对全部原型的 `mapAssets` 恒成立（自检与 3D 基线对比都断言过）

### Requirement: 槽位内件数 MUST 按固定清单展开，且键序稳定

原型侧提供三个有序的键表，生成侧依赖它们的稳定性：

- `controlKeys()`（`hmi-archetypes.ts:172-177`）= `controls` 组按 `rect.x` 升序：`vehicle-model3(160) defrost(310) heater(460) seat-driver(610) temp-driver(735) fan-level(910) temp-passenger(1035) seat-passenger(1262) music(1410) phone(1560) volume(1710)`（11 个）
- `statusIconKeys()`（`hmi-archetypes.ts:165-170`）= `status-icons` 组里 `kind !== 'text'` 的 4 个：`wechat lock bluetooth cell-signal`（`clock` 因 `kind==='text'` 被排除，改由活文字承担）
- `mapOverlayKeys(variant)`（`hmi-archetypes.ts:147-154`）= 按 kind rank（`route→0`，`poi→1`，其余→2）再 x 升序；3d 为 `route-path-3d poi-parking-3d poi-mall-3d poi-garden-3d location-halo-3d location-arrow-3d location-arrow-outline-3d`，2d 为 `route-path-2d poi-parking-2d poi-mall-2d poi-pin-2d poi-garden-2d poi-flag-2d location-halo-2d`（两个变体各 7 条）
- 单键版本 `mapOverlayKey(key, variant)`（`hmi-archetypes.ts:157-163`）负责把 3d 写的覆盖物名换算到当前变体（见上一条 Requirement）

#### Scenario: 状态栏的时钟不是图标
- **WHEN** `composeStatus` 组装 `status` 槽
- **THEN** 画 4 个 `HmiAsset` 图标 + 1 个 `HmiText`（绑定 `/status/text`，盒取 `assetBox('clock') = 403,43,142×25`，`size 26`、`align center`、`font num`）

### Requirement: 绘制顺序 MUST 与槽位声明顺序解耦

组件的产出顺序 MUST 按 `SLOT_ORDER`（`hmi-archetypes.ts:27-40` 定义，`hmi-composer.ts:652-660` 遍历 `SLOT_ORDER`，而不是传入顺序），`root.slots` MUST 保留原型声明序。
`map` 槽位 MUST 从 `root.slots` 中过滤掉（`archetypeSlots`，`hmi-composer.ts:664-667`），在 `composeScreenSlots` 的遍历里也被显式跳过（`hmi-composer.ts:646`），并且没有 emitter（`EMITTERS` 表不含 `map`，`hmi-composer.ts:625-638`）——地图层由 `HmiScreen` 自己按 `mapAssets` / `hiddenAssets` 画。`mapOverlayBudget()`（`hmi-composer.ts:669-671`）给出覆盖物上限。

#### Scenario: 空调原型下卡片排在导航之前
- **WHEN** 原型 `climate`（`slots` 声明为 `map,status,hud,gauge,dash`）
- **THEN** 组件顺序里 `hud` 的卡片排在 `status` 之前（SLOT_ORDER 决定），但 `root.slots` 仍是原型序；这个不一致是有意的，端上按 `z` 与 children 顺序绘制

## 已知边界

1. `Archetype` 的 `recipes` 字段（`hmi-archetypes.ts:107-118`，字段在 `:117`）、`slotRecipe()`（`:427-451`）与 `archetypeList()`（`:453-455`）当前**无调用方**；`NAV_TEXTS / ROUTE_TEXTS / GAUGE_TEXTS`（`:121-140`）只被这段死代码引用。真正在用的坐标硬编码在 composer 的四个组装函数里（状态栏 `hmi-composer.ts:146-174`、导航卡 `:176-204`、路线条 `:206-250`、速度表 `:252-261`）。
2. `plateFor()`（`hmi-archetypes.ts:142-145`）先找不带变体后缀的 `<asset>-plate`（注册表里不存在），因此若启用会退到 `components` 组带烘死文字的整块；实际 composed 路径用的是 composer 里的 `<widget>-<variant>-plate`（`hmi-composer.ts:177-180`、`:207-210`、`:253-256`）。
3. `navigation` 原型没有默认卡：纯导航场景 HUD 是空的，需要卡就得写 `CARD`（或并入模拟卡）。
4. 十个原型的 `data()` 都带 `nav/route/speed/status` 默认值，但 `compileHmiBlocks` 随后**无条件**用 `DEFAULTS` 或块值覆盖 `data.nav/route/speed`（`hmi-blocks.ts:647-649`，`DEFAULTS` 在 `hmi-blocks.ts:147-154`），所以原型侧这几项默认值实际不生效（两组默认值恰好相同，无可见差异）。
5. 原型别名与槽位别名是两套表（`ARCHETYPE_ALIASES` `hmi-archetypes.ts:308-354` 与 `SLOT_ALIASES` `:43-90`），不要混用：`HIDE 导航卡` 走 `SLOT_ALIASES`，`SCREEN parking` 走 `ARCHETYPE_ALIASES`。
6. 原型表里 `mapAssets` 一栏写的是 3D 名字；`2d` 下靠「换后缀的孪生」落到 `poi-parking-2d` / `location-halo-2d`，`parking` 与 `arrival` 两个原型的 2D 覆盖物实测都是 `["poi-parking-2d","location-halo-2d"]`（`media` / `climate` 只有 `location-halo-2d`）。徽章里的 POI 名字是烘进 SVG 的文字，改不了（详见 `hmi-asset-registry` 的已知边界）。`POI 万达广场` 这类没进别名表的词仍会产生「未知素材」告警。
