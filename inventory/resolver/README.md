# resolver —— 车机界面的三层生成器

一句话意图进，A2UI v0.9 消息出。产品侧所有场景共用 12 个版面骨架，补屏只填数据、不写布局代码。

```
library.py   参考库：73 个 Excel 界面 + 3 个扩展屏 → 骨架/槽位/图库参考/示例数据/数值绑定 → screens.json
recipes.py   12 个骨架的布局实现 + 1 个 layout 变体（充电地图）；返回 families.py 同构的 fam dict
compile.py   骨架 + 数据 → A2UI 消息；demo/bind 两种编译模式；几何校验 / 数据绑定校验 / 预览 HTML
infer.py     推理层：prompt → 本地 LLM → JSON 校验（闭集骨架 + 槽位）
resolve.py   三层调度 + 评测 + 全量批跑（CLI）；推理层结果锚定回库内真实屏名
export.py    导出 TS 运行时用的索引（预编译消息 + 检索词表 + 哨兵模板）→ export.json / demo/shared/
truth_audit.py  文案真值审计：哪些数值已绑定、哪些还是演示值 → 文案真值清单.xlsx
verify.py    249 张任务卡 vs 旧链路的回归清单（report.json / 未实现清单.md / xlsx）
render.py    13 骨架接触表；sheet_gap.py 缺口屏幕接触表；sheet_charging.py 充电地图/绑定模式对比
```

## 三层

| 层 | 触发 | 手段 | 失败时 |
| --- | --- | --- | --- |
| ① library | 默认 | 屏幕名/卡片名 bigram Dice + 族关键词 + 区域词降权 | 交给② |
| ② inference | ① 分数 < 0.40 且开了 `--llm` | LLM 在 12 骨架闭集里选 1 个并填槽位 | 交给③ |
| ③ fallback | ① ② 都不成，或行车态与骨架冲突 | 关键词映射最安全骨架，`degraded=true` + `reasons` | 不会发生（它本身是终点） |

红线：**LLM 不产坐标、不产数值**。缺的数值填 `—`，运行时由数据绑定提供。
理由：HMI 的数值（温度、电量、排队数）必须来自整车/服务数据，模型编出来的数字在评测里是硬伤。

## 常用命令

```bash
cd inventory/resolver
python library.py                 # 重建参考库（改 SCREEN_MAP / SCREEN_DATA / BIND_DATA 后必跑）
python compile.py --all           # 76 屏全量编译 + 几何/绑定校验（demo 模式）
python compile.py --all --mode bind   # 数值改走数据绑定（运行时取不到显示 —）
python export.py                  # 导出 TS 运行时索引（改布局/词表后必跑）
python truth_audit.py             # 生成「文案真值清单.xlsx」（已绑定 / 允许演示 / 待定数值）
python resolve.py "打开氛围灯" --preview build/x.html
python resolve.py "副驾靠背调到 110 度" --driving          # 行车态降级演示
python resolve.py "打开氛围灯" --strict                    # 复现旧系统（缺版面=兜底）
python resolve.py --eval                                   # 43 条口语，仅参考库
python resolve.py --eval --llm                             # 开启推理层
python resolve.py --batch desc                             # 249 卡，用描述当输入
python render.py                                            # 12 骨架接触表
python sheet_gap.py                                          # 缺口屏接触表
```

## 输出信封

```json
{ "text": "...", "env": {"driving": false, "gear": "P", "speed": 0},
  "tier": "library", "screen": "氛围灯-色轮", "genre": "picker",
  "confidence": 0.84, "degraded": false, "ok": true, "components": 54,
  "evidence": ["screen:氛围灯-色轮", "kw:氛围灯"],
  "reasons": ["该屏幕今天还没有已交付版面，用通用骨架拼装"],
  "messages": [ ... A2UI v0.9 ... ], "errors": [], "warnings": [] }
```

- `tier`：这次是谁给的答案，日志里要记。
- `confidence`：library = `0.62 + score*0.38`；inference = 模型自评（≤0.85）；fallback = 0.3。
- `degraded`：界面可看但不该是这个场景的最优解（行车态、缺版面、兜底）。
- `ok=false`：明确"这里不该出车机界面"（比如 41 张非车机卡）。

## 文案真值：demo / bind 两套编译

