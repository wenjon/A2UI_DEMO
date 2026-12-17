# A2UI 本地环境

## 目录

| 路径 | 说明 |
| --- | --- |
| `a2ui/` | Google A2UI 官方仓库（稀疏检出：catalogs / specification / samples/client/react / typescript） |
| `a2ui/catalogs/basic/v1/catalog.json` | **Basic Catalog v1**（协议 v1.0，当前 main 分支） |
| `a2ui/specification/v0_9/catalogs/basic/catalog.json` | **Basic Catalog v0.9**（npm 0.15.0 渲染器使用这一版） |
| `a2ui/specification/v0_9/catalogs/basic/examples/` | 44 个官方示例消息 |
| `a2ui/specification/v0_9/docs/a2ui_protocol.md` | 协议文档 |
| `demo/` | 本地可运行的 A2UI 画廊（Vite + React + @a2ui/react）；`demo/server/` 是语义块编译链，`demo/shared/hmi-registry.json` 是两端共用的素材注册表 |
| `inventory/hmi-demo/` | 从 Sketch 拆出的 HMI UI 素材（SVG/PNG + manifest + `parts/<3d|2d>/` 细粒度部件 + `parts.json`） |
| `sketch-tools/` | Sketch 解析 / 素材导出 / 画板拆解（`decompose-artboard.js`）/ 注册表生成 / 截图对比脚本 |

## 模型配置

模型 API 地址、模型名和 Key 统一放在 `config/a2ui.properties`（已加入 `.gitignore`，不会提交）。首次使用复制模板并填写自己的 Key：

```powershell
Copy-Item config\a2ui.example.properties config\a2ui.properties
# 编辑 config\a2ui.properties，填写 ark.apiKey / llm.apiKey 等
```

- Android 内置模型：`ark.baseUrl` / `ark.model` / `ark.apiKey`（仍兼容旧的 `android-demo/local.properties` 中的 `arkApiKey`）。
- 控制台 / Node demo 模型：`llm.baseUrl` / `llm.model` / `llm.apiKey` / `llm.timeoutMs` / `llm.maxTokens` / `llm.thinking`。
- 环境变量（`A2UI_ARK_*` / `A2UI_LLM_*`）和命令行参数优先级高于配置文件；`A2UI_CONFIG_FILE` 可指定另一份配置文件。

## 运行画廊

```bash
cd demo
npm run dev
```

打开 http://127.0.0.1:5173

- 左侧列出 10 个 HMI 车机界面示例（6 份原型组装版 + 2 份 `MODE 整块` 对照 + 2 份自由通道样本）；通用界面（Basic Catalog）那 44 份官方示例已下线删除；
- 也可以直接用参数打开某个示例：
  `http://127.0.0.1:5173/?example=42_hmi-cockpit-assets.json&fit=1`
- 页面底部可以查看原始 A2UI JSON 和 Action 回调。
- 顶部输入框可调用模型（端点 / 模型名 / Key 读 `config/a2ui.properties`，模板默认 Strata `qwen3.8-flash-next` @ `127.0.0.1:8090`）把自然语言生成为车机 A2UI 界面（见 `demo/README.md`）。

## demo 的关键代码

- `demo/src/App.tsx`：`MessageProcessor([hmiCatalog])` + `A2uiSurface` 的用法；
- `demo/public/examples/`：官方 v0.9 示例；
- `demo/public/examples/manifest.json`：示例清单。

## HMI 地图导航 Catalog

把 `HMI概念导航Demo.sketch` 拆成了可复用的 UI **部件**，并接成第二套 A2UI Catalog：

