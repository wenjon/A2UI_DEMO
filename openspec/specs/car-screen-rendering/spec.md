# 能力：车机画面渲染（car-screen-rendering）

## Purpose

解释「后台推的消息怎么变成 MuMu 上那块 1920×1200 的横屏车机画面」，以及这条路上每个环节的职责边界。
这一层不生成任何东西，只负责：连流、喂给 A2UI MessageProcessor、把 `Hmi*` 组件画成绝对定位图层、把热区点击变成本地数据变化。

关键文件：`android-demo/app/HmiViewerActivity.kt`、`demo/src/App.tsx`、`demo/src/hmi/hmi-catalog.tsx`、`demo/src/hmi/asset-registry.ts`、`demo/src/hmi/hmi.css`、`demo/vite.config.ts`

## 画面路径（唯一能显示车机画面的路径）

```text
hmi_live_viewer.py
  → adb reverse tcp:8787 / tcp:5173、user_rotation 1
  → am start com.example.a2uidemo/.HmiViewerActivity --es url "http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787"
HmiViewerActivity（WebView，screenOrientation=landscape，FLAG_KEEP_SCREEN_ON，allowFileAccess=false）
  → demo/index.html → main.tsx → App.tsx
  → ?live=1&console= → new EventSource(base + '/stream')（断线由 EventSource 自身 3 秒重连）
  → ingest(payload) → MessageProcessor([hmiCatalog]).processMessages
  → <A2uiSurface> → hmiCatalog 的 Hmi* 实现 → .hmi-stage 图层
```

端上只有 WebView 一条渲染路径：`MainActivity` 与 Compose 渲染器（`A2uiCore.kt` / `A2uiCompose.kt` / `StreamClient.kt`）在通用界面下线时一并删除，`HmiViewerActivity` 是唯一的 Activity。

## Requirements

### Requirement: 画面 MUST 按 1920×1200 设计稿等比缩放

`demo/shared/hmi-registry.json` 的 `design` 是几何唯一来源。`?fit=1` 时 `scale = min(innerWidth/1920, innerHeight/1200)`，否则 `scale = host.clientWidth/1920`（`demo/src/hmi/hmi-catalog.tsx:79-97`），用 `ResizeObserver` + `resize` 重测；`.hmi-stage` 固定 `1920×1200`、`transform-origin: top left`（`demo/src/hmi/hmi.css:12-19`）。

`?fit=1` 还 MUST 把页面切成纯画布（`demo/src/App.tsx:995` `app kiosk`，CSS 隐藏 sidebar/topbar/composer/panels），`wide` 强制为真（`demo/src/App.tsx:333`）。

#### Scenario: MuMu 上的实测缩放
- **WHEN** 设备可用区域 1600×900
- **THEN** `scale = min(1600/1920, 900/1200) = 0.75`，画面等比不变形

### Requirement: 素材 MUST 走 HTTP，MUST NOT 依赖 APK 内置文件

APK 里没有 `assets/`（旧的车机示例 JSON 随 WebView-only 改造一起删了），也没有 HTML/JS/SVG；WebView `allowFileAccess = false`。
所有素材来自 `demo/public/hmi/**`（共 208 个 SVG：parts 148 / components 16 / map 14 / controls 11 / plates 6 / status-icons 5 / status-glyphs 4 / backgrounds 2 / screens 2），由 Vite 在 `127.0.0.1:5173` 伺服（路径来自注册表 `src`，如 `/hmi/parts/3d/3d-fan-level.svg`、`/hmi/status-glyphs/lock-2d.svg`）。因此 `adb reverse tcp:5173` 是显示画面的硬前提。

### Requirement: 车机端 MUST 只渲染 HMI catalog 的场景，通用场景 MUST 整场忽略并提示

`?fit=1` 的车机端只认 `https://luckplusone.cfifa.com/a2ui/hmi/catalog.json`。`createSurface.catalogId` 不是它的场景（通用界面已下线，但老调用方/脚本推来的执行计划卡仍是 basic catalog 的 `Column / Card / List / Button`），`ingest`（`demo/src/App.tsx:479`）MUST 把同一 surfaceId 的后续消息一起丢掉（按 surfaceId 记在 `ignoredRef`，`demo/src/App.tsx:499`），MUST NOT 换屏、MUST NOT 把通用卡片画成车机画面；当前车机画面保持不变，并挂一条 `通用场景已忽略 · 非车机界面` 角标（`demo/src/App.tsx:1204`，样式 `demo/src/App.css:661`）。HMI 场景到达后提示自动消失。桌面预览（没有 `?fit=1`）不受这条限制。

