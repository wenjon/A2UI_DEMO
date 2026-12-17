# A2UI 本地模型 Demo

在官方 A2UI 渲染器上接了一条本地小模型链路，**现在只出车机界面**：
左侧示例列表只剩 HMI 场景（40–49）；「通用界面（Basic Catalog）」那条链路已经删除，没有入口也没有代码。

```text
自然语言
  -> 本地模型（默认 qwen3.8-flash-next @ 127.0.0.1:8090，也可 ollama / flm 的 qwen3.5:4b）
  -> 车机块脚本（SPEED / NAV / POI / CARD …）
  -> 服务端确定性编译（原型 → 槽位 → 部件级组装）
  -> A2UI v0.9 消息
  -> 校验与自动修复
  -> A2uiSurface 渲染
```

## 为什么不让小模型直接输出 A2UI JSON

实测小模型直接生成完整组件树时，容易出现单引号、漏括号、属性丢失、引用不存在的
组件等问题。即使开启 `response_format: json_object`，也只能保证“是 JSON”，不能保证
符合 A2UI 的组件和引用约束。

所以模型只负责理解需求并写少量扁平行（车机块脚本），组件选择、数据绑定、
组件 ID、初始值和 action 结构由服务端生成。最终页面仍然是标准 A2UI v0.9 JSON。

通用界面（Basic Catalog）那套已经**整条下线并删除**：`blocks` / `json` 两档生成模式、语义块编译器、basic 组件校验、44 份官方 basic 示例都不在仓库里了，服务端只剩车机 HMI 一条链路。

## 启动

模型端点、模型名和 Key 统一读仓库根目录的 `config/a2ui.properties`（复制 `config/a2ui.example.properties` 后填写；该文件已 gitignore）。模板默认指向本机 Strata 的 qwen3.8-flash-next @ `127.0.0.1:8090`：

```powershell
# 备用：flm 的 NPU 模型（qwen3.5:4b 已装）
flm serve qwen3.5:4b --port 8000 --host 127.0.0.1 --ctx-len 32768
# 或 ollama：http://127.0.0.1:11434
```

再启动前端：

```powershell
cd demo
npm install
npm run dev
```

打开 http://127.0.0.1:5173 。右上角会显示模型连接状态；输入需求后点击“生成界面”，
或者按 `Ctrl + Enter`。

配置文件键（`config/a2ui.properties`）与环境变量覆盖（环境变量优先）：

| 配置键 | 环境变量 | 模板默认值 | 说明 |
| --- | --- | --- | --- |
| `llm.baseUrl` | `A2UI_LLM_BASE` | `http://127.0.0.1:8090` | OpenAI 兼容接口地址（Strata；ollama 用 `http://127.0.0.1:11434`） |
| `llm.model` | `A2UI_LLM_MODEL` | `qwen3.8-flash-next` | 模型名 |
| `llm.apiKey` | `A2UI_LLM_API_KEY` | 空 | 接口 Key；非空时以 `Authorization: Bearer` 发送 |
| `llm.timeoutMs` | `A2UI_LLM_TIMEOUT_MS` | `180000` | 单次请求超时 |
| `llm.maxTokens` | `A2UI_LLM_MAX_TOKENS` | `1200` | 单次最大输出 token |
| `llm.thinking` | `A2UI_LLM_THINKING` | `false` | 设为 `true` / `1` 时保留思考链（不再传 `enable_thinking=false`） |

## 车机 HMI 模式（拆解 → 槽位 → 组装）

`POST /api/generate` 的 body 只认 `prompt`（旧的 `mode: "hmi"` 字段不再解析）。小模型只写车机上要变的那几行，画面由服务端按素材注册表**组装**出来：

```text
拆解   60 个原稿素材 + 74 个细粒度部件（group:"parts"）→ 注册表 demo/shared/hmi-registry.json（134 条目 + 10 个带 capacity 的槽位）
槽位   需求文本 → 原型（navigation / parking / media / music / climate / arrival）→ 该界面该有哪些槽位、地图画哪些覆盖物
组装   槽位 → HmiAsset + HmiText + HmiHotspot + HmiPanel（root.assembly = "composed"）
```

界面默认由部件拼出来，不再是 8 个烧死文字的整块挂件；`MODE 整块` 可以整条回退到原稿挂件（`root.assembly = "panel"`）。
状态栏、导航卡、路线条、时速表、地图按钮组、缩放控件、路线进度条、底部车控栏，以及地图覆盖物（路线 / POI / 定位标）默认就组装好，模型不用写，只有要改动时才用 `HIDE` / `SHOW` / `CARD` / `ICON` 点名。
某个原型没有的挂件、但块里写了它的数据（例如在「找车位」原型里写 `NAV`），服务端会自动把那个挂件加回并告警；被 `HIDE` 显式摘掉的不加回，只告警说「数据画不出来」。

