# 能力：六族界面（hmi-families）

## Purpose

把「249 张任务卡里现有的 11 个原型盖不住的那 136 张」落成能上屏的界面：座椅 / 空间 / 守卫 /
语音 / 换电 / 行程六族，各自拆成**单元件**（面板、瓦片、列表行、步骤条、主视觉）按画布坐标组装，
数字全部走数据绑定，输入一句话就能确定性编译成 A2UI v0.9 三条消息。

它和 `hmi-archetypes` 的分工：原型答「一类场景该开哪些槽位」，六族答「这一族的面板长什么样、
用哪些单元件」；六族走的是**自己的版面声明 + Python 编译器**，不经过 composer 的槽位组装。

主文件：
- 版面声明 `inventory/units/families.py`（面板态在 `panels.py`）
- 编译 `inventory/units/assemble.py`，产物落在 `demo/shared/families/*.json`（12 份，每份 3 条消息）
- 意图路由 `inventory/units/intent.py`
- 端上素材 `demo/shared/hmi-units.json`（38 条）+ `demo/public/units/`（38 个文件）
- 服务端出口 `demo/server/plugin.ts`（`POST /api/hmi/compose`，`:92`）

## 术语

| 术语 | 出处 |
| --- | --- |
| 单元件 / unit | `inventory/units/units.json`：`key / name / group / kind / src / rect`，38 条（36 vector + 2 photo） |
| 版面 / page | `families.py:81` 的 `FAMILIES` 字典，12 个键（6 满屏 + 6 `-panel`） |
| 族 / family | `seat / space / guard / voice / swap / trip`，数据根 `/seat/*`…`/trip/*` |
| 面板态 | 整屏 1920×1200：状态栏 56、导航轨 88、底栏 104 常驻，功能面板 1040×980 浮在右侧 |
| 满屏态 | 驻车 takeover，同样的单元件铺满整屏（`intent.py --full`） |
| `overrides` | 意图抽出来的改值（如 `{"zone":"副驾","recline":"110°"}`），编译时并进数据模型 |
| `coverage.json` | 六族覆盖率台账（`total_cards / covered_cards / covered_rate / families / errors / warnings`） |

## 十二个版面（实测导出）

| page | 族 | 组件数 | 其中 HmiAsset / HmiText / HmiHotspot | 最小热区 |
| --- | --- | --- | --- | --- |
| `seat` | 座椅 | 64 | 15 / 37 / 11 | 48 |
| `seat-panel` | 座椅 | 81 | 25 / 46 / 9 | 48 |
| `space` | 空间 | 41 | 11 / 25 / 4 | 64 |
| `space-panel` | 空间 | 68 | 23 / 38 / 6 | 48 |
| `guard` | 守卫 | 41 | 11 / 25 / 4 | 64 |
| `guard-panel` | 守卫 | 62 | 21 / 35 / 5 | 48 |
| `voice` | 语音 | 35 | 8 / 20 / 6 | 48 |
| `voice-panel` | 语音 | 69 | 20 / 39 / 9 | 48 |
| `swap` | 换电 | 44 | 14 / 24 / 5 | 64 |
| `swap-panel` | 换电 | 72 | 26 / 40 / 5 | 48 |
| `trip` | 行程 | 33 | 10 / 20 / 2 | 120 |
| `trip-panel` | 行程 | 62 | 21 / 37 / 3 | 48 |

每份产物都只有三条消息（`createSurface` → `updateComponents` → `updateDataModel`），
`surfaceId` 为 `fam-<page>`（实测 `fam-seat-panel` / `fam-trip` …），`catalogId` 取共享 HMI catalog。
`root` 是 `HmiScreen`，子节点 id 形如 `seat-panel-1…81`。

## Requirements

### Requirement: 六族 MUST 用版面声明 + 单元件组装，MUST NOT 在代码里写死整块

每个版面 MUST 只声明「坐标 + 用哪个单元件 + 文字槽 + 热区 + 默认数据」（`families.py` / `panels.py`），
编译由 `assemble.py` 统一完成。新增一族 MUST 只是往 `FAMILIES` 加一条声明，不改编译器。

#### Scenario: 十二份产物同源
- **WHEN** `py inventory/units/assemble.py`
- **THEN** `demo/shared/families/` 下 12 个 JSON 全部更新，每个 3 条消息，组件数如「十二个版面」表（实测 `seat-panel` 81 / `trip` 33）

