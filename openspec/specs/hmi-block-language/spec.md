# 能力：车机块语言与纠偏（hmi-block-language）

## Purpose

块语言是「场景文字 / 模型输出 → 界面」的中间指令集：一行一条指令，编译成槽位部件 + 数据模型。
它存在的理由有两个：模型只需写十几行、不必生成坐标；服务端可以在**同一处**做纠偏（补槽位、改枚举、去重、截断、把模糊中文数字抽成结构化读数）。

主文件：`demo/server/hmi-blocks.ts`（973 行）；自由层在 `demo/server/hmi-freeform.ts`（211 行）
入口辅助：`demo/server/hmi-cli.ts`（把自然语言抽成块）、`demo/server/prompt.ts`（教模型写块）

## 17 个块（`HmiBlockKind`，`hmi-blocks.ts:42-59`）

`SCREEN MODE HIDE SHOW CARD ICON CLIMATE MEDIA SPEED NAV ROUTE STATUS POI MAP CONTROL LABEL FREE`

第 17 个是 `FREE`：载荷是**一整行 JSON**（`FREE {"elements":[…]}`），解析时不做空白切分（`hmi-blocks.ts:236-237` 对 `FREE` 原样保留 `rest`）。它不属于模板通道的骨架，只落在卡片区；`HmiBlockKind` 之外还有 `FREE` 的载荷类型 `FreeElement`（`hmi-freeform.ts:5-9`）。

### 别名表（`ALIASES`，`:96-151`）

生效的是 ASCII 别名：`VIEW/CANVAS→SCREEN`、`TURN/GUIDE→NAV`、`REMAIN/TRIP→ROUTE`、`SPEEDOMETER/GAUGE→SPEED`、`CLOCK/TIME→STATUS`、`MARKER/POINT→POI`、`ASSET/LAYER/IMG→MAP`、`BUTTON/BTN/HOTSPOT→CONTROL`、`TEXT/NOTE/TITLE→LABEL`、`REMOVE→HIDE`、`ADD→SHOW`、`PANEL→CARD`、`LAYOUT/ASSEMBLY→MODE`、`HVAC/AC/TEMP→CLIMATE`、`MUSIC/PLAYER/AUDIO→MEDIA`。`FREE` 没有别名（也没有中文身）：它只有本名一种写法，拼错 `FREEFORM` / `自由层` 都按未知块跳过。

**硬事实**：解析正则要求行首是 `[A-Za-z_]+`（`:204`），所以「导航 …」「空调 …」「卡片 …」这类**中文块名永远解析失败**（告警 `第 N 行无法识别，已跳过`）。
中文只能出现在：`HIDE/SHOW` 的槽位参数（`SLOT_ALIASES`）、素材名（`ASSET_ALIASES` / `POI_NAME_KEYS`）、原型名（`ARCHETYPE_ALIASES`）、以及 `CLIMATE/MEDIA` 的语义关键词里。
中文自然语言到 ASCII 块的转换发生在 `hmi-cli.ts:66-115`（`blocksFromPrompt`），不发生在解析器。

## 每个块写进数据模型的确切位置

