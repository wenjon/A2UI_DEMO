# 能力：组件校验与规范化（hmi-validation）

## Purpose

模型输出不可信，块编译也可能被脏参数带偏。校验层是「产物必须能被 A2UI 渲染」的最后一道闸门：
能修的修（别名、枚举、默认值、坐标、素材名、root），不能修的报错，最后把组件表变成合法的 A2UI v0.9 消息。

主文件：`demo/server/validate.ts`（561 行）
规格来源：`demo/server/catalog.ts`（只有 HMI catalog 一份，规格由 `demo/server/hmi-registry.ts:335-438` 的 `Hmi*` 组件镜像给出）；通用界面的 basic catalog 规格随通用界面下线一起删了

## normalizeComponents 的执行顺序（必须按这个顺序理解）

```text
1 asComponentList      接受 [] / {components} / {updateComponents.components} / {messages:[…]}（从后往前找）/ {ui.components}
2 数量闸门             rawList.length > 120 → error「组件过多（N），最多 120 个」（只报错，不截断）
3 resolveComponentName 精确名 → 小写别名（39 条）→ 忽略大小写扫 specs
4 sanitizeId / uniqueId 非串 → c{index}；非法字符 → '-'；重复 → 追加 -2/-3…
5 未知组件             error「未知组件 "X"，只能用：<specs 全集>」，该组件丢弃
6 属性剥离             不在 allowedProps 的键删除 + 告警「${id}: 已移除不支持属性 X」
7 applyDefaults        缺必填时补默认值 + 告警（Text.text→''、Image.url→占位图、Icon.name→'star'、children→[]、Slider.max→100 …）
8 checkEnums           非法枚举 → defaultValue 或首个枚举 + 告警
9 checkAction          仅 Button / HmiHotspot：action 必须是 {event:{name, context?}}，否则 error
10 normalizeHmi        Hmi* 专属（见下）
11 root 推断           无 id==='root' 时：唯一未引用候选 → 改名 root 并 rewire；否则新造 Column 包一层
12 引用完整性          child/trigger/content 悬空 → error；children 悬空 → 过滤 + 告警；tabs[].child 悬空 → error
13 findCycles          DFS 检环 → error「组件引用成环：a → b → a」
14 可达性剪枝          从 root BFS，不可达的组件删除 + 告警
15 返回                 ok = errors.length === 0，components 保持输入顺序（Map 插入序）
```

## Hmi\* 专属规范化（`:210-334`）

| 组件 | 规则 |
| --- | --- |
| 所有 `Hmi*` | `variant` 归一为 `'2d' \| '3d'`（非 `'2d'` 一律 `'3d'`） |
| `HmiScreen` | `children` 非数组 → `[]` + 告警；**不校验** `mapAssets / hiddenAssets / slots / assembly` 的内容 |
| `HmiAsset` / `HmiHotspot` | `asset` 为空：`HmiAsset` → error「asset 必须是素材名」；`HmiHotspot` → 走「纯几何热区」分支（x/y 取整，`width/height = max(1, 现值 ?? 56)`，删 `anchor`） |
| 同上（有 asset） | 先 `hmiAsset()` 精确查；失败再 `resolveAssetKey` 并告警「素材 X 已映射为 K」；仍失败 → error「未知素材 "X"」；成功则 **x/y/width/height 一律由 `assetBox(entry, 现值)` 重写**，并删 `anchor` |
| `HmiPanel` | x/y 取整（缺省 0），`width/height = max(1, 现值 ?? 320/120)`，`fill` 非串 → `#0B1220`，`radius` 非数 → 18，`opacity` clamp 0–1，删 `anchor` |
| `HmiText` | `text` 为对象时 MUST 带非空 `path`，否则 error「text 绑定缺少 path」且置空；非串 → `String(text ?? '')`；缺 x/y → 按 0 处理 + 告警；支持 `anchor`（解析成素材 rect + 原偏移后删掉 anchor）；`size` 非有限 → 28 + 告警；`font` 默认 `cn`、`align` 默认 `left` |
| 其它 `Hmi*` | 只写 `variant` |

## toMessages 与 surfaceId

`toMessages(components, surfaceId)`（`:540-561`）MUST 恰好产出 2 条消息：

