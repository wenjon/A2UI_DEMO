# HMI 双通道：模板 + 自由拼装（设计）

日期：2026-12-02
状态：已确认（用户 2026-12-02 00:30 批准四项决策与整体方案）
仓库：`D:\Ai\A2UI`（非 git 仓库，本文档不提交版本库）

---

## 1. 背景

现有车机 UI 管线是「固定套路 + 意图匹配」：

- 素材层 `demo/server/hmi-registry.ts`：104 条素材（3D/2D 两变体），每条带实测几何、分组、槽位容量；13 个车机组件。
- 槽位组装 `demo/server/hmi-composer.ts`：12 个槽位发射器（`EMITTERS` 的 player / stage / rest / status / nav / route / gauge / buttons / zoom / progress / dash / hud；`map` 没有发射器），坐标全部来自注册表。装配有部件级 `composed`、整块 `panel`、整块可点 `panel+可点` 三种，另有 `SCREEN bare` 的无挂件对照。
- 原型库 `demo/server/hmi-archetypes.ts`：`ARCHETYPES` 写死 10 个原型（导航中 / 找车位 / 媒体 / 音乐播放 / 空调 / 游戏 / 小憩 / 仪表 / 辅助驾驶 / 即将到达；现在已加到 11 个，多了 `stargaze` 星空），每个原型的槽位集合、默认数据、卡片文案（`archetypeCards`，:406-446）都写死。
- 意图层 `demo/server/intent.ts` 调 `demo/server/hmi-archetypes.ts` 的 `archetypeFromRequest`：有序关键词正则（`hmi-archetypes.ts:386-403`，现为 11 条，末条是 navigation 自己的关键词）匹配到原型之一，再抽证据填 `data`；匹配不上直接兜底 `navigation`，调用方**不可分辨是「命中 navigation」还是「没命中」**（`hmi-archetypes.ts:458-460`；本轮新增的 `matchArchetype` 在 `:449-456`，就是为了让调用方能分辨）。`intent.ts` 文件头注释明写「这里只选原型、填槽位、填数据，不画布局」。
- 模型层 `demo/server/prompt.ts`：车机块 DSL（`HmiBlockKind` 共 17 个块：SCREEN / NAV / ROUTE / SPEED / STATUS / POI / MAP / CONTROL / LABEL / HIDE / SHOW / CARD / ICON / MODE / CLIMATE / MEDIA / FREE），规则明写「默认挂件不需要写」「只写需要改的部分」；自由坐标只有 `MAP / LABEL / POI / ICON` 四个孔（`FREE` 的坐标在自己的 JSON 里，不占这套孔）。
- 校验层 `demo/server/validate.ts`：规格驱动属性白名单（`normalizeComponents`）+ 几何门禁（热区 ≥44、重叠 ≤25%）。
- 渲染层 `demo/src/hmi/hmi-catalog.tsx`：13 个组件，1920×1200 设计空间，绝对坐标渲染。其中只有四个通用原语：`HmiPanel`（矩形 + 填充/圆角/描边/透明度）、`HmiText`（文字 + 字号/颜色/对齐/字体/加粗）、`HmiAsset`（注册表素材）、`HmiHotspot`（热区 + 动作 + 高亮绑定）。

结果：没有模板的场景（充电等待、停车缴费、洗车模式、赛道计时……）只能退回导航屏；模型无法表达「这个场景独有的卡」。

目标：在保留模板稳定性的前提下，增加一条**按场景描述现场拼装新卡片**的自由通道；失败时回退模板，并在界面上用 toast 告知用户「没识别出这个场景」。

## 2. 目标 / 非目标

**M1 目标**

1. 请求可显式或自动进入「自由通道」；自由通道在**卡片区**内拼装最多 8 个元素（卡片 + 文字 + 图标 + 热区）。
2. 自由层校验不过时**重试一次**，仍不过则整屏回退模板，并在屏幕上显示 toast 说明原因。
3. 端上（React Web 与车机 WebView）**零新增组件**，全部由现有 4 个原语表达。
4. toast 在 `/api/push` 推送到车机后仍然存在。