- 素材 / 部件：`inventory/hmi-demo/`（SVG/PNG、无字底板、`parts/<3d|2d>/`、`parts.json`、`manifest.json`、说明见该目录 README）
- **素材注册表**：`demo/shared/hmi-registry.json`（由 `node sketch-tools/gen-hmi-registry.js` 从 manifest + SVG + 拆解部件生成）——134 个条目 = 原稿级 60 个素材 + 74 个细粒度部件（`group:"parts"`，3D 41 件 / 2D 33 件），外加 10 个槽位（`status / nav / route / gauge / buttons / zoom / progress / dash / map / hud`，每个都带 `capacity`）
- 组件：`demo/src/hmi/hmi-catalog.tsx`（`HmiScreen`、通用的 `HmiAsset` / `HmiText` / `HmiHotspot` / `HmiPanel`，以及 `MODE 整块` 用的 `HmiNavInstruction` / `HmiRouteInfo` / `HmiSpeedometer` / 状态栏 / 按钮组 / 缩放 / 进度 / 车控栏）
- 样式：`demo/src/hmi/hmi.css`，统一按 1920×1200 设计空间布局、按宽度缩放
- **局部按钮的子界面**：会「换一屏」的热区（车辆 / 媒体 / 电话 / 卡片 / 全程 / 退出）由 `demo/server/hmi-children.ts` 在 `root.childScenes` 里登记，端上主界面出来后再串行预生成、预载入但不显示，点击 8–10 ms 切过去；**深度两层**：子界面自己卡片区的卡再预生成一层「卡片详情」，返回逐级（实测见 `docs/hmi-features-and-sim.md` 第 8 节，口径见 `openspec/specs/car-screen-rendering/spec.md`）
- 示例：`40_hmi-navigation.json`（导航中·部件组装 3D，56 件 / 20 热区 / 5 张子界面）、`41_hmi-navigation-2d.json`（同一份需求的 2D 变体，56 件 / 20 热区 / 5 张子界面）、`42_hmi-cockpit-assets.json`（导航中·组装）、`43_hmi-parking.json`（找车位·组装）、`44_hmi-media.json`（媒体·组装）、`45_hmi-climate.json`（空调·组装）、`46_hmi-navigation-panel.json`（`MODE 整块` 对照，13 件 / 1 热区）、`47_hmi-navigation-panel-tappable.json`（`MODE 整块 可点` 对照，32 件 / 20 热区 / 5 张子界面）、`48_hmi-free-cards.json`（自由通道成功：导航骨架 + 卡片区 4 个自由组件，60 件）、`49_hmi-free-fallback.json`（自由通道失败：整屏回退导航模板 + `root.notice`，56 件）
- 静态资源：`demo/public/hmi/`（含 `/hmi/parts/3d/`、`/hmi/parts/2d/`）

### 拆解 → 槽位 → 组装（默认生成方式）

一份注册表，两端共用，Sketch 里新增素材只要重跑一次生成脚本就能被引用：

```text
HMI概念导航Demo.sketch
  -> sketch-tools/export-assets.js        inventory/hmi-demo/（56 个原稿级素材 + manifest.json）
  -> sketch-tools/decompose-artboard.js   inventory/hmi-demo/parts.json + parts/<3d|2d>/*.svg（74 个细粒度部件）
        └ node sketch-tools/decompose-artboard.js --verify
          拆解校验：3D 41 件 / 2D 33 件；原图可见像素 2,304,000 px、按原稿顺序贴回后漏墨 0 px；每件墨迹填满自身边框 41/41、33/33
  -> sketch-tools/sync-demo-assets.js     demo/public/hmi/（SVG 资源）
  -> sketch-tools/gen-hmi-registry.js     demo/shared/hmi-registry.json
                                            ├─ 服务端 demo/server/hmi-registry.ts：提示词素材表、素材名校验、坐标补齐
                                            └─ 客户端 demo/src/hmi/asset-registry.ts：素材路径、canvasRect、描边出血
  -> demo/server/hmi-archetypes.ts        需求文本 → 场景原型 → 该界面该有哪些槽位、地图画哪些覆盖物、数据模型初值
  -> demo/server/hmi-composer.ts          槽位 → HmiAsset + HmiText + HmiHotspot + HmiPanel（按槽位 rect / capacity 投放）
  -> demo/server/hmi-blocks.ts            语义块 → 整套 1920×1200 构图；`MODE 整块` 时回退原来的 8 个整块挂件
```

注册表里每个素材记录 `key / group / kind / variant / src / rect / bleed / svg / text / slot / hit / context / glyph`（134 条目 = 60 原稿级素材（含 4 个 2D 状态字形与 4 个 2D 地图覆盖物）+ 74 拆解部件）。
渲染位置 = `rect - bleed`，尺寸 = `rect + 2·bleed`，所以描边出血（如时速表 100→106、路线 448→463）不会错位。
`node sketch-tools/check-hmi-layout.js` 会用 CDP 把浏览器里实际渲染的坐标和注册表逐项比对。

