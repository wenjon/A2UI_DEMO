# 上下文滑动窗口与指代解析（设计文档）

- 日期：2026-12-04
- 状态：已获用户批准（方案 A：确定性指代 + 5 轮窗口进推理提示词）
- 范围：`demo/`（5173 生成面板）、`android-demo/`（8787 控制台 + App）、`inventory/resolver` 提示词

## 1. 背景与问题

用户实测两轮对话：

1. 「我怀疑去的某个餐厅有好几家」→ 车机出「导航-语音搜索」候选列表（正常）。
2. 「我选第一个吧」→ 车机出「座椅-调节」（异常）。

排查结论：问题与检索、锚定、候选生成均无关；根源是**整条链路没有上下文**：

- `demo/server/hmi-resolver.ts` 的 `resolveIntent(text, env)` 只接收当前一句话；
- `buildInferenceUser()` 的提示词只有「当前意图 + 环境 + 参考图库最接近的 3 屏」；
- 5173 的 `/api/generate` 与 8787 的 `hmi_scene()` 都是无状态一次性调用。

「我选第一个吧」在参考库检索中命中分不足，落入第二层推理；模型没有上一屏候选列表，只能自由猜 genre，这次猜到 `control`、锚定到「座椅-调节」。缺少上下文，换任何句子都会随机跑偏。

## 2. 目标

1. 支持**多轮指代**：`第 N 个 / 就它 / 换一个 / 刚才那个` 能解析到上一屏的候选项；
2. 支持**连续追问**：最近 5 轮场景信息随推理提示词注入，让模型理解「再低一点」「换首歌」这类补充；
3. 提供**滑动窗口**管理：默认 5 轮、可配置、超限先进先出、会话 TTL 回收；
4. 不破坏既有单轮行为：不带会话的请求与今天完全一致；
5. 控制台与 demo 共用同一套 node 实现，Python 侧（eval/对账）本轮不接窗口。

非目标：跨设备共享会话、长期记忆、用户画像、把窗口写盘。

## 3. 数据模型

### 3.1 ContextTurn（窗口内一轮）

```ts
interface ContextCandidate {
  index: number;        // 1-based，与屏幕上的自然顺序一致
  label: string;        // 行主文本（如「中央商场」）
  sub?: string;         // 行副文本（如「12.4 km · 空闲 4/8」）
}

interface ContextTurn {
  text: string;                   // 用户原话
  tier: 'library' | 'inference' | 'fallback';
  screen: string | null;          // 解析出的屏名
  genre: string;                  // 骨架
  candidates: ContextCandidate[]; // ≤6 项；无候选时为空数组
  picked?: {index: number; label: string}; // 本轮若是指代选择，记录选中的候选项
}
```

### 3.2 ContextWindow

- 长度上限 `A2UI_CONTEXT_TURNS`，默认 5，环境变量 `0` 表示关闭上下文（回滚开关）。
- 超限：从头部丢弃最旧一轮（先进先出）。
- 会话存储：`sessionId -> ContextTurn[]`，内存 Map；最后一次写入起 30 分钟无请求即回收（`A2UI_CONTEXT_TTL_MIN` 可调）。
- 空窗口等价于没有上下文，提示词不附加任何块。

### 3.3 Envelope 扩展

`resolveIntent` 返回值新增（可选字段，老调用方不受影响）：

```ts
context?: {
  windowSize: number;                 // 本次请求前窗口轮数
  followup?: {
    kind: 'ordinal' | 'next' | 'deictic';
    picked: string;                   // 解析到的候选 label
    fromScreen: string | null;        // 上一屏屏名
  };
};
```

## 4. 候选抽取（通用，不按屏写死）

输入：解析结果 `messages`（原始 A2UI 三条消息）。**优先用 `updateDataModel.value` 的结构化数据**（本次已核对：73 屏全部带 `value`），而不是猜几何。

### 4.1 来源优先级