| 块 | 参数形式 | 写进 data | 备注 |
| --- | --- | --- | --- |
| `SCREEN` | `2d\|3d\|bare\|panel\|composed\|<原型名>` | — （改 variant / mode / archetype） | `bare` = 只画导航卡+路线条+仪表；`panel` = 整块挂件 |
| `MODE` | `panel\|整块\|整块原稿` 之外一律 `composed` | — | 显式覆盖 `SCREEN` 的 mode |
| `HIDE` / `SHOW` | 槽位名或中文别名 | — | 互斥：`HIDE` 删 shown、`SHOW` 删 hidden；不认识 → 告警列出 9 个可用挂件名 |
| `CARD` | `<标题> <正文…>` | `data.cards[] {title, body, group:'hud'}` | 正文缺省 `'点卡片看详情'`；无标题 → 跳过并告警 |
| `ICON` | `<素材名或别名>` | — | `HmiAsset`，盒取 `assetBox`，槽位取 `entry.slot ?? 'hud'` |
| `SPEED` | `<数字>`（可带单位，先剥非数字） | `data.speed`（number） | 非有限 → 用默认 63 + 告警 |
| `NAV` | `<距离> <动作> <路名…>` | `data.nav {distance,label,road}` | 距离用 `splitAmount` 支持 `268米后 / 1.2公里 / 20 km内` |
| `ROUTE` | `<剩余距离> <剩余时间>` | `data.route {distance,time}`（**字符串原样**） | — |
| `STATUS` | 任意文本 | `data.status.text` | 仅在写了该块时写 |
| `POI` | `<名称> [素材名] [x y [w h]]` | — | 进 `root.mapAssets`（无坐标）或 `root.hiddenAssets` + 独立 `HmiAsset`（有坐标） |
| `MAP` | `<素材名> [x y w h]` | — | 缺省尺寸取素材 rect；有 x/y 则算「移动过的素材」 |
| `CLIMATE` | 温度 / 风量 / 循环方式关键词 | `data.climate {driver,passenger,fan,mode}` | 见下节抽取规则 |
| `MEDIA` | 歌名 / 艺人 / `音量 N` | `data.media {title,artist,volume}` | 见下节 |
| `CONTROL` | `[控件名] [action 名] [数字]` | `data.climate.*` / `data.media.volume`（副作用） | 见下节 |
| `LABEL` | `<文字…> <x> <y> [size]` | — | 生成 `HmiText`，`font:'cn'`，默认 `1400,1000`、size 28 |
| `FREE` | 整行 JSON：`{"zone":"cards","elements":[…]}`（`zone` 可省，恒为卡片区） | 成功时**不写** `data.cards`（卡片区归自由层，骨架卡让位）；失败时照旧写 `CARD`/原型兜底卡 | 元素是四种原语 `panel/text/asset/hotspot`；「全有或全无」，任一 `FREE` 块失败整片丢弃（详见下节） |

## 数据模型装配顺序（`:676-715`）

1. `Object.assign(data, archetype.data())` —— 原型默认打底。
2. `climate` / `media` 浅合并覆盖（块写过的键才覆盖）。
3. 自由层判定：`freeOk = 有 FREE 块且没有 freeformIssues`。`freeOk` 时**跳过**卡片装配（`data.cards` 不写，骨架卡与 `archetypeCards` 都不出场，卡片区整片交给自由层）；否则 `cards.length ? data.cards = cards : archetypeCards(...)`（有 `CARD` 就不兜底）。
4. `data.nav` / `data.route` / `data.speed` **无条件**写入（DEFAULTS 或块值）。
5. `data.status.text` 仅在写了 `STATUS` 时写。

## 自由层（`FREE` 块）

`FREE` 是唯一一个「载荷不是参数、而是一整段 JSON」的块（`demo/server/hmi-blocks.ts:376-400`）：

- **整行 JSON**：`{"zone":"cards","elements":[…]}`；行内不能换行，也不能像别的块那样按空格拆参数。
- **四原语**：每个元素是 `panel / text / asset / hotspot` 之一，编译后分别落到 `HmiPanel / HmiText / HmiAsset / HmiHotspot`（`demo/server/hmi-freeform.ts:5-9` → `:160-210`），端上零新增组件。
- **卡片区**：`zone` 恒为卡片区（`cardsZone()` 取 `hud` 槽 rect = `600,140,1060×420`，`demo/server/hmi-freeform.ts:15-20`）。元素坐标相对卡片区左上，编译时加偏移，并按 8 pt 栅格吸附（`FREE_GRID`）、四周留 16 px 内边距（`FREE_PAD`）。
- **数量**：单块最多 8 个元素（`FREE_MAX_ELEMENTS`）。
- **全有或全无**：多个 `FREE` 块时，只要**任一**块带回失败码，整片自由层丢弃、一个自由组件都不落树（`demo/server/hmi-blocks.ts:397-399` 先收集、`:666-672` 统一落树）。
- **notice / fallback**：失败时 root 上写 `notice:{text}`（逐字「没识别出这个场景，已用最接近的模板（<原型中文名>）」，无时间戳）与 `fallback:{from:'free', codes:[…]}`（`demo/server/hmi-blocks.ts:884-889`）；`HmiCompileResult.fallback` 同时把 codes 回给 generate 层，用来判「free 通道这一轮失败」。
- **七个失败码**：`free_bad_json`（行不是合法 JSON / 结构不对 / 裸 `FREE`）、`free_too_many`（>8 个）、`free_out_of_zone`（吸附后越界或压内边距）、`free_bad_size`（吸附后 w/h ≤ 0、字号不在 16–60、热区 < 44×44）、`free_overlap`（同层重叠 > 25%）、`free_unknown_asset`（素材不在本变体注册表）、`free_bad_action`（动作未登记、`bind` 不是 `/state/…`、text 的 `path` 不是绝对数据路径）。校验顺序固定：结构 → 区域 → 尺寸 → 重叠 → 素材 → 动作。