界面默认是**部件级组装**（`HmiScreen.assembly = "composed"`）：导航卡 = 底板 + 转向图标 + 3 行活文字 + 整卡热区，
车控栏 = `HmiPanel` 底板 + 11 个控件部件（温度 / 风量是活文字）+ 11 个热区，状态栏 = 4 个图标 + 活时钟文字，
路线条 = 无字底板 + 6 段活文字 + 暂停 / 退出热区。`MODE 整块`（`assembly = "panel"`）保留原稿的 8 个整块挂件，
照原稿外观、可按槽位摘除，作对照和兜底；`MODE 整块 可点` 在此之上再叠一层部件级热区（8 挂件 + 20 热区，示例 47）。

### 场景原型（由需求文本推断）

| 原型 | 关键词 | 槽位（不含 map） | 地图覆盖物 | 组件数 |
| --- | --- | --- | --- | --- |
| navigation 导航中 | 导航 / 巡航 / nav | status,nav,route,gauge,buttons,zoom,progress,dash | 不点名（照旧画全部） | 56 |
| parking 找车位 | 停车 / 车位 / parking | status,hud,gauge,buttons,dash | poi-parking-3d, location-halo-3d | 41 |
| media 媒体 | 歌 / 媒体 / 电台 / 收音机 / radio | status,hud,gauge,dash | location-halo-3d | 36 |
| music 音乐播放 | 音乐 / 播放器 / music / player | player,status,dash | 无（整屏底板把地图盖住） | 66 |
| climate 空调 | 空调 / 温度 / 除霜 / 加热 / hvac | status,hud,gauge,dash | location-halo-3d | 36 |
| arrival 即将到达 | 到达 / 终点 / 抵达 / arrival | status,nav,route,gauge,progress,dash | poi-parking-3d, location-halo-3d | 49 |
| game 游戏 | 游戏 / 打游戏 / 玩一局 / 赛车 / 跑酷 | stage,status,hud,dash | 无 | 57 |
| rest 小憩 | 小憩 / 休息 / 眯一会 / 睡一会 | rest,status,hud,dash | 无 | 50 |
| cluster 仪表 | 仪表盘 / 仪表屏 / 仪表 | stage,status,gauge,hud,dash | 无 | 37 |
| adas 辅助驾驶 | 辅助驾驶 / 自适应巡航 / 车道保持 / 跟车 / acc | status,nav,gauge,hud,dash | location-halo-3d | 42 |

组件数取自 `node demo/server/hmi-cli.ts --prompt "<这句话>"`（`--pretty` 可看完整消息），本轮实测用的十句话是
「导航中」56 / 「找附近的停车场」41 / 「播放电台」36 / 「我要听音乐」66（3D / 2D 件数相同）/ 「座舱温度 主驾 22」36 / 「即将到达」49。
「玩一局赛车游戏，得分 1200」57 / 「小憩 30 分钟」50 / 「仪表盘，D 挡，时速 88」37 / 「自适应巡航跟车 2 格」42。
`music` 是整屏播放器：左侧封面 `♪`、曲目与进度、`上一首 / 播放 / 下一首`、三行播放列表，`player` 槽先用一块 1920×1200 的不透明底板把导航地图盖掉；美术说明见 `openspec/specs/car-screen-rendering/spec.md` 已知边界第 13 条。
`2d` 变体下覆盖物同名替换：`poi-parking-3d → poi-parking-2d`、`poi-mall-3d → poi-mall-2d`、`poi-garden-3d → poi-garden-2d`、`location-halo-3d → location-halo-2d`（停车场 / 商场 / 公园各有自己的 2D 徽章，2D 与 3D 的地图覆盖物各 7 样）。
不变量：一条 `2d` 画面里 `HmiAsset`、`HmiHotspot`、`root.hiddenAssets` 三处引用的素材，注册表 `variant` 必须全是 `2d`；解析不到同变体就明说（「已改用变体替身 …」或「只有 3D 素材…已跳过」），MUST NOT 拿对立变体的图硬凑。
部件名同理不跨变体：合成时只查 `<variant>-<name>`（3D 额外认不带前缀的原稿名），本变体缺这一件时那一格就空着，由调用方给同变体替代底板；换变体只换字形，热区几何逐条不变。