#### Scenario: 把「执行计划卡」推进车机，画面不变
- **WHEN** 车机端已显示一张 HMI 场景，老脚本推来一份 basic catalog 场景（`catalogId=https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json`）
- **THEN** 画面保持原来的车机屏（`hmi-viewport` 仍是 1 张、不再多出通用卡片），右上角出现 `通用场景已忽略 · 非车机界面`，控制台日志 `[a2ui live] 非车机场景（…），整场忽略：web_console`
- **AND** 紧接着推一份 HMI 场景，提示消失、画面换成新车机屏（Chrome CDP `?fit=1&live=1` 实测：先 basic 后 music，`.ignored-chip` 从出现到消失）；真机 MuMu 11:00 复测：basic 15 组件推到 `mumu-basic`，播放器仍在，`.ignored-chip` 文字同上（`.shots/mumu-guard-basic.png`），logcat `11:00:00.865 [a2ui live] 非车机场景（…basic/catalog.json），整场忽略：mumu-basic`

### Requirement: 组件实现 MUST 是绝对定位图层，且 MUST 支持数据绑定

| 组件 | 实现要点 |
| --- | --- |
| `HmiScreen` | 背景 `<img class="hmi-map">`（`map-city-3d` / `map-flat-2d`）；地图覆盖层由 `hmiAssetsOfGroup('map', variant)` 生成，受 `mapAssets` 白名单与 `hiddenAssets` 排除，按 `kindRank`（route < poi < marker < 其他）排序；子组件包进 `VariantContext` |
| `HmiAsset` | `asset` 是 `DynamicString`（可绑 path），先按原 key 查、再试 `raw-<当前变体>`（`hmi-catalog.tsx:372`），MUST NOT 借对立变体的素材；几何来自 `hmiAssetBox`（含 bleed） |
| `HmiText` | `text` 是 `DynamicString`；`x/y/width/size/color/align/font(cn\|num)/bold` → 绝对定位 `<div class="hmi-abs hmi-label">`，行高 `size × 1.3`；`color` 只在服务端显式给出时出现在产物里（2D 的时钟 / 温度 / 风量 `#22303F`、速度表 `#2180FF`），缺省仍是白字 |
| `HmiHotspot` | `action` 必填、`bind` 是 `DynamicBoolean`（真值加高亮 class）、允许「只有几何没有素材」的纯点击区；`onClick` 与 Enter/Space 都触发 `props.action()`；标签颜色跟变体走 —— `variant === '2d'` 时 class 加 `hmi-hotspot-label--2d`（`#22303F` + 浅色投影，`hmi.css:132-146`），否则半透明白 |
| `HmiPanel` | 纯底板 div，`fill` 默认 `#0B1220`、`radius` 默认 18、`opacity` 夹到 0..1、`pointerEvents: none` |
| 整块挂件（`HmiStatusBar` 等） | `imagePart()` 工厂 + `PARTS` 兜底几何（仅缺注册表时用） |

`{path}` 绑定由 `@a2ui/web_core` 的 Dynamic* schema 解析，值来自 `MessageProcessor` 的 dataModel；服务端把数据写成尾部消息 `updateDataModel{surfaceId, value:data}`。

#### Scenario: 一条 updateDataModel 换掉卡片文字
- **WHEN** 后台推 `{version:'v0.9', updateDataModel:{surfaceId:'hmi', path:'/cards/0/body', value:'…'}}`
- **THEN** 卡片正文立刻变（因为 composer 把卡片文字写成 `{path}` 绑定）

#### Scenario: 重复推同一场景不会叠两层
- **WHEN** 同一 surfaceId 的 `createSurface` 再次到达
- **THEN** `demo/src/App.tsx:423-428` 先 `deleteSurface` 再去重处理（这条规则的存在原因是曾经出现过两张画面叠在一起）

#### Scenario: 2D 浅色画面上仍读得清（真机）
- **WHEN** MuMu（`127.0.0.1:7555`，Vite 5173 + 后台 8787）收到 `2D 找附近的停车场，时速 45`
- **THEN** 车控栏是浅色面板 + 深灰 2D 字形 + 深色标签，状态栏四个深灰字形与深色 `10:21`，地图上是 `poi-parking-2d / poi-mall-2d / poi-garden-2d / poi-pin-2d / poi-flag-2d` 徽章、`route-path-2d` 路线与 `location-halo-2d` 光晕
- **AND** 证据：`.shots/mumu-2d-glyphs2.png`（改前 `.shots/mumu-2d-glyphs.png` 的白底字形几乎看不见）、局部 `.shots/crop-dash-2d-after.png` / `.shots/crop-status-2d-after.png`，对照原稿 `.shots/original-2d.png`

### Requirement: 「听音乐」这类请求 MUST 生成整屏播放器，而不是地图上的媒体卡

