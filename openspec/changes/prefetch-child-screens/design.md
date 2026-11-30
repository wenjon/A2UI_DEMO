# 设计：局部按钮的子界面预生成

## 1. 为什么清单放在组件属性里

子界面清单必须是「服务端已经决定、端上照做」的静态事实，不是用户操作后的数据。放进 `root.childScenes`（`HmiScreen` 的组件属性）有三个好处：

- 和 `slots` / `assembly` / `mapAssets` 一样，随 `updateComponents` 一次到齐，端上不需要额外请求就能知道要预取哪几张；
- 端上能直接从**已经渲染出来的主界面**读清单（`surface.componentsModel.get('root')?.properties?.childScenes`），不用再解析原始消息；
- 子界面的名字、提示词、脚本都留在服务端一侧，端上只负责取与切。

坑：`demo/server/validate.ts:360-418` 的 `normalizeComponents` 会删掉「规格里没有登记」的属性。第一版把 `childScenes` 挂上去后，7 份示例全部没有清单、且 0 warning —— 因为属性被静默剥离了。修法是在 `demo/server/hmi-registry.ts` 的 `HmiScreen` spec 里登记 `{name:'childScenes', type:'array<object>', required:false}`。这条 MUST 写进规格，否则下次加属性还会踩。

## 2. 哪些热区算「会开界面」

`demo/server/hmi-children.ts`：

```text
OPENS_SCREEN = open_media | open_phone | open_vehicle_menu | select_card | focus_route | exit_navigation
IN_PLACE    = toggle_* / cycle_* / raise_temp / zoom_in / zoom_out / recenter_map / next_instruction /
              toggle_route_pause / toggle_compass / toggle_layers / select_poi / navigate_back
```

分类是白名单：**不认识的 action 直接判 FAIL**（自检第 18 节「没有既不属于开界面也不属于就地改读数」）。同一个 `hmi-blocks.ts` 编译器也用它决定「要不要给这个热区一条子界面」，所以清单与行为不可能对不上。

`navigate_back` 归就地类：它回主界面，是「返回」不是「开新界面」。

## 3. 子界面的脚本怎么来

`scriptFor(key, parent, context)` 按场景原型与变体生成一段短脚本：

- 第一行 `SCREEN <变体> <原型>`（例如 `SCREEN 2d navigation`），变体跟父场景走 —— 2D 屏的子界面不能突然变成 3D；
- 复用父场景的读数（`SPEED` / `STATUS` / `MEDIA` / `CLIMATE`），让子界面看起来是「同一辆车」的下一屏；
- 内容卡：卡详情子界面用父场景里那张卡的标题与正文（`CARD <标题> <正文>`）；车控 / 媒体 / 电话子界面各带一张对应卡；
- 导航场景的 `route` 子界面刻意不放 `CARD`：导航原型没有 `hud` 槽位，硬塞会得到「卡片有数据，但「卡片」不在原型「导航中」里」的 warning。

每张子界面都会像主界面一样走完整编译器（槽位、地图覆盖物、车控栏、热区、数据模型），所以是 38–46 个组件的一张**完整车机画面**，而不是浮层。

## 4. 端上时序：每条消息都试，用签名保证只开一次工

实时推流把一场戏拆成 `createSurface` / `updateComponents` / `updateDataModel` 三条推（`delayMs: 80`）。第一版把预取写成 `useEffect(() => …, [mainId])`：`createSurface` 那条就把 `mainId` 设上了，此时 root 还没到、清单为空，effect 里 `children.length === 0` 直接 return；等 `updateComponents` 到了，`mainId` 没变，effect 不再跑 —— 于是**实时路径一次都没预取**（logcat 只有 `open_media /state/media true`，还是旧的就地读数）。

改成「`ingest` 每条消息结束都调一次 `startPrefetch(surfaceId)`」：

- `createSurface`：清单为空 → 什么都不做；
- `updateComponents`：清单到齐 → 开工；
- `updateDataModel`：签名一样 → 直接 return。

签名是 `<surfaceId>|<key>:<prompt>…`，存在 `prefetchRef` 里；同一个签名只开一次工。换场景（`adoptMain`）会把签名清空、`token + 1`，在飞的旧请求回来后按 `token` 丢弃，不会把上一场的子界面塞进新一场。

**为什么不是 `useEffect` 依赖 `surfaces`**：预取本身会创建 surface，创建 surface 又会触发状态更新，effect 依赖 `surfaces` 就成了「预取 → 状态变 → 再预取」的循环；签名幂等比 effect 依赖更稳。

## 5. 渲染只显示当前一屏

`surfaces` 状态里同时躺着主界面与已经预取好的子界面。渲染必须过滤：`activeId ? surfaces.filter(s => s.id === activeId) : surfaces`。不滤的话预取回来的子界面会和主界面叠在一起，看起来像「点一下全乱」。

`activeId` 默认等于主界面 id；点开界面热区改成子界面 id；`navigate_back` / 左上角角标按**历史栈**逐级回退（二级回它的一级父界面、一级回主界面，历史空了才回主界面）。左上角角标 `.back-chip` 只在 `activeId !== mainId` 时出现，文案按深度给（一级 `← 返回主界面`、二级 `← 返回上一级`），车机上看不见多余的 UI。

## 6. surfaceId 只能端上改

控制台 `GET /api/hmi/scene?prompt&script` 内部调 `demo/server/hmi-cli.ts` 但没有 `--surface` 参数，返回的消息里 `surfaceId` 一律是默认的 `hmi`。`android-demo/**` 是只读的，这条路由不能加参数，所以端上 `renameSurfaceId(payload, childId)` 深走一遍消息树，把所有 `surfaceId` 键改写成 `<主>#<key>`。主界面自己那场戏叫 `hmi-navigation` 之类，子界面就是 `hmi-navigation#media`，logcat 里一眼能看出切到了哪张。

## 7. 已知取舍

- **顺序预取**（并发 1）而不是并发 5：用户明确要求「别让子界面把主界面卡住」。一级 5 张串行 1.2 秒左右、加上二级卡片详情共 13 张约 2 秒（`media/phone 111 ms`、八张卡详情 `107–114 ms` 各），完全够用；并发反而会让控制台同时起 N 个 node 进程。
- **深度是两层，不是无限递归**：子界面车控栏里再点媒体 / 电话 / 车辆是**同级切换**（切到主界面已经预取好的另一张，同一个 surface）；但子界面自己的 HUD 卡是那张屏上特有的局部按钮，必须进到第二层（`<父>#card-<下标>`）。二级界面自己的清单不再入队 —— 再往下没有「被看见的局部按钮」，硬递归会让预取量爆炸（40 号例已到 13 张）。
- **`MODE 整块`（示例 46）没有子界面**：整块对照模式只有 1 个音量热区，没有会开界面的按钮，清单为空是正确结果，不是漏生成。
- **失败可见、可重试**：预取失败不再只是 `console.warn`，角标把失败数写出来并可点重试（只重取失败的那几张，成功后续补二级）；点到一张没就绪也没在飞任务的屏会现场补取一次，补取失败才落回就地读数 —— 降级但不白屏。
