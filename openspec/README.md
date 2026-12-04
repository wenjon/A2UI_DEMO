# OpenSpec 目录（本仓库）

本目录记录 A2UI 车机演示项目的**设计意图与当前行为规格**：能力规格描述「现在就是这样」，变更提案记录「为什么改成这样、改了什么、还剩什么」。

约定说明：本机未安装 `openspec` CLI，也没有网络可核对官方模板，本目录按 OpenSpec 惯例手工维护（`project.md` + `specs/<capability>/spec.md` + `changes/<change-id>/{proposal,tasks,design,specs/**}`）。若之后装了 CLI 且结构与本目录不一致，以 CLI 的迁移结果为准，内容不丢。

## 项目级

- [project.md](project.md) — 仓库目的、目录地图、工具链版本、端口规矩、环境变量、全局不变量、常用命令、验收口径、术语表

## 能力规格（`specs/`，当前状态）

| 能力 | 讲什么 | 主文件 |
| --- | --- | --- |
| [hmi-asset-registry](specs/hmi-asset-registry/spec.md) | 134 条素材 / 10 个槽位 / 组件规格 / 素材名解析 / 字形映射与变体替身 / bleed 与容量 | `demo/shared/hmi-registry.json`、`demo/server/hmi-registry.ts` |
| [hmi-block-language](specs/hmi-block-language/spec.md) | 16 个块、参数→数据模型映射、全部纠偏规则、四道数量闸门 | `demo/server/hmi-blocks.ts`、`hmi-cli.ts` |
| [hmi-slot-assembly](specs/hmi-slot-assembly/spec.md) | 每个槽位产出哪些件、绑定、热区、容量、hiddenAssets | `demo/server/hmi-composer.ts` |
| [hmi-archetypes](specs/hmi-archetypes/spec.md) | 11 个界面原型的槽位/默认读数/默认卡/推断优先级 | `demo/server/hmi-archetypes.ts` |
| [hmi-validation](specs/hmi-validation/spec.md) | 15 步规范化顺序、`Hmi*` 专属规则、root 推断、消息封装 | `demo/server/validate.ts` |
| [generation-pipeline](specs/generation-pipeline/spec.md) | 一条车机模式（hmi）、重试与兜底、模型调用层、HTTP 与 CLI 入口（含 `POST /api/hmi/compose`） | `demo/server/generate.ts`、`llm.ts`、`prompt.ts`、`plugin.ts`、`hmi-cli.ts` |
| [scene-intent](specs/scene-intent/spec.md) | 一句话/外部数据 → scene-v1 SceneSpec → 确定性编译；槽位权威、facts 夹边界、几何闸 | `demo/server/intent.ts`、`demo/server/scene-spec.ts` |
| [hmi-families](specs/hmi-families/spec.md) | 六族（座椅/空间/守卫/语音/换电/行程）单元件、12 个版面、闭集路由、行车安全闸 | `inventory/units/**`、`demo/shared/families/*.json`、`demo/server/plugin.ts` |
| [vehicle-state-simulation](specs/vehicle-state-simulation/spec.md) | 8 个预设、快照形状、全部公式、确定性与单调性、显式优先 | `demo/server/hmi-sim.ts` |
| [vehicle-control-simulation](specs/vehicle-control-simulation/spec.md) | 5 个控制域白名单、连带语义、派生量重算、错误语义 | `demo/server/hmi-sim.ts` |
| [console-backend](specs/console-backend/spec.md) | 后台路由、SSE 契约、Hub、node 子进程桥、两套校验 | `android-demo/server/a2ui_console_server.py` |
| [car-screen-rendering](specs/car-screen-rendering/spec.md) | WebView 路径、fit 缩放、`Hmi*` 组件实现、端上 action 状态机、局部按钮的子界面预生成与切屏 | `HmiViewerActivity.kt`、`demo/src/**` |
| [agent-inbox](specs/agent-inbox/spec.md) | 收件箱存储与接口、Agent 侧标准流程、刻意不自动推理 | `a2ui_console_server.py`、`console_agent_loop.py` |

## 变更提案（`changes/`）