`archetypeFromRequest`（`demo/server/hmi-archetypes.ts:409`）把 `音乐 / 播放器 / music / player` 路由到 `music` 原型（`demo/server/hmi-archetypes.ts:214`）；`media` 原型仍留给 `媒体 / 电台 / 收音机`（地图 + 媒体卡）。
`music` 的槽位是 `player / status / dash`。`player` 槽（`demo/server/hmi-composer.ts:484` `composePlayer`）MUST 先用一块 `0,0,1920×1200` 的不透明 `HmiPanel` 铺满整屏，把 `HmiScreen` 的导航地图整个盖住，再画：封面（圆角底板 + 黑胶圆 + `♪`）、曲目与歌手（绑 `/media/title` `/media/artist`）、进度条与时间（绑 `/media/position`）、`上一首 / 播放 / 下一首` 圆形按钮（热区动作 `prev_track / toggle_play / next_track`，就地读数、不换界面）、三行播放列表（绑 `/media/playlist/{i}/title|artist|duration`）。状态栏与车控栏由各自槽位照旧画在最上层。
`MEDIA` 块只写了一个泛化词（`音乐 / 播放器 / 歌`）时 MUST 退回原型自带的曲目，不把这个词当歌名（`demo/server/hmi-blocks.ts:688`）。

#### Scenario: 「我要听音乐」→ 整屏播放器（3D / 2D 都有）
- **WHEN** `GET /api/hmi/scene?prompt=我要听音乐`（2D 时带 `script=SCREEN 2d music`）
- **THEN** `archetype=music`、`variant=3d`（2D 时 `variant=2d`）、66 组件（3D / 2D 件数相同：`HmiScreen 1 / HmiPanel 13 / HmiText 26 / HmiHotspot 14 / HmiAsset 12`）、`root.slots=["player","status","dash"]`，数据里 `media.playlist` 三首、`media.title=夜航`
- **AND** 画面是整屏播放器：左侧封面 `♪`，右侧「正在播放 / 夜航 / 港口电台 · FM 92.1 / 2:14 / 4:38」，中下三行播放列表，底部车控栏照旧；证据 `.shots/player-1.png`（3D）、`.shots/player-2d.png`（2D），真机 `.shots/mumu-player.png`（1600×900，`子界面 9/9 就绪`，logcat 三条 `[a2ui live] 已应用 1 条消息` @ `10:58:58.117/.232/.386`）
- **AND** 画面里看不到导航地图：整屏底板把 `map-city-3d` / `map-flat-2d` 全盖住

### Requirement: 端上 MUST 尊重服务端给的墨色，并 MUST 按变体换热区标签颜色

`HmiText` 的 `color` MUST 落进内联样式（`demo/src/hmi/hmi-catalog.tsx:466`，缺省 `#ffffff`）；composer 不传 `color` 时产物里就没有这个字段，渲染结果与加这条规则之前一致。
`HmiHotspot` 的标签在变体 `2d` 时 MUST 带 `.hmi-hotspot-label--2d`（`color #22303F` + 浅投影，`demo/src/hmi/hmi.css:144-146`；class 拼接在 `demo/src/hmi/hmi-catalog.tsx:485-489`），`3d` 时仍是 `rgba(255,255,255,0.82)`（`demo/src/hmi/hmi.css:132-143`）。
变体取自 `VariantContext`（`HmiScreen` 把子组件包进 Provider，`demo/src/hmi/hmi-catalog.tsx:74,178-182`），组件自己的 `variant` prop 只是兜底。

#### Scenario: 2D 白色控制栏上的标签仍然可读
- **WHEN** 变体 `2d` 的 `dash` 槽（面板 `rgba(250,251,253,0.94)`）
- **THEN** `车辆 / 除霜 / 加热 / 主驾座椅 / 主驾温度 / 风量 / 副驾温度 / 副驾座椅 / 媒体 / 电话 / 音量` 共 11 个标签是深色，图标是原稿的深灰线条；真机对照 `.shots/crop-dash-2d-after.png`

#### Scenario: 3D 画面不受影响
- **WHEN** 变体 `3d`
- **THEN** 标签类名不含 `--2d`，颜色仍是半透明白；深底 `rgba(8,14,24,0.86)` 保持

### Requirement: 端上素材查找 MUST NOT 借对立变体

`HmiAsset` 与 `HmiHotspot` 查注册表只允许「原 key → 加**当前**变体后缀」这一步（`demo/src/hmi/hmi-catalog.tsx:372`、`:450`；`demo/src/hmi/asset-registry.ts:116-122` 同理），MUST NOT 尝试对立变体。跨变体的取舍全部发生在服务端 `resolveAssetKey`，端上拿到的 key 已经是定死的。
`hmiAssetsOfGroup(group, variant)`（`demo/src/hmi/asset-registry.ts:62-66`）MUST 按 `asset.variant === variant` 过滤，地图层因此天然不会把 3D 图铺进 2D 屏。