**非目标（YAGNI，明确不做）**

- 不做任意锚点区浮层（M2）。
- 不做整屏 scene-v2 布局树、不做 `row/col/list`、不做环形仪表（M3）。
- 不引入外部图片 URL、不做 SVG 自由绘制；素材只能来自注册表。
- 不做多屏（`cluster` / `passenger` / `hud` surface 标为未使用，产品只有中控一块屏）。
- 不做滚动列表、动画编排、手势。

**命名约定**：早期沿用的槽位名 `hud` 实际是**中控屏上的卡片区**（`x600 y140 1060×420`），不是抬头显示。新代码与文档一律写 `cards`（卡片区），旧 key `hud` 保留兼容。

## 3. 已定决策

| 编号 | 决策 | 选择 | 理由 |
|---|---|---|---|
| D1 | 自由通道何时触发 | **模板优先、自由兜底、显式可强制**（auto 默认） | 常规场景保持稳定与低成本；自由通道只接「模板没有 / 匹配弱 / 显式要求」 |
| D2 | M1 自由范围 | **卡片区起步，契约按整屏设计** | 当周可见真机产出，同时不把 M3 的契约债留到后面 |
| D3 | 零件权限 | **只允许现有 4 原语自由拼装**，素材仅注册表 key | 端上零改动，能拼出「图标 + 两行字 + 按钮」这类新卡 |
| D4 | 失败策略 | **重试一次 + 回退模板 + toast** | 一次重试覆盖格式小错；两次都错说明接不住，回退最稳 |
| D5 | toast 实现 | **`root.notice` + `HmiScreen` 顶部浮层** | `/api/push` 只转发 `messages`，响应元数据到不了车机；属性在树里才能随推送到达 |

## 4. 数据流

```
请求（一句话 / 显式参数）
        │
        ├── matchArchetype(request) ──► 命中且证据≥1 ──► 模板通道（现有管线，不变）
        │
        └── 未命中 / 显式 free ──► 自由通道
                                     │
                     buildFreeSystemPrompt（素材候选 + 动作白名单 + 区域坐标）
                                     │
                              FREE {json} 一行块
                                     │
                        parseFreeElements → compileFreeform
                                     │
                     校验（错误码）──► 有错：repair 一次（现有 generate 循环）
                                     │
                              仍错 ──► 丢弃自由层，回退模板 + root.notice
                                     │
                            toMessages → /api/push / SSE → Web 与车机 WebView
```

M1 的自由元素与模板骨架**同时存在**：状态栏 / 导航卡 / 路线条 / 时速表 / 按钮组 / 缩放 / 进度条 / 车控栏照常，自由元素落在卡片区并压在骨架之上。进入自由通道时**清空骨架卡片**（`archetypeCards`），避免与自由卡重叠。

## 5. 数据契约

### 5.1 块 DSL 新行

```
FREE {"zone":"cards","elements":[...]}
```

- 一行一个 JSON 对象，跟在现有 16 个块之后（`FREE` 是第 17 个）；行内不允许换行。
- 解析器在 `demo/server/hmi-blocks.ts`（现有 `parseHmiBlocks` 的 kind 表新增 `FREE`），两条生成路径（直接 `hmi` 路径与 `compileSceneSpec` 路径）共用同一解析器。
- JSON 解析失败 → warning `free_bad_json`（不抛异常，走 repair）；该行整体丢弃。

### 5.2 `SceneSpec` 扩展（向后兼容）

```ts
// demo/server/scene-spec.ts，version 仍为 'scene-v1'
freeform?: {
  zone: 'cards';
  elements: FreeElement[];
};
```

- 缺省不出现 = 模板通道，行为与现在完全一致（示例 40–47 逐字节不变）。
- `compileSceneSpec` 把 `freeform` 转成一行 `FREE {...}` 块再编译，保持「spec → 块文本 → 组件树」的单一通路。