#### Scenario: 单元件表是唯一素材来源
- **WHEN** 单元件 `key` 不在 `units.json` 里
- **THEN** 编译器 MUST 报错（`assemble.py` 按名引用 `units.json`，没有静默跳过分支）

### Requirement: 默认 MUST 出面板态，满屏稿只在驻车 takeover

`intent.py` 不带参数时 MUST 选 `<family>-panel`；带 `--full` 时 MUST 选满屏稿。
面板态 MUST 保留常驻壳（`status-strip` / `nav-rail` / `nav-active` / `dock` / `map-underlay`），
功能面板 MUST 是 1040×980 的右侧浮层，不得压住状态栏与底栏。

#### Scenario: 座椅面板态
- **WHEN** `py inventory/units/intent.py "副驾靠背调到 110 度，打开通风" --slug=probe-seat`
- **THEN** `page=seat-panel`、`components=81`、产物 `inventory/units/out/probe-seat.json`（实测 81 个组件、9 个热区、`overrides={"zone":"副驾","recline":"110°"}`）

### Requirement: 数字 MUST 走数据绑定，产物 MUST 过 demo 的两道闸

版面里的数字 MUST 只写成 `{"path":"/seat/recline"}` 这类绑定，MUST NOT 把读数烘进 `HmiText.text` 字面量；
编译完的组件表 MUST 同时通过 `normalizeComponents`（结构闸）与 `validateGeometry`（几何闸）。

#### Scenario: 十二份全过闸
- **WHEN** `node inventory/units/check_messages.ts`
- **THEN** 12 个版面 MUST 全部 `ok`，0 error / 0 warning（实测 12/12）

#### Scenario: 控件文字必须算居中
- **WHEN** 按钮 / 分段 / 状态胶囊里的文字要垂直居中
- **THEN** MUST 用布局侧 `label()` 算 `y = top + (h - round(size*1.3))/2`（`families.py:36`），手写 y 会偏 3–5 px

### Requirement: 意图路由 MUST 是闭集、可解释、可回测

`intent.py` MUST 只把输入路由到六族之一（字面相似 + 族关键词加权重排，`intent.py:123` `route(text)`），
MUST NOT 交给模型自由发挥；输出 MUST 带 `family / page / score / match_cards / overrides`。
六族以外的话题 MUST 返回 `ok:false, reason:"no_family_match"`，交给 11 个原型那条链路。

#### Scenario: 关窗外的输入不硬凑
- **WHEN** `py inventory/units/intent.py "播放音乐"`
- **THEN** `ok:false`、`reason:"no_family_match"`、`scores` 全 0，`hint` 列出六族（实测；「播放音乐」属 `music` 原型，不归六族）

#### Scenario: 回测准确率可复算
- **WHEN** `py inventory/units/intent.py --audit`
- **THEN** `covered=136`、`hit=134`、`rate=0.9853`（`routing-audit.json` 同数；2 条 miss 都是「后排储物触手可及」被字面拉去 `seat`）

### Requirement: 环境 MUST 只做安全闸，MUST NOT 硬拼界面

`POST /api/hmi/compose` 的 `environment{gear,speed,mode,time}` MUST 只用于安全闸：
`gear !== 'P'` 或 `speed >= 3` 视为行车，只放行 `voice` / `trip`，其余族 MUST 返回 `409` +
`gated:true / reason:"drive_policy" / allowed:["voice","trip"]`，MUST NOT 强行拼一个界面出来。
环境 MUST NOT 参与族的路由。

#### Scenario: 行车中调座椅被拒
- **WHEN** `POST /api/hmi/compose {"text":"打开座椅通风","environment":{"gear":"D","speed":30}}`
- **THEN** `409`，`{"ok":false,"gated":true,"reason":"drive_policy","family":"seat","allowed":["voice","trip"]}`（`plugin.ts:114-126`）

#### Scenario: 行车中语音页放行
- **WHEN** `environment.mode="driving"` 且族为 `voice`
- **THEN** 正常 `200`，`environment.mode` 回显 `driving`（`plugin.ts:371-376`）

### Requirement: 单元件 MUST 合进素材表 byKey，但 MUST NOT 改变 10 个槽位与 134 条素材的统计

