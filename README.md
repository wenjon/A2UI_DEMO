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

## 运行画廊

```bash
cd demo
npm run dev
```

打开 http://127.0.0.1:5173

- 左侧列出 51 个示例（44 个官方 basic catalog + 7 个 HMI 车机界面：2 份手写整块 + 4 份原型组装版 + 1 份 `MODE 整块` 对照），点击即渲染；
- 也可以直接用参数打开某个示例：
  `http://127.0.0.1:5173/?example=05_product-card.json`
- 页面底部可以查看原始 A2UI JSON 和 Action 回调。
- 顶部输入框可调用本地 `qwen3.5:4b` 把自然语言生成为 A2UI 界面（需先启动 `flm serve`，见 `demo/README.md`）。

## demo 的关键代码

- `demo/src/App.tsx`：`MessageProcessor([basicCatalog, hmiCatalog])` + `A2uiSurface` 的用法；
- `demo/public/examples/`：官方 v0.9 示例；
- `demo/public/examples/manifest.json`：示例清单。

## HMI 地图导航 Catalog

把 `HMI概念导航Demo.sketch` 拆成了可复用的 UI **部件**，并接成第二套 A2UI Catalog：

- 素材 / 部件：`inventory/hmi-demo/`（SVG/PNG、无字底板、`parts/<3d|2d>/`、`parts.json`、`manifest.json`、说明见该目录 README）
- **素材注册表**：`demo/shared/hmi-registry.json`（由 `node sketch-tools/gen-hmi-registry.js` 从 manifest + SVG + 拆解部件生成）——134 个条目 = 原稿级 60 个素材 + 74 个细粒度部件（`group:"parts"`，3D 41 件 / 2D 33 件），外加 10 个槽位（`status / nav / route / gauge / buttons / zoom / progress / dash / map / hud`，每个都带 `capacity`）
- 组件：`demo/src/hmi/hmi-catalog.tsx`（`HmiScreen`、通用的 `HmiAsset` / `HmiText` / `HmiHotspot` / `HmiPanel`，以及 `MODE 整块` 用的 `HmiNavInstruction` / `HmiRouteInfo` / `HmiSpeedometer` / 状态栏 / 按钮组 / 缩放 / 进度 / 车控栏）
- 样式：`demo/src/hmi/hmi.css`，统一按 1920×1200 设计空间布局、按宽度缩放
- **局部按钮的子界面**：会「换一屏」的热区（车辆 / 媒体 / 电话 / 卡片 / 全程 / 退出）由 `demo/server/hmi-children.ts` 在 `root.childScenes` 里登记，端上主界面出来后再串行预生成、预载入但不显示，点击 8–10 ms 切过去；**深度两层**：子界面自己的 HUD 卡再预生成一层「卡片详情」，返回逐级（实测见 `docs/hmi-features-and-sim.md` 第 8 节，口径见 `openspec/specs/car-screen-rendering/spec.md`）
- 示例：`40_hmi-navigation.json`（导航中·部件组装 3D，56 件 / 20 热区 / 5 张子界面）、`41_hmi-navigation-2d.json`（同一份需求的 2D 变体，56 件 / 20 热区 / 5 张子界面）、`42_hmi-cockpit-assets.json`（导航中·组装）、`43_hmi-parking.json`（找车位·组装）、`44_hmi-media.json`（媒体·组装）、`45_hmi-climate.json`（空调·组装）、`46_hmi-navigation-panel.json`（`MODE 整块` 对照）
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
照原稿外观、可按槽位摘除，作对照和兜底。

### 场景原型（由需求文本推断）

| 原型 | 关键词 | 槽位（不含 map） | 地图覆盖物 | 组件数 |
| --- | --- | --- | --- | --- |
| navigation 导航中 | 导航 / 巡航 / nav | status,nav,route,gauge,buttons,zoom,progress,dash | 不点名（照旧画全部） | 56 |
| parking 找车位 | 停车 / 车位 / parking | status,hud,gauge,buttons,dash | poi-parking-3d, location-halo-3d | 41 |
| media 媒体 | 歌 / 媒体 / 电台 / 收音机 / radio | status,hud,gauge,dash | location-halo-3d | 36 |
| music 音乐播放 | 音乐 / 播放器 / music / player | player,status,dash | 无（整屏底板把地图盖住） | 66 |
| climate 空调 | 空调 / 温度 / 除霜 / 加热 / hvac | status,hud,gauge,dash | location-halo-3d | 36 |
| arrival 即将到达 | 到达 / 终点 / 抵达 / arrival | status,nav,route,gauge,progress,dash | poi-parking-3d, location-halo-3d | 49 |

组件数取自 `node demo/server/hmi-cli.ts --prompt "<这句话>"`（`--pretty` 可看完整消息），本轮实测用的六句话是
「导航中」56 / 「找附近的停车场」41 / 「播放电台」36 / 「我要听音乐」66（3D / 2D 件数相同）/ 「座舱温度 主驾 22」36 / 「即将到达」49。
`music` 是整屏播放器：左侧封面 `♪`、曲目与进度、`上一首 / 播放 / 下一首`、三行播放列表，`player` 槽先用一块 1920×1200 的不透明底板把导航地图盖掉；美术说明见 `openspec/specs/car-screen-rendering/spec.md` 已知边界第 13 条。
`2d` 变体下覆盖物同名替换：`poi-parking-3d → poi-parking-2d`、`poi-mall-3d → poi-mall-2d`、`poi-garden-3d → poi-garden-2d`、`location-halo-3d → location-halo-2d`（停车场 / 商场 / 公园各有自己的 2D 徽章，2D 与 3D 的地图覆盖物各 7 样）。
不变量：一条 `2d` 画面里 `HmiAsset`、`HmiHotspot`、`root.hiddenAssets` 三处引用的素材，注册表 `variant` 必须全是 `2d`；解析不到同变体就明说（「已改用变体替身 …」或「只有 3D 素材…已跳过」），MUST NOT 拿对立变体的图硬凑。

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