### 车机语义块

```text
SCREEN 3d|2d|bare|panel|composed [原型名]   视角 / 无挂件 / 组装方式 / 界面原型
MODE 组装|整块                              部件级组装（默认）或回退到 8 个整块挂件
SPEED 数字                                 时速表数字
NAV 距离 动作 路名                           例：NAV 1.2公里后 右转 中山北路
ROUTE 公里 分钟                            路线剩余信息
STATUS 文案                                状态栏时钟（组装时是活字；整块模式在原时钟位置盖一层活字）
POI 名称 [素材名] [x y [宽 高]]              地图兴趣点（中文名会映射到素材 key）
MAP 素材名 [x y 宽 高]                      放注册表里任意素材 / 拆解部件
CONTROL 素材名 [动作名] [文案]               把某个素材变成可点击热区
LABEL 文案 x y [字号]                       在 1920×1200 画布上自己写一行字
HIDE 挂件名                                摘掉一个槽位（例：HIDE 缩放）
SHOW 挂件名                                把原型里没有的槽位加回来（例：SHOW 进度条）
CARD 标题 正文                              在 HUD 区新加一张卡（面板 + 标题 + 正文 + 热区）
ICON 素材名                                 按注册表坐标放一个素材（中文名走别名）
CLIMATE 主驾 24 副驾 26 风量 3 档 内循环      座舱状态写进 /climate（也认「24 度」「3 档」，温度取 14–32）
MEDIA 歌名 艺人 音量 60                      媒体状态写进 /media（音量 0–100）
```

- 别名照旧有效：`VIEW/CANVAS/屏幕→SCREEN`、`时速→SPEED`、`导航→NAV`、`剩余→ROUTE`、`按钮/BUTTON→CONTROL`、`文字/TEXT→LABEL`、`隐藏→HIDE`、`显示→SHOW`、`卡片→CARD`、`图标→ICON`、`组装/LAYOUT→MODE`、`空调/温度/座舱/HVAC→CLIMATE`、`音乐/媒体/电台→MEDIA`；
- 中文控件名有别名：`音量→volume`、`电话→phone`、`音乐→music`、`座椅/主驾→seat-driver`、`副驾→seat-passenger`、`温度→temp-driver`、`风扇→fan-level`、`加热→heater`、`除霜→defrost`、`车型→vehicle-model3`；POI 同理（`停车场→poi-parking-3d`、`商场→poi-mall-3d`、`公园→poi-garden-3d`）；
- 素材名不在注册表里会被换成同类素材并给出 warning，不会渲染出空图；`POI`/`MAP` 给了坐标时，`HmiScreen.hiddenAssets` 会撤掉原位置那份，避免重复绘制；
- `NAV` / `ROUTE` / `SPEED` / `STATUS` 编译成数据绑定（`/nav/road`、`/route/distance`、`/speed`、`/status/text`）加一条 `updateDataModel`，不是把文案硬写进组件；带 `bind` 的热区在 `dataModel.state` 里有初值，点击后端上把状态写回 `surface.dataModel`；
- 模型完全不可用时，回退的仍是一台完整车机（`ok: false`，画面上加一行说明），不会退回网页卡片布局。

### 场景原型（决定槽位和地图覆盖物）

原型由需求文本推断，也可以 `SCREEN <原型名>` 点名。下表是 `node demo/server/hmi-cli.ts --prompt "..."` 的实测：

| 原型 | 关键词别名 | 槽位（不含 map） | 地图覆盖物 | 组件数 |
| --- | --- | --- | --- | --- |
| navigation 导航中 | 导航 / 巡航 / nav / driving | status,nav,route,gauge,buttons,zoom,progress,dash | 不点名（照旧画全部） | 56 |
| parking 找车位 | 停车 / 车位 / parking | status,hud,gauge,buttons,dash | poi-parking-3d, location-halo-3d | 41 |
| media 媒体 | 歌 / 媒体 / 电台 / 收音机 / radio | status,hud,gauge,dash | location-halo-3d | 36 |
| music 音乐播放 | 音乐 / 播放器 / music / player | player,status,dash | 无（整屏底板把地图盖住） | 66 |
| climate 空调 | 空调 / 温度 / 除霜 / 风扇 / 加热 / hvac | status,hud,gauge,dash | location-halo-3d | 36 |
| arrival 即将到达 | 到达 / 终点 / 抵达 / arrival | status,nav,route,gauge,progress,dash | poi-parking-3d, location-halo-3d | 49 |