`demo/shared/hmi-units.json` MUST 被端/服两侧注册表读进 `units`（`group` 强制为 `units`、`variant:null`），
并合进 `byKey`，使 `HmiAsset` 能按名引用 `panel-base / header-bar / tile / …`；
MUST NOT 混进 `assets`，MUST NOT 影响 10 个槽位的 rect/capacity。

#### Scenario: 注册表是 134 + 38
- **WHEN** `getHmiRegistry()`（服务端）或 `asset-registry.ts`（浏览器）
- **THEN** `assets.length=134`、`units.length=38`、`byKey.size=172`、`hmiAsset('panel-base')` 命中（`hmi-registry.ts:120-128`、`asset-registry.ts:53`）

### Requirement: HTTP 出口 MUST 是 POST /api/hmi/compose 且返回可校验的结果

端点 MUST 只收 `POST`，`text` MUST 非空且 ≤400 字符，否则 `400`；子进程 MUST 45 s 超时，
带 `--preview --slug=api-<base36>` 调 `intent.py`，`A2UI_PYTHON` MUST 可覆盖解释器路径。
响应 MUST 含 `family / page / title / score / overrides / messages / validation / preview`，
其中 `validation.ok` MUST 是结构闸与几何闸都过，`preview` MUST 是 PNG data URL（无预览时为 `null`）。

#### Scenario: 正常一条
- **WHEN** `POST /api/hmi/compose {"text":"副驾靠背调到 110 度","environment":{"gear":"P","speed":0}}`
- **THEN** `200`，`messages` 3 条、`validation.components=81`、`preview` 以 `data:image/png;base64,` 开头（`plugin.ts:182-198`）

#### Scenario: 意图失败
- **WHEN** `text` 不属于六族
- **THEN** `422` + `intent.py` 原样的 `{ok:false,reason:"no_family_match",scores,hint}` 并附 `environment`（`plugin.ts:150-153`）

#### Scenario: 解释器不在
- **WHEN** `A2UI_PYTHON` 指向的解释器不存在
- **THEN** `502`，`hint` 提示设置 `A2UI_PYTHON`（`plugin.ts:136-141`）

### Requirement: 网页编排台 MUST 能一句话出图 + 三条消息 + 校验结果

`demo/studio.html`（Vite dev 下 `/studio.html`）MUST 提供「挡位 / 车速 / 时间 + 一句话」输入，
右侧 MUST 显示预览图、三条 A2UI 消息与校验结果，数据全部来自 `POST /api/hmi/compose`。

#### Scenario: 十二版面可目检
- **WHEN** 打开 `http://localhost:5173/studio.html` 并提交座椅类输入
- **THEN** 右侧出现面板态预览、`createSurface / updateComponents / updateDataModel` 三段 JSON 与 `validation.ok=true`

### Requirement: 覆盖率 MUST 可复算并如实登记

`coverage.json` MUST 记录六族覆盖的任务卡数（当前 136 / 249 = 54.6%）、每族的 `required_ok`、
错误与告警数；MUST 明确「其余族沿用已有 11 个原型」。

#### Scenario: 覆盖率台账
- **WHEN** `py inventory/units/assemble.py`
- **THEN** `coverage.json` 重写：`total_cards=249`、`covered_cards=136`、`covered_rate=0.546`、六族 `required_ok` 全 true

## 已知边界

1. `battery-ring` 是静态矢量：换电页改 SOC 时环的弧长不跟着变，只有中间数字是绑定的。
2. 座椅「主驾/副驾/后排」分段控件高亮位置是视觉固定的，点击会写 `zone`，但高亮不随 `zone` 重绘。
3. 主视觉只有两张实拍（`hero-seat`、`hero-vehicle`），守卫 / 换电 / 语音 / 行程全矢量。
4. 手机 App（7 张卡）与仪表（7 张卡）不在六族内，走独立 surface。
5. 预览 PNG 是同一套坐标的 HTML 渲染（`inventory/units/sheet.html`），不是 React 客户端截图；但消息本身过了 demo 的真实校验器。
6. `plugin.ts:127-128` 的解释器路径写死成 DSH 自带 python 的 Windows 绝对路径，跨机部署必须设 `A2UI_PYTHON`。
7. `intent.py` 自己不看 `environment`：行车安全闸只在 `plugin.ts` 里，直接调 python 不受闸门约束。
8. `units` 只进 `byKey`：`hmi-registry.json` 仍是 134 条 / 10 槽位，六族单元件不占槽位也不计入 `assetCount`。