## 纠偏规则（服务端「修」模型输出的全部动作）

| 情形 | 处理 |
| --- | --- |
| 围栏 / 序号 / 空行 / `#` 注释 | 剥掉（`:184-194`） |
| 未知块名 | 跳过 + 告警 `第 N 行使用了未知块 X，已跳过` |
| 块缺内容 | 跳过 + 告警（`SCREEN` 例外，允许空参数；`FREE` 是另一种例外：空载荷照样进编译层，然后以 `free_bad_json` 整行作废——见上一节） |
| 模型复读 | 按 `kind + 参数` 签名去重，告警 `检测到模型复读：去掉 N 行完全重复的块` |
| 块过多 | `MAX_BLOCKS = 60` 截断，告警 `块数量超过 60 条，已截断 N 行` |
| 数据有值但槽位没开 | `needSlot` 自动加回该槽位（若被 `HIDE` 过则只告警不加回） |
| 原型名不认识 | 用 `navigation` 并告警 |
| 素材名不认识 | `resolveAssetKey` 四级解析，失败则该块跳过并告警 |
| 控件名不认识 | 退到「`controls` 组里第一个未用素材」并告警 `控件“X”没有对应素材，已改用 K` |
| `SPEED` 参数不是数字 | 用默认 63 并告警 |
| `CLIMATE` 读不出温度/风量 | 退回原型默认值并告警 |
| `MEDIA` 读不出歌名/音量 | 退回原型默认值并告警 |
| 温度越界 | clamp 到 14–32（`CONTROL temp-*` 越界时告警） |
| 音量越界 | clamp 到 0–100 |
| `variant` 写错 | `variantFromRequest` 判定：`2d/平面/俯视图` 优先于 `3d/三维/立体`，否则默认 `3d` |

## CLIMATE / MEDIA 的抽取规则（与显式覆盖判定必须同粒度）

`CLIMATE`（`:513-530`）：
- 全局扫 `/(\d{1,2})\s*(?:度|°|℃)?/g` 且 `14 ≤ v ≤ 32` 得到 temps。
- `主驾|驾驶员|左边` 后 0–4 个非数字字符再取数 → `climate.driver = "N°"`；`副驾|乘客|右边` → `passenger`。
- 没有座位词时：temps 首个给 `driver`、末个给 `passenger`。
- `风量|风速` 或 `N 档` → `fan = "N 档"`。
- `mode` 取 `['内循环','外循环','自动','制冷','制热']` 里首个出现的词。

`MEDIA`（`:532-540`）：`音量|volume` 后 0–3 个非数字再取数 → `volume`（clamp 0–100）；其余非数字词中，第一个是 `title`、其余拼成 `artist`。

`CONTROL` 副作用（`:570-582`）：`args.slice(1)` 里第一个 1–3 位数字并入数据模型 —— `temp-driver → climate.driver`、`temp-passenger → climate.passenger`、`fan-level → climate.fan`、`volume → media.volume`。

> 设计结论：`hmi-sim.ts` 的 `explicitFromBlocks` 必须**逐字复刻**这套粒度，否则「用户写了 26 度、画面显示模拟的 24 度」这类覆盖错误会复发（已在本轮修过一次）。

## Requirements

### Requirement: 块编译产物 MUST 全部可渲染，MUST NOT 产出坐标未定义的组件

编译 MUST 只产出 `HmiAsset / HmiText / HmiHotspot / HmiPanel / HmiScreen` 与 `toMessages` 认识的组件；几何 MUST 来自注册表（`assetBox`）或 composer 的槽位 rect，`LABEL` 是唯一允许模型直接给坐标的块。