| 优先级 | `value` 键 | 典型屏 | 取法 |
| --- | --- | --- | --- |
| 1 | `rows` | grid / list / settings | 每行 `[label, sub]`，取前 6 行 |
| 2 | `options` | picker（如「氛围灯-色轮」`[["暮光紫",true],...]`） | 每项 `[label, 选中标记/说明]`，取前 6 |
| 3 | `pins` | map 类（POI 点） | 取 pin 名称，最多 6 |
| 4 | `bubbles` | chat（`[["我","打开通风"],["NOMI","已打开"],...]`） | 最近 3 条 + 下方 `actions` 一并作为候选 |
| 5 | `actions` | 有按钮的屏（`[["一键复位","reset"],...]`） | 取按钮 label，最多 6（补足前三档不足时） |
| 6 | HmiText 几何兜底 | 其它（hero/map 卡等） | 收集 `HmiText.text`，按 `y` 升序、同 `y` 按 `x` 升序遍历，过滤停止词表（时间/状态/关闭/×/车辆/空调/座椅/媒体/电话/返回/行车可用/暂停/上一步/下一步等，集中维护），去重后取前 6；同一行（`y` 差 ≤28 px）相邻两文本按 `label`/`sub` 配对 |

- 所有档位最后统一去重、截断到 6 项，`index` 按上述自然顺序 1..N；
- 多档同时存在时按优先级叠加（例如 list 屏有 `rows` 又有 `actions`：`rows` 先占名额，`actions` 只在剩余名额里补）；
- 解析为 hero/兜底卡等无列表屏时 `candidates` 为空，窗口仍记录 `screen/genre`，指代解析回落普通路径。

## 5. 指代解析（确定性层，先于检索/推理执行）

### 5.1 正则族

- 序号：`第?[一二三四五六七八九十两\d]+个?`（含「第一个」「第2个」「第三个」）。中文数字 1–10 映射；`第 N 个` 超出候选数 → 不解析（回落）。
- 指代：`选[它他她]|就[它他她]|这个|那个|刚才那个|上一个` → 默认取「上一次明确选中的候选」（窗口里最近一个 `followup` 记录）；没有历史则取候选 1。
- 相对：`换一个|下一个|再来一个|后面那个` → 找最近一个候选 ≥2 的轮次，取「该轮 `picked.index` + 1」，越界回到第 1 项；
- 大小写/标点/语气词容错：先做全角转半角、去首尾标点、去「吧/呢/啊/了」等语气词再匹配。

### 5.2 触发条件

- `windowSize >= 1`；
- 上一轮 `candidates.length >= 1`；
- 规则命中。三个条件不同时满足 → 不做指代解析，按普通单轮输入处理。

### 5.3 输出

`Followup { kind, candidate, previousScreen, previousGenre }`，用于合成可解析句与面板说明。

## 6. 合成可解析句（内部用，面板仍显示原话）

指代命中后，按上一屏 genre 生成一句「完整意图」，再走正常 `resolveIntent`（提示词里同时带窗口）：

| 上一屏 genre | 合成句 |
| --- | --- |
| map / grid / list | `导航去「{label}」`（地点/目的地类） |
| picker / control / settings | `把「{label}」设到「{previousScreen}」` |
| chat | `用户回复「{label}」` |
| 其他 | `「{label}」` |

- 合成句文本进入 `resolveIntent` 的第一层检索与第二层推理；
- 若合成句仍解析为 `fallback`，保留回退屏并写明：`原因：上下文选择未能映射到可用屏`；**不静默造屏**。
- 展示层：`resolver.context.followup.picked` 提供给 5173 摘要栏与控制台右栏。

## 7. 提示词层

### 7.1 `prompts/scene-spec.md` 新增一节（通用规则，非 case）