`music` 的 `player` 槽是整屏播放器（封面 `♪` / 曲目 / 进度 / 播放控制 / 三行播放列表），先用一块 1920×1200 不透明 `HmiPanel` 把地图盖掉；控制热区是 `prev_track / toggle_play / next_track`（就地读数，不换界面），所以播放器没有卡片详情子界面，只有车控栏的 `vehicle / media / phone` 三张（那三张子界面自己的卡片详情仍会预取，设备上共 9 张）。美术是画的、不是原稿导出的，原因见 `openspec/specs/car-screen-rendering/spec.md` 已知边界第 13 条。

`POI` / `MAP` 点名的覆盖物优先于原型默认值，最多 `map` 槽位的 capacity（12）个。

### 槽位与容量（`demo/shared/hmi-registry.json` 的 `slots`）

| 槽位 | rect（x,y,w,h） | capacity | 组装出来的部件 |
| --- | --- | --- | --- |
| status | 120,30,425,49 | 7 | 4 个状态图标 + `/status/text` 活时钟 |
| nav | 120,120,442,192 | 6 | 底板 + 转向图标 + 3 行活文字 + 整卡热区 |
| route | 120,342,442,72 | 8 | 无字底板 + 6 段文字 + 暂停 / 退出热区 |
| gauge | 117,447,106,106 | 4 | 描边底板 + 时速大字 + `KM/H` |
| buttons | 120,585,60,220 | 3 | 按钮组合成图 + 3 个热区（指北针 / 图层 / 回车位置） |
| zoom | 120,840,60,120 | 3 | 缩放合成图 + 放大 / 缩小热区（缩小带 `context.delta`） |
| progress | 1764,120,36,685 | 3 | 进度条 + 「查看全程」热区 |
| dash | 0,1080,1920,120 | 12 | `HmiPanel` 底板 + 11 个控件部件（温度 / 风量是活文字）+ 11 个热区 |
| map | 0,0,1920,1080 | 12 | 地图背景 + `root.mapAssets` 按需覆盖物 |
| hud | 600,140,1060,420 | 6 | `CARD` 卡片：面板 + 标题 + 正文 + `select_card` 热区 |

超容量时编译只告警不崩（`dash 槽位容量 12 已满…`、`地图覆盖物 N 个超过槽位容量 12，已截断`）。

`HmiAsset` / `HmiText` / `HmiHotspot` / `HmiPanel` 是组装用的通用组件：位置尺寸直接取 `demo/shared/hmi-registry.json` 里的 canvasRect 与描边出血。`HmiHotspot` 点击后发标准 A2UI action（`{event:{name,context}}`），在页面底部 Action 回调里能看到；界面右上角的「宽屏预览」按 16:10 显示车机画面，「叠原稿」把 Sketch 原始导出叠在画面上做比对。

## 命令行入口（不用模型也能生成车机界面）

```powershell
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60"
node demo/server/hmi-cli.ts --prompt "空调调到 22 度" --script "CARD 座舱温度 主驾 22 副驾 24"
node demo/server/hmi-cli.ts --prompt "2D 平面地图找车位" --pretty
```

输出 `{ok, archetype, archetypeName, variant, componentCount, slots, mapAssets, warnings, messages}`，
`messages` 里是 `createSurface` / `updateComponents` / `updateDataModel` 三条 v0.9 消息。
控制台后台 `android-demo/server/a2ui_console_server.py`（`127.0.0.1:8787`）就是靠这个入口支持 `surfaceKind:"hmi"`，
经同一个 SSE `/stream` 推给 App；`android-demo/tools/console_push.py --hmi`、`android-demo/tools/hmi_live_viewer.py` 已就绪。
浏览器端订阅：`http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787`。

### 让本地模型写块（`--model`）

加 `--model` 就是完整的「模型写小块 → 服务端编译纠偏」路径：模型只写「这次要变什么」，
`compileHmiBlocks` 负责把块编译成完整 1920×1200 车机画面，模型写坏两次就回退到默认车机画面。

```powershell
node demo/server/hmi-cli.ts --model --prompt "空调调到 26 度，风量 1 档，隐藏时速表"
```