#### Scenario: 服务端说跳过，端上就不会出现那个挂件
- **WHEN** 变体 `2d` 的场景里 `MAP location-arrow-3d` 被解析层跳过
- **THEN** 画面里没有该 `HmiAsset`，`compiled.warnings` 里有「只有 3D 素材…已跳过」；端上没有任何补救动作，也不该有

### Requirement: 端上 action MUST 只改本地状态，MUST NOT 假设服务端已生效

`applyHmiAction`（`demo/src/App.tsx:211-313`）内置状态机：`next_instruction` 循环 `NAV_STEPS` 并写 `/state/step`、`/nav/distance|label|road`；`open_media|open_phone|exit_navigation` → `write(/state/<name>, true)`；`toggle_*` → 翻转 `/state/<suffix>`；其余 action 只 `console.log('[a2ui action]', name, '没有内置状态机，只记录 action 本体')`。
**没有任何 action 通过 HTTP 回到后台。**

action 回调 MUST 把**派发这条 action 的那个 `MessageProcessor` 实例**交给状态机（`demo/src/App.tsx:373` 用闭包里的 `instance`），MUST NOT 经由可变 ref 取实例：`<React.StrictMode>`（`demo/src/main.tsx:20`）下开发构建里 `useMemo` 工厂跑两遍会建出两个 `MessageProcessor`（`demo/src/App.tsx:329-379`），ref 只留最后那个，而真正 ingest 推送、真正被渲染的是另一个 —— 拿它 `getSurface(action.surfaceId)` 查到的是空实例（实测打印是 `surfaceId="hmi"` 对、`surfacesMap` 空），状态机就地失效。

#### Scenario: 观测通道只有 logcat
- **WHEN** 在 MuMu 里点热区
- **THEN** `console.log` 被 `WebChromeClient.onConsoleMessage` 转成 `logcat -s A2uiHmi:V` 的 `console: …`；`adb shell uiautomator dump` / `screencap` 是另外两个观测手段

#### Scenario: 实时流页面上点开关，数据模型与高亮真的跟着变
- **WHEN** MuMu 上 `?fit=1&live=1&console=http://127.0.0.1:8787` 收到后台推来的 2D 导航场景（56 个组件 / 20 个热区），按「设计坐标 ×0.75、x 加 80」点 `除霜`（`hot32`，设计 `302,1107 66×66` → 屏幕 `331,855`）
- **THEN** logcat 给出 `toggle_defrost hot32` 紧跟 `toggle_defrost /state/defrost true`，再点一次给 `false`；该元素 `aria-pressed=true` 且 class 多出 `hmi-hotspot--on`（`demo/src/hmi/hmi-catalog.tsx:485-489`、样式 `demo/src/App.css:559-577`），画面上是绿框加左上角绿点

#### Scenario: 点导航卡换下一条引导，绑定文字就地改写
- **WHEN** 同一场景里连点两次 `下一条引导`（`hot6`）
- **THEN** logcat 依次写 `/state/step 0` → `268 米后 / 进入 / 世纪大道西辅路`，再点成 `/state/step 2` → `450 米后 / 左转 / 人民路`；导航卡文字随之变成「450 米后 左转 人民路」

### Requirement: 会打开另一个界面的热区 MUST 有预生成的子界面；主界面 MUST 先出，子界面 MUST 在后台顺序预取、预生成不展示；子界面自己的卡片详情 MUST 再下一层，返回 MUST 逐级

服务端把「点了会换界面」的热区登记成 `root.childScenes`（清单由 `demo/server/hmi-children.ts` 产出，`demo/server/hmi-blocks.ts:893` 挂到 root；动作分两类：`open_media / open_phone / open_vehicle_menu / select_card / focus_route / exit_navigation` 归 `OPENS_SCREEN`，其余开关 / 调温 / 缩放 / 下一条引导归 `IN_PLACE`）。清单每条带 `key / label / actions / hotspots / prompt / script`，端上据此在**主界面渲染完之后**逐条预取。

