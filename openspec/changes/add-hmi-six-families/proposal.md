# 变更：六族界面（座椅 / 空间 / 守卫 / 语音 / 换电 / 行程）（add-hmi-six-families）

## Why

11 个原型盖不住 249 张任务卡的全部：缺口最大的是座椅 39、空间 34、守卫 21、
语音 17、换电 14、行程 11 共 136 张（合计按 `coverage.json` 的族卡数逐项相加）。这批卡不该各写一套整屏稿，而该共用一套**单元件**
（面板、瓦片、列表行、步骤条、主视觉）按坐标组装，并且数字全部走数据绑定。

代码已经跑起来了：`inventory/units/` 下的 Python 编译器（38 个单元件、12 个版面）、
`demo/shared/families/*.json`（12 份三消息产物）、`demo/server/plugin.ts` 的
`POST /api/hmi/compose`、`demo/shared/hmi-units.json`（38 条合进注册表）、
`demo/studio.html` 编排台，以及 `docs/superpowers/specs/2026-12-01-hmi-six-families-design.md`
与 `inventory/units/README.md` 两份面向人的说明。**但 openspec 里一条都没有**：
`specs/` 的 11 个能力没有 `hmi-families`，README 能力表没有这一行，project.md 的目录地图也没登记
`inventory/units/`。本变更就是把这套东西补成可验收的契约。

## What Changes

- 新增能力 `hmi-families`（活规格 `openspec/specs/hmi-families/spec.md`）：12 个版面、单元件契约、
  面板态优先、数据绑定、闭集路由、行车安全闸、注册表合并、HTTP 出口、覆盖率台账。
- 版面与编译：`inventory/units/families.py`（满屏六族）、`panels.py`（面板态六族）、`assemble.py`（编译）；
  产物 `demo/shared/families/`（12 份，每份 `createSurface + updateComponents + updateDataModel`）。
- 单元件：`inventory/units/make_units.py` 生成 36 个结构件 SVG + 2 张实拍切图；`units.json` 登记
  `key/name/group/kind/src/rect`；`make_registry.py` 产出端上素材表 `demo/shared/hmi-units.json`；
  素材实体在 `demo/public/units/`（38 个文件）。
- 意图路由：`inventory/units/intent.py` 闭集到六族（字面相似 + 族关键词），输出
  `family/page/score/match_cards/overrides`，未命中 `ok:false, reason:"no_family_match"`；`--audit` 回测 136 张卡命中 134（98.53%）。
- 服务端：`POST /api/hmi/compose`（`plugin.ts:92`）——`text ≤ 400` 字、`environment{gear,speed,mode,time}` 只做行车安全闸（只放行 `voice`/`trip`，其余 `409 gated`），子进程 45 s 超时跑 `intent.py`，返回三条消息 + 结构闸/几何闸结果 + PNG 预览。
- 端上注册表：`demo/shared/hmi-units.json` 合进 `units` 与 `byKey`（`hmi-registry.ts:95-103`、`asset-registry.ts:53`），**不动** 134 条素材与 10 个槽位。
- 编排台：`demo/studio.html`（`http://localhost:5173/studio.html`）。
- 自检：`node inventory/units/check_messages.ts` 12/12 过闸；`node demo/server/selftest-hmi.ts` 不回归；
  `npx tsc --noEmit` 干净。

## Impact

- Affected specs：新增 `hmi-families`；`hmi-asset-registry` 补「第二份素材表（units 38 条）只进 byKey」；
  `generation-pipeline` 补 `POST /api/hmi/compose` 这条路由；`car-screen-rendering` 补单元件走 HTTP 的 `/units/**` 路径。
- Affected code：无（本变更是补登记，不改实现）。
- 不改既有 10 原型：六族走独立版面与编译器，`hmi-composer` 的槽位组装一条没动。
- 已知限制照实登记：`battery-ring` 静态、分段高亮不随 `zone` 重绘、主视觉只有 2 张实拍、
  App/仪表不在六族、预览 PNG 是 HTML 渲染、解释器路径写死 DSH python（需 `A2UI_PYTHON` 覆盖）。