默认读 `config/a2ui.properties`（模板默认是 **`http://127.0.0.1:8090` + `qwen3.8-flash-next`**，OpenAI 兼容 `/v1/chat/completions`）。
可改配置键 `llm.baseUrl` / `llm.model` / `llm.apiKey` / `llm.timeoutMs` / `llm.maxTokens` / `llm.thinking`，或用环境变量
`A2UI_LLM_BASE` / `A2UI_LLM_MODEL` / `A2UI_LLM_API_KEY` / `A2UI_LLM_TIMEOUT_MS` / `A2UI_LLM_MAX_TOKENS` / `A2UI_LLM_THINKING` 覆盖。
ollama（`127.0.0.1:11434`）和 `flm serve qwen3.5:4b`（默认端口 52625）也都接得上。
`--model` 的输出比不带时多了 `provider`（`model:<模型名>` 或 `model→fallback`）、`modelScript`
（模型写了哪几行）、`attempts`（每次尝试耗时与是否通过）、`usage`、`totalMs`。

本机实测（2026-11-21）：

| 模型 | 结果 | 一次耗时 |
| --- | --- | --- |
| `qwen3.8-flash-next`（Strata 8090，思考关闭） | `CLIMATE 主驾 26 副驾 24 风量 1 档 内循环 / HIDE 时速表`、`SCREEN 3d 找车位 / POI 停车场 / CARD 附近停车场 3 处`：语义和块都对 | 0.9–3.4 s |
| `qwen3.8-flash-next`（默认带思考） | 600 token 全花在 `reasoning_content` 上、`content` 空、`finish_reason=length` | 15–21 s |
| `qwen2.5:0.5b`（ollama） | 结构合法但语义会抓错数字（把「剩余 12 公里」写成 `SPEED 12`），刁钻输入会复读刷满 token | 0.4–5 s |
| `qwen3.8:27b`（ollama） | 语义准（`SPEED 88 / ROUTE 12 25`）但慢，且偶尔只写一行 | 43–82 s |
| 模型服务不可用 | 两次尝试各 15ms 失败 → `provider=model→fallback`，仍是完整车机画面（41 件，`HmiScreen`） | 30 ms |

带思考的 Qwen 一定要传 `chat_template_kwargs.enable_thinking=false`，实测同一句从 21 s / 空正文变成 2.2 s / 直接出块；
`llm.ts` 对 `127.0.0.1` 上的服务默认这样传，远端服务不传（怕被拒）。

结论：编译器这半边才是保证；模型只要能把块写出来（哪怕写歪），端上画面就还是车机画面。

## 示例（demo/public/examples）

| 文件 | 内容 |
| --- | --- |
| `40_hmi-navigation.json` / `41_hmi-navigation-2d.json` | 组件级组装（`SCREEN 3d navigation` / `SCREEN 2d navigation`）：56 件 / 20 热区 / 5 张子界面，3D / 2D |
| `42_hmi-cockpit-assets.json` | navigation 组装版：59 件，槽位 status,nav,route,gauge,buttons,zoom,progress,dash，覆盖物 poi-parking-3d, poi-garden-3d |
| `43_hmi-parking.json` | parking 组装版：48 件（含 `SHOW 缩放`、2 张 `CARD`），槽位 status,hud,gauge,buttons,dash,zoom |
| `44_hmi-media.json` | media 组装版：41 件（含 `ICON 商场`），槽位 status,hud,gauge,dash |
| `45_hmi-climate.json` | climate 组装版：38 件（含 `HIDE 时速表`），槽位 status,hud,dash |
| `46_hmi-navigation-panel.json` | `MODE 整块` 对照：13 件，8 个整块挂件 + 活字时钟 + 音量热区 |

`40`–`46` 全部由 `node demo/server/gen-example-hmi.ts` 用同一台编译器生成（7 份 / 311 个组件 / 0 条 warning），每份都带 `updateDataModel`。左侧列表只列 HMI 示例（40–49，10 份）；官方 basic catalog 的 44 份示例随通用界面一起删了。

验证这条链路：

```powershell
node sketch-tools/decompose-artboard.js --verify   # 拆解校验：3D 41 件 / 2D 33 件，漏墨 0
node sketch-tools/gen-hmi-registry.js              # 重建注册表（134 条目 + 10 槽位）
node sketch-tools/sync-demo-assets.js              # 把 SVG（含 parts/）同步到 demo/public/hmi
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60"
node demo/server/hmi-cli.ts --prompt "我要听音乐"   # 整屏播放器（music 原型，66 件）
node demo/server/gen-example-hmi.ts                # 重建示例 40–49 和 manifest.json
node demo/server/selftest-hmi.ts                   # 不依赖模型和浏览器的编译 / 校验自检（应输出「全部通过」）
node sketch-tools/check-hmi-layout.js              # 浏览器实测坐标 vs 注册表坐标（偏差必须为 0）
```