#### Scenario: 显式坐标会把素材从地图层摘走
- **WHEN** `MAP route-path-3d 300 200` 或 `POI 停车场 500 700`
- **THEN** 该 key 进 `movedAssets`（即 `root.hiddenAssets`），并单独生成带 x/y/width/height 的 `HmiAsset`，避免地图层再画一遍（`:473-474` 的注释即此意）

#### Scenario: 无坐标的覆盖物只在地图层出现一次
- **WHEN** `POI 写字楼`（无坐标、别名表里没有）
- **THEN** key 进 `explicitMapAssets`，最终写进 `root.mapAssets`，容量 12，超出则告警 `地图覆盖物 N 个超过槽位容量 12，已截断`

### Requirement: 兜底路径 MUST 仍是一张合法车机画面

`fallbackHmiComponents(request)`（`:801-820`）MUST 用「零块 + 原型默认」编译，并追加一条 `fallbackNote` 文字（`x 140, y 1000, size 26, color '#FF9C7A'`，文案 `生成结果没有通过校验，已显示默认车机界面。`），同时把它的 id 追加进 `root.children`。

#### Scenario: 模型输出坏掉时端上不黑屏
- **WHEN** 校验失败（`normalizeComponents` 返回 `ok:false`）
- **THEN** `generate.ts:176-189` 用兜底组件，并**无条件**追加 `updateDataModel`，消息仍是 3 条、画面仍是 1920×1200 车机界面

### Requirement: 块数量与行数的口径 MUST 在文档里统一说明

提示词写「最多 8 行」（`demo/server/prompt.ts:29`），解析器允许 60 条（`demo/server/hmi-blocks.ts:189-197`，超限截断并告警见 `:225`、`:246`），卡片区只画 6 张卡（`hud` capacity，`demo/server/hmi-composer.ts:414`、`:427`），校验上限 120 个组件（`demo/server/validate.ts:377-378`）。
四道闸门口径不同 MUST 被视为约定而非 bug，任何一侧收紧 MUST 同步改文档与自检。`FREE` 的 8 个元素是**第五道**独立口径：它按「单个 `FREE` 块」计数（见 `## 已知边界` 第 6 条），与上面四道都不共享名额。

#### Scenario: 模型一次写 10 张卡
- **WHEN** 10 条 `CARD`
- **THEN** 解析层不截断（10 < 60）、`data.cards` 保留 10 条、画面只画 6 张；实测模拟路线另有更严的口径（模拟卡 ≤ 2、总卡 ≤ 3）

### Requirement: 素材解析的结果 MUST 如实反映在告警里，MUST NOT 静默换形或静默跳过