### 5.3 `FreeElement`（只有四种）

```ts
type FreeElement =
  | {kind: 'panel';   x: number; y: number; w: number; h: number;
     fill?: string; radius?: number; border?: string; opacity?: number}
  | {kind: 'text';    x: number; y: number; w: number;
     text?: string; path?: string;            // 二选一：字面量或数据绑定
     size?: number; color?: string; align?: 'left' | 'center' | 'right';
     font?: 'cn' | 'num'; bold?: boolean}
  | {kind: 'asset';   x: number; y: number; w: number; h: number; asset: string}
  | {kind: 'hotspot'; x: number; y: number; w: number; h: number;
     action: string; label?: string; bind?: string};
```

映射：`panel → HmiPanel`、`text → HmiText`、`asset → HmiAsset`、`hotspot → HmiHotspot`。元素里只出现这些字段，不透传任意属性。

### 5.4 区域、网格、数量、z 序

| 项 | 值 | 来源 |
|---|---|---|
| 区域 `cards` | `x=600, y=140, w=1060, h=420` | `hmi-registry.ts` 的 `hud` 槽 rect |
| 元素坐标 | **相对区域左上**，编译时加区域偏移 | 本文档 |
| 网格 | **8pt 吸附**（`round(v/8)*8`） | 本文档 |
| 内边距 | 16px（四周） | 本文档 |
| 数量上限 | 8 个元素（卡片区容量 6 + 文字/图标伴随） | 槽位容量 6 + 余量 |
| z 序 | 无元素级 z：端上按 `root.children` 顺序绘制；编译时把 `panel` 前置在任何非 panel 元素之前（组内保持声明顺序） | 本文档 / `demo/server/hmi-freeform.ts:160-210` |

## 6. 生成端（prompt / 解析 / repair）

### 6.1 新 prompt

`demo/server/prompt.ts` 新增 `buildFreeSystemPrompt(variant)`：

- 说明「只输出一行 `FREE {...}`（可选再带现有块补充文字）」，给出四种元素的字段表与一个完整示例（充电等待卡）。
- 素材候选：直接给 `promptAssetText(variant)` 的输出——CONTROL / STATUS / MAP / PLATE 四组（3D 26 个 key：CONTROL 11 + STATUS 5 + MAP 7 + PLATE 3）；2D 是 MAP / PLATE 两组 + 一行 2D 控件名（21 个 key），加一句「只能用这些 key，不允许自创」。
- 动作白名单：现有动作名（`open_vehicle_menu`、`open_media`、`open_phone`、`next_instruction`、`toggle_route_pause`、`exit_navigation`、`zoom_in`、`zoom_out`、`recenter_map`、`cycle_volume`、`toggle_defrost`、`set_temp_driver` 等）+ 允许 `custom:` 前缀的动作（如 `custom:start_charging`）；动作名最终仍要过校验。
- 坐标说明：区域 1060×420，坐标按 8 的倍数；字号 16–60；热区最小 44×44。
- 明确「不要写 `HmiAsset`/`HmiText`，只写元素 kind」。

### 6.2 解析

新文件 `demo/server/hmi-freeform.ts`：

```ts
parseFreeElements(raw: string): {elements: FreeElement[]; warnings: string[]}
compileFreeform(elements: FreeElement[], options: {variant: HmiVariant; nextId: (prefix: string) => string}):
  {components: Record<string, unknown>[]; issues: FreeIssue[]}
```

### 6.3 重试

- 校验错误列表转成 repair prompt 的一段（复用 `demo/server/generate.ts` 的 `attempts` 循环；M1 只允许 2 次尝试）。
- 第二次仍失败 → `compileHmiBlocks` 丢弃自由层、输出模板屏，并在 root 上写 `fallback` 与 `notice`。

## 7. 校验与错误码

