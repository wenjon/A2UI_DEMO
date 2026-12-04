# 六族 HMI 单元件与组装

把「外界自然语言意图」稳定落成「符合任务卡场景的车机界面 A2UI JSON」的最小组件集与编译器。
范围：中控横屏 1920×1200；手机 App / 仪表副屏不在本目录。

## 目录

```
inventory/units/
├── make_units.py       # 生成 38 个单元件（结构件 SVG + 主视觉实拍切图 PNG）
├── families.py         # 六族版面声明：坐标 / 单元件 / 文字槽 / 热区 / 默认数据
├── assemble.py         # 编译成 A2UI v0.9 消息 + 预览图 + 覆盖率
├── intent.py           # 文本意图 → 路由到族 → 抽数值 → 产出 JSON
├── make_registry.py    # units.json → demo/shared/hmi-units.json（端上素材表）
├── check_messages.ts   # 用 demo 的两道闸（结构 + 几何）校验六族产物
├── units.json          # 单元件清单（key / 尺寸 / 来源 / 切图 rect）
├── structural/*.svg    # 36 个结构件
├── hero/*.png          # 2 张主视觉实拍切图（圆角遮罩已烘进 PNG）
├── preview/            # 六族 1:1 预览 + 接触表
└── out/                # intent 产物（JSON + 按意图改数后的预览）
```

## 单元件（38）

- 底板与骨架：`screen-base`（整屏底板，盖住 HmiScreen 自带地图）、`panel-base`、`header-bar`、`section-label`、`divider`
- 容器：`tile`、`tile-active`、`stat-block`、`list-row`、`list-thumb`、`timeline-item`
- 控件：`seg-2/3/4`、`toggle-on/off`、`slider`、`knob`、`btn-primary`、`btn-ghost`、`chip`、`status-pill`
- 流程与图表：`step-node-on/off`、`step-line`、`battery-ring`、`chart-grid`、`spark-area`、`bar-pair`
- 常驻壳：`status-strip`、`nav-rail`、`nav-active`、`dock`、`map-underlay`
- 语音：`voice-orb`
- 主视觉（实拍切图）：`hero-seat`（座椅 3D 页，720×415）、`hero-vehicle`（3D 车模页，720×298）

所有结构件都是透明底矢量，颜色走令牌：底色 `#0E1626`、描边 `#2B3A55`、主文字 `#E8EEF8`、次文字 `#9FB0C8`、主强调 `#36E0C8`、次强调 `#4A8DFF`。
坐标落在 1920×1200 设计空间；端上 `HmiAsset` 直接用 `x/y/width/height` 覆盖，不依赖注册表原坐标。

## 六族版面

| 族 | 卡片数 | 组成 | 数据根 |
| --- | --- | --- | --- |
| 座椅 seat | 39 | hero-seat + 6 瓦片 + seg-3 + slider + 2 toggle + 2 stat | `/seat/*` |
| 空间 space | 34 | hero-vehicle + 4 stat + seg-2 + 2 list-row | `/space/*` |
| 守卫 guard | 21 | status-pill + 2 缩略 + 3 list-row + 2 按钮 + 2 说明行 | `/guard/*` |
| 语音 voice | 17 | voice-orb + 对话文字 + 4 瓦片 + 2 toggle | `/voice/*` |
| 换电 swap | 14 | battery-ring + 3 节点 + 2 连线 + 站点卡 + 2 stat + 2 按钮 | `/swap/*` |
| 行程 trip | 11 | chart-grid + spark-area + 3 stat + 3 list-row + bar-pair | `/trip/*` |
| 座椅面板 seat-panel | 39 | 壳 + 3 张浮卡 + 右侧 1040×980 面板 | `/seat/*` |
| 空间面板 space-panel | 34 | 主视觉 + 4 统计 + 分段 + 列表行 | `/space/*` |
| 守卫面板 guard-panel | 21 | 状态胶囊 + 2 缩略 + 3 事件行 + 2 按钮 | `/guard/*` |
| 语音面板 voice-panel | 17 | 语音球 + 对话 + 4 瓦片 + 开关 | `/voice/*` |
| 换电面板 swap-panel | 14 | 电池环 + 流程 + 站点卡 + 2 统计 | `/swap/*` |
| 行程面板 trip-panel | 11 | 能耗曲线 + 3 统计 + 3 历史行 | `/trip/*` |

**形态**：默认是「面板态」——整屏 1920×1200 里，状态栏 56、导航轨 88、底栏 104 常驻，地图常驻，功能只占右侧一块 1040×980 面板；六族各有一版（``seat-panel`` / ``space-panel`` / ``guard-panel`` / ``voice-panel`` / ``swap-panel`` / ``trip-panel``），导航轨用 ``nav-active`` 标出当前页。原来的满屏构图保留为「驻车全屏态」（副标题带「· 驻车全屏」），只在驻车时接管整屏。``intent.py`` 默认出面板态，加 ``--full`` 出满屏态。