| 变更 | 状态 | 说明 |
| --- | --- | --- |
| [add-hmi-slot-assembly](changes/add-hmi-slot-assembly/proposal.md) | 已实施 | 槽位系统 + 部件级组装 + 多界面原型 + 动态状态；素材侧待办由下面的变更关闭；[proposal](changes/add-hmi-slot-assembly/proposal.md) / [design](changes/add-hmi-slot-assembly/design.md) / [tasks](changes/add-hmi-slot-assembly/tasks.md) / [deltas](changes/add-hmi-slot-assembly/specs/hmi-slot-assembly/spec.md) |
| [add-vehicle-state-simulator](changes/add-vehicle-state-simulator/proposal.md) | 已实施（含分发侧待办） | 车辆状态模拟 + 模拟车控 + 后台/控制台接通；[proposal](changes/add-vehicle-state-simulator/proposal.md) / [design](changes/add-vehicle-state-simulator/design.md) / [tasks](changes/add-vehicle-state-simulator/tasks.md) / [deltas](changes/add-vehicle-state-simulator/specs/vehicle-state-simulation/spec.md) |
| [finish-asset-variant-coverage](changes/finish-asset-variant-coverage/proposal.md) | 已实施（部分结论被下面的变更推翻） | 从 `.sketch` 重拆 4 个 2D 状态字形、16 条语义控件的字形映射、2D 地图覆盖物替身、HUD 高度按卡数均分、进度条整槽热区、2D 浅色底墨色；[proposal](changes/finish-asset-variant-coverage/proposal.md) / [design](changes/finish-asset-variant-coverage/design.md) / [tasks](changes/finish-asset-variant-coverage/tasks.md) / [deltas：hmi-asset-registry](changes/finish-asset-variant-coverage/specs/hmi-asset-registry/spec.md) · [hmi-slot-assembly](changes/finish-asset-variant-coverage/specs/hmi-slot-assembly/spec.md) · [car-screen-rendering](changes/finish-asset-variant-coverage/specs/car-screen-rendering/spec.md) · [hmi-archetypes](changes/finish-asset-variant-coverage/specs/hmi-archetypes/spec.md)；其第 8 节登记了验收后发现的偏差 |
| [fix-2d-3d-variant-authority](changes/fix-2d-3d-variant-authority/proposal.md) | 已实施（四道门全绿） | 删掉解析层的跨变体兜底 `withVariantSuffix`、别名不再写死 `-3d`、`part()` 不跨变体、块层必须透出解析告警、HUD 正文装不下就告警、新增两条门禁（变体门 + 文档引用门）、示例快照与导出护栏；[proposal](changes/fix-2d-3d-variant-authority/proposal.md) / [design](changes/fix-2d-3d-variant-authority/design.md) / [tasks](changes/fix-2d-3d-variant-authority/tasks.md) / [deltas：hmi-asset-registry](changes/fix-2d-3d-variant-authority/specs/hmi-asset-registry/spec.md) · [hmi-block-language](changes/fix-2d-3d-variant-authority/specs/hmi-block-language/spec.md) · [hmi-slot-assembly](changes/fix-2d-3d-variant-authority/specs/hmi-slot-assembly/spec.md) · [hmi-validation](changes/fix-2d-3d-variant-authority/specs/hmi-validation/spec.md) · [generation-pipeline](changes/fix-2d-3d-variant-authority/specs/generation-pipeline/spec.md) · [car-screen-rendering](changes/fix-2d-3d-variant-authority/specs/car-screen-rendering/spec.md) |
| [add-2d-semantic-poi-assets](changes/add-2d-semantic-poi-assets/proposal.md) | 已实施（四道门全绿 + MuMu 真机对照） | 把停车场 / 商场 / 公园的 2D 徽章从「共用一个图钉」拆成各自的原稿孪生（同一图层 Group 35366 / 35367 / 35368 再导一份），补进 2D 画板上漏掉的 `poi-flag-2d`，名称墨色由白改深 `#22303F`；注册表 130 → 134、清单 56 → 60、SVG 204 → 208；[proposal](changes/add-2d-semantic-poi-assets/proposal.md) / [design](changes/add-2d-semantic-poi-assets/design.md) / [tasks](changes/add-2d-semantic-poi-assets/tasks.md) / [deltas：hmi-asset-registry](changes/add-2d-semantic-poi-assets/specs/hmi-asset-registry/spec.md) · [hmi-archetypes](changes/add-2d-semantic-poi-assets/specs/hmi-archetypes/spec.md) |
| [fix-live-action-surface-lookup](changes/fix-live-action-surface-lookup/proposal.md) | 已实施（四道门全绿 + 桌面与真机点击复测） | 端到端「后台输入场景 → `/stream` 长连接 → MuMu 解析成界面」跑通（41 / 56 / 37 组件三份场景，各 3 条消息，`clients=1`），顺手抓掉一个真 bug：实时流页面点热区没反应，`applyHmiAction` 改由派发这条 action 的 `MessageProcessor` 实例接手（`<React.StrictMode>` 下 `useMemo` 建两个实例，`processorRef` 只留手上没有 surface 的那个）；收尾把示例 `40/41` 也并入生成器（5 份 / 199 组件 → 7 份 / 311 组件，40/41 各 56 件 20 热区，其余 49 份逐字节没动）；[proposal](changes/fix-live-action-surface-lookup/proposal.md) / [design](changes/fix-live-action-surface-lookup/design.md) / [tasks](changes/fix-live-action-surface-lookup/tasks.md) / [delta：car-screen-rendering](changes/fix-live-action-surface-lookup/specs/car-screen-rendering/spec.md) · [generation-pipeline](changes/fix-live-action-surface-lookup/specs/generation-pipeline/spec.md) |
| [prefetch-child-screens](changes/prefetch-child-screens/proposal.md) | 已实施（四道门全绿 + MuMu 真机点击复测；收尾又删了死代码 `processorRef`、把端上 `childScenes` schema 结构化、补 3 条产物级断言守 `normalize` 剥离回归；第三轮按「先改规格再实现」把深度做到两层并补失败重试） | 任何「点了会换界面」的局部按钮 MUST 有预生成的子界面：服务端把 21 个热区动作分成「开界面（6）」与「就地改读数（15）」两档，会开界面的在 `root.childScenes` 里一条一张（`40..45` 与 `47` 各 5 张、`46` 0 张）；端上主界面先出，再串行（并发 1）去取子界面、改名成 `<父>#<key>` 建成 surface 但不显示；**深度两层**：子界面自己的卡片区的卡再预生成一层卡片详情（示例 40 共 13 张 = 5 一级 + 8 卡详情），点击 8–10 ms 切过去，返回按历史栈逐级（0.00% 像素差回主界面）；预取失败在角标上可见（`失败 k · 点此重试`）且可点重试；[proposal](changes/prefetch-child-screens/proposal.md) / [design](changes/prefetch-child-screens/design.md) / [tasks](changes/prefetch-child-screens/tasks.md) / [delta：car-screen-rendering](changes/prefetch-child-screens/specs/car-screen-rendering/spec.md) · [generation-pipeline](changes/prefetch-child-screens/specs/generation-pipeline/spec.md) |
| [add-scene-intent-layer](changes/add-scene-intent-layer/proposal.md) | 已实施（自检 + 控制台端到端；增量已并入 `specs/scene-intent`） | 自然语言 / 外部数据 → SceneSpec → 确定性编译；几何闸与让位规则，面向使用者的长文在 `docs/hmi-features-and-sim.md` 第 9 节 |
| [add-hmi-six-families](changes/add-hmi-six-families/proposal.md) | 已实施（12/12 版面过闸 + 覆盖率 136/249） | 六族界面的单元件（38）、12 个版面、`inventory/units/**` 编译链、`POST /api/hmi/compose`、端上 `hmi-units` 合并；[proposal](changes/add-hmi-six-families/proposal.md) / [design](changes/add-hmi-six-families/design.md) / [tasks](changes/add-hmi-six-families/tasks.md) |

