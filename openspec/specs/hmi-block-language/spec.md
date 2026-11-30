# 能力：车机块语言与纠偏（hmi-block-language）

## Purpose

块语言是「场景文字 / 模型输出 → 界面」的中间指令集：一行一条指令，编译成槽位部件 + 数据模型。
它存在的理由有两个：模型只需写十几行、不必生成坐标；服务端可以在**同一处**做纠偏（补槽位、改枚举、去重、截断、把模糊中文数字抽成结构化读数）。

主文件：`demo/server/hmi-blocks.ts`（841 行）
入口辅助：`demo/server/hmi-cli.ts`（把自然语言抽成块）、`demo/server/prompt.ts`（教模型写块）

## 16 个块（`HmiBlockKind`，`hmi-blocks.ts:38-54`）

`SCREEN MODE HIDE SHOW CARD ICON CLIMATE MEDIA SPEED NAV ROUTE STATUS POI MAP CONTROL LABEL`

### 别名表（`ALIASES`，`:88-143`）

生效的是 ASCII 别名：`VIEW/CANVAS→SCREEN`、`TURN/GUIDE→NAV`、`REMAIN/TRIP→ROUTE`、`SPEEDOMETER/GAUGE→SPEED`、`CLOCK/TIME→STATUS`、`MARKER/POINT→POI`、`ASSET/LAYER/IMG→MAP`、`BUTTON/BTN/HOTSPOT→CONTROL`、`TEXT/NOTE/TITLE→LABEL`、`REMOVE→HIDE`、`ADD→SHOW`、`PANEL→CARD`、`LAYOUT/ASSEMBLY→MODE`、`HVAC/AC/TEMP→CLIMATE`、`MUSIC/PLAYER/AUDIO→MEDIA`。

**硬事实**：解析正则要求行首是 `[A-Za-z_]+`（`:196`），所以「导航 …」「空调 …」「卡片 …」这类**中文块名永远解析失败**（告警 `第 N 行无法识别，已跳过`）。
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

## 数据模型装配顺序（`:612-626`）

1. `Object.assign(data, archetype.data())` —— 原型默认打底。
2. `climate` / `media` 浅合并覆盖（块写过的键才覆盖）。
3. `cards.length ? data.cards = cards : archetypeCards(...)` —— 有 `CARD` 就不兜底。
4. `data.nav` / `data.route` / `data.speed` **无条件**写入（DEFAULTS 或块值）。
5. `data.status.text` 仅在写了 `STATUS` 时写。

## 纠偏规则（服务端「修」模型输出的全部动作）

| 情形 | 处理 |
| --- | --- |
| 围栏 / 序号 / 空行 / `#` 注释 | 剥掉（`:184-194`） |
| 未知块名 | 跳过 + 告警 `第 N 行使用了未知块 X，已跳过` |
| 块缺内容 | 跳过 + 告警（`SCREEN` 例外，允许空参数） |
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
- **WHEN** `POI 万达广场`（无坐标）
- **THEN** key 进 `explicitMapAssets`，最终写进 `root.mapAssets`，容量 12，超出则告警 `地图覆盖物 N 个超过槽位容量 12，已截断`

### Requirement: 兜底路径 MUST 仍是一张合法车机画面

`fallbackHmiComponents(request)`（`:801-820`）MUST 用「零块 + 原型默认」编译，并追加一条 `fallbackNote` 文字（`x 140, y 1000, size 26, color '#FF9C7A'`，文案 `生成结果没有通过校验，已显示默认车机界面。`），同时把它的 id 追加进 `root.children`。

#### Scenario: 模型输出坏掉时端上不黑屏
- **WHEN** 校验失败（`normalizeComponents` 返回 `ok:false`）
- **THEN** `generate.ts:370-375` 用兜底组件，并**无条件**追加 `updateDataModel`，消息仍是 3 条、画面仍是 1920×1200 车机界面

### Requirement: 块数量与行数的口径 MUST 在文档里统一说明

提示词写「最多 8 行」（`demo/server/prompt.ts:177`），解析器允许 60 条（`demo/server/hmi-blocks.ts:190`，超限截断并告警见 `:216`、`:235`），HUD 只画 6 张卡（`hud` capacity，`demo/server/hmi-composer.ts:414`、`:427`），校验上限 120 个组件（`demo/server/validate.ts:377-378`）。
四道闸门口径不同 MUST 被视为约定而非 bug，任何一侧收紧 MUST 同步改文档与自检。

#### Scenario: 模型一次写 10 张卡
- **WHEN** 10 条 `CARD`
- **THEN** 解析层不截断（10 < 60）、`data.cards` 保留 10 条、画面只画 6 张；实测模拟路线另有更严的口径（模拟卡 ≤ 2、总卡 ≤ 3）

### Requirement: 素材解析的结果 MUST 如实反映在告警里，MUST NOT 静默换形或静默跳过

`ICON` / `POI` / `MAP` / `CONTROL` 四个拿素材的块 MUST 先把 `resolveAssetKey` 的 `warning` 推进 `warnings`，再判 `key` 是否存在（`hmi-blocks.ts:385`、`:444`、`:491-492`、`:548`）。两类告警各有固定措辞：
- 走替身：`“X”在 <变体> 画面没有同名素材，已改用变体替身 <key>`
- 无可画孪生：`“X”（<key>）只有 <另一变体> 素材，<当前变体> 画面没有可画的对应图层，已跳过`
块 MUST NOT 因为「至少画出了点什么」就丢掉这两类说明；`warnings` 只用于告知，MUST NOT 参与重试判定（重试只看 `compileHmiResult.ok === false` 或 `normalizeComponents(...).errors` 非空，`demo/server/generate.ts:320-333`）。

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
4. `data.state` 默认值只覆盖 composed 模式下带 `bind` 的热区；`CONTROL` 生成的热区没有 `bind`，因此不产生 `/state/*` 条目（`hmi-blocks.ts:563-590`）。
5. 地标类中文词（`地标`、`万达广场`）没进 `ASSET_ALIASES`，`POI 地标` 会给出「未知素材」告警，只靠原型默认覆盖物兜底。