### 意图层（自然语言 → SceneSpec → 画面）

上面那张表是「原型由需求文本推断」。再往前一格是意图层：**一句话或一份外部数据先变成 SceneSpec，再由确定性编译器出组件树**，
模型只做分类与填槽，不画布局，所以同一份输入每次都出同一棵组件树。

```bash
node demo/server/hmi-cli.ts --intent --prompt "小憩 30 分钟，14:30 唤醒" --pretty    # 一句话 → SceneSpec → 画面
node demo/server/hmi-cli.ts --intent --prompt "玩一局赛车游戏，得分 1200" --spec-only # 只看 SceneSpec，不编译组件
node demo/server/hmi-cli.ts --scene-spec-file scene.json                          # 外部系统直接下发 SceneSpec
node demo/server/hmi-cli.ts --intent --facts '{"speed":{"value":500,"unit":"km/h"}}' --prompt "找附近的停车场" # 超范围夹到 300 并告警
```

返回比旧路径多 `sceneSpec` / `intent`（置信度 + 证据链 + warnings）/ `sceneIssues` / `geometry` 四个字段；不带 `--intent` 时字段与以前一致。
控制台车机模式下默认勾选「参考库优先」：纯自然语言先检索 73 屏 Excel 真值屏（`hmi-cli.ts --resolver`），没命中再走第二层 LLM 推理
（`--resolver-llm`，模型可用时默认开，只选 12 类骨架并锚定回库屏），仍不行才回落意图编译；右栏显示参考库层 / 屏名 / 置信度 / 证据
（回落时显示置信度、证据与几何结果）。5173 demo 的生成面板同一条规则（`/api/generate` 先 `resolveIntent`，命中就不调模型写块）。
规则细节见 `openspec/changes/add-scene-intent-layer/specs/scene-intent/spec.md`，
给人看的长文见 `docs/hmi-features-and-sim.md` 第 9 节。

### 槽位容量（`demo/shared/hmi-registry.json` 的 `slots`）

| 槽位 | rect（x,y,w,h） | capacity | 槽位 | rect（x,y,w,h） | capacity |
| --- | --- | --- | --- | --- | --- |
| status | 120,30,425,49 | 7 | progress | 1764,120,36,685 | 3 |
| nav | 120,120,442,192 | 6 | dash | 0,1080,1920,120 | 12 |
| route | 120,342,442,72 | 8 | map | 0,0,1920,1080 | 12 |
| gauge | 117,447,106,106 | 4 | hud | 600,140,1060,420 | 6 |
| buttons | 120,585,60,220 | 3 | zoom | 120,840,60,120 | 3 |

超容量只告警不崩（`dash 槽位容量 12 已满，控件…未放置`、`地图覆盖物 N 个超过槽位容量 12，已截断`）。

### 车机生成模式

现在只有一种模式「车机 HMI」（`POST /api/generate` 只认 `prompt`，旧请求体里的 `mode: "hmi"` 字段已经不再解析）：模型只写导航文案、时速、兴趣点、要点亮的控件，
状态栏、地图覆盖物、按钮组、缩放、进度条、车控栏由服务端按注册表**组装**出来——模型输出很差甚至没跑起来时，画面仍然是完整的 1920×1200 横屏车机。
块语言在 `SCREEN / SPEED / NAV / ROUTE / STATUS / POI / MAP / CONTROL / LABEL` 之外新增了
`HIDE 缩放`、`SHOW 进度条`、`CARD 标题 正文`、`ICON 素材名`、`CLIMATE 主驾 24 风量 3 档`、`MEDIA 歌名 艺人 音量 60`、`MODE 组装|整块`、`SCREEN 2d|3d|bare|panel|composed`、`FREE {json}`（第 17 个块，自由通道）和原型关键词（完整关键字表见 `demo/README.md`）。

不经模型的同一条编译链：

