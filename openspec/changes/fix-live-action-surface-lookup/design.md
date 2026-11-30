# 设计记录：为什么 `getSurface` 查不到那个 surface

## 数据流（实时流页面）

```
控制台页面 POST /api/generate → POST /api/push
   └─ 后台广播 3 条 v0.9 消息到 GET /stream（SSE，长连接）
        └─ 页面 ingest(payload)（demo/src/App.tsx:301-328）→ processor.processMessages
             └─ setSurfaces(processor.model.surfacesMap.values())（:325）
                  └─ surfaces.map(<A2uiSurface …>)（:725）→ HmiHotspot 落到 DOM
点击 HmiHotspot → props.action() → surface.dispatchAction（@a2ui/web_core/src/state/surface-model.js:236-274，
   其中 :254 写 `surfaceId: this.id`）→ surface._onAction.emit → MessageProcessor 的 action 回调
        └─ applyHmiAction(???, action)   ← 出问题的是这个 ???
```

## 失败现场（探针打印，headless Edge 与 MuMu 各一次）

| 打印项 | 实测值 |
| --- | --- |
| `action.name` / `action.sourceComponentId` | `toggle_defrost` / `hot32`（MuMu 上是 `ctl1`）——派发侧完全正常 |
| `action.surfaceId` | `"hmi"` ——与 `createSurface.surfaceId` 一致 |
| `processor?.model.surfacesMap.keys()` | 空 ——手里这个实例上一个 surface 都没有 |
| `processor == null` | `false` ——实例在，只是不是那个 |
| `[qa]` 计数（临时打印在 `demo/src/App.tsx:285` 那行） | `建了第 1 个 processor`、`建了第 2 个 processor` |

两个实例的来源：`demo/src/main.tsx:20` 的 `<React.StrictMode>` 让开发构建里的 `useMemo` 工厂多跑一遍（`demo/src/App.tsx:371`）。`ingest` 与渲染用的是其中一个实例，`processorRef.current` 被后一次工厂覆盖成另一个。于是 `getSurface("hmi")` 落在没有 surface 的实例上，`applyHmiAction` 直接 return。

## 修法与为什么不修别处

- 修：action 回调闭包引用自己那个 `instance` —— 派发方与查找方从此必然是同一个对象，与 StrictMode 跑几遍无关。
- 不修 StrictMode：`React.StrictMode` 是 dev 期故意让工厂多跑一遍来暴露不纯，去掉它只是把问题藏到生产构建里。
- 不修 `processorRef`：`processorRef` 已无任何引用（`rg processorRef demo/src/App.tsx` 零命中），`applyHmiAction` 现在直接用闭包里的 `instance`；无需再动。
- 症状式的替代方案（在 `applyHmiAction` 里遍历所有已知实例找 surface）被否：那是在错的间接层打补丁，两个实例仍然并存。

## 附带量到的事与它的处理

原先 `40/41` 是手写的整块快照（`HmiNavInstruction`、`HmiControlBar` 等 9 件、0 热区），`42–46` 出自 `gen-example-hmi.ts`（199 组件 / 65 热区），真机后果是 `?example=41_hmi-navigation-2d.json&fit=1` 的 2D 屏**没有任何可点热区**（DOM 里 `.hmi-hotspot` 计数 0，点上去也没有 `[a2ui action]` 日志）。本轮把 40/41 也交给同一个生成器：`SCREEN 3d navigation` 与 `SCREEN 2d navigation` 各配 `SPEED 45 / NAV 268米后 进入 世纪大道西辅路 / ROUTE 8 19 / STATUS 10:21`，覆盖物不点名（留给渲染层自铺，2D 版因此仍画出 `P 停车场` / `万达广场` / `山河花园`）。产物各 56 组件 / 20 热区 / 19 素材 / 15 活文字，`41` 里 `-3d` 与 `"3d"` 均 0 次；整块挂件的样子改由 `46_hmi-navigation-panel.json`（`MODE 整块`）承担，旧的手写快照留在 `.bak-examples-4041/examples/`。
