# 车机六族界面（座椅/空间/守卫/语音/换电/行程）设计

日期：2026-12-01
状态：已确认（用户批准：混合切图 + SVG 结构件）；实现已落地
规格版本：本设计已登记为 `openspec/changes/add-hmi-six-families/`（proposal / design / tasks），能力契约在 `openspec/specs/hmi-families/spec.md`。两处若有出入，以 openspec 为准。
关联：`inventory/taskcard-ui-matrix.json`、`docs/taskcard-ui-matrix.md`

## 1. 背景

249 张任务卡里，现有 11 个 HMI 原型只覆盖 69 张（28%，2026-12-01 口径）。缺口集中在座椅 39、空间 34、守卫 21、
语音 17、换电 14、行程 11（合计 136，另有充电/灯光/驾驶模式等小族）。本设计把这 6 族接入
`文本 → 语义块 → 确定性编译 → A2UI v0.9` 链路。

## 2. 目标

- 6 族各自有可组装的界面：不是一张整图，而是**拆成单元件**（面板、瓦片、列表行、步骤条、
  主视觉图），按画布坐标组装。
- 每件单元有稳定 key、尺寸、用途、来源登记（`units.json`），可被编译器按名引用。
- 数值来自数据绑定（`/seat/heat`、`/swap/queue` 等），组件文案不含硬编码数字。
- 一次输入能走完：路由到卡 → 选族 → 填槽 → 出 A2UI 消息 → 断言通过。

## 3. 非目标

- 不改现有 10 个原型与 `hmi-registry.json`（Sketch 生成物）。
- 不做手机 App 竖屏版本（守卫远控、换电下单的 App 画面留到下一批）。
- 不追求像素级还原实拍；单元件按统一视觉语言可组装即可。

## 4. 方案

### 4.1 单元件（hybrid）

- **结构件：SVG 矢量**（`inventory/units/structural/*.svg`），深色半透明卡 + 1px 描边 + 强调色，
  与现有 HMI 视觉一致；由脚本生成、可改色。
- **主视觉：实拍切图**（`inventory/units/hero/*.png`），从已采集的 `.shots/carhmi/lib` 按矩形
  裁切，保留原始质感（座椅示意、3D 车模、舱内摄像头、换电站）。
- `inventory/units/units.json`：`key / family / kind / file / w / h / slot / source / rect / note`。

单元清单（v1）：

| 组 | 单元 | 用途 |
| --- | --- | --- |
| 基础 | `panel-base`, `header-bar`, `section-label`, `divider` | 底板与标题 |
| 瓦片 | `tile`, `tile-active`, `tile-icon`, `stat-block` | 2×3 / 3×2 功能瓦片 |
| 行 | `list-row`, `list-thumb`, `timeline-item` | 守卫记录、行程历史 |
| 控件 | `seg-2`, `seg-3`, `toggle-on`, `toggle-off`, `slider`, `knob`, `btn-primary`, `btn-ghost`, `chip` | 调节与确认 |
| 流程 | `step-node-active`, `step-node-idle`, `step-line`, `battery-ring`, `battery-ring-soc` | 换电三步、电量 |
| 图表 | `chart-grid`, `spark-area`, `bar-pair` | 行程能耗 |
| 主视觉 | `hero-seat`, `hero-vehicle`, `hero-cabin`, `hero-station`, `hero-clip` | 座椅/空间/守卫/换电 |

### 4.2 六族版面（1920×1200，状态栏 + 底部车控栏沿用现有构件）

| 族 | 主区布局 | 关键槽位 | 必需件 |
| --- | --- | --- | --- |
| 座椅 | 左 hero-seat（座椅 3D），右 3×2 瓦片（靠背/腿托/加热/通风/按摩/复位）+ 三区分段 | `seat` | hero-seat, tile×6, seg-3, toggle |
| 空间 | 左 hero-vehicle（3D 车模），右 4 个 stat-block（前排/后排/头顶/行李）+ 布局分段 | `space` | hero-vehicle, stat×4, seg-2 |
| 守卫 | 左 hero-cabin（实时画面），右 list-row×3（事件时间轴）+ 导出/紧急录像按钮 | `guard` | hero-cabin, list×3, btn×2 |
| 语音 | 中央 hero-orb（声纹环）+ 对话条 + 设置瓦片（唤醒词/连续对话/可见即可说/音区） | `voice` | orb, tile×4, toggle×2 |
| 换电 | 左 step×3（自检/换电/重启）+ battery-ring；右站点卡 + 排队/预计时长 + 取消/热线 | `swap` | step×3, battery-ring, hero-station, btn×2 |
| 行程 | 左 spark-area（能耗曲线）+ 3 个 stat-block；右 list-row×3（历史行程） | `trip` | spark-area, stat×3, list×3 |

