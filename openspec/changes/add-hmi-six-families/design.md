# 设计：六族界面（单元件 + 版面声明 + 确定性编译）（add-hmi-six-families）

## 背景

249 张任务卡里，11 个原型只覆盖一部分；缺口集中在座椅 / 空间 / 守卫 / 语音 / 换电 / 行程六族
（族卡数 39 / 34 / 21 / 17 / 14 / 11 = 136）。这六族既不能靠「再写 6 张整屏稿」（改一个数就要重画），
也不能交给模型自由生成（同一句话两次不一样）。做法是把界面拆成**可组装的单元件**，
用**版面声明**描述「哪件放哪、绑哪条路径」，再由确定性编译器产出 A2UI 消息。

原始设计（用户批准的「混合切图 + SVG 结构件」方案）在
`docs/superpowers/specs/2026-12-01-hmi-six-families-design.md`；面向使用者的说明在
`inventory/units/README.md`。本文件是面向实现的契约版本，并补上实现后的两处修正。

## 决策

### 1. 单元件：结构件矢量 + 主视觉实拍（hybrid）

- 结构件走 SVG（`inventory/units/structural/*.svg`，36 个）：深色半透明卡 + 1px 描边 + 强调色，
  由 `make_units.py` 生成，颜色走令牌（底 `#0E1626`、描边 `#2B3A55`、主文 `#EEF4FF`、次文 `#9FB0C8`、
  强调 `#36E0C8` / `#4A8DFF`），可改色。
- 主视觉走实拍切图（`inventory/units/hero/*.png`，2 张）：从已采集的实拍按矩形裁切，圆角遮罩烘进 PNG，
  保留原始质感；**不**用带水印的原图。
- 清单 `inventory/units/units.json`：`key / name / group / kind / src / rect`，
  共 38 条（36 vector + 2 photo），画布 1920×1200。

选 hybrid 而不是「全矢量」的原因：全矢量画不出座椅/车模的质感；全实拍又没法改色、没法绑数据。

### 2. 版面声明，不写死在代码里

`families.py:81` 的 `FAMILIES` 字典存 12 个版面（6 满屏 + 6 面板态），每条声明
「单元件 + 坐标 + 文字槽 + 热区 + 默认数据」。新增一族只加一条声明，动词只放在 `assemble.py` 里一次。

坐标维护成本的解法就是这条：改版面不改代码，`assemble.py` 重跑即出。

### 3. 形态修正：面板态优先（实现期改的，原始设计没有）

原六族是满屏构图，读起来像平板 App。改成「常驻壳 + 功能面板」：

- 状态栏 56（`status-strip`）、导航轨 88（`nav-rail` / `nav-active`）、底栏 104（`dock`）、
  地图底常驻（`map-underlay`），功能面板 1040×980 浮在右侧；
- 六族各有一版面板态（`seat-panel / space-panel / guard-panel / voice-panel / swap-panel / trip-panel`），
  导航轨用 `nav-active` 标出当前页；
- 满屏稿降级为「驻车全屏态」（副标题带「· 驻车全屏」），只在驻车 takeover；
- 单元件因此从 33 涨到 38（新增 5 个壳件）。

`intent.py` 默认出面板态，`--full` 出满屏。

### 4. 数据流

```
文本
 → 路由（六族闭集，字面相似 + 关键词加权） {family, score, match_cards}
 → 槽位（数值 + 绑定路径） {overrides, bindings}
 → 版面（families.py 声明）
 → assemble（单元件按坐标拼）
 → A2UI v0.9 三条消息（createSurface + updateComponents + updateDataModel）
 → 两道闸：normalizeComponents（结构）+ validateGeometry（几何）
```

模型不在这条链路里：同一输入必须逐字节同一输出。

### 5. 数字只做绑定

版面里凡是读数（靠背角度、剩余电量、排队人数、能耗曲线）只写 `{"path": "/seat/recline"}`，
字面量只留给标题与单位。`check_messages.ts` 的 `bound` 计数与热区检查就是这条的守门人。

### 6. 行车安全闸放在服务端，不在编译器里

`environment{gear, speed, mode}` 不参与路由，只做闸：行车（`gear !== 'P'` 或 `speed >= 3`）只放行
`voice` / `trip`，其余 `409 gated`。放在 `plugin.ts` 而不是 `intent.py` 的原因：直接调 python 的是
实验脚本，不该有产品策略；产品策略只在一个入口生效，可测。

### 7. 单元件只进 `byKey`，不占槽位

`demo/shared/hmi-units.json` 合进注册表的 `units` 与 `byKey`（`group` 强制 `units`、`variant:null`），
`assets` 仍 134 条、`slots` 仍 10 个。理由：六族走自己的版面，不需要（也不该）抢 `hmi-composer` 的槽位容量；
但 `HmiAsset` 必须能按名引用这些件，所以只能进 `byKey`。

## 与现有能力的关系

| 能力 | 关系 |
| --- | --- |
| `hmi-archetypes` | 六族**不用**原型槽位；`intent.py` 的路由是另一套闭集。两套并存：六族命中就出六族版面，未命中（`no_family_match`）交给原型链路 |
| `hmi-slot-assembly` | 六族不经过 composer；`todo: 单元件与槽位组装是两套坐标系统` |
| `hmi-asset-registry` | 只多一份 `units` 表，134 条与 10 槽位不变 |
| `generation-pipeline` | 多一条 `POST /api/hmi/compose`；`/api/generate` 的 LLM 自由生成仍是另一条路 |
| `car-screen-rendering` | 单元件素材走 HTTP（`/units/structural/*.svg`、`/units/hero/*.png`），渲染器只认 `HmiAsset` 的显式 rect |

## 风险与已发生的偏差

| 风险 | 处理 |
| --- | --- |
| 实拍切图透视/反光与矢量件风格冲突 | 深色底板压暗 + 圆角遮罩统一；只保留 2 张主视觉 |
| 单元件增多后坐标维护成本 | 版面用声明，不写死在代码里 |
| 中文字形与 4B 模型理解差异 | 六族链路不调模型；语义块只填值 |
| 解释器路径不可移植 | `plugin.ts:127-128` 写死 DSH python 的 Windows 路径，靠 `A2UI_PYTHON` 覆盖 |
| 面板态是后改的，设计稿仍是满屏 | 本文件第 3 条即修正；原始设计稿保留为历史记录 |

## 验收（实测）

1. 单元件齐套：`units.json` 38 条，六族必需件 100%（`coverage.json` 六族 `required_ok` 全 true）。
2. 12 个版面过 demo 双闸：`node inventory/units/check_messages.ts` → **12/12 通过**，每份 `warnings=0`。
3. 产物份数与件数：12 份 JSON；组件数 64/81/41/68/41/62/35/69/44/72/33/62。
4. 覆盖率 136 / 249 = 54.6%；路由回测 134 / 136 = 98.53%（2 条 miss 是跨族措辞，属预期歧义）。
5. 不回归：`node demo/server/selftest-hmi.ts` 全部通过；`npx tsc --noEmit` 退出 0。