| 错误码 | 触发 | 处理 |
|---|---|---|
| `free_bad_json` | `FREE` 行不是合法 JSON / 结构不对 | 丢弃该行，repair |
| `free_out_of_zone` | 吸附后矩形超出区域（含 16px 内边距） | repair |
| `free_overlap` | 同层元素矩形重叠 > 25%（`panel` 是底板，`panel` 与它内部的内容不算重叠；只看 `panel`↔`panel`、非 `panel`↔非 `panel`） | repair |
| `free_unknown_asset` | `asset` 不在注册表或与变体不符 | repair |
| `free_bad_action` | `action` 为空或不在白名单；`bind` 不是 `/state/...`；text 的 `path` 不是以 `/` 开头的绝对数据路径 | repair |
| `free_too_many` | 元素数 > 8 | repair |
| `free_bad_size` | 字号不在 16–60、热区 < 44×44、`w/h` ≤ 0 | repair |

校验顺序固定（结构 → 区域 → 尺寸 → 重叠 → 素材 → 动作），错误一次性全部报出，便于 repair 一次改完。

一个脚本里出现多个 `FREE` 块时按「全有或全无」处理：**任一** 块失败，整片自由层丢弃、回退模板（避免半套自由层与骨架卡叠画）。不带载荷的裸 `FREE` 行算 `free_bad_json`，同样触发回退与 notice。

吸附后的 `w/h` 若变成 0（例如 `w=1`），同样算 `free_bad_size`，避免编译出 0 宽组件。

## 8. 回退与 toast

### 8.1 root 上的字段

```jsonc
{
  "id": "root",
  "component": "HmiScreen",
  "assembly": "composed",
  "notice": {
    "text": "没识别出这个场景，已用最接近的模板（导航中）"
  },
  "fallback": {
    "from": "free",
    "codes": ["free_bad_action"]
  }
}
```

- `notice` 只有 `text` 一个键：**不带 `codes`、不带 `ts`**（时间戳会让同一份产物每次重跑都不一致，也会让「逐字固定文案」这条测试失去意义）。失败原因码放在 `root.fallback.codes`，只给日志与统计用，不上屏。
- `notice` 只在本屏发生过「自由通道失败」时出现；成功时不存在，模板例逐字节不变。
- `HmiScreen` 规格新增 `notice` / `fallback`（`demo/server/hmi-registry.ts` 的 `hmiComponentSpecs()`，:439 起），否则 `normalizeComponents` 会把它砍掉。

### 8.2 客户端

`demo/src/hmi/hmi-catalog.tsx` 的 `HmiScreen` 实现顶部居中浮层：

- 深底 + 圆角 + 1 行文字；`codes` 不上屏（只用于日志与统计）。
- 3 秒后消失（无过渡动画），点击可立即关闭。
- Web 与车机 WebView 共用同一实现，因此 `/api/push` 推送后 toast 照常出现（不需要改 `demo/src/App.tsx` 与 `StreamClient.kt`）。

### 8.3 文案

固定文案：「没识别出这个场景，已用最接近的模板（{原型名}）」。原型名取回退后的 archetype 中文名（`ARCHETYPES[key].name`）。

## 9. 通道决策

### 9.1 新函数

```ts
// demo/server/hmi-archetypes.ts（正则与别名都在这里）
export function matchArchetype(request: string): {key: string; matched: boolean; evidence: string[]};
```

- 复用 `ARCHETYPE_HINTS`，但返回 `matched=false`（`key='navigation'`）时不再等同于「命中 navigation」。
- 原 `archetypeFromRequest` 保留，内部改为调用 `matchArchetype`（行为等价）；`demo/server/intent.ts` 改用 `matchArchetype` 以便判断是否命中。

### 9.2 决策表

| 条件 | 通道 |
|---|---|
| 请求参数 `channel=free`，或需求里出现「自定义界面 / 设计一屏 / 全新界面 / 没有现成样式」 | free |
| `channel=template` | template |
| `matchArchetype` 命中且 `evidence.length ≥ 1` | template |
| 未命中（`matched=false`） | free |
| free 两次校验失败 | template + `notice` |

