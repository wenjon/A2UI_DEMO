# 变更：实时流页面上点热区没反应（fix-live-action-surface-lookup）

## Why

「控制台输入场景 → 服务器 → MuMu 长连接解析成界面」这条链路端到端跑通了（三份场景 41 / 56 / 37 个组件，各 3 条消息，推送时 `clients=1`，端上 `[a2ui live] 已应用 1 条消息` ×3），但**推上去的画面点热区没反应**：真机 logcat 里是

```
console: [a2ui action] toggle_defrost ctl1
console: [a2ui action] toggle_defrost 没有对应 surface
```

action 派发出来了（`name` 与 `sourceComponentId` 都对），数据模型没被写，`aria-pressed` 仍是 `false`，`.hmi-hotspot--on` 那层高亮不出现——「动态状态与交互」在实时流页面上等于没接通。

## What Changes

- **改一行**：`demo/src/App.tsx:426` 现在是 `applyHmiAction(instance, action)` —— 用**派发这条 action 的那个 `MessageProcessor` 实例**（闭包里的 `instance`），不再经过 `processorRef.current`。
- 根因（实测，不是猜）：`demo/src/main.tsx:20` 包了 `React.StrictMode`，开发构建里 `useMemo` 工厂会跑两遍，于是建了**两个** `MessageProcessor`（`demo/src/App.tsx:371-373`），`processorRef.current` 只留最后那个；真正 ingest 推送消息、真正被渲染的那个实例不是它。探针实测：`[qa] 建了第 1 个 processor` / `建了第 2 个 processor`；失败现场打印 `surfaceId="hmi"`、`手上这个 processor 的 surface=`（空）、`processor 为空= false` —— 手里这个实例一个 surface 都没有，而页面上明明画着 20 个热区。
- 附带量到的事实：`demo/public/examples/` 里 `40_hmi-navigation.json` 与 `41_hmi-navigation-2d.json` 是手写的整块槽位快照（各 9 个组件、0 个热区），用 `?example=41_…` 打开的画面没有任何可点热区。**本轮收尾时已把它们并入 `gen-example-hmi.ts`**，两份各 56 组件 / 20 热区，其余 49 份快照逐字节没动（见 tasks 第 7 节）。

## Impact

- Affected specs: `car-screen-rendering`（端上 action 那条 Requirement 补「必须用派发方实例」的 MUST + 一个真机场景；已知边界补示例快照的新旧两代）
- Affected code: `demo/src/App.tsx`（一行 + 一行行内注释，行号不漂移，177 条 `file:line` 引用重跑后仍全部指得准）
- 不在本次范围：`processorRef` 本身留着（没有别的使用点）。
- 收尾时按用户点头追加的一件事：把示例 40 / 41 按部件级重生成（`demo/server/gen-example-hmi.ts` 的 `EXAMPLES` 多两条），让 `?example=41_hmi-navigation-2d.json&fit=1` 也变成能点的画面。
- 验证：`npx tsc --noEmit` 退出 0；`selftest-hmi.ts` 18 段 177 条 0 FAIL；`check-asset-variants.mjs` 95 条 0 FAIL；`check-spec-refs.mjs` 177 条引用全对；headless Edge + CDP 点击实测 `hmi-hotspot--on` 出现、`aria-pressed=true`；MuMu 真机 logcat 实测 `/state/defrost true → false` 与 `next_instruction` 改写 `/nav/*`。
