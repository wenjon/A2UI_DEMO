# 设计：意图层三层结构与契约（add-scene-intent-layer）

## 三层职责

| 层 | 文件 | 职责 | 有模型吗 |
| --- | --- | --- | --- |
| 意图层 | `demo/server/intent.ts` | 选原型、填槽位、把 `--facts` 写进 `data`，出 `SceneSpec` | 规则优先，离线可用 |
| 编译层 | `demo/server/scene-spec.ts` → `demo/server/hmi-blocks.ts` | `SceneSpec → 原型 → 槽位 → 组件树` | 无 |
| 校验层 | `demo/server/validate.ts` | Schema / 绑定 → 语义（素材、动作）→ 几何 | 无 |

模型如果参与，也只参与「分类 + 填槽」，不直接产布局：布局由原型与槽位清单决定，所以同一份 SceneSpec 每次编译出来的组件树都一样（自检里用「两次编译逐字节一致」钉住）。

## SceneSpec 是契约

`scene-v1` 的字段：`version` / `archetype` / `surface` / `canvas` / `variant` / `slots` / `data` / `locale` / `source`（类型定义 `demo/server/scene-spec.ts:23`）。

- `slots` 是权威清单，不是提示：原型里有而 spec 没写的槽位会被 `HIDE`，spec 里多出来的会 `SHOW`；`slots` 为空对象表示沿用原型默认。`normalizeSceneSpec`（`demo/server/scene-spec.ts:84`）只做形状归一，不认识的东西列进 `issues` 而不抛异常。
- `data` 同时吃树形（`{"speed": 63}`）和 JSON Pointer（`{"/route/time": "36"}`）：外部系统多半直接给 pointer 写法，省一层翻译。
- `source` 保留原请求、置信度与证据，出问题能回答「为什么是这个原型」。

## 外部数据：夹边界，不打穿画面

`FACT_PATHS`（`demo/server/intent.ts:39`）给每个可注入字段声明 path、单位与上下限（车速 0–300 km/h 等）。`factsToData`（`:95`）超范围就夹到边界并留 warning（`:125` / `:129`），不让坏数据把整屏打穿；`--facts` 不是对象时 CLI 直接退出 1（`demo/server/hmi-cli.ts:381`）。

## 几何闸：只查「画出来会不会明显不对」

`validateGeometry`（`demo/server/validate.ts`）四类：越界（左上是负、右下超出画布）与热区小于 `minHotspot`（默认 44，`:608`、`:639`）是 error；文本溢出（`:649`）与两个热区重叠超过较小热区的 25%（`:666`）只算 warning——画出来还能看，但多半会误触或压字。热区下限取 44 和车载「最小可点尺寸」对齐——这也是后来把进度条热区从 36 放宽到 44 的同一个理由。

## 让位规则（谁优先）

1. 带 `script`：块脚本优先，后台不追加 `--intent`（`android-demo/server/a2ui_console_server.py:515`）。
2. `use_model`：模型写块优先，同样不追加 `--intent`；控制台勾上「模型写块」时意图模式自动让位（`android-demo/console/app.js:2002` 的 `!useModel`）。
3. 既没脚本也没模型、且 `intent` 为真：`intent-compiler`。
4. `intent:false`：回到旧的 `hmi-composer`，返回字段与以前一致。

## 取舍

- 为什么规则优先而不是让模型直接画：可解释（每条证据能指回输入）、可复现（同输入同组件树）、离线可测（自检不联网）。
- 为什么槽位用 HIDE 而不是从原型里删：原型是共享的，删会污染别的场景；HIDE 是渲染期过滤，组件树里仍留痕，便于排查。
- 为什么 SceneSpec 用 `version`：外部系统会缓存 spec，形状要能演进；不认识的字段进 `issues` 而不是崩。