## 局部按钮的子界面（预生成、不展示、点了立刻切）

车机画面上的「换一屏」热区（车控栏的车辆 / 媒体 / 电话、卡片区的卡、导航卡的全程、地图上的退出）在服务端就登记成 `root.childScenes`：`key / label / actions / hotspots / prompt / script`。端上主界面先出，再按清单**串行**（并发 1）`GET /api/hmi/scene?prompt&script` 取回，建好 surface 但只画当前一屏，点按钮时切过去（实测 8–10 ms）。

深度是**两层**：一级子界面（`media / vehicle / phone / card-<i>`）之间是同级切换，一级界面里卡片区的卡再下一层到卡片详情（`<父>#<key>`），二级不再下钻。40 号例因此是 13 张（5 张一级 + 8 张卡片详情）。`music` 播放器没有卡片，只有车控栏的 `vehicle / media / phone` 三张。

动作分档在 `server/hmi-children.ts`：`OPENS_SCREEN`（点了换一屏）与 `IN_PLACE`（就地改读数，含 `toggle_*`、播放器的 `prev_track / next_track`）；两边都没登记的动作名会被自检判 FAIL。

## 后台控制台（`android-demo/server/a2ui_console_server.py`）

`127.0.0.1:8787` 的中枢：`GET /stream` 是长连接（车机页面 `?fit=1&live=1&console=http://127.0.0.1:8787`），发布走 `POST /api/generate {prompt, surfaceKind:'hmi', useModel}`（传 `basic` 会被 400 拒绝） → `POST /api/push {messages}`。车机专用捷径是 `GET /api/hmi/scene?prompt=…&script=…`，返回 `surfaceId="hmi"`、HMI catalog 和完整消息。后台每次生成新起一个 node 进程，所以改了编译器 / 注册表不用重启后台。

车机端（`?fit=1`）只渲染 HMI catalog：如果老调用方还推非 HMI catalog 的消息（通用界面那套已下线，外部脚本可能还在发），`src/App.tsx` 的 `ingest` 会把同一 surfaceId 的消息整场丢掉，画面保持上一屏并显示 `通用场景已忽略 · 非车机界面`。

控制台只出车机界面（固定带 `surfaceKind:"hmi"`），`console_push.py` 默认走车机；`--basic` 只为兼容老脚本保留，后台会直接报「通用界面已下线」。

```powershell
python -u android-demo/tools/console_push.py --hmi --prompt "我要听音乐"   # 生成并推送到车机
python -u android-demo/tools/hmi_live_viewer.py --device 127.0.0.1:16384    # MuMu 上打开实时流页面
```

完整时序、真机日志与截图画面对照见 `docs/hmi-features-and-sim.md` 第 7、8 节。

## 接口

`POST /api/generate`

```json
{
  "prompt": "导航去人民广场，时速 60",
  "mode": "hmi"
}
```

`mode` 只有 `hmi` 一种；不传或传别的值都按 `hmi` 处理（通用界面的 `blocks` / `json` 已删除）。

`GET /api/hmi/assets` 返回素材注册表（`groups` 分组计数 + 每条素材的 key / 分组 / 种类 / 视角 / src / rect / bleed / text），用来核对提示词里给模型的素材表和渲染用的是不是同一份；槽位与容量看 `shared/hmi-registry.json` 的 `slots`（或 `node demo/server/hmi-cli.ts --pretty` 输出里的 `slots` / `mapAssets`）。

返回内容包括：

- `messages`：可直接交给 `MessageProcessor.processMessages()` 的 A2UI v0.9 消息
- `script`：模型实际输出的语义块
- `components` / `data`：编译和校验后的组件与数据模型
- `attempts` / `warnings` / `errors`：重试、自动修复和校验信息
- `totalMs` / `usage`：耗时和 token 统计

`GET /api/health` 用于检查模型服务是否在线。

## 文件