1. `{version:'v0.9', createSurface:{surfaceId, catalogId, sendDataModel:true}}` —— `catalogId` 由「组件里是否存在 `component` 以 `Hmi` 开头」决定：车机走 `hmiCatalogId()`（`https://luckplusone.cfifa.com/a2ui/hmi/catalog.json`），通用走 `CATALOG_ID`（`https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json`）。
2. `{version:'v0.9', updateComponents:{surfaceId, components}}`。

`updateDataModel` MUST NOT 由 `toMessages` 产出，由调用方按模式追加（`generate.ts:120-125 / 330-334 / 372-375`、`hmi-cli.ts:225-228 / 298-301`、`gen-example-hmi.ts:165`）。

`pinSurfaceId`（在 `hmi-cli.ts:118-128`，不在 validate.ts）MUST 递归把所有层的 `surfaceId` 换成调用方指定值（`--surface`，默认 `hmi`）。

## Requirements

### Requirement: 校验 MUST 优先「修好」而不是「拒绝」

对可确定的偏差（别名、缺字段、非法枚举、素材近似名、缺 root、坐标缺失）MUST 修正并写告警；
只有无法安全推断的（未知组件、缺 asset 的 `HmiAsset`、非法 action、悬空 `child`、成环、组件数 > 120）才 MUST 记为 error。

#### Scenario: 坐标被注册表改写
- **WHEN** 组件写 `{"component":"HmiAsset","asset":"poi-parking-3d","x":5,"y":5}`
- **THEN** x/y/width/height 被 `assetBox` 重写为注册表几何（带 bleed），告警仅在素材名需要映射时出现

#### Scenario: 模型忘了 root
- **WHEN** 组件表里没有 `id === 'root'`，且恰有一个未被引用的顶层组件
- **THEN** 它被改名成 `root`，引用它的地方同步 rewire（`rewire` 改 `child/trigger/content/children/tabs[].child`），告警「没有 root，已把顶层组件 X 重命名为 root」；若有多个未引用候选，则新造 `root: Column(children=候选们)` + 告警

### Requirement: 不可达与成环的组件 MUST 被清除或报错

MUST 做 DFS 环检测（error）与从 root 的 BFS 可达性剪枝（删除 + 告警）。

#### Scenario: 卡片画不出来是因为不可达，不是容量
- **WHEN** 某组件的 id 没出现在任何 `children` 里
- **THEN** 它被删除并告警「${id}: 从 root 不可达，已移除」——排查画面缺件时先看 warnings 是「不可达」还是「容量已满」

### Requirement: 只剩车机一套校验

`blocks` / `json` 模式与 Basic 组件校验器已删除（`a2ui_generator.py` 也不在了），`/api/push` 只走 HMI 规则。历史基线快照（`.tmp-simcheck/base-*.json`、`.baseline-*.json`）留作记录，不再参与门禁。

#### Scenario: 校验层不再分派
- **WHEN** 调 `POST /api/push` 推一份消息
- **THEN** 一律按 HMI 白名单 + 结构检查校验，没有「按消息类型分流」这一步

### Requirement: 变体正确性与文档引用 MUST 有独立门禁，MUST NOT 只靠自检顺带覆盖

三条门各自管一件事，都必须能在无模型、无设备环境下跑完：
- `node demo/server/selftest-hmi.ts`（534 行，21 段带标签断言）：编译器产物的合法性与原型行为。
- `node sketch-tools/check-asset-variants.mjs`（180 行）：跨变体不串画、字形表落盘、替身必须告警、部件名不跨变体、热区几何、HUD 正文、墨色。
- `node sketch-tools/check-spec-refs.mjs`（100 行）：`openspec/**/*.md` 里每条 `file:line` 引用都必须在真文件里指到非空行；文件名不唯一时 MUST 报错要求写全路径。

#### Scenario: 文档里的行号漂了就会被抓出来
- **WHEN** 代码改完、spec 里的 `file:line` 没跟上
- **THEN** `check-spec-refs.mjs` 逐条列出「这段里没有 X」并以退出码 1 结束（本轮实测：修前 18 条 FAIL；修后 `openspec/` 全目录 169 条引用「引用全部指得准」）
- **AND** 它只核查**行号是否指得准**，不核查语义是否过期——数字与结论仍要靠写文档的人实测，见 `generation-pipeline`

