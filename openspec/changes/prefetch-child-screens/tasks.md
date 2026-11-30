# 实施记录：prefetch-child-screens

## 1. 先复现「点了没有新界面」

- [x] 1.1 MuMu（`127.0.0.1:16384`）+ 控制台推 3D 导航 56 组件，点 `媒体`（`hot46`，屏幕 `1156,854`）→ logcat 只有 `[a2ui action] open_media hot46` 与 `open_media /state/media true`（就地状态机），`[a2ui view]` 仍是 `正在显示 hmi | 组件 56`；截图 `.shots/children-7-live-media.png` 与点之前的主界面逐像素相同 → 复现用户说的「点击局部后，没看到有新的界面」
- [x] 1.2 桌面 headless 复现同一现象：`applyHmiAction` 里 `open_media` 只写 `/state/media true`，没有任何 surface 切换代码

## 2. 服务端：清单（每个会开界面的热区一条子界面）

- [x] 2.1 新增 `demo/server/hmi-children.ts`：`OPENS_SCREEN`（6 个）/ `IN_PLACE`（15 个）/ `actionKind` / `childScenesOf` / `scriptFor`（变体跟父场景、卡按 `data.cards` 一条一张 `card-<i>`、`route` 子界面不放 `CARD` 以免「卡片不在原型里」告警）
- [x] 2.2 `demo/server/hmi-blocks.ts:779` 把清单挂到 `root.childScenes`
- [x] 2.3 `demo/server/hmi-registry.ts` 的 `HmiScreen` spec 登记 `{name:'childScenes', type:'array<object>', required:false}` —— 不登记会被 `normalizeComponents`（`demo/server/validate.ts:360-418`）静默剥掉：第一版 7 份示例全部 0 子界面、0 warning
- [x] 2.4 `demo/src/hmi/hmi-catalog.tsx` 的 zod schema 加 `childScenes: z.array(z.unknown()).optional()`，浏览器端不因未知属性报错

## 3. 端上：预取与切屏

- [x] 3.1 `demo/src/App.tsx`：`adoptMain`（换主界面、删旧子界面 surface）、`renameSurfaceId`（把消息里所有 `surfaceId` 改写成 `<主>#<key>`，因为控制台 GET 不带 `--surface`）、`startPrefetch`（串行、签名幂等、`token` 丢弃旧场次）
- [x] 3.2 渲染只画当前一屏（`activeId ? surfaces.filter(id === activeId) : surfaces`），预取回来的 surface 建出来但不显示
- [x] 3.3 点击解析：热区 id / action 名 → 清单；已就绪 `setActiveId` 立即切、在取就等 `pendingRef` 那条 promise；`navigate_back` 与 `.back-chip` 回主界面
- [x] 3.4 `.prefetch-chip`（`子界面 n/N 就绪`）与 `.back-chip`（`← 返回主界面`）两个角标，`demo/src/App.css`
- [x] 3.5 修实时路径：第一版把预取放在 `useEffect([mainId])`，`createSurface` 那条消息就把 `mainId` 设上、root 还没到、清单为空 → effect 直接 return，`updateComponents` 到了也不再跑，实时路径**一次都没预取**（复现日志见 1.1）。改成 `ingest` 每条消息结束都调 `startPrefetch(surfaceId)`，靠签名保证同一场戏只开一次工

## 4. 真机验证（MuMu 127.0.0.1:16384，坐标 = 设计 `×0.75`、x 加 80）

- [x] 4.1 示例路径（`?fit=1&example=40_hmi-navigation.json`）：`00:48:01.103` `开始预取 5 个子界面：home、route、vehicle、media、phone`、`.123` `正在显示 hmi-navigation | 组件 56 | 子界面 5`，5 张分别在 `283 / 166 / 149 / 147 / 149 ms` 就绪（最后一条 `01.998`），全程画面没变（`.shots/children-1-main.png`，1,638,352 B）
- [x] 4.2 点 `媒体`（`1156,854`）：`13.222` `open_media hot46` → `切到预生成的子界面 media hmi-navigation#media`（同一毫秒）→ `.236` `正在显示 hmi-navigation#media | 组件 42`（14 ms）；`.shots/children-2-media.png` 与主界面差 13.54% 像素
- [x] 4.3 在 `#media` 上点 `电话`（`1268,854`，子界面里是 `hot34`）：`14.870` `open_phone → 切到预生成的子界面 phone hmi-navigation#phone` → `.884` `正在显示 hmi-navigation#phone | 组件 41`（14 ms）；`#phone` 与 `#media` 只差 0.67% 像素（同一张车机画面、只有 HUD 卡不同）
- [x] 4.4 点 `← 返回主界面`（`60,26`）：`16.541` `正在显示 hmi-navigation | 组件 56`；`.shots/children-4-back.png` 与 `.shots/children-1-main.png` 逐像素 0.00%（文件大小也相同）
- [x] 4.5 实时推流路径（`?live=1&console=http://127.0.0.1:8787` + `POST /api/generate` → `POST /api/push`，56 组件 / 5 子界面）：`00:42:31.06` `已应用 1 条消息` → `.193` `开始预取 5 个子界面` → `32.118` 全部就绪；`43.682` 点媒体 → `.695` `正在显示 hmi#media | 组件 42`；`46.476` `正在显示 hmi | 组件 56`
- [x] 4.6 推流时第二场戏重放同一份清单：签名相同 → 只开一次工（日志里 `开始预取` 只出现一次，没有第二组「就绪」）