```powershell
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60" [--script "CARD 座舱温度 主驾 22"] [--pretty]
# 输出 {ok, archetype, archetypeName, variant, componentCount, slots, mapAssets, warnings, messages}
# messages 含 createSurface / updateComponents / updateDataModel
```

要真让本地模型写块，加 `--model`（默认读 `config/a2ui.properties` 的 `llm.baseUrl` / `llm.model` / `llm.apiKey`；模板默认是 **Strata qwen3.8-flash-next**：`http://127.0.0.1:8090`，ollama 改成 `http://127.0.0.1:11434`）：

```powershell
node demo/server/hmi-cli.ts --model --prompt "空调调到 26 度，风量 1 档，隐藏时速表"
# 模型写了：CLIMATE 主驾 26 副驾 24 风量 1 档 内循环 / HIDE 时速表 → 33 件画面，936 ms
```

本机实测：`qwen3.8-flash-next` 一次 0.9–3.4 s，`CLIMATE` / `HIDE` / `CARD` 都会正确用；
`qwen2.5:0.5b` 更快但语义会抓错数字、刁钻输入会复读（复读闸去掉重复行，画面仍完整）；`qwen3.8:27b` 准但要 40–80 s；
模型服务没跑时 `provider=model→fallback`，30 ms 出默认车机画面。

控制台后台 `android-demo/server/a2ui_console_server.py`（`127.0.0.1:8787`）支持 `surfaceKind:"hmi"`（内部就是调这个 CLI），
经同一 SSE `/stream` 通道推给 App；参数已固定成车机（通用界面那套已下线），界面上保留「模型写块（本地小模型）」勾选项
（不勾 = 服务端直接组装，行为与之前完全一致）；后台启动参数 `--llm-base` / `--llm-model`，启动横幅会探一次 `/v1/models` 报告模型是否就绪；
推送工具 `android-demo/tools/console_push.py --hmi` / `--hmi-model`、`android-demo/tools/hmi_live_viewer.py`；
浏览器端实时订阅 `http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787`（`/stream` 带 CORS 头，网页 `EventSource` 才连得上）。
详见 `demo/README.md` 与 `android-demo/README.md`。

### 自由通道（`FREE` / `--channel free`）

模板通道接不住「充电等待 / 停车缴费 / 洗车计时」这类没有现成原型的场景，于是加了第二条：**自由通道**。它只接管**卡片区**（`x600 y140 1060×420`，数据在 `data.cards`），骨架挂件（状态栏 / 导航卡 / 路线条 / 时速表 / 按钮组 / 缩放 / 进度条 / 车控栏）一个不动，端上零新增组件。

```powershell
# 显式走自由通道（--channel 只认 free / template，其它值=auto）
node demo/server/hmi-cli.ts --model --channel free --prompt "充完电等 20 分钟，帮我设计一个充电等待的卡片" --pretty
```