`ICON` / `POI` / `MAP` / `CONTROL` 四个拿素材的块 MUST 先把 `resolveAssetKey` 的 `warning` 推进 `warnings`，再判 `key` 是否存在（`hmi-blocks.ts:385`、`:444`、`:491-492`、`:548`）。两类告警各有固定措辞：
- 走替身：`“X”在 <变体> 画面没有同名素材，已改用变体替身 <key>`
- 无可画孪生：`“X”（<key>）只有 <另一变体> 素材，<当前变体> 画面没有可画的对应图层，已跳过`
块 MUST NOT 因为「至少画出了点什么」就丢掉这两类说明；`warnings` 只用于告知，MUST NOT 参与重试判定（重试只看 `normalizeComponents(...).ok === false`，`demo/server/generate.ts:116-128`；333`）。

#### Scenario: 2D 屏写 POI 停车场用的是自己的 2D 徽章
- **WHEN** `SCREEN 2d` + `POI 停车场 800 400`
- **THEN** 画面画的是 `poi-parking-2d`，`compiled.warnings` 里 MUST NOT 出现「变体替身」，且没有任何 `variant === '3d'` 的素材出现在画面或 `hiddenAssets` 里

#### Scenario: 只有 3D 版本的素材在 2D 屏被明说
- **WHEN** 变体 `2d`，块写 `MAP location-arrow-3d 900 400`
- **THEN** `resolveAssetKey` 返回 `{key: null, warning: '“location-arrow-3d”（location-arrow-3d）只有 3D 素材，2D 画面没有可画的对应图层，已跳过'}`，`compiled.warnings` 里有这条，画面其余部分照常产出
- **AND** 反向同理：3D 屏写 `MAP poi-pin-2d` 得到「只有 2D 素材…已跳过」（`sketch-tools/check-asset-variants.mjs` 两个方向都断言过）

## 已知边界

1. `NAV` 的两段中文写法会丢路名：`args[0]` 含 CJK 且不含数字时按「动作词开头」分支处理，`NAV 进入 世纪大道西辅路` 会退回默认路名（`hmi-blocks.ts:400-404`）。安全写法是三段：`NAV 268 米后 进入 世纪大道西辅路`。
2. `hmi-blocks.ts` 里的死代码：`statusIcons()`（`:262`）、`hmiMessagesHeader()`（`:869`）、`assetEntriesForPrompt()`（`:880`）全库无调用。
3. `archetypeExplicit` 变量被赋值但无人读取（`:300`）；`ctx.states`、`ctx.usedSlots`、`extraIcons[].slot` 同样未被下游消费（`extraIcons` 本身在 `:742` 被消费，只有 `.slot` 这一路没人用）。
4. `data.state` 默认值覆盖所有带 `bind` 的热区（骨架挂件 + `extras` 里的自由层热区都扫）；`CONTROL` 生成的热区没有 `bind`，因此不产生 `/state/*` 条目（`hmi-blocks.ts:563-590`）。
5. 地标类中文词现状：`地标`（→ `poi-pin`）、`万达广场`（→ `poi-mall`）、`山河花园`（→ `poi-garden`）都在别名表里，2D 画面能各自落到对应徽章；3D 画面没有 `poi-pin-3d`，所以 `地标` 在 3D 下仍是「未知素材」告警，只靠原型默认覆盖物兜底。
6. `FREE` 的 8 元素上限是**按块**算的，不是按屏：两个 `FREE` 块各 8 个元素都能通过校验、都能落树（`compileFreeform` 每次只看自己那一批，`demo/server/hmi-freeform.ts:90-92`）。要全局封顶得在 `hmi-blocks.ts` 里累计，M1 没做；现状写多块时靠校验层的 120 组件上限兜底。
7. `FREE` 与模板骨架是两套东西：自由组件只进 `root.children` 的 extras 尾巴并带 `free<N>` id，骨架挂件（状态栏/导航卡/路线条/时速表/按钮组/缩放/进度条/车控栏）一个不动（`demo/server/hmi-blocks.ts:666-672`）；因此「自由通道」不是整屏重绘，只是卡片区被接管。

## 勘误与未覆盖行为（2026-12-02 审计快照）

行号说明：本文档的 `file:line` 引用写于 841 行旧快照，当前 `demo/server/hmi-blocks.ts` 是 973 行（FREE 块 + 子界面清单 + 自由层回退又加了一截）。下表是相对当前代码的偏差，按「会静默画错」优先排列；已标「未复核」的条目没有第二轮核实。

| 项 | 规格说法 | 当前实际 |
| --- | --- | --- |
| `MODE` 与 `SCREEN` 的覆盖顺序 | 「显式覆盖 `SCREEN` 的 mode」 | 两者都是直接赋 `mode`，**后出现的赢**：`MODE panel` + `SCREEN composed` → `assembly:"composed"`，反序才是 `panel` |
| `data.status.text` 的来源 | 「仅在写了 `STATUS` 块时写」 | 原型 `DEFAULT_DATA` 就带 `status:{text:'10:21'}`，零块编译也有 `data.status.text="10:21"`，状态栏照画 `/status/text` |
| 无坐标 `POI` | 「无坐标进 `root.mapAssets`，只在地图层出现一次」 | 无坐标 POI 同时压进 `explicitMapAssets` 与 `extras` 组件：`POI 停车场` 得到 `mapAssets=["poi-parking-3d"]`、`hiddenAssets` 不含该 key，`poi1` 归一化后的框与注册表 rect 完全相同 → **同一位置画两遍** |
| `CONTROL` 第三参数 | 参数表写 `[控件名] [action 名] [数字]` | 第三参数被当成 hotspot 的 `label` 原样输出（`CONTROL temp-driver raise_temp 26` → label=`"26"`）；数字靠 `args.slice(1)` 全文扫描。action 可省略，缺省 `set_<key>`，再经 `sanitizeAction`（非字母数字→`_`） |
| `LABEL` 的 size | 「`[size]` 可选，默认 28」 | size 不可选：4 参且末参是数字时一律当 size。`LABEL 限速 60 800 300` → text=`"限速"`、x=60、y=800、size=300 |
| `CLIMATE` 温度越界 | 「clamp 到 14–32」 | `CLIMATE` **不 clamp**：`CLIMATE 主驾 40` → `"40°"`、无告警；14–32 只用于 `CONTROL temp-*` |
| 单温度写哪一侧 | 「首个给 driver、末个给 passenger」 | 只有一个温度时副驾不写：`CLIMATE 26 度` → driver=`"26°"`，passenger 仍是原型默认 `"22°"`（要求 `temps.length>1`） |
| 2D 屏的 `CONTROL` 副作用 | 「`temp-driver→/climate/driver`、`fan-level→/climate/fan`、`volume→/media/volume`」 | 2D 下四条副作用**全部静默失效**（resolve 得到 `2d-temp-driver` / `2d-volume`，副作用只与裸 key 比较）；3D 正常 |
| `needSlot` 的适用范围 | 「有数据但槽位被 `HIDE` 就告警」 | 只对 `nav` / `route` / `hud` 调；`HIDE 时速表` + `SPEED 30`、`HIDE 状态栏` + `STATUS 10:30` 都不告警、槽位保持关闭 |
| 未知原型 | 「用 `navigation` 并告警」 | 静默忽略：`SCREEN xxx` 不改原型、不告警，`data.search` 仍在 |
| `POI` 素材失败 | 「该块跳过并告警」 | 不跳过：先查 `POI_NAME_KEYS`，再退 map 池（`POI 写字楼` → 告警 + 「已改用 location-arrow-3d」+ 生成 `poi1` + 写 `mapAssets`） |
| `CLIMATE` / `MEDIA` 读不出内容 | 「退回原型默认值并告警」 | 告警用**累积**后的 `climate` / `media` 判空，第二次「读不出」被前一次写入掩盖，也不恢复默认值（`CLIMATE 26 度` 后再 `CLIMATE 有点热` → 无告警、仍 26°） |
| 模型坐标 | 「`LABEL` 是唯一允许模型直接给坐标的块」 | `POI` / `MAP` 也接受模型坐标并写进组件；2 个坐标只写 `x/y`，`w/h` 要 4 个坐标，缺的由 `normalizeComponents` 用注册表 rect 补 |
| 中文块名 | （未写） | `ALIASES` 里 19 条中文别名永远不可达（正则只认 `[A-Za-z_]+`）；`hmi-cli.ts` 的 `BLOCK_WORDS` 会把中文块名行原样传给 parser，必然报「无法识别」——`--prompt "导航 世纪大道"` 直接丢行 |
| `root.hiddenAssets` | 「被模型移动的素材」 | 复用 composer 的 `hiddenAssets`，含**所有被 composer 单独画过的部件**（实测 19 条），不是「移动」清单 |
| `MODE 整块 可点` | （未写） | 第二词 `可点 / tappable / hotspots` 选 `panelHotspots`：整块原稿外观 + 部件级热区叠加 |
| 风量范围 | 规格只写温度/音量 clamp | `CONTROL fan-level` 有 0–9 clamp；`CLIMATE 风量 15 档` 直写 `"15 档"` |
| 提示词与实现的矛盾 | （未写） | `prompt.ts` 只教 `SCREEN [3d|2d]`、`MODE 组装|整块`，漏 bare/panel/composed/可点/HIDE/SHOW；第 205 条写「CONTROL 不能代替 CLIMATE/MEDIA」，而代码里 `CONTROL temp-driver` 会写 `/climate/driver` |
| 「安全写法」示例 | 三段式 `NAV 268 米后 进入 世纪大道西辅路` | 仍丢动作词：`args[0]="268"` 走 else，label=`"米后"`、road=`"进入 世纪大道西辅路"`；只有 `NAV 268米后 进入 …`（无空格）才 label=`"进入"` |

去重签名也偏松：`CARD 标题 正文` 与 `CARD "标题" 正文` 不去重（签名用未 unquote、未合并空白的原文），只有逐字相同才合并。
`energy.regen` 之类「不可达替身分支」见 `hmi-asset-registry` 的勘误。