端上的时序 MUST 是「主界面先出 → 子界面后台顺序预取」：`demo/src/App.tsx:783` `startPrefetch` 只在 `ingest`（`demo/src/App.tsx:479-539`）与示例加载 / 生成之后被调，一次只跑一条 `fetch(console + '/api/hmi/scene?prompt&script')`（队列 `runQueue` `demo/src/App.tsx:753`，单条 `fetchScene` `demo/src/App.tsx:777`），MUST NOT 并发；同一场戏（同 surfaceId + 同清单）只开一次工（签名 `prefetchRef`），旧场次在飞的请求按代号丢弃。取回的消息 MUST 把 `surfaceId` 改写成子界面自己的 `<父 surfaceId>#<key>`（控制台那条 GET 不带 `--surface`，消息里是默认 `hmi`；改名逻辑 `demo/src/App.tsx:130-144`），再 `processMessages` 建成 surface —— **建成但不显示**。
渲染 MUST 只显示「当前这一屏」（`demo/src/App.tsx` 预览区：`activeId ? surfaces.filter(id === activeId) : surfaces`，`[a2ui view]` 日志在 `demo/src/App.tsx:611`），否则预取回来的子界面会盖在主界面上。
点热区时 MUST 先判「这个热区/动作是不是某个子界面的触发热区」：先查**当前这一屏**自己那份清单（`screensRef`），再退到主界面的一级清单（`demo/src/App.tsx:384`）；已就绪就 `show`（`demo/src/App.tsx:653`）立刻切（实测点按到换屏 8–10 ms），还在预取就等那一条 promise（`pendingRef`）再切，MUST NOT 什么都不发生；子界面上的 `← 返回主界面` / `← 返回上一级` 角标（`.back-chip`，`demo/src/App.css:667`）走 `goBack`（`demo/src/App.tsx:662`）。
子界面之间是**同级**关系：子界面车控栏里再点媒体 / 电话 / 车辆，切到主界面已预取好的另一张（同一个 surface），不再新起一层。
子界面自己的卡片区的卡是另一种局部按钮：服务端编译子界面时同样会给它一份自己的 `root.childScenes`（实测 `home` / `vehicle` / `media` / `phone` 子界面各带 `card-0` / `card-1`，`route` 子界面是地图、没有卡所以是 0 条），端上在**一级子界面之后**继续串行预取这些「只在这一层才出现」的 key（`fetchScene` `demo/src/App.tsx:680-738`，二级 id = `<父 surfaceId>#<key>`，如 `hmi-navigation#media#card-0`），深度上限 2 —— 二级界面里的清单 MUST NOT 再下钻。返回是**逐级**的（历史栈 `historyRef`）：二级回它的一级父界面，一级回主界面；`navigate_back` 与左上角角标同义（角标文案按深度给：一级 `← 返回主界面`、二级 `← 返回上一级`）。

预取失败 MUST 看得见、可重试：每条失败 `console.warn('[a2ui prefetch] <key> 没能预生成：…')` 并计入角标的 `失败 k`，角标（`.prefetch-chip`）MUST 是**可点的按钮**（点一次只重取失败的那几条、仍然顺序执行，成功后又接着补它们的二级界面）；点到一张既没就绪、也没有在飞任务的子界面时 MUST 现场补取一次并等它（`ensureScene` `demo/src/App.tsx:829`），补取也失败才落回就地读数（`applyHmiAction` `demo/src/App.tsx:426`），MUST NOT 出现空白屏。

#### Scenario: 主界面先出来，13 张子界面在约 2 秒内后台备好（MuMu 真机）
- **WHEN** MuMu（`127.0.0.1:16384`）打开 `?fit=1&example=40_hmi-navigation.json`（56 组件 / 20 热区 / 5 条一级子界面）
- **THEN** logcat 先有 `[a2ui prefetch] 主界面已出，开始预取 5 个子界面：home、route、vehicle、media、phone`、`[a2ui view] 正在显示 hmi-navigation | 组件 56`，随后逐条就绪：`media 111 ms`（`08:42:03.068`）、`phone 111 ms`（`.180`），再追加二级 `card-0 / card-1` × `home / vehicle / media / phone`（各 `107–114 ms`，`03.287` → `04.057`）——顺序执行（并发 1）；`route` 子界面是地图、没有卡，所以二级只有 8 张，总计划数 13
- **AND** 这一整段时间里 `[a2ui view] 正在显示 hmi-navigation | 组件 56 | 子界面 5` 一直不变，13 张子界面只在 `surfacesMap` 里，**画面上没有出现**（`.shots/depth-1-main.png` 是此时的主界面）

#### Scenario: 点局部按钮，新界面立刻出来（不是等生成）
- **WHEN** 同一屏上点 `媒体`（`hot46`，设计 `1434,1139` → 屏幕 `1156,854`）
- **THEN** logcat `[a2ui action] open_media hot46` → `切到预生成的子界面 media hmi-navigation#media`（`08:42:16.784`）→ `[a2ui view] 正在显示 hmi-navigation#media | 组件 42 | 子界面 5`（`.794`，10 ms）
- **AND** 画面确实换了：`.shots/depth-2-media.png` 与主界面逐像素比对，13.54% 像素不同（导航卡 / 路线条整块让位给「正在播放」卡与车控栏）