- `server/prompt.ts`：车机模式的提示词和 few-shot
- `server/llm.ts`：模型调用与容错解析
- `server/hmi-registry.ts`：读 `shared/hmi-registry.json`，素材别名解析、坐标补齐、HMI 组件属性表
- `server/hmi-archetypes.ts`：场景原型（navigation / parking / media / music / climate / arrival）、槽位清单与配方、覆盖物
- `server/hmi-composer.ts`：部件级组装（底板 / 拆解部件 / 活文字 / 热区 / 面板），按槽位容量投放；`composePlayer` 画整屏播放器
- `server/hmi-children.ts`：会开界面的动作 → `root.childScenes` 清单，以及动作分档（`OPENS_SCREEN` / `IN_PLACE`）
- `server/hmi-sim.ts`：车辆状态模拟器（预设 / 快照 / 指令），后台 `/api/sim/*` 与示例共用
- `server/hmi-blocks.ts`：车机语义块解析与整套 1920×1200 构图编译（含 `MODE 整块` 回退和兜底画面）
- `server/hmi-cli.ts`：命令行入口，需求文本 → A2UI v0.9 消息（控制台后台的 `surfaceKind:"hmi"` 走这里）
- `server/gen-example-hmi.ts`：用同一台编译器生成示例 40–49 与 `manifest.json`
- `server/selftest-hmi.ts`：离线自检（注册表 / 组装 / 原型 / 槽位开关 / 回退 / 子界面 / 播放器）
- `server/catalog.ts`：组件规格（只有 HMI catalog 一份，`hmi-registry.ts` 是唯一来源）
- `server/validate.ts`：组件白名单、引用/环/必填校验、素材坐标补齐、v0.9 消息生成
- `server/generate.ts`：生成流程、失败重试、回退界面
- `server/plugin.ts`：Vite 中间件接口
- `shared/hmi-registry.json`：素材注册表（生成物，别手改）
- `src/hmi/asset-registry.ts`：渲染端读取同一份注册表
- `src/hmi/hmi-catalog.tsx`：HMI Catalog 组件实现（`HmiScreen` 按需覆盖物、`HmiPanel`、`HmiHotspot` 状态机、`?live=1` EventSource 订阅）
- `src/App.tsx`：生成面板（只出车机 HMI）、渲染、状态与诊断展示

## 限制

- 车机块编译器覆盖注册表里的槽位与原型；要加新场景就先加原型 / 槽位（`hmi-archetypes.ts`），再补提示词与校验。
- 车机模式只能用注册表里已有的 134 个条目（60 个原稿素材 + 74 个拆解部件 + 10 个槽位）；Sketch 里新增素材后跑
  `sketch-tools/decompose-artboard.js` → `sketch-tools/sync-demo-assets.js` → `sketch-tools/gen-hmi-registry.js`，
  提示词、校验、渲染会自动跟上。控件图标（`controls` 组）只导出了 3D 版本，2D 界面的热区沿用同一套，
  2D 自己的拆解部件另有 33 件（3D 41 件）。部件名不跨变体：合成时只查 `<variant>-<name>`，2D 屏缺哪件就空哪格，MUST NOT 拿 3D 部件硬凑。
- 播放器（`music` 原型）是唯一没有原稿画板的界面：Sketch 源文件只有 3D / 2D 两张导航画板，注册表里也只有一个
  `music` 图标，所以封面 / 黑胶盘 / 播放键都是 `HmiPanel` + `HmiText`（`♪`、`‹ ▶ ›`）画的，坐标写死在
  `server/hmi-composer.ts` 的 `composePlayer`。要换真封面图，得先在 Sketch 补画板再走导出。
- 默认组装不再依赖烘死文字的整块：状态栏 / 导航卡 / 路线条 / 车控栏上的文字都是 `HmiText` 活字，随 `updateDataModel` 变。
  只有 `MODE 整块`（以及手写的 `40` / `41` 两份示例）会用到烧死文字的整块挂件，那时 `STATUS` 是在原时钟位置盖一层活字。
- 组件白名单保持封闭，模型不能发明控件。未知组件会被映射或拒绝。
- 4B 的强项是短结构化输出；需求越具体、字段越明确，结果越稳定。
- 当前 demo 面向演示和验证，没有鉴权、限流和持久化。

## 三层解析器（`server/hmi-resolver.ts`）

把 `inventory/resolver/resolve.py` 的三层结构端口到 TS（`resolveIntent` 是 `async`，推理层要 `await` 模型），服务端只依赖 `shared/hmi-resolver.json`（Python 预编译产物）和只读的 `inventory/taskcard-v3.0.json`（卡片名，用来把「用户说的那句话」也当检索键）：