数字全部走数据绑定（`HmiText.text = {path: "/seat/recline"}`），不写死在组件里；
按钮/瓦片/列表行有热区（≥44×44），动作名形如 `seat.recline.set`，需要开关高亮的带 `bind`。


## 排版规则：控件内文字必须算居中

`HmiText` 没有 `valign`，渲染时固定 `height = round(size * 1.3)`、`top = y`。所以控件里的文字不能手写 y，必须由布局侧算：

```python
def label(x, y, w, h, txt, size, ...):
    off = round((h - round(size * 1.3)) / 2)
    return text(x, y + off, size, txt=txt, align="center", width=w, ...)
```

- 垂直：`y = 控件top + (控件高 - 1.3×字号) / 2`；
- 水平：`x = 控件left`、`width = 控件宽`、`align = "center"`；
- 按钮（`btn`）、底栏胶囊、分段控件、状态胶囊都走 `label()`；手写 y 会偏 3–5px（底栏曾偏低 4px）。


## 网页编排台（demo/studio.html）

起 `npm run dev` 后打开 <http://localhost:5173/studio.html>：左边填「挡位 / 车速 / 时间 + 一句话」，右边出**预览图 + 三条 A2UI 消息 + 校验结果**。

接口：`POST /api/hmi/compose`

```json
{
  "text": "副驾靠背调到 110 度，打开通风",
  "environment": {"gear": "P", "speed": 0, "time": "12-01 21:20 · 车内 24°C"}
}
```

返回：`family` / `page` / `score` / `overrides` / `messages`（createSurface + updateComponents + updateDataModel）/ `validation`（结构闸+几何闸）/ `preview`（PNG data URL）。

- 环境不参与闭集路由，只做**安全闸**：`gear != P` 或 `speed >= 3` 视为行车，只放行 `voice` / `trip`，其余返回 `409 + gated`（不硬拼界面）；
- 与 `/api/generate` 的区别：这条链路是**确定性**的（关键词/字符 bigram → 族 → 族版面 → 编译），不调 LLM，同样的输入永远同样的 JSON；
- 子进程默认用 DSH 自带的 python，可用 `A2UI_PYTHON` 覆盖。

## 用法

```bash
py inventory/units/make_units.py       # 重新生成单元件（改了 SVG/切图 rect 才需要）
py inventory/units/make_registry.py    # 同步端上素材表
py inventory/units/assemble.py         # 六族消息 + 预览 + coverage.json
node inventory/units/check_messages.ts # 结构闸 + 几何闸（6/6）
py inventory/units/intent.py --audit   # 136 张卡的名字回测路由
py inventory/units/intent.py "副驾靠背调到 110 度，打开通风" --slug=seat-110 --preview
```

`intent.py` 的产物是三条标准消息：

1. `createSurface`（catalogId = HMI catalog）
2. `updateComponents`（HmiScreen 根 + HmiAsset/HmiText/HmiHotspot 子节点）
3. `updateDataModel`（族数据模型，数字与文案都在这里）

## 校验结果

- 12 个版面（6 面板 + 6 满屏）：demo 的 `normalizeComponents` + `validateGeometry` 全部通过（12/12，0 error / 0 warning）。
- 覆盖率：`coverage.json` 记录 6 族覆盖 136 / 249 张任务卡（54.6%）；其余族（导航/空调/智驾等）沿用已有 11 个 archetype。
- 路由回测：136 张卡按名字回测 134 命中（98.5% → `routing-audit.json`）；2 个失败是「后排储物触手可及」这类跨族措辞，被字面相似拉去座椅，属预期歧义。
- demo 侧改动：`demo/shared/hmi-units.json`（38 条单元件）、端/服务端注册表合并、`npm run selftest:hmi` 全部通过、`npm run typecheck` 通过。

## 已知限制（如实记录）

1. `battery-ring` 是静态矢量：换电页数值改 `%` 时，环的弧长不跟着变，只有中间数字是绑定的。要做成真环需要按 SOC 生成路径。
2. 主视觉只有座椅与车模两张实拍；守卫/换电/语音/行程全部矢量，避免带水印的原图（如 bilibili 水印的守卫直播截图）。
3. 座椅「主驾/副驾/后排」分段控件的高亮位置是视觉固定的，点击会写 `zone`，但高亮不随 `zone` 重绘（需要段控绑定）。
4. 手机 App（7 张卡）与仪表（7 张卡）的族不在本目录；App 卡片走独立 surface。
5. 面板态六族都有（`seat-panel` … `trip-panel`）：此前「只有座椅做了面板态」的说法已过期。
6. 预览图是用同一套坐标的 HTML 渲染，不是 React 客户端截图；但消息本身过了 demo 的真实校验器，组件坐标与渲染器 `hmiAssetBox` 口径一致。

