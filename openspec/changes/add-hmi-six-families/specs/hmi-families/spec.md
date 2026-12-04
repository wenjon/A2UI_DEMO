# 增量：hmi-families（add-hmi-six-families）

本变更新增能力 `hmi-families`，增量内容已直接落地为活规格
[`openspec/specs/hmi-families/spec.md`](../../../specs/hmi-families/spec.md)（避免同一套断言写两遍后各自漂移）。
此处只登记增量条目与边界。

## ADDED Requirements

- **六族 MUST 用版面声明 + 单元件组装，MUST NOT 在代码里写死整块** — 见活规格同名条目
- **默认 MUST 出面板态，满屏稿只在驻车 takeover** — 同上
- **数字 MUST 走数据绑定，产物 MUST 过 demo 的两道闸** — 同上（12/12 过闸）
- **意图路由 MUST 是闭集、可解释、可回测** — 同上（136 张卡命中 134）
- **环境 MUST 只做安全闸，MUST NOT 硬拼界面** — 同上（行车只放行 `voice`/`trip`）
- **单元件 MUST 合进素材表 byKey，但 MUST NOT 改变 10 个槽位与 134 条素材的统计** — 同上（134 / 38 / 172）
- **HTTP 出口 MUST 是 POST /api/hmi/compose 且返回可校验的结果** — 同上
- **网页编排台 MUST 能一句话出图 + 三条消息 + 校验结果** — 同上（`demo/studio.html`）
- **覆盖率 MUST 可复算并如实登记** — 同上（136 / 249 = 54.6%）

## MODIFIED Requirements

- `hmi-asset-registry`：注册表现在有两份素材表（`hmi-registry.json` 134 条 + `hmi-units.json` 38 条），
  units 只进 `byKey`，不改 10 个槽位与 `assetCount`。
- `generation-pipeline`：HTTP 路由从 3 条变 4 条，新增 `POST /api/hmi/compose`；
  CLI 仍只有 blocks/json/hmi 三条生成模式，六族链路走 Python 编译器而不是 `hmi-cli.ts`。