```
## 上下文（最近对话）
输入里可能带「最近 N 轮」：每轮有用户原话、当时屏名、骨架、候选项编号。
规则：
1. 本次输入是上一轮的回答/指代（如「第 N 个」「就它」「换一个」「再低一点」）时，
   必须先结合上下文解释，不要重新猜一个无关骨架。
2. 选择类追问：延续上一屏同一意图领域的 genre，并把被选中候选文本填进该 genre 对应槽位；
   不得把候选文本丢进与意图无关的槽位。
3. 与上下文无关的新输入：按新意图正常解析，不许为了「连贯」硬凑。
4. 上下文缺失某项时不猜测，按缺值规则输出（业务数值不编造）。
```

### 7.2 `buildInferenceUser` 附加窗口块

窗口非空时，在「用户意图」与参考图库之间插入：

```
最近 5 轮（最近在后）：
- [1] 用户：找附近有停车场的餐厅 → 屏「导航-语音搜索」(grid)
      候选：1. 中央商场 2. 人民公园 3. 老码头 4. 世纪大道 5. 滨江公园 6. 城东
- [2] 用户：我选第一个吧 →（本次）
规则：本次是对上一屏的回应吗？若是，请延续同一意图领域并填对应槽位。
```

- 每轮候选最多 6 项，超出省略为「等 N 项」；
- 窗口为空时不加块 → 单轮时延与今天相同。

## 8. 接入点

### 8.1 新模块 `demo/server/hmi-context.ts`

- `ContextTurn` / `ContextWindow` 类型；
- `extractCandidates(messages)`；
- `parseFollowup(text, window)`；
- `composeFollowupText(followup, window)`；
- `windowBlock(window)`（提示词块）；
- `recordTurn(window, turn)`（FIFO 裁剪）；
- 无 LLM 依赖，可独立单测。

### 8.2 `demo/server/hmi-resolver.ts`

- `resolveIntent(text, env & {history?: ContextTurn[]})`；
- 指代命中 → 合成句 + `context.followup`；否则原句 + 窗口；
- `callInference` 透传窗口块；
- 返回 `envelope.context`。

### 8.3 `demo/server/hmi-cli.ts`

- 新增 `--history <file>`（JSON：`{turns: ContextTurn[]}`），只对 resolver 路径生效；
- 无 `--history` 时行为与今天逐字一致。

### 8.4 `demo/server/plugin.ts`（5173）

- `/api/generate` body 增 `sessionId?: string`；缺省时服务端生成 `crypto.randomUUID()` 并返回；
- Map `sessionId -> ContextWindow`（模块级、TTL 30 min）；
- 生成后 `recordTurn`；`resolverGenerate` 返回 `context`；
- 打开 `A2UI_CONTEXT_TURNS=0` 时不建窗口（回滚）。

### 8.5 `demo/src/App.tsx`（5173 面板）

- `sessionStorage` 生成/复用 sessionId（首屏没有就生成，请求带上，响应回写）；
- 摘要栏加标签：`上下文 N 轮 · 已解析「第 1 个」→ 中央商场`（仅当 `context.followup` 存在）；
- 请求体加 `sessionId`；其余 UI 不变。

### 8.6 `android-demo/server/a2ui_console_server.py`（8787）

- 模块级 `SESSION_WINDOWS`（dict[str, list] + `last_seen`），TTL 30 min，进程内线程锁保护；
- `hmi_scene(..., session_id=None)`：取窗口 → 写 `--history` 临时文件 → 调 `hmi-cli.ts --history` → 删除临时文件 → 记录本轮；
- `POST /api/generate`、`GET /api/hmi/scene`（用 `session` 查询参数）都接 sessionId；
- 响应 `data["context"]` 透传；
- 启动时打印「上下文窗口：磁盘无状态，进程内 5 轮 / 30 分钟 TTL」类说明。

### 8.7 `android-demo/console/app.js`

- 首次生成生成 sessionId，存 `localStorage`；每次生成/推送带 `sessionId`；
- 右栏加一行「上下文 N 轮」，有 `followup` 时显示「已解析：第 1 个 → 中央商场」；
- 清空会话按钮（可选）：`POST /api/session/reset` 清窗口。