- **怎么判断走哪条**：没传 `--channel` 时 `chooseChannel` 自动判定——需求里出现「自定义界面 / 设计一屏 / 全新界面 / 没有现成样式」这类说法，或者 `matchArchetype` 没命中原型（`matched=false`），就走 free；命中原型就走 template。显式指定四个入口都能给：CLI `--channel free|template`、`generateUi(prompt,'hmi',{channel})`、控制台后台的 `POST /api/generate`（`http://127.0.0.1:8787`，body 里带 `channel`；只在 `surfaceKind` 为 `hmi` / `hmi-car` / `car` / `车机` 之一且 `useModel:true` 时真正起作用，其它 `surfaceKind` 忽略）、同一后台的 `GET /api/hmi/scene?channel=free|template`（同样只在模型路径 `<model=1>` 生效）。demo 自己的 Vite 中间件 `/api/generate`（5173）只读 `prompt` / `mode`，没有 `channel`，那条路由恒走自动判定。
- **模型写什么**：一行 `FREE {"elements":[…]}`，整行 JSON、不换行。元素只允许四种原语：`panel`（底板，带 `fill/radius/border/opacity`）、`text`（只写字面量；`{path}` 数据绑定只留给服务端 scene-spec，free prompt 不教模型写 path，字号 16–60）、`asset`（注册表素材 key）、`hotspot`（`action` + 可选 `label` / `bind`；`bind` 只用 `/state/<小写名>`，系统自动补 `false` 初值）。坐标**相对卡片区左上**，按 8 的倍数吸附，四周留 16 px；单块最多 8 个元素。
- **成功的样子**：卡片区出现拼出来的卡（示例 48：底板 +「充电中」+「预计还需 20 分钟」+「开始充电」热区），组件 id 是 `free1..free4`，`root.notice` / `root.fallback` 都不存在；`FREE` 成功时 `data.cards` 不写，骨架卡让位，避免两张卡叠画。
- **失败的样子**：自由层校验不过就重试一次（把失败码拼进 repair prompt），**两次都不过就整屏回退到最接近的原型模板**，并在 `root.notice` 里写一句逐字固定的文案，端上弹 3 秒 toast：**「没识别出这个场景，已用最接近的模板（导航中）」**。原因码在 `root.fallback.codes`（`free_bad_json` / `free_too_many` / `free_out_of_zone` / `free_bad_size` / `free_overlap` / `free_unknown_asset` / `free_bad_action`），只进日志不上屏。
- **两个落盘样本**：`http://127.0.0.1:5173/?example=48_hmi-free-cards.json&fit=1`（成功）与 `?example=49_hmi-free-fallback.json&fit=1`（失败 + toast，3 秒后消失）。
- 回归在自检第 21 节（通道决策、`FREE` 解析/校验/编译、七个错误码、多块「全有或全无」、notice 透传到 messages、48/49 落盘与重编译逐字段一致）。

## 版本说明

- 协议 v1.0 已经进入仓库 main（`catalogs/basic/v1/`），但 **npm 上的 `@a2ui/react@0.15.0` 只提供 v0.8 / v0.9 渲染器**，所以 Demo 用的是 v0.9。
- 等 v1.0 渲染器发布后，只需把 import 从 `@a2ui/react/v0_9` 换成对应版本路径，消息格式差异见两版 catalog 示例。

## 常用命令

```bash
# 更新官方仓库
cd a2ui && git pull

# 类型检查 / 构建
cd demo && npx tsc --noEmit && npx vite build

# 拆解原稿 → 校验 → 重建注册表（Sketch 里加了新素材 / 新画板后按这个顺序跑）
node sketch-tools/export-assets.js                                    # 全量导出；局部重跑必须写明 --merge 或 --replace，否则退出码 1
node sketch-tools/export-assets.js wechat-2d,lock-2d --merge          # 只重跑这两条，manifest 其余条目保留
node sketch-tools/decompose-artboard.js --verify   # 拆解 + 校验：3D 41 件 / 2D 33 件，漏墨必须为 0
node sketch-tools/sync-demo-assets.js                                 # 208 个 SVG → demo/public/hmi
node sketch-tools/gen-hmi-registry.js              # 134 条目 + 10 个带 capacity 的槽位

# 门禁（改完服务端 / 素材 / 文档就跑这四条）
node demo/server/selftest-hmi.ts                    # 22 节 337 条断言 → 全部通过
node sketch-tools/check-asset-variants.mjs          # 10 段 95 条：变体不串画、部件名不跨变体、卡片区正文、墨色
node sketch-tools/check-spec-refs.mjs               # openspec 里每条 file:line 引用必须指得准（数量见脚本输出）
node demo/server/gen-example-hmi.ts                 # 改了 composer / 块编译器 / 子界面清单就重跑示例（10 份 / 459 组件 / 1 告警，40..45 与 48/49 各 5 张子界面）

# 车机场景直接编译成 A2UI 消息（不需要模型）
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60" --pretty

# 重建车机示例 40–49 与 manifest.json / 离线自检 / 素材侧自检 / 浏览器坐标校验
node demo/server/gen-example-hmi.ts                # 改了 composer 或注册表就要重跑
node demo/server/selftest-hmi.ts                   # 应输出「全部通过」
node sketch-tools/check-asset-variants.mjs         # 字形映射 / 变体覆盖物 / 卡片区卡高度 / 浅色底墨色
node sketch-tools/check-hmi-layout.js              # 需要 Vite 在 5173、浏览器开 CDP 9223

# 车机画面推给控制台后台，再显示到 MuMu 模拟器（详见 android-demo/README.md）
# python android-demo/server/a2ui_console_server.py --port 8787
# python android-demo/tools/console_push.py --hmi --prompt "找附近的停车场，时速 60"
# adb reverse tcp:5173 tcp:5173 && adb shell am start -n com.example.a2uidemo/.HmiViewerActivity
```