## 5. 自检与门禁

- [x] 5.1 自检新增第 18 节（原 14 条，第三轮改深度口径后 15 条）：每场都带清单、≥3 张、key 不重复、每条有 key/label/prompt/script/触发热区、子界面继承变体、会开界面的热区 100% 有子界面、没有既不开界面也不就地改读数的动作、每张子界面能独立编译成完整画面（≥8 素材 / ≥6 文字）、子界面里再点开界面（兄弟动作切同级、卡片动作进第二层、清单里不会冒出 `card-` 以外的怪 key）、子界面上的卡片各有一张 `card-<下标>` 详情、两张卡各一张详情、`MODE 整块` 没有开界面热区时不硬塞；另 3 条守在落盘产物上（`root.childScenes` 数量与编译器一致、清单不塞 `surfaceId`、每条带 `prompt` 与 `SCREEN` 脚本）
- [x] 5.2 `node demo/server/selftest-hmi.ts` → 19 节 192 条 ok / 0 FAIL / 216 行输出，「全部通过」
- [x] 5.3 `cd demo; npx tsc --noEmit` 退出 0
- [x] 5.4 `node sketch-tools/check-asset-variants.mjs` → 95 条 ok / 0 FAIL
- [x] 5.5 `node sketch-tools/check-spec-refs.mjs` → 核对 228 条 `file:line` 引用全部指得准（本轮修了 5 处漂移：`fix-live-action-surface-lookup/tasks.md` 3 处改到 337 / 330 / 375，两份 car-screen-rendering 规格里 `App.tsx:415 / :571 / :134-152`）
- [x] 5.6 重跑 `node demo/server/gen-example-hmi.ts`：7 份 / 311 组件 / 0 warning；`40..45` 各 5 条子界面，`46` 0 条；`46` 与其余 44 份逐字节不变

## 6. 口径

- [x] 6.1 `openspec/specs/car-screen-rendering/spec.md`：新增 Requirement「会打开另一个界面的热区 MUST 有预生成的子界面；主界面 MUST 先出，子界面 MUST 在后台顺序预取、预生成不展示」+ 5 个 Scenario（示例路径时序 / 点击即切 / 同级切换与返回 / 实时路径 / 控制台不可达的降级）；「已知边界」补 11/12 两条
- [x] 6.2 `openspec/specs/generation-pipeline/spec.md`：自检规模改 19 节 192 条 216 行；示例快照 Requirement 补 `childScenes` 与六份体积变化
- [x] 6.3 `openspec/README.md` 变更表加一行
- [x] 6.4 `docs/hmi-features-and-sim.md`、`README.md`、`demo/README.md` 补机制说明与数字

## 7. 收尾清理（第二轮）

- [x] 7.1 删掉死代码 `processorRef`（只声明 + 赋值、从不读；action 回调一直用闭包里的 `instance`），并把那段注释改写成「为什么必须用派发方实例」，避免下次又有人把它改回可变 ref
- [x] 7.2 端上 `childScenes` 的 zod 从 `z.array(z.unknown())` 收成结构化 `childSceneSchema`（`key / label / actions / hotspots / prompt / script` 都必填）：清单写歪时端上会明确报 schema 错，而不是等到点按钮才发现 `hotspots` 是 `undefined`
- [x] 7.3 自检第 18 节补 3 条**产物级**断言：读 `demo/public/examples/40..46`，核对 `root.childScenes` 数量（5/5/5/5/5/5/0）、清单里不塞 `surfaceId`、每条都带 `prompt` 与 `SCREEN` 脚本 —— 这条专防 `normalizeComponents` 再把它剥掉而不报错（第一版就是 7 份全空、0 warning）
- [x] 7.4 数字同步：自检 19 节 192 条 / 216 行；`README.md`、`openspec/project.md`、`docs/hmi-features-and-sim.md`、两份 generation-pipeline 规格同口径
- [x] 7.5 代码位移后重跑引用门：`App.tsx:140-240 → :184-286`、`:282 → :375`、`:274-289 → :329-379`、`:524 → :758`、`:262 → :306`、`:308-314 → :423-428`；228 条引用全部指得准