### 4.3 数据流

```
文本
 → 路由（249 卡闭集，top-1/top-3） {cardId, family}
 → 槽位（数值 + 绑定路径） {values, bindings}
 → 语义块（SEAT / SPACE / GUARD / VOICE / SWAP / TRIP 及现有块）
 → compileHmiBlocks（新：族版面 + 单元件组装）
 → A2UI v0.9 消息（surfaceUpdate + dataModelUpdate + beginRendering）
 → 断言：schema 合法 / 必需件在 / 无硬编码数字 / 画布内
```

### 4.4 行驶态策略

| 族 | 行驶（speed>0） | 驻车 |
| --- | --- | --- |
| 语音 | 简化对话条 + HUD 提示 | 完整设置页 |
| 行程 | 只读摘要卡 | 完整曲线与历史 |
| 座椅 / 空间 / 守卫 / 换电 | 屏蔽，降级为语音提示 | 完整页 |

## 5. 验收

1. 单元件齐套：`units.json` 登记 ≥ 35 件，6 族必需件 100% 存在，接触表（contact sheet）可目检。
2. 6 族各出一套 A2UI v0.9 消息 + 一张 1920×1200 预览图（同一套坐标，浏览器渲染）。
3. 138 张卡逐卡断言：族命中、必需件齐全、绑定存在、无硬编码数字，输出覆盖率表。
4. 不改既有 10 原型；`npm run selftest:hmi` 不回归。

## 6. 风险

- 实拍切图的透视/反光与矢量件风格冲突 → 用深色底板压暗 + 圆角遮罩统一。
- 单元件增多后坐标维护成本 → 版面用 `families.json` 声明，不写死在代码里。
- 中文字形与 4B 模型理解差异 → 语义块只填值，字幕模板由版面声明。

## 实现状态（2026-12-01 收尾）

### 形态修正：面板态优先

原六族是满屏构图，读起来像平板 App。已改为「常驻壳 + 功能面板」：状态栏 56、导航轨 88、底栏 104、地图底常驻，功能面板 1040×980 浮在右侧；满屏稿降级为驻车 takeover。六族现已全部改为面板态（``*-panel``），满屏稿降级为驻车 takeover；新增壳单元件 ``status-strip`` / ``nav-rail`` / ``nav-active`` / ``dock`` / ``map-underlay``，单元件总数 38；``intent.py`` 默认出面板态，``--full`` 出满屏。12 个版面过 demo 双闸 12/12。

- 单元件 33 个已生成：`inventory/units/units.json`、`structural/*.svg`、`hero/*.png`；接触表 `preview/sheet.png`。
- 六族版面与编译：`inventory/units/families.py` + `assemble.py`，产物 `demo/shared/families/*.json`（A2UI v0.9 三条消息）。
- 意图路由：`inventory/units/intent.py`，闭集到 249 张卡的字面相似 + 族关键词加权重排；136 张相关卡回测 134 命中（98.5%）。
- 覆盖率：136/249（54.6%），剩余族沿用已有 10 个 archetype；覆盖明细见 `inventory/units/coverage.json`。
- 校验：demo 的 `normalizeComponents` + `validateGeometry` 6/6 通过；`npm run selftest:hmi` 全部通过；`npm run typecheck` 通过。
- 端上接入：`demo/shared/hmi-units.json` 合并进端/服两侧注册表（只进 byKey，不进槽位统计），素材实体在 `demo/public/units/`。
- 未做/限制：battery-ring 弧长不随 SOC 变、分段控件高亮不随 zone 重绘、手机 App 与仪表不在六族内（见 `inventory/units/README.md` 已知限制）。