### 9.3 参数

- `channel: 'auto' | 'template' | 'free'`，默认 `auto`；**两个入口都接受**：`POST /api/generate` 的 body（`android-demo/server/a2ui_console_server.py:1298` 的 `_channel_value`）与 `GET /api/hmi/scene` 的 query（`:1143`）。两者都经 `run_hmi_cli` 拼成 `--channel <v>`（`:548-549`）；`auto` / 拼错 / 缺省都不拼这个参数，argv 与改动前一字不差。
- `/api/generate` 只在 `surfaceKind` 是 `hmi` / `hmi-car` / `car` / `车机` 时读 `channel`（`:1292-1298`）；其它 surfaceKind（如 `basic`）走 `generate_scene`，**完全不读**它（实测：`surfaceKind:"basic"` + `channel:"free"` 返回 `provider=local-rules` 的通用 16 件界面，没有 `archetype` 也没有 `free*` 组件）。
- 转发进 argv 之后，**只有走模型的那条路径会真正按显式通道改写结果**：`useModel:true` → `--model` → `runWithModel` → `generateUi(prompt,'hmi',{channel})` → `generateFromHmi(request, channel)`（`demo/server/generate.ts:289-294`）。`composer` 分支继续走确定性路径（`blocksFromPrompt` + `--script` → 编译），不消费 `channel`；`intent` / scene-spec 分支在读到它之前就 return 了（`demo/server/hmi-cli.ts:449-450`、`:455-485`）。
- `channel` 不写进 CLI stdout，也不出现在 HTTP 响应里：它只记在 `GenerateResult.channel`（`demo/server/generate.ts:33`）与服务端日志的 `[console] hmi generate (model) channel=free: …` 那一行（`a2ui_console_server.py:1306-1308`）。
- 实测对照（同一句写着「自定义一个新界面」的 prompt，`useModel:true`）：`channel:"template"` → `provider=model:qwen3.8-flash-next`、`archetype=navigation`、**37 件、`free*` 一个都没有**；`channel:"free"` → 同一原型骨架 + **`free1..free5` 共 61 件、零 warning、无 `notice`**。两次响应里都没有 `channel` 字段。

## 10. 示例、自检、门禁

### 10.1 示例

| 文件 | 内容 | 预期 |
|---|---|---|
| `48_hmi-free-cards.json` | 充电等待场景：自由拼出 1 张卡（底板 + 2 行字 + 1 个热区） | `channel=free`、`assembly=composed`、56 个模板组件 + 4 个自由组件 = 60、无 `notice` |
| `49_hmi-free-fallback.json` | 故意写未登记动作（`hack_me`） | 回退模板（56 件），`root.notice` 只有 `text`、`root.fallback.codes` 为 `["free_bad_action"]` |

`demo/server/gen-example-hmi.ts` 增加两条 EXAMPLES，总账从「共 8 份 / 343 组件」变为实际值：**10 份 / 459 组件 / 1 条 warning**（`manifest.json` 54 条 / 9,939 B）。

### 10.2 自检第 21 节（新增）

1. `matchArchetype('导航中')` → matched=true、evidence ≥1；`matchArchetype('充完电等 20 分钟')` → matched=false。
2. `FREE` 块合法 → 组件数增加、元素矩形与区域偏移一致，panel 编译期前置（无元素级 z）。
3. 7 类错误码各一例（`free_bad_json` / `free_out_of_zone` / `free_overlap` / `free_unknown_asset` / `free_bad_action` / `free_too_many` / `free_bad_size`）。
4. 回退路径：两次失败后组件树是模板屏、`root.fallback` 与 `root.notice` 都在、`notice.text` 含原型中文名。
5. 成功路径：`root.notice` 不存在。
6. 兼容：示例 40–47 重生成逐字节不变（哈希比对）。
7. `normalizeComponents` 之后 `root.notice` 仍在（规格已登记）。