#### Scenario: 子界面之间同级切换，返回回主界面
- **WHEN** 在 `#media` 这一屏上再点 `电话`（`hot34`，屏幕 `1268,854`）
- **THEN** logcat `[a2ui action] open_phone hot34` → `切到预生成的子界面 phone hmi-navigation#phone` → `正在显示 hmi-navigation#phone | 组件 41`（14 ms）
- **AND** `#phone` 与 `#media` 逐像素只差 0.67%（同一张地图、同一条车控栏，只有卡片区的卡不同）——这是两张「完整车机画面」而不是浮层
- **AND** 点左上角 `← 返回主界面`（屏幕 `60,26`）→ `[a2ui view] 正在显示 hmi-navigation | 组件 56`；`.shots/children-4-back.png` 与 `.shots/children-1-main.png` 逐像素 0.00%（连文件大小都一样 1,638,352 B，画面完整回到主界面）

#### Scenario: 子界面里的卡片详情是第二层，点了立刻出（MuMu 真机）
- **WHEN** 在 `#media` 这一屏上点卡片区的卡（`hot6`，设计 `600,140 520×150` → 屏幕 `725,161`）
- **THEN** logcat `[a2ui action] select_card hot6` → `切到预生成的子界面 card-0 hmi-navigation#media#card-0`（`08:42:18.276`）→ `[a2ui view] 正在显示 hmi-navigation#media#card-0 | 组件 40 | 子界面 5`（`.284`，8 ms）——这张是**新的一层**，不是 `#media`
- **AND** 画面变了：`.shots/depth-3-card.png` 与 `#media` 逐像素差 0.50%，其中 972 px 在左上角角标（文案从「← 返回主界面」变成「← 返回上一级」）、6211 px 是卡片区（「正在播放」卡换成卡片详情）
- **AND** 角标文案按深度给：同一操作在桌面浏览器（Chrome CDP，`?fit=1&example=40…`）读到的 `.back-chip` 依次是 `← 返回主界面`（媒体屏）→ `← 返回上一级`（卡片详情屏）

#### Scenario: 返回逐级回退（二级 → 一级 → 主界面）
- **WHEN** 在 `#media#card-0` 上点左上角角标（屏幕 `60,26`）
- **THEN** logcat `[a2ui action] navigate_back → 回上一级 hmi-navigation#media`（`08:42:19.739`）→ `正在显示 hmi-navigation#media | 组件 42`（`.747`，8 ms）；`.shots/depth-4-back-media.png` 与 `.shots/depth-2-media.png` 的差异**全部**落在左上角角标区（7,475 px，bbox `x[24-242] y[24-92]`），画面本身逐像素一致
- **AND** 再点一次角标 → `回上一级 hmi-navigation`（`21.222`）→ `正在显示 hmi-navigation | 组件 56`（`.230`，8 ms）；`.shots/depth-5-back-main.png` 与 `.shots/depth-1-main.png` 逐像素 0.00%（含文件大小一致）
- **AND** 回到主界面后 `.back-chip` 消失（桌面 CDP 读到 `null`），`navigate_back` 一律走这条历史栈，不会从二级直接跳主界面

#### Scenario: 预取失败看得见、点角标重试就能补上
- **WHEN** 页面在 `?fit=1&live=1&console=http://127.0.0.1:8787`，用 CDP 拦掉 `*api/hmi/scene*` 再推入 40 号场景（模拟控制台不可达）
- **THEN** 主界面照常渲染；每条失败 `console.warn('[a2ui prefetch] <key> 没能预生成：…')`，角标读作 `子界面 0/5 就绪 · 失败 5 · 点此重试` 且 `disabled === false`（可点）
- **AND** 拦截还在时点一次角标 → 仍然 `失败 5`（只重取失败的那几条）；解除拦截后再点 → `子界面 13/13 就绪`、`disabled === true` —— 重试成功后连二级卡片详情一起补齐
- **AND** 不重试也可以点：点到一张没就绪的屏会现场补取（`ensureScene`），补取再失败才落回就地读数，MUST NOT 出现空白屏

## 已知边界

