# 增量规格：car-screen-rendering（prefetch-child-screens）

## ADDED Requirements

### Requirement: 会打开另一个界面的热区 MUST 有预生成的子界面；主界面 MUST 先出，子界面 MUST 在后台顺序预取、预生成不展示；子界面自己的卡片详情 MUST 再下一层，返回 MUST 逐级

服务端把「点了会换界面」的热区登记成 `root.childScenes`（清单由 `demo/server/hmi-children.ts` 产出，`demo/server/hmi-blocks.ts:779` 挂到 root；动作分两类：`open_media / open_phone / open_vehicle_menu / select_card / focus_route / exit_navigation` 归 `OPENS_SCREEN`，其余开关 / 调温 / 缩放 / 下一条引导归 `IN_PLACE`）。清单每条带 `key / label / actions / hotspots / prompt / script`，端上据此在**主界面渲染完之后**逐条预取。

端上的时序 MUST 是「主界面先出 → 子界面后台顺序预取」：`demo/src/App.tsx:783` `startPrefetch` 只在 `ingest`（`demo/src/App.tsx:479-539`）与示例加载 / 生成之后被调，一次只跑一条 `fetch(console + '/api/hmi/scene?prompt&script')`（队列 `runQueue` `demo/src/App.tsx:747`，单条 `fetchScene` `demo/src/App.tsx:680`），MUST NOT 并发；同一场戏（同 surfaceId + 同清单）只开一次工（签名 `prefetchRef`），旧场次在飞的请求按代号丢弃。取回的消息 MUST 把 `surfaceId` 改写成子界面自己的 `<父 surfaceId>#<key>`（控制台那条 GET 不带 `--surface`，消息里是默认 `hmi`；改名逻辑 `demo/src/App.tsx:130-144`），再 `processMessages` 建成 surface —— **建成但不显示**。
渲染 MUST 只显示「当前这一屏」（`demo/src/App.tsx` 预览区：`activeId ? surfaces.filter(id === activeId) : surfaces`，`[a2ui view]` 日志在 `demo/src/App.tsx:643`），否则预取回来的子界面会盖在主界面上。
点热区时 MUST 先判「这个热区/动作是不是某个子界面的触发热区」：先查**当前这一屏**自己那份清单（`screensRef`），再退到主界面的一级清单（`demo/src/App.tsx:384`）；已就绪就 `show`（`demo/src/App.tsx:653`）立刻切（实测点按到换屏 8–10 ms），还在预取就等那一条 promise（`pendingRef`）再切，MUST NOT 什么都不发生；子界面上的 `← 返回主界面` / `← 返回上一级` 角标（`.back-chip`，`demo/src/App.css:667`）走 `goBack`（`demo/src/App.tsx:662`）。
子界面之间是**同级**关系：子界面车控栏里再点媒体 / 电话 / 车辆，切到主界面已预取好的另一张（同一个 surface），不再新起一层。
子界面自己的 HUD 卡是另一种局部按钮：服务端编译子界面时同样会给它一份自己的 `root.childScenes`（实测 `home` / `vehicle` / `media` / `phone` 子界面各带 `card-0` / `card-1`，`route` 子界面是地图、没有卡所以是 0 条），端上在**一级子界面之后**继续串行预取这些「只在这一层才出现」的 key（`fetchScene` `demo/src/App.tsx:680-738`，二级 id = `<父 surfaceId>#<key>`，如 `hmi-navigation#media#card-0`），深度上限 2 —— 二级界面里的清单 MUST NOT 再下钻。返回是**逐级**的（历史栈 `historyRef`）：二级回它的一级父界面，一级回主界面；`navigate_back` 与左上角角标同义（角标文案按深度给：一级 `← 返回主界面`、二级 `← 返回上一级`）。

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
- **AND** `#phone` 与 `#media` 逐像素只差 0.67%（同一张地图、同一条车控栏，只有 HUD 卡不同）——这是两张「完整车机画面」而不是浮层
- **AND** 点左上角 `← 返回主界面`（屏幕 `60,26`）→ `[a2ui view] 正在显示 hmi-navigation | 组件 56`；`.shots/children-4-back.png` 与 `.shots/children-1-main.png` 逐像素 0.00%（连文件大小都一样 1,638,352 B，画面完整回到主界面）

#### Scenario: 子界面里的卡片详情是第二层，点了立刻出（MuMu 真机）
- **WHEN** 在 `#media` 这一屏上点 HUD 卡（`hot6`，设计 `600,140 520×150` → 屏幕 `725,161`）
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