## 已知边界

1. `panel` / `plate` / `asset` 别名都映射到 **`HmiAsset`**（`validate.ts:46`）：写 `"component":"Panel"` 会落到 `HmiAsset` 并因缺 `asset` 报错，想用面板必须写全名 `HmiPanel`。
2. `id === 'root'` 的组件在引用完整性阶段被整段跳过（`:456`）：`HmiScreen.children` 里的悬空 id 不检查、不清理，只能靠可达性剪枝间接暴露。
3. 组件数 > 120 只报错不截断（`:378`）；车机整屏 composed 实测 56 件（navigation）、40–49 件（其它四个原型），离闸门还有余量。
4. 文本溢出的宽度是**估算**出来的，不是按真实字形量的：`textWidthOf`（`validate.ts:500-513`）把 `[\u3000-\u9fff\uff00-\uffef]` 当 1em、其它字符当 0.55em，乘以 `size` 得到宽度（`HmiText` 显式写了 `width` 就直接用它）。中文窄字（如「一」「了」）与英文混排（`KM/H`、`12:30`）的实际渲染宽度会和这个估算有出入，所以「文本溢出」这条闸只能抓明显放不下的情况，不能当排版精度的证据——要精确得到浏览器里 am 的宽度得走 `measureText`，本轮没做，也没拿真机截图逐条比对过。卡片区的卡的高度已经按真实卡数均分（1..6 张卡底边 290/456/559/560/559/556，都在槽 `600,140 1060×420` 内），但 `MAP x y w h` 这类显式摆放仍能放到画面外。
5. warnings 不阻断（`ok` 只看 errors），所以「画面正确但有一串告警」是常态；自检里对关键告警有正向断言（例如「模拟读数并入必须产生预设说明」、「只有单变体的素材必须明说没画」）。
6. id 冲突后缀现在是唯一一套：`validate.ts` 用 `-2/-3`（`blocks.ts` 已删除，`_2/_3` 那套不存在了）。
7. `check-spec-refs.mjs` 的标识符核查只认「紧贴引用前面那段反引号里的代码名」，散文里提到的名字不作为断言依据；范围只保证非空行，不保证语义。

## 勘误与未覆盖行为（2026-12-02 审计快照）

- 主文件行数：`demo/server/validate.ts` 当前 **669 行**（本文档旧值是 561）。
- `normalizeComponents` 的 15 步清单写的是「设计顺序」，实现里**第 5 类（数量闸）与第 4 类、第 10 与第 9 的执行次序**与清单相反；不要按清单顺序读代码，按函数体顺序读（改动前先跑 `node demo/server/selftest-hmi.ts`）。
- `assetBox` 只补**缺省的** `width` / `height`（`Math.max(1, …)`），`x` / `y` 若写了就原样保留（实测 `x:5,y:5` 不被改写）；本文档旧句「按注册表 rect 重写 x/y」是错的。
- 组件属性检查除白名单外，还查每个 `Hmi*` 的**必填属性**；缺必填 → error，未知属性 → 删除 + warning（`HmiScreen.childScenes` 属于登记过的可选属性，见 `hmi-registry`）。
- 几何闸（`validateGeometry`）实际报的六种话术，逐字如下，写断言时照抄：
  - `${id}: ${name} 越界（左上 ${x},${y} 为负）`
  - `${id}: ${name} 越界（x+width=… > 1920）` / `（y+height=… > 1200）`
  - `${id}: HmiText 起点 x=… 已超出画布 1920`
  - `${id}: 文本宽约 …，到 … 可能超出画布 1920`（warning）
  - `${id}: 文本底边 y=… 超出画布 1200`（warning）
  - `${a.id} / ${b.id}: 热区重叠 …%，可能误触`（warning，阈值是较小热区的 25%）
  - `HmiAsset` / `HmiPanel` 有 12 px bleed 容差，其它组件为 0。
- 自检规模：`demo/server/selftest-hmi.ts` 当前 **895 行 / 268 条 ok / 0 FAIL**（21 节 0..20，另有 4b/4c/4d/17b 四个子节）；`node sketch-tools/check-asset-variants.mjs` 95 条 ok；`node sketch-tools/check-spec-refs.mjs` 当前核 299 条 `file:line`。