1. **参考库检索**：屏幕名 + 卡片名做 bigram Dice，加「名字整体出现在句子里」的加分（屏幕 +0.45 / 卡片 +0.35）；再叠关键词证据（专属词决定「哪一屏」、同族词只决定「哪一族」，区域词如座椅/后排/主驾不算族证据）。最高分 ≥ 阈值（`thresholds.libHit`）就复用已交付版面。
2. **推理层**（`resolveIntent(text, {llm:true})` 打开；调用方决定默认值——8787 控制台与 5173 生成面板默认开，`/api/hmi/compose` 默认关）：检索不够像时让模型只选 `genre` + 填槽位文案，**版面来源仍是 `fallbackTemplates[genre]`**。模型自己编的屏名（实测会出现「座舱舒适」「空调舒适」）**不能**直接当 `envelope.screen`，否则下游按名字查版面会落空；服务端把它的 `screen_guess` 当锚定线索，在同 genre 的参考库屏幕里挑一屏（排序：专属词命中×3 + 族词命中 + 与 guess/title/subtitle 的 bigram 交集×2，再看 cards、name），`envelope.screen` 一定是库里的真名，`envelope.inferred_name` 里留模型的原话便于排查。
   模板替换是**整棵消息树**扫哨兵：热区按钮的 `label`（文案）和 `action.event.name`（动作名）也带 `⟪…⟫`，只按 `patch` 的 id 改 `text` 会漏掉，
   端上会看到 `⟪actions.0.0⟫` 这种原始占位符；槽位缺口按约定显示 `—`，不编数。
3. **关键词兜底**：都没命中时按 `fallbackKeywords` 选骨架，驻车深度操作在行车中降级成摘要卡（`degraded:true`），版面名固定 `临时版面`。

### `POST /api/hmi/compose` 的三种引擎

```json
{"text": "导航去人民广场", "engine": "resolver", "bind": true,
 "environment": {"gear": "P", "speed": 0, "mode": "parked"}}
```

`environment` 里 `gear` 不是 `P` 或 `speed >= 3`（或显式 `mode:"driving"`）就算行车态；行车态下驻车专属屏会降级成摘要卡、兜底族也只允许 `drivingSafe` 那几族。

- `engine: "resolver"`（默认）：走上面三层。返回 `engine:"resolver"` + `envelope`（`tier / screen / genre / confidence / degraded / ok / components / evidence / reasons / errors`），同时给 `messages` 和 `family / page / title / score` 供老渲染链路用。`ok:false` 也返回 HTTP 200（比如落到 `genre:"none"` 的纯 App 场景），由调用方看 `ok` / `messages`。
- `engine: "legacy"`：原来的六族编排（`inventory/units/intent.py` 出版面 + 覆盖物）一字未改，状态码仍是 200/400/409/422/502；解析器出问题时可整体回滚到这一档。
- `engine: "compare"`：一次请求跑两条链路，返回 `{engine:"compare", resolver:{...}, legacy:{...}, sameScreen}`，`sameScreen` 只做「族级」近似比较（遗留链路给的是族页面名，没有屏名），拿不到时给 `false`，不要当严格对账用。

`bind: true` 时若有预绑定的数据槽位（`with_bind` 的 32 屏，如换电进度、充电主界面、首页卡片），用 `messagesBind` 替换 `messages`，并把 `bind` 映射放在 `envelope.bindings`；没有绑定就照常返回 `messages`。

### 与 Python 对账

```powershell
node demo/server/resolver-parity.ts                      # 默认只跑确定性部分
$env:A2UI_PARITY_LLM='1'; node demo/server/resolver-parity.ts   # 额外实跑推理行（调模型，慢）
```

全量中文明细写 `server/resolver-parity.json`，控制台只打 ASCII 摘要（Windows 控制台中文乱码）：`messagesOk`（每个有消息的屏都过 `server/validate.ts`，0 error）、`assetMissing`（消息里的素材 key 是否都能在 `shared/hmi-registry.json` 解析）、`evalMatch`（对 `build/eval-lib.json`，目标 43/43）、`inferenceRows`（`build/eval.json` 里的推理行：`screen` 必须是 76 屏里的真名且 genre 一致；`A2UI_PARITY_LLM=1` 时再实跑比 tier/screen，模型每次给的 `screen_guess` 不同，锚定换屏属已知非确定性）、`batchMatch`（对 `build/resolve-batch-name.json` / `resolve-batch-desc.json`，各 249 条，目标 100%）。

