# 提案：局部按钮的子界面预生成（prefetch-child-screens）

## 为什么

真机（MuMu）上点车控栏的「媒体 / 电话 / 车辆」、HUD 卡、地图按钮，`open_media` 这类 action 只写了一条 `/state/media true`，画面上什么都没换。用户的原话是「我点击局部后，没看到有新的界面」，并给出了响应原则：

> 任何被看到的局部按钮，都需要预先生成界面但不要展示。作为响应速度的处理，可以先在主界面生成后，在后台继续生成，避免这些局部按钮对应的界面太多然后卡住导致主界面出不来。

也就是说，这条界面链缺的不是「点得动」，而是「点了要有下一屏，而且这一屏要早就备好」：主界面必须最先出现，子界面在主界面之后逐张后台生成、预载入端上但不展示，点击时只是把已经建好的那张 surface 切上来。

## 要改成什么样

1. **服务端登记清单**：编译一段车机脚本时，把每个热区的 action 分成两类 —— 会开界面（`open_media` / `open_phone` / `open_vehicle_menu` / `select_card` / `focus_route` / `exit_navigation`）与就地改读数（开关、调温、缩放、下一条引导、返回……）。会开界面的热区 MUST 在 `root.childScenes` 里登记一条子界面（`key / label / actions / hotspots / prompt / script`），一张卡一条（`card-<下标>`）。
2. **端上编排预取**：主界面 ingest 完就按清单顺序（并发 1）去 `GET /api/hmi/scene?prompt&script` 取子界面；取回来的消息把 `surfaceId` 改成 `<父>#<key>` 再喂 `MessageProcessor`，surface 建出来但**不渲染**。一级子界面取回来后再读它自己那份 `root.childScenes`，把「一级清单里没有的 key」（子界面自己的 HUD 卡详情）追加进同一个队列，深度上限两层 —— 二级不再下钻。
3. **点击即切换、逐级返回**：点热区时按「热区 id / action 名」先查当前这屏自己的清单、再退到主界面一级清单；已就绪就立刻切，还在取就等那一条 promise，没就绪也没在飞任务就先现场补取一次。`navigate_back` 或左上角角标按历史栈逐级回退：二级回它的一级父界面、一级回主界面（角标文案按深度给「← 返回主界面」/「← 返回上一级」）。子界面之间是同级切换，不会再长第三层。
4. **失败可见、可重试**：预取失败写 `console.warn` 并计入角标的 `失败 k`，角标是按钮，点一次只重取失败的那几张（成功后连它们的二级卡详情一起补）；补取仍失败才落回就地读数，不能出现空白屏。
5. **口径进 OpenSpec**：`car-screen-rendering` 增一条 Requirement（含服务端清单契约、预取时序、点击切换、逐级返回、降级重试）与 6 个 Scenario；`generation-pipeline` 更新自检规模（19 节 192 条 / 216 行）。

## 不做

- 不改 `android-demo/**`（只读）：控制台的 `GET /api/hmi/scene` 不能加 `--surface` 参数，所以 surfaceId 的改写只能发生在端上。
- 不做并发预取、不做「边点边生成」：子界面生成慢一点没关系，主界面 MUST 先出；这是用户给的顺序。
- 不做无限递归：深度只有两层（主界面 → 一级子界面 → 卡片详情），二级界面里的清单不再预取。

## 验收

- MuMu 真机（示例 40，56 组件 / 5 条一级子界面）：主界面先出，13 张（5 张一级 + 8 张卡片详情）约 2 秒顺序备好、画面全程不变；点媒体 10 ms 换屏；媒体屏点 HUD 卡 8 ms 进第二层 `hmi-navigation#media#card-0`；两次返回各 8 ms，逐级回到主界面（截图 `.shots/final-1-main.png` ~ `final-5-back-main.png`，像素差 13.54% / 0.50% / 0.52%（全在角标区）/ 0.00%）。
- 同一套时序在**实时推流**路径（`?live=1` + `POST /api/push`）复现。
- 失败路径（CDP 拦 `*api/hmi/scene*`）：角标 `子界面 0/5 就绪 · 失败 5 · 点此重试`（可点），解除拦截再点 → `子界面 13/13 就绪`（`disabled`）。
- 四道门：`npx tsc --noEmit` 退出 0；`node demo/server/selftest-hmi.ts` 19 节 192 条 ok / 0 FAIL / 216 行；`check-asset-variants.mjs` 95 条 ok；`check-spec-refs.mjs` 228 条 `file:line` 全部指得准。