1. `hmiCatalog` 先展开 `basicCatalog.components` 再加 13 个 `Hmi*`（`demo/src/hmi/hmi-catalog.tsx:535-556`），函数集仍是 `BASIC_FUNCTIONS` —— A2UI 的通用函数（如 formatString）在车机侧同样受限。
2. 没有 JS 桥（没有 `addJavascriptInterface`），WebView 与原生之间只有日志。想让车控指令回到后台，必须新增接口面。
3. `?live=1` 时不预加载示例（避免两个 surface 叠加）；`?example=` 可显式指定。
4. `demo/src/hmi/asset-registry.ts` 是浏览器侧的注册表读取（与 `demo/server/hmi-registry.ts` 是两份实现，规则必须保持一致：bleed、槽位兜底几何）。
5. Android 侧 `StreamClient.kt` 无重连、无 `Last-Event-ID`，`Image` 组件是渐变占位（不拉远程图）；这些都在 `android-demo/README.md:302-308` 记过。
6. 卡片标题在画面上出现两次：卡内是 `/cards/{i}/title`，卡上方 28 px 是热区标签（`HmiHotspot.label = card.title`）。这是 `hmi-slot-assembly` 侧的产出，渲染层如实画出，尚未去重。
7. 渲染层查素材只允许「原 key → 加**当前**变体后缀」这一步（`demo/src/hmi/hmi-catalog.tsx:372`、`:450`），不会借对立变体；跨变体的取舍全部发生在服务端 `resolveAssetKey`，端上拿到的 key 已经是定死的。
8. 变体是 `HmiScreen.props.variant` 决定的，而它来自服务端对**请求文本**的判定：文本里出现 `2d` 就整屏 2D。端上没有「按素材自动换变体」的能力，也不该有。
9. 8 份车机例现在全部出自 `demo/server/gen-example-hmi.ts`：件数 56 / 56 / 59 / 48 / 41 / 38 / 13 / 32，热区 20 / 20 / 20 / 18 / 13 / 13 / 1 / 20，子界面 5 / 5 / 5 / 5 / 0 / 0 / 0 / 5（`42` 是素材陈列场景、`44/45` 两张子界面都指向「媒体 / 电话 / 车辆」，`46` 的 `MODE 整块` 只有 1 个音量热区、没有会开界面的按钮，所以清单为空；按新口径这是「不该硬塞子界面」而不是漏生成；`47` 是 `MODE 整块 可点`：8 个整块挂件 + 20 个部件级热区 + 5 张子界面）。原先手写的 `40_hmi-navigation.json` 与 `41_hmi-navigation-2d.json`（各 9 组件、**0 个热区**，用的就是 `HmiNavInstruction` / `HmiControlBar` 那 8 个整块挂件）已换成部件级快照，旧文件留在 `.bak-examples-4041/examples/`；要看整块挂件的样子请用 `46_hmi-navigation-panel.json`。
10. 同一份画面里「可见字形」与「可点区域」是两个组件：2D 车控栏的 `ctl16 HmiAsset asset=2d-defrost`（`314,1123 40×34`）负责看见，`hot17 HmiHotspot`（`302,1107 66×66`，没有 `asset`）负责点，热区因此带 `hmi-hotspot--zone`（平时看不出边界，开关打开才出现绿框）。热区几何按 3D 条目的 `assetBox` 取，原因写在 `openspec/specs/hmi-slot-assembly/spec.md:98`。
11. 子界面清单是 **组件属性**（`root.childScenes`，`HmiScreen` 规格里登记过，`demo/server/hmi-registry.ts` 的 `HmiScreen` spec `allowedProps`），不是 `updateDataModel` 的数据：`normalizeComponents`（`demo/server/validate.ts:360-418`）会删掉规格外的属性，漏登记就整份清单被剥掉（实测第一版 7 份示例全都没了清单，0 告警）。子界面 id 由端上派生 `<主>#<key>`，服务端不碰 surfaceId。
12. 子界面的导航深度是**两层**（不是无限递归）：主界面 → 一级子界面（车辆 / 媒体 / 电话 / 卡片详情）之间是同级切换；一级子界面自己的卡片区的卡（`select_card`）再下一层到「卡片详情」屏（二级，`<父>#<key>`），二级界面里的清单不再下钻（端上 `fetchScene` 只把一级清单里没有的 key 排进队列，深度上限 2）。理由：`home` / `vehicle` / `media` / `phone` 子界面上的卡是那张屏上特有的局部按钮（内容来自该屏自己的数据），不预生成它就违反「看到就要备好」；再往下没有「被看见的局部按钮」，硬递归会让预取量爆炸（40 号例：5 张一级 + 8 张卡片详情 = 13 张，`route` 是地图所以是 0 张）。`MODE 整块` 这类没有「开界面」热区的场景不生成子界面。
13. 播放器的美术是**画出来的**，不是原稿导出的：Sketch 源文件只有 3D / 2D 两张导航画板，没有播放器画板；注册表里也只有一个 `music` 图标（`32×42`），没有封面 / 播放 / 上一首 / 下一首素材。所以 `composePlayer` 用 `HmiPanel` 的圆角矩形叠黑胶圆、用 `HmiText` 的 `♪` 和 `‹ ▶ ›` 当控件字形，坐标写死在 `demo/server/hmi-composer.ts`。要换成真封面 / 真唱片图，得先在 Sketch 里补一张播放器画板再走 `sketch-tools/export-assets.js`。播放器只有车控栏那几个「开界面」热区，所以它的子界面清单是 3 张（`media / phone / vehicle`）；这三张子界面自己的卡片详情仍会预取，设备上共 9 张（`.shots/mumu-player.png` 角标 `子界面 9/9 就绪`）。