`demo` 的 `validate.ts` 会把组件 id 归一成 ASCII，而 Python 编译出的 id 含中文和 `/`（`lib-导航-主界面-1`），归一化后 `root.children` 里的原 id 全被认为不可达而移除（是 warning 不是 error）。所以对账脚本除了跑 demo 的完整校验链，还额外用**原始组件**跑了一遍几何闸（`geometryRaw`），两条都 0 error 才算这屏真能渲染。

环境变量：`A2UI_HMI_RESOLVER` 换索引文件（默认 `demo/shared/hmi-resolver.json`），`A2UI_TASKCARD` 换卡片表（默认 `inventory/taskcard-v3.0.json`，缺文件时退化成只用屏名检索）。

**控制台也走这条**：8787 的 `POST /api/generate`（纯自然语言、不带 `sim`）默认先 `node demo/server/hmi-cli.ts --resolver`，
`provider = resolver`、响应带 `resolver{tier,screen,confidence,evidence,reasons}`；控制台还会叠第二层（`--resolver-llm`，模型可用时默认开），
参考库没命中（`tier=fallback` 或空结果）才回落 `--intent` 意图编译。命令行等价物：`node demo/server/hmi-cli.ts --resolver --prompt "空调调到 22 度"`。

**5173 生成面板也走这条**：`POST /api/generate`（`server/plugin.ts`）先 `resolveIntent(prompt, {llm:true})`，
`tier=library / inference` 且消息非空就直接返回库里的屏（`provider:"resolver"`，另带 `resolver{...}` 与 `tier`，
字段和 `GenerateResult` 对齐，前端不用改消息处理），`warnings` 放 `reasons`；`tier=fallback` / 空结果才走原来的模型写块（`generateUi`）。
面板摘要栏显示「第一层 · 参考库命中 / 第二层 · 推理锚定」+ 屏名 + 置信度，「参考库检索（Excel 真值屏）」详情里列层/屏/族/证据/说明。
实测：空调类命中约 50 ms，库里没有的句子走推理 3–9 s（本地 `127.0.0.1:8090`）。
`inventory/resolver/prompts/scene-spec.md` 里新增「先对照用户要什么再选 genre」对照表 + 「slots 必须填齐」，减少推理层选错骨架。

### 多轮上下文（最近 5 轮）

「我选第一个吧」「就它」「换一个」这种回答单看一句是没法解析的，所以加了一层**会话窗口 + 确定性指代解析**（`server/hmi-context.ts`，不调模型）：

- 5173 面板与 8787 控制台都按 `sessionId` 记最近 5 轮（面板存 `sessionStorage`，控制台存 `localStorage`）；每轮存「用户原话 / 层 / 屏名 / genre / 候选 ≤6 项」。
- 候选从 `updateDataModel.value` 的结构化数据取，优先级 `rows` → `options` → `pins` → `bubbles` → `actions`，都没有才用 `HmiText` 几何兜底（屏头/底栏在停止词表里，不会当成可选项）。
- 指代命中时先合成一句完整意图（`导航去「人民广场」` / `把「暮光紫」设到「氛围灯-色轮」`），再走原来的三层解析；`envelope.text` 仍是用户原话，`resolver.context` 里给「窗口轮数 + 选中项 + 上一屏」。
- 窗口非空时，`buildInferenceUser` 会多一段「最近 N 轮 + 候选编号」；窗口为空时提示词与单轮完全一致（所以单句 parity 不受影响）。
- 开关：`A2UI_CONTEXT_TURNS=0` 整体关闭上下文（回到单句行为）；`A2UI_CONTEXT_TTL_MIN` 默认 30 分钟，超时的会话窗口自动清掉。
- 命令行：`node demo/server/hmi-cli.ts --resolver --prompt "我选第一个吧" --history window.json`（文件是 `{"turns":[...]}`，用上一次输出的 `resolver.nextTurn` 拼）。
- 自测：`npm run selftest:context`（候选四类抽取 / 滑窗 / 序号与「换一个」/ 合成句 / resolver 链路）。

### 边界

**布局由 Python 预编译，TS 只做检索。** 76 屏的版面（`messages` / `messagesBind`）和 12 族兜底骨架都来自 `inventory/resolver/export.py` 的产物 `shared/hmi-resolver.json`，TS 侧不画版、不拼坐标、不改文案结构，只做「选哪一屏 + 选哪一族骨架 + 填槽位文字」。改版面要去改 Python 的编译器再重新导出，改检索/兜底策略才动 `hmi-resolver.ts`。对账以 Python 为准：`resolve.py` 的分数、阈值、排序、兜底文案是唯一标准，TS 只允许跟着它改。

