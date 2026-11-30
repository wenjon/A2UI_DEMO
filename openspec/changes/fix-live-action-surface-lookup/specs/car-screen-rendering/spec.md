# 增量规格：car-screen-rendering（fix-live-action-surface-lookup）

## MODIFIED Requirements

### Requirement: 端上 action MUST 只改本地状态，MUST NOT 假设服务端已生效

`applyHmiAction`（`demo/src/App.tsx:184-286`）内置状态机：`next_instruction` 循环 `NAV_STEPS` 并写 `/state/step`、`/nav/distance|label|road`；`open_media|open_phone|exit_navigation` → `write(/state/<name>, true)`；`toggle_*` → 翻转 `/state/<suffix>`；其余 action 只 `console.log('[a2ui action]', name, '没有内置状态机，只记录 action 本体')`。
**没有任何 action 通过 HTTP 回到后台。**

action 回调 MUST 把**派发这条 action 的那个 `MessageProcessor` 实例**交给状态机（`demo/src/App.tsx:373` 用闭包里的 `instance`），MUST NOT 经由可变 ref 取实例：`<React.StrictMode>`（`demo/src/main.tsx:20`）下开发构建里 `useMemo` 工厂跑两遍，会建出两个 `MessageProcessor`（`demo/src/App.tsx:329-379`），ref 只留最后那个，而真正 ingest 推送、真正被渲染的是另一个 —— 拿它 `getSurface(action.surfaceId)` 查到的是空实例，状态机就地失效。

#### Scenario: 观测通道只有 logcat
- **WHEN** 在 MuMu 里点热区
- **THEN** `console.log` 被 `WebChromeClient.onConsoleMessage` 转成 `logcat -s A2uiHmi:V` 的 `console: …`；`adb shell uiautomator dump` / `screencap` 是另外两个观测手段

#### Scenario: 实时流页面上点开关，数据模型与高亮真的跟着变
- **WHEN** MuMu 上 `?fit=1&live=1&console=http://127.0.0.1:8787` 的页面收到后台推来的 2D 导航场景（56 个组件 / 20 个热区），按「设计坐标 ×0.75、x 加 80」点 `除霜`（`hot32`，设计 `302,1107 66×66` → 屏幕 `331,855`）
- **THEN** logcat 给出 `toggle_defrost hot32` 紧跟 `toggle_defrost /state/defrost true`，再点一次给 `false`；DOM 上该元素 `aria-pressed=true` 且 class 多出 `hmi-hotspot--on`（`demo/src/hmi/hmi-catalog.tsx:485-489`、样式 `demo/src/App.css:559-577`），画面上是绿框加左上角绿点（`.shots/crop-dash-after.png`）

#### Scenario: 点导航卡换下一条引导，绑定文字就地改写
- **WHEN** 同一场景里连点两次 `下一条引导`（`hot6`）
- **THEN** logcat 依次写 `/state/step 0` → `/nav/distance 268 米后`、`/nav/label 进入`、`/nav/road 世纪大道西辅路`，再点成 `/state/step 2` → `450 米后 / 左转 / 人民路`；导航卡上的文字随之变成「450 米后 左转 人民路」（`.shots/crop-nav-after.png`）