### 8.8 Python resolver（inventory/resolver）

- 本轮**不接窗口**：eval/parity 是对单句的判据，保持逐字等价；
- 设计文档注明未来如需 CLI 复现多轮，再补 `--history`。

## 9. 配置

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `A2UI_CONTEXT_TURNS` | 5 | 窗口轮数；0 = 关闭上下文 |
| `A2UI_CONTEXT_TTL_MIN` | 30 | 会话无请求回收分钟数 |

## 10. 测试与验收

### 10.1 单测 `demo/server/selftest-context.ts`

- 滑窗：连续 6 轮，保留最近 5 轮，顺序正确；
- TTL：超过 TTL 后窗口作废；
- 序号解析：`第一个` / `第 2 个` / `第二个` / `换一个` / `就它` / 越界回落；
- 候选抽取（数据模型优先，四类都覆盖）：
  - `导航-语音搜索`（grid/rows）→ 前 6 行 label 正确、顺序正确；
  - `氛围灯-色轮`（picker/options）→ 6 个选项正确；
  - `座椅-调节`（control/actions）→ 按钮 label 正确；
  - `语音-对话`（chat/bubbles）→ 最近 3 条气泡 + 按钮；
  - 停止词过滤与去重：屏头的标题/副标题/底栏五键不进入候选；
- 合成句：map/grid/list/picker/chat 四种上一屏 genre 的合成句形状。

### 10.2 集成回放（HTTP，5173 与 8787 各一轮）

1. 「找附近有停车场的餐厅」→ 期望导航类屏，窗口含候选；
2. 「我选第一个吧」→ 期望导航类屏（map/grid/list），槽位含候选 1 的 label，`tier != fallback`，`context.followup.picked = 候选 1`；
3. 「第二个」→ 候选 2；
4. 「换一个」→ 候选 3（或相对规则说明）；
5. 连发 6 轮后窗口只留 5 轮（通过 `/api/status` 或 debug 字段校验）；
6. 不带 sessionId 的请求：与本轮改动前行为一致（对比同一句的 messages 逐字）。

### 10.3 门禁

- `tsc --noEmit`（demo）rc=0；
- `selftest-hmi.ts` 「全部通过」；
- `selftest-context.ts` 「全部通过」；
- `resolver-parity` 73/73 + eval 43/43 + 推演 3/3、diffs 0（单句路径不受影响）；
- `node --check android-demo/console/app.js`；
- `py_compile a2ui_console_server.py`；
- 面板截图 2 张（连续两轮对话 + 上下文标签）。

## 11. 风险与边界

1. **候选抽取是启发式**：未来新增「无列表屏」的指代类追问会回落普通解析（带 reasons），不静默造假。
2. **提示词变长**：5 轮 × 6 候选 ≈ 300–500 字，第二层时延预计 +0.2–1 s；第一层库命中不受影响。
3. **指代规则误判**：如「我要第一个的优惠」这类带数字但非选择的句子——规则要求同时有候选 + 序号 + 上一轮；不满足就不触发。
4. **会话不跨设备**：控制台生成场景后，App 是接收端；窗口以「生成侧」sessionId 为准。
5. **多实例**：8787 控制台单进程内存窗口；重启丢窗口（可接受，刷新页面即可重建）。

## 12. 回滚

- `A2UI_CONTEXT_TURNS=0`：关闭上下文（不建窗口、不注入提示词、不解析指代），单轮行为与原链路一致；
- `prompts/scene-spec.md` 的「上下文」段为附加段，删除即可回到今天的提示词；
- `--history` 为可选参数，缺省走原逻辑。

## 13. 待确认/后续

- 是否把窗口写盘（跨控制台重启恢复）——本轮不做；
- 是否在推理结果里加「置信度下降」标记——不做，避免端上判断复杂；
- Python resolver 多轮复现——本轮不做。