## 怎么写这些文档（口径）

- 能力规格 = 现状事实。每条 `### Requirement:` 用 MUST / MUST NOT / MAY；每条 `#### Scenario:` 用 `- **WHEN**` / `- **THEN**`，并尽量给**实测数字**或 `file:line`。
- 「已知边界」小节是本项目的固定约定：把踩过的坑、死代码、口径不一致写清楚，比假装完美有用。
- 变更提案里的 `specs/**/spec.md` 是**增量**（`## ADDED` / `## MODIFIED Requirements`），不复制整份能力规格。
- 数字必须来自一次真实运行（`node demo/server/selftest-hmi.ts`、`node demo/server/hmi-sim.ts --preset …`、`tsc --noEmit`），不能是推算。
- 写了 `file:line` 就等于做了断言：必须能跑 `node sketch-tools/check-spec-refs.mjs` 核得过（路径唯一、行号在文件内、紧邻引用的代码名真的出现在那段代码里）。代码一动就要重跑；重名文件（如 `App.tsx`）必须写全路径。
- 结论没复核过就 MUST 写明「未复核」，不要写成事实。例：`finish-asset-variant-coverage/tasks.md` 第 8 节登记了当时没重跑的基线 diff。
- **2026-12-02 起，`specs/` 下多数能力末尾多了一节「勘误与未覆盖行为（2026-12-02 审计快照）」**：正文是较早版本的契约，勘误节记录「相对当前代码已不成立 / 代码有而正文没写」的条目。读规格时先看勘误节；平行改动 `demo/server/**` 时，正文的 `file:line` 与数字会被改旧，改完代码请顺手把对应勘误节删掉或更新，再跑 `node sketch-tools/check-spec-refs.mjs`。

## 相关外部文档

- [docs/hmi-features-and-sim.md](../docs/hmi-features-and-sim.md) — 车机功能清单、模拟接口、实测快照、真机跑过的组合与截图路径
- `android-demo/README.md` — Android 侧限制与 adb 流程