界面第三个模式「车机 HMI」（`POST /api/generate` 的 `mode: "hmi"`）：模型只写导航文案、时速、兴趣点、要点亮的控件，
状态栏、地图覆盖物、按钮组、缩放、进度条、车控栏由服务端按注册表**组装**出来——模型输出很差甚至没跑起来时，画面仍然是完整的 1920×1200 横屏车机。
块语言在 `SCREEN / SPEED / NAV / ROUTE / STATUS / POI / MAP / CONTROL / LABEL` 之外新增了
`HIDE 缩放`、`SHOW 进度条`、`CARD 标题 正文`、`ICON 素材名`、`CLIMATE 主驾 24 风量 3 档`、`MEDIA 歌名 艺人 音量 60`、`MODE 组装|整块`、`SCREEN 2d|3d|bare|panel|composed` 和原型关键词（完整关键字表见 `demo/README.md`）。

不经模型的同一条编译链：

```powershell
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60" [--script "CARD 座舱温度 主驾 22"] [--pretty]
# 输出 {ok, archetype, archetypeName, variant, componentCount, slots, mapAssets, warnings, messages}
# messages 含 createSurface / updateComponents / updateDataModel
```

要真让本地模型写块，加 `--model`（默认就是本机的 **Strata qwen3.8-flash-next**：`http://127.0.0.1:8090`；ollama 用 `http://127.0.0.1:11434`）：

```powershell
node demo/server/hmi-cli.ts --model --prompt "空调调到 26 度，风量 1 档，隐藏时速表"
# 模型写了：CLIMATE 主驾 26 副驾 24 风量 1 档 内循环 / HIDE 时速表 → 33 件画面，936 ms
```

本机实测：`qwen3.8-flash-next` 一次 0.9–3.4 s，`CLIMATE` / `HIDE` / `CARD` 都会正确用；
`qwen2.5:0.5b` 更快但语义会抓错数字、刁钻输入会复读（复读闸去掉重复行，画面仍完整）；`qwen3.8:27b` 准但要 40–80 s；
模型服务没跑时 `provider=model→fallback`，30 ms 出默认车机画面。

控制台后台 `android-demo/server/a2ui_console_server.py`（`127.0.0.1:8787`）支持 `surfaceKind:"hmi"`（内部就是调这个 CLI），
经同一 SSE `/stream` 通道推给 App，前端有「通用界面 / 车机 HMI」切换，车机模式下还有一个「模型写块（本地小模型）」勾选项
（不勾 = 服务端直接组装，行为与之前完全一致）；后台启动参数 `--llm-base` / `--llm-model`，启动横幅会探一次 `/v1/models` 报告模型是否就绪；
推送工具 `android-demo/tools/console_push.py --hmi` / `--hmi-model`、`android-demo/tools/hmi_live_viewer.py`；
浏览器端实时订阅 `http://127.0.0.1:5173/?fit=1&live=1&console=http://127.0.0.1:8787`（`/stream` 带 CORS 头，网页 `EventSource` 才连得上）。
详见 `demo/README.md` 与 `android-demo/README.md`。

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
node demo/server/selftest-hmi.ts                    # 19 节 192 条断言 → 全部通过
node sketch-tools/check-asset-variants.mjs          # 9 段 37 条：变体不串画、部件名不跨变体、HUD 正文、墨色
node sketch-tools/check-spec-refs.mjs               # openspec 里每条 file:line 引用必须指得准（数量见脚本输出）
node demo/server/gen-example-hmi.ts                 # 改了 composer / 块编译器 / 子界面清单就重跑示例（7 份 / 311 组件 / 0 告警，40..45 各 5 张子界面）

# 车机场景直接编译成 A2UI 消息（不需要模型）
node demo/server/hmi-cli.ts --prompt "找附近的停车场，时速 60" --pretty

# 重建车机示例 40–46 与 manifest.json / 离线自检 / 素材侧自检 / 浏览器坐标校验
node demo/server/gen-example-hmi.ts                # 改了 composer 或注册表就要重跑
node demo/server/selftest-hmi.ts                   # 应输出「全部通过」
node sketch-tools/check-asset-variants.mjs         # 字形映射 / 变体覆盖物 / HUD 卡高度 / 浅色底墨色
node sketch-tools/check-hmi-layout.js              # 需要 Vite 在 5173、浏览器开 CDP 9223

# 车机画面推给控制台后台，再显示到 MuMu 模拟器（详见 android-demo/README.md）
# python android-demo/server/a2ui_console_server.py --port 8787
# python android-demo/tools/console_push.py --hmi --prompt "找附近的停车场，时速 60"
# adb reverse tcp:5173 tcp:5173 && adb shell am start -n com.example.a2uidemo/.HmiViewerActivity
```
