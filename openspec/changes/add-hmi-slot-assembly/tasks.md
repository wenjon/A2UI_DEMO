# 任务清单：add-hmi-slot-assembly

## 1. 注册表

- [x] 1.1 `slots` 10 项（rect / z / layout / anchorAsset / capacity）由生成器从几何推出
- [x] 1.2 `parts` 74 条带 `slot` / `hit` / `context`
- [x] 1.3 `assetBox` 支持 `bleed` 与原点 clamp
- [x] 1.4 `ASSET_ALIASES`（54 条）与 `resolveAssetKey` 四级解析
- [x] 1.5 `hmiComponentSpecs()` 与 `demo/src/hmi/hmi-catalog.tsx` 对齐，注入 `catalog.ts`

## 2. 组装层

- [x] 2.1 `ComposeContext`（variant / archetype / data 引用 / states / warnings / hiddenAssets / nextId）
- [x] 2.2 四个组件工厂（asset / text / hotspot / panel）
- [x] 2.3 九个 emitter（status / nav / route / gauge / buttons / zoom / progress / dash / hud）
- [x] 2.4 `capacityOf` 硬约束 + `dash` 超额告警
- [x] 2.5 `composeScreenSlots` 按 `SLOT_ORDER` 遍历并跳过 `map`
- [x] 2.6 HUD 卡预算与高度公式（`min(150, floor(420/min(n,3)))`）
- [x] 2.7 `hiddenAssets` 自排除
- [x] 2.8 卡文字改为 `{path}` 绑定（本轮刻意变更）

## 3. 原型与块语言

- [x] 3.1 五个原型 + 默认读数 + 默认卡 + `mapAssets`
- [x] 3.2 `SLOT_ALIASES` / `ARCHETYPE_ALIASES` / `ARCHETYPE_HINTS`
- [x] 3.3 16 个块与 `needSlot` 自动补槽
- [x] 3.4 `MODE 整块` 与 `SCREEN bare` 两条对照组分支
- [x] 3.5 `data.state` 默认值来自带 `bind` 的热区
- [x] 3.6 `arrival` 与 `parking` 的中文优先级有正向断言：带「到达」的句子即使顺带提停车场也判 `arrival`（「快到了，旁边是停车场」「到达了，找个地方停车」），纯停车场句子仍判 `parking`（第 3 节 3 条）

## 4. 渲染端

- [x] 4.1 `HmiAsset / HmiText / HmiHotspot / HmiPanel` 实现（绝对定位图层）
- [x] 4.2 `HmiScreen` 读 `mapAssets` / `hiddenAssets` / `variant`
- [x] 4.3 `?fit=1` 等比缩放与 kiosk 布局
- [x] 4.4 热区 `bind` 高亮与 `applyHmiAction` 本地状态机
- [x] 4.5 把热区 action 回传后台：控制台预览走 `postMessage({kind:'hmi-preview-action'})` → `POST /api/sim/action` → 按新快照重新生成（车机端 App 的 WebView 仍然只改本地数据模型）

## 5. 校验与自检

- [x] 5.1 `normalizeHmi`：素材解析 + 几何重写 + 文本绑定规则 + 面板默认值
- [x] 5.2 root 推断与引用完整性 / 成环 / 可达性剪枝
- [x] 5.3 自检：原型差异、容量、覆盖物、热区、`data.state`、HUD 绑定
- [x] 5.4 基线对比：通用路线产物逐字节一致（唯一例外为卡文字绑定）
- [x] 5.5 「HUD 卡 >6」不再是静默：`composeHud` 在截断前推一条「HUD 卡 N 张超过槽位容量 6，多出的 M 张没画」，自检第 7 节断言 8 张只画 6 张且告警在（2 条）

## 6. 素材侧待办（已由 [finish-asset-variant-coverage](../finish-asset-variant-coverage/proposal.md) 关闭）

- [x] 6.1 `controls` / `status-icons` 补 2D 素材 → 重拆出 `status-glyphs`（4 条）+ 16 条 `glyph` 映射；残留 `clock` 无 2D 字形
- [x] 6.2 `composeProgress` 热区高度对齐槽 rect → 现为 `36×685`（`height = rect.height`）
- [x] 6.3 HUD 卡 `top` clamp 到槽底边 → 改为高度按实际卡数均分，6 张卡的卡底边 ≤ 560