## App 内语音 + 本地解析（离线模式，2026-12-04）

跟上面的「控制台 + HmiViewerActivity」是两条独立链路；这一段是**单机 App**：语音识别、意图解析、渲染都在模拟器里跑，只有远程 LLM 推理走原生桥（网络）。

```
按住说话 ──► Vosk 离线识别 ──► __a2uiLocal.say(text) ──► 本地引擎
                                                      ├─ 第一层：参考库命中（不联网，~1ms）
                                                      ├─ 第二层：LLM 推理（原生 ArkClient，只回文本）
                                                      └─ 第三层：兜底模板（断网可用）
                                                     → A2UI 消息上屏 → WebView 渲染 1920×1200
```

### 构建 / 安装

```powershell
# 1) 渲染器：构建本地模式产物（相对路径 + shim + JSON 内联）
cd D:\Ai\A2UI\demo
npm run build:local                # vite build + selftest:local-assets

# 2) 同步进 App assets（整包复制 demo/dist）
cd D:\Ai\A2UI\android-demo
node scripts\sync-renderer.mjs

# 3) 语音模型（首次）：下载 vosk-model-small-cn-0.22 并解到 assets，自动补 uuid 标记
node scripts\fetch-vosk-model.mjs

# 4) 模型 API / Key：只写本地 config/a2ui.properties（已 gitignore，不入库）
#    Copy-Item config\a2ui.example.properties config\a2ui.properties
#    填写 ark.apiKey / ark.baseUrl / ark.model
#    （仍兼容旧的 android-demo/local.properties: arkApiKey=...）

# 5) 编译安装（AGP 8.7.3 需要 Gradle ≥ 8.9）
$env:GRADLE_USER_HOME = "D:\Ai\A2UI\.gradle-home"
D:\Ai\A2UI\.tools\gradle-8.9\bin\gradle.bat assembleDebug
& $adb install -r app\build\outputs\apk\debug\app-debug.apk
```

APK 约 93 MB（含 15 MB 渲染器 + 65 MB Vosk 模型）；模型首启解压到 App 外部 files 目录，二次启动直接复用。

### 调试入口（不用麦克风也能验）

```powershell
$adb = "D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe"
# 文字驱动（页面就绪后自动调用 __a2uiLocal.say）
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "搜索附近的餐厅"
# 同进程第二轮（onNewIntent，验上下文指代）
& $adb shell am start -f 0x20000000 -n com.example.a2uidemo/.LocalHmiActivity --es say "第一个"
# 远程模型自检（期望 A2uiArk: self-test ok=true content=收到）
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es testLlm 1
# WAV 离线识别自检（期望 A2uiAsr: wav=搜索 附近 的 餐厅）
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es testWav "a2ui-voice-test.wav"
# 断网降级：把 Ark base 指到不可达地址，推理 4ms 失败 → fallback
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es arkBase "http://127.0.0.1:1" --es say "给我放个烟花看看"
```

状态胶囊在顶部居中显示 `tier · screen · ms`；右上角绿色麦克风是模拟器的录音隐私提示，不是 App UI。

### 已知限制

- MuMu 麦克风要把宿主输入接进来才能真说话；宿主放音不会自动进模拟器麦克风（本次按住说话冒烟只验证到「正在听 → 没听清」链路），**WAV 自检证明识别模型/解码正常**。
- 推理层每轮 1–3 s（关思考的 Ark）；断网/超时直接落兜底，不阻塞库命中路径。
- Key 只在 `BuildConfig` 与本地 `config/a2ui.properties`（该文件已被 `.gitignore` 忽略；发布镜像跳过它、`local.properties`、`*.jks`、`*.keystore`、模型/渲染器产物）；正式交付建议换短时效 Key 或加宿主代理。