落地偏差：第 21 节实际是 **57 个断言点 / 69 条 ok**（不是这里估的 7 条、也不是 §12 写的 14 条）——错误码、落盘样本、prompt 示例、scene-spec 分支各都要逐条钉住，压缩到 14 条会漏掉「48 逐字段 / 49 只带 text」这类回归。总数从 268 涨到 337 条 ok。

### 10.3 门禁

- `node demo/server/selftest-hmi.ts`（268 → 337，第 21 节落地 57 个断言点 / 69 条 ok，见 §10.2）
- `node sketch-tools/check-spec-refs.mjs`（新增引用行号必须重扫）
- `node sketch-tools/check-asset-variants.mjs`
- `.\node_modules\.bin\tsc.cmd --noEmit`（workdir `demo`）
- `npx vite build`
- 真机：MuMu 截图 + 点自由卡热区 + logcat 证据

## 11. 里程碑

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1（本阶段） | `FREE` 块、卡片区、校验 7 码、重试一次、回退 + `notice` toast、示例 48/49、自检第 21 节、文档同步 | 自检全绿、示例 40–47 逐字节不变、真机截图（成功卡 + 回退 toast） |
| M2 | 任意锚点区、成功率统计（`free ok / fallback(code)` 计数）、`channel` 下放 `/api/hmi/scene` | 统计可查、锚点区校验通过 |
| M3 | 整屏 scene-v2 布局树（stack/row/col/list）+ 视觉原语（gauge/pill） | 新组件 + 新门禁 + 自检矩阵 |

## 12. 风险与对策

| 风险 | 对策 |
|---|---|
| 自由卡与骨架卡片重叠 | free 通道清空 `archetypeCards`；校验按吸附后坐标判重叠 |
| 模型编造素材 key | prompt 只给候选表；`free_unknown_asset` 拦住并用 repair 纠正 |
| 8pt 吸附造成轻微重叠 | 校验在吸附后判重叠，报 `free_overlap` |
| 端上渲染层顺序与模板卡片冲突 | 无元素级 z：端上按 `root.children` 顺序绘制、panel 编译期前置，且 free 通道无骨架卡 |
| `/api/push` 拿不到元数据 | toast 走 `root.notice`（在 messages 里）——这是 D5 的根因 |
| 自检规模膨胀 | 21 节只保留 14 条，错误码用表驱动参数化（实际落成 57 个断言点 / 69 条 ok：表驱动撑住了错误码，落盘样本与 prompt 示例又各加了几条） |
| token 成本 | 自由通道只在未命中/显式时启用；free prompt 只给候选素材，不给全表 |

## 13. 验收标准（M1）

1. 一句话「帮我做一个充电等待的界面」在未命中模板时走自由通道，真机截图确认新卡（图标 + 两行字 + 可点按钮）；证据看 hub 日志里的 `channel=` 行（如 `[console] hmi generate (model) channel=free: …`）。`/api/status` 的 `lastScene` 只有 `{title, count, at}`、不带通道；代码里也没有 `[hmi channel] free ok` 这条日志。
2. 故意让模型写出区域外坐标 + 未登记动作 → 重试一次后回退模板，屏幕顶部出现 toast「没识别出这个场景，已用最接近的模板（导航中）」。
3. `?example=48` / `?example=49` 真机截图各一张；49 的 toast 可见。
4. 自检 341 条 / 0 FAIL；示例 40–47 哈希不变（48/49 追加）；tsc 0；build 通过。
5. 文档同步：`hmi-slot-assembly`、`hmi-block-language`、`generation-pipeline`、`docs/hmi-features-and-sim.md`、`README`。

## 14. 待定（M1 不做，留档）

- 自由通道成功率与失败类型是否暴露到 `/api/status`（M2）。
- 是否允许「无模板兜底」（free 失败也不回退、只显示 toast + 空卡片区）——M1 明确回退模板。
- `custom:` 动作在端上如何真正生效（现在大部分走本地 `applyHmiAction`；M1 只校验登记，不保证端上业务实现）。