## 8. 第三轮：深度两层 + 失败可见可重试

- [x] 8.1 先改规格再实现（用户口径「A 先改规格再实现」）：`openspec/specs/car-screen-rendering/spec.md` 与增量规格的 Requirement 标题加「子界面自己的卡片详情 MUST 再下一层，返回 MUST 逐级」，正文写清「同级复用 / 二级 `<父>#<key>` / 深度上限 2 / 角标文案按深度」，Scenario 从 5 个扩到 6 个（示例时序改 13 张、新增「卡片详情是第二层」「返回逐级」「失败可见可重试」）
- [x] 8.2 端上模块级助手 `childSceneMetas` / `withSurfaceId` / `parentOf` / `matchScene`（`demo/src/App.tsx:124-154`），把「清单 → 带 id 的一屏」「父 id 反推」「热区/动作匹配」抽出来，点击解析与预取共用
- [x] 8.3 `fetchScene`（`:680`）取回一条后读它自己那份 `root.childScenes`：一级已有的 key 复用同级、自己指自己复用本屏、其余派生 `<父>#<key>` 并按 `depth+1 ≤ 2` 入队；`startPrefetch`（`:783`）改成「活队列」——一级取回来把二级追加进去，计划总数随之从 5 涨到 13
- [x] 8.4 `show`（`:653`）/ `goBack`（`:662`）改历史栈：二级回父、一级回主界面、`navigate_back` 走同一条；角标文案按 `activeDepth` 给 `← 返回上一级` / `← 返回主界面`；`adoptMain`（`:454`）换场次时把清单、节点、失败、历史一起清空
- [x] 8.5 失败可见可重试：`failuresRef` + `retryFailed`（`:865`）+ `ensureScene`（`:829`）；`.prefetch-chip` 从 `div` 改成真 `button`（`demo/src/App.tsx:1211-1223`），有失败时可点、文案带 `· 点此重试`；点到没就绪也没在飞任务的屏先现场补取，补取失败才落回 `applyHmiAction`
- [x] 8.6 真机复测（MuMu，08:42）：13 张顺序就绪（一级 `media/phone 111 ms`，二级 `card-0/card-1` × home/vehicle/media/phone `107–114 ms`，`03.068` → `04.057`）；点媒体 `16.784 → .794`（10 ms）；点 HUD 卡 `18.276 → .284` 到 `hmi-navigation#media#card-0`（8 ms，组件 40）；两次返回 `19.739 → .747`、`21.222 → .230`（各 8 ms）。截图 `.shots/depth-1-main.png` ~ `depth-5-back-main.png`；像素差：媒体 vs 主 13.54%、卡片 vs 媒体 0.50%、返回媒体 vs 媒体 0.52%（全部落在角标区 7,475 px）、回主 vs 主 0.00%
- [x] 8.7 桌面 CDP 复核文案与重试：`.back-chip` 依次 `← 返回主界面`（媒体）→ `← 返回上一级`（卡片详情）→ `← 返回主界面` → `null`（主界面）；拦 `*api/hmi/scene*` 后角标 `子界面 0/5 就绪 · 失败 5 · 点此重试`（可点），解除拦截再点 → `子界面 13/13 就绪`（`disabled`）
- [x] 8.8 自检第 18 节改深度口径并加一条：断言从 14 条变 15 条（`192 条 / 216 行`）——「子界面里再点开界面：兄弟动作切同级、卡片动作进第二层（不会冒出第三层）」与「子界面上的卡片各有一张自己的详情（第二层 key 是 card-<下标>）」
- [x] 8.9 数字同步：`README.md`、`openspec/project.md`、两份 generation-pipeline 规格、`docs/hmi-features-and-sim.md`（§8 重写：两层 + 失败重试 + 实测表）、`tasks.md` 5.1/5.2