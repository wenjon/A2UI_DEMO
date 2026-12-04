# 任务：六族界面（add-hmi-six-families）

状态：**已实施**（原始开发 2026-12-01，openspec 补登记 2026-12-02）。所有 `[x]` 都有实测证据，
数字来自当轮实跑，不是推算。

## 1. 单元件

- [x] 1.1 `make_units.py` 生成 36 个结构件 SVG（`inventory/units/structural/`）+ 2 张实拍切图（`inventory/units/hero/`），共 38 件
- [x] 1.2 `units.json` 登记 `key / name / group / kind / src / rect`，画布 1920×1200（实测 38 条：36 vector + 2 photo）
- [x] 1.3 `make_registry.py` 产出 `demo/shared/hmi-units.json`（38 条），素材实体复制到 `demo/public/units/`（38 个文件）
- [x] 1.4 颜色走令牌（底 `#0E1626` / 描边 `#2B3A55` / 主文 `#EEF4FF` / 次文 `#9FB0C8` / 强调 `#36E0C8` `#4A8DFF`）

## 2. 版面与编译

- [x] 2.1 `families.py:81` 六族满屏版面（seat / space / guard / voice / swap / trip）
- [x] 2.2 `panels.py` 六族面板态版面（`seat-panel` … `trip-panel`），常驻壳 5 件（`status-strip` / `nav-rail` / `nav-active` / `dock` / `map-underlay`）
- [x] 2.3 `assemble.py` 编译出 12 份三消息 JSON（`demo/shared/families/`），`surfaceId=fam-<page>`
- [x] 2.4 数字全部走绑定（实测每份 `bound` 3–10 处），字面量只留标题/单位
- [x] 2.5 控件文字统一 `label()` 算垂直居中（`families.py:36`）

## 3. 意图与闸门

- [x] 3.1 `intent.py:123` `route(text)` 六族闭集，字面相似 + 关键词加权，输出 `family/page/score/match_cards/overrides`
- [x] 3.2 未命中返回 `ok:false, reason:"no_family_match"` + 六族提示（实测 `"播放音乐"` → `no_family_match`）
- [x] 3.3 `--audit` 回测 136 张卡：命中 134，正确率 0.9853（`routing-audit.json`）
- [x] 3.4 `plugin.ts:158` 行车安全闸：`gear !== 'P'` 或 `speed >= 3` 只放行 `voice`/`trip`，其余 `409 gated`
- [x] 3.5 `POST /api/hmi/compose`（`plugin.ts:92`）：`text ≤ 400`、45 s 超时、`--preview --slug=api-<base36>`、`A2UI_PYTHON` 可覆盖
- [x] 3.6 响应含三条消息 + `validation{ok,errors,warnings,components}` + PNG `preview`

## 4. 端上接入

- [x] 4.1 `hmi-registry.ts:95-103` 读 `hmi-units.json` 进 `units`，`:120-128` 合进 `byKey`（实测 134 / 38 / 172）
- [x] 4.2 `demo/src/hmi/asset-registry.ts:53` 浏览器侧同样合并（`group: 'units'`）
- [x] 4.3 `demo/studio.html` 编排台：挡位/车速/时间 + 一句话 → 预览 + 三条消息 + 校验

## 5. 校验与不回归

- [x] 5.1 `node inventory/units/check_messages.ts` → 12/12 通过，每份 `warnings=0`
- [x] 5.2 `coverage.json`：`total_cards=249`、`covered_cards=136`、`covered_rate=0.5462`，六族 `required_ok` 全 true
- [x] 5.3 `node demo/server/selftest-hmi.ts` 全部通过（268 条 ok / 0 FAIL）
- [x] 5.4 `npx tsc --noEmit` 退出 0
- [x] 5.5 既有 11 原型不回归：`hmi-composer` 的 10 个槽位与 134 条素材统计一条没动

## 6. 文档

- [x] 6.1 `inventory/units/README.md`（面向使用者的用法与已知限制）
- [x] 6.2 `openspec/specs/hmi-families/spec.md`（本变更补登记的能力规格）
- [x] 6.3 `openspec/changes/add-hmi-six-families/{proposal,design,tasks}.md`（本变更）
- [x] 6.4 `openspec/README.md` 能力表加 `hmi-families` 行，变更表加本变更
- [x] 6.5 `openspec/project.md` 目录地图补 `inventory/units/`、术语表补六族与单元件

## 未做 / 后续

- [ ] 7.1 `battery-ring` 换成按 SOC 生成的动态弧（现在是静态矢量，只有中间数字绑定）
- [ ] 7.2 分段控件高亮绑定 `zone`（现在点击会写 `zone`，高亮不重绘）
- [ ] 7.3 手机 App（7 张卡）与仪表（7 张卡）的族
- [ ] 7.4 `plugin.ts:127-128` 的 python 路径改成可配置默认（现在是写死的 DSH Windows 绝对路径）
- [ ] 7.5 `intent.py` 自身的行车闸（现在只有 `plugin.ts` 有闸）