## 勘误与未覆盖行为（2026-12-02 审计快照）

结构性断言（画布缩放、HTTP 素材、非 HMI 整场忽略、13 个 `Hmi*` 组件、预取并发 1 / 深度 2 / 命名 / 历史栈、66 组件与 208/343 等大数字）与实现一致；下面只列**不符与缺写**。

| 项 | 文档说法 | 实际 |
| --- | --- | --- |
| 补取失败的回退 | 「补取也失败才落回就地读数」 | `App.tsx` 的 `.then(id => { if (id) show… })` **没有 else**：`ensureScene` 返回 `null` 时直接返回，`select_card` / `focus_route` 这类就地动作不执行（不空白，但读数不改） |
| 同级切换后的返回目标 | 「从 `#phone` 返回主界面，0.00%」 | 同级切换也入历史栈：主→media→phone 后返回到 **`hmi-navigation#media`**，不是主界面；角标文案仍是「← 返回主界面」（`depth=1`），与「子界面同级」的语义冲突 |
| 「其余 action 只记录」 | 「其余 action 只 `console.log`」 | 另有 8 类内置状态机：`cycle_fan_level` / `raise_temp` / `cycle_volume` / `toggle_route_pause` / `recenter_map` / `zoom_in` / `zoom_out` / `select_card` / `select_poi`；`prev_track` / `next_track` 没有状态机（点了只记录），`toggle_play` 翻 `/state/playing` |
| `open_media` 等写 `/state/<name>` | 「`open_media` / `open_phone` / `exit_navigation` → `write(/state/<name>, true)`」 | 在有 `childScenes` 的主界面上该分支不可达（`matchScene` 先接管并 return）；能写到的是热区 `bind` 的路径（如 `/state/media`），不是字面 `/state/open_media` |
| `MEDIA` 泛化词 | 「退回原型自带曲目」 | 实际是**随机挑一首**（`Math.floor(Math.random()*picks.length)`），同一 prompt 两次可能不同歌名 |
| 预取角标 | 「MUST 是可点按钮」 | `?fit=1&example=40`（无 `?live=1`）时角标根本不渲染，失败不可见、也不能点重试 |
| 素材来源 | 「所有素材来自 `demo/public/hmi/**`」 | 还有 `/units/**`（38 条单元件，36 个 SVG 经 `hmi-units.json` 并入 `HMI_ASSETS`）；208 只是 `hmi/**` 的数。`units` 只进表，渲染路径按 group 取用，**从不被画** |
| `hmiAssetSrc` | 「`asset-registry.ts:116-122` 同理」 | 该函数是死代码（全仓 0 处调用）；真实查找在 `hmi-catalog.tsx` 的 `HmiAsset` + `asset-registry.ts` 的更名兜底（还多一层「全小写匹配」） |
| 重连方式 | 「断线由 EventSource 自身 3 秒重连」 | 代码主动 `close()` + `setTimeout(connect, 3000)` 手动重连（不带 `Last-Event-ID`，旧事件可能丢/重放） |
| 预览台 | （完全未写） | `?preview=1` 或 `window.__A2UI_PREVIEW_MODE__` 时渲染 `HmiPreview`（控制台 iframe 用）：消息源三种（URL `?messages=` / `localStorage a2ui.preview` / `postMessage kind=hmi-preview`），握手 `hmi-preview-ready`，热区动作只 `postMessage({kind:'hmi-preview-action'})` 回控制台；它是**第二条**显示路径，文档「唯一能显示车机画面的路径」不成立 |
| 示例模式默认示例 | （未写） | `?fit=1` 且无 `?example=` 时默认加载 `42_hmi-cockpit-assets.json` |
| 像素差数字 | 13.54% / 0.67% / 0.50% | Pillow 重算：主界面→`#media` **14.70%**、`#media`→`#phone` **0.96%**、卡片详情 **0.686%**、二级回一级 **0.96%**；只有两处 0.00% 成立（`children-1-main` ≡ `children-4-back` ≡ `depth-1-main` ≡ `depth-5-back-main`，二进制相同） |
| 证据图 | 引用 5 张 `.shots` 图 | `crop-route-after.png` / `crop-btn-after.png` / `crop-zoom-after.png` / `crop-progress-after.png` / `original-1.png` **不存在**（只有 `crop-nav-after.png` 与 `original-2d.png`） |
| 证据 id | `ctl16` / `hot17` | 现 `41_hmi-navigation-2d.json` 是 `ctl31`（`2d-defrost`，`314,1123 40×34`）与 `hot32`（`302,1107 66×66`） |
| README 引用 | 「StreamClient 无重连…都在 `android-demo/README.md:302-308`」 | 该区间是目录树与别的限制；README 全文没有 StreamClient 重连/Last-Event-ID 字样（代码本身确实无重连） |