- **业务数值一律走绑定**。`library.py` 的 `BIND_DATA` 登记「数据位置 → 数据模型路径」，
  `compile.py --mode bind` 会把这些槽位的字面量换成 `{"path": ...}`，数据模型里放 `—` 占位。
- `SCREEN_DATA` 里的数字只是**演示值**（`--mode demo`，用于出图和联调），不是需求真值。
- 现状：32 屏 125 处已绑定（导出 120 个绑定槽位）；4 处静态文案允许演示；待定 0 处；各骨架共 39 处默认演示值。
  12-03 按推荐规则批量定：动态量 → 绑定（取不到值运行时显示 `—`），静态文案 → 允许演示；结论写在 `library.py` 的 `_BIND_SETTLE` / `ALLOW_DEMO`。
  清单见 `inventory/verification/文案真值清单.xlsx`（`python truth_audit.py` 重建）。
- 运行时取不到值就显示 `—`，由服务在发消息前把真实数据塞进数据模型，或直接改组件文字。

## 补一屏怎么做

1. `library.py` · `SCREEN_MAP` 加一行 `"屏幕名": (genre, layout|None, parked_only)`。
2. `library.py` · `SCREEN_DATA` 填演示文案（可选字段，缺了用 `recipes.GENRE_DEFAULTS`）。
3. 数值字段登记到 `BIND_DATA`（数据位置 → 数据模型路径），否则真值没法接。
4. 跑 `python library.py && python compile.py --all && python export.py`。

零布局代码。只有当"12 个骨架都不像这个屏"时，才去 `recipes.py` 加第 13 个骨架，并同步
`prompts/scene-spec.md` 的闭集表与槽位说明；只是槽位排布不同（例如「充电地图」= map + 点位层）
就用 `LAYOUT_RECIPES` 加一个 layout 变体，不动闭集。

扩展规则（写死，避免拍脑袋加骨架）：**① 至少 3 屏需要 ② 与最近骨架的槽位差异 ≥60% ③ 这 3 屏都不是临时态**。
按此规则目前一个都不够格，候选先记账：通话/热线、外部系统接管（CarPlay/投屏）、搜索输入、熄屏/低电保护。

## 关键实现细节（踩过的坑）

- `HmiText` 没有 `valign/height`：渲染器按 `top=y`、`height=size*1.3`，垂直居中必须在布局里算
  （`recipes.label()` 用 `off=round((h-round(size*1.3))/2)`）。按钮文字"上下左右都居中"就靠它。
- `HmiScreen` 永远铺地图底图：整屏场景必须再压一个不透明 `HmiPanel(0,0,1920,1200)`。
- 状态栏文字 `x+width` 不能超过 1920（曾经 `x=1760,width=200` 让 73 屏全爆越界）。
- `HmiHotspot` 会渲染自己的 `label`，旁边另有 `HmiText` 时要省掉 `label`。
- 区域词（座椅/后排/前排/副驾）不能算"某屏专属证据"，否则"后排座椅按摩"会被"空调-后排/座椅"抢走；
  同一屏的族首词（导航/氛围灯）也只算族证据，否则未交付版面的兄弟屏会把词独占。
- 检索评分 = `max(lexical, semantic)`：lexical 是 bigram Dice + 精确名命中，semantic 是
  `0.25 + 0.16*专属词命中 + 0.15*族词命中`；阈值 0.40。
- Edge 无头截图：`subprocess.run(..., capture_output=True, text=True, errors="replace")`，
  否则 Edge 的 GBK 输出会抛 `UnicodeDecodeError`。
- 本地模型（127.0.0.1:8090，qwen3.8-flash-next）：空回复/结构异常要重试 2 次，最后抛
  `InferenceUnavailable` 交给第三层；`parse_spec` 对 `None` 内容要抛 `SpecInvalid` 而不是 `AttributeError`。

## 当前数字

- 参考库：76 屏（73 Excel + 3 扩展）/ 249 卡 / 40 屏有旧专用版面 / 36 屏已填示例数据
- 编译：76/76，0 错误（demo 与 bind 两种模式都过）
- 口语评测 43 条：仅参考库 88.4% 精确 / 93.0% 同族；开推理层 95.3% / 100%（fallback 0）
- 三层分布（开推理）：library 40 / inference 3 / fallback 0
- 数值真值：32 屏 125 处已绑定（120 个槽位导出）；允许演示 4 处；待定 0 处；骨架默认 39 处
