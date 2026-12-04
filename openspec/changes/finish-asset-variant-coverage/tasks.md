# 任务清单：finish-asset-variant-coverage

## 1. 从 .sketch 重拆素材

- [x] 1.1 `export-assets.js` 的 `SPEC` 加 4 条 2D 状态字形（`wechat-2d / lock-2d / bluetooth-2d / cell-signal-2d`，各 48×48）
- [x] 1.2 局部重跑模式：位置参数筛 key + `--merge` 保留 manifest 其余条目（不带 `--merge` 会把 manifest 写坏）
- [x] 1.3 `node sketch-tools/export-assets.js wechat-2d,lock-2d,bluetooth-2d,cell-signal-2d --merge` → `inventory/hmi-demo/manifest.json` 52 → **56**
- [x] 1.4 `decompose-artboard.js` 产出的 `parts/<variant>/*.svg` 不变（2D 车控字形本来就有 11 条）
- [x] 1.5 `sync-demo-assets.js` 的 `GROUPS` 加 `status-glyphs` → `demo/public/hmi` 共 **204** 个 SVG（parts 148 / components 16 / controls 11 / map 10 / plates 6 / status-icons 5 / status-glyphs 4 / backgrounds 2 / screens 2）
- [x] 1.6 端上可取：`GET :5173/hmi/status-glyphs/lock-2d.svg` 等 6 条路径全部 200

## 2. 注册表

- [x] 2.1 `GROUP_SLOT['status-glyphs'] = 'status'`（漏了会让自检报「只有整屏截图没有槽位」）
- [x] 2.2 `GLYPH_ALIAS` + `glyph: {"3d","2d"}` 写进 16 条 `controls` / `status-icons`
- [x] 2.3 生成日志列出「2D 沿用 3D 字形的语义控件」→ 只有 `clock`
- [x] 2.4 `node sketch-tools/gen-hmi-registry.js` → **130** 条（3d 77 / 2d 53）、10 槽位、未挂槽 2 条（`hmi-2d-screen` / `hmi-3d-screen`）、86,121 B

## 3. 服务端解析

- [x] 3.1 `HmiAssetEntry.glyph?: Record<string, string> | null`
- [x] 3.2 `glyphAsset(key, variant)`（取不到替身就回原条目）
- [x] 3.3 `MAP_VARIANT_SUBSTITUTE` 导出 + `resolveAssetKey` 在报错前试替身
- [x] 3.4 `mapOverlayKey(key, variant)` 改为复用同一张表（`hmi-archetypes.ts` 不再自带表）
- [x] 3.5 `hmi-blocks.ts` 的原型默认覆盖物与块点名覆盖物都走 `mapOverlayKey` + `new Set` 去重

## 4. 组装与渲染

- [x] 4.1 `composeStatus` 图标 `glyphAsset(key, ctx.variant)`
- [x] 4.2 `composeDash` 可见字形走 `glyphAsset`，热区仍按 3D 的 `assetBox(entry)`
- [x] 4.3 HUD 高度 `min(150, floor((420-(n-1)*16)/n))` + 字号阶梯 + `showBody = height>=80`
- [x] 4.4 `composeProgress` 热区 `height = rect.height`（本轮 36×685 @1764,120，两个变体；后续按最小可点宽度放宽为 1760,120,44×685）
- [x] 4.5 `textComponent` 可选 `color`；2D 的时钟 / 温度 / 风量 `#22303F`，速度表 `#2180FF`
- [x] 4.6 2D 车控栏面板 `rgba(250,251,253,0.94)`（3D 不变）
- [x] 4.7 渲染端 `.hmi-hotspot-label--2d`（`#22303F`），`HmiHotspot` 按 `useVariant()` 加类

## 5. 验证

- [x] 5.1 `cd demo; npx tsc --noEmit` → `tsc exit=0`
- [x] 5.2 `node demo/server/selftest-hmi.ts` → 全部通过（18 节 0..17、167 条断言），未挂槽素材仍只有两条整屏截图
- [x] 5.3 验证脚本常驻化为 `sketch-tools/check-asset-variants.mjs`（`node sketch-tools/check-asset-variants.mjs` → 全部通过），下面 5.4–5.7 都由它断言
- [x] 5.4 字形表断言：`glyph['3d'] === key` 对 16 条全部成立；`mapOverlayKey(k,'3d') === k` 对全部原型 `mapAssets` 成立 ⇒ 3D 恒等
- [x] 5.5 2D 场景实际取到的字形：`speedometer-2d-plate, map-buttons-2d, 2d-vehicle-model, 2d-defrost, 2d-heater, 2d-seat-driver, 2d-seat-passenger, 2d-music, 2d-phone, 2d-volume, wechat-2d, lock-2d, bluetooth-2d, cell-signal-2d`
- [x] 5.6 2D `POI 停车场` → `mapAssets ["poi-pin-2d"]` 且无「未知素材」告警；`POI 写字楼`（别名表里没有的词）仍告警，但原型默认覆盖物已经是 `poi-pin-2d`
- [x] 5.7 HUD 1…6 张卡：卡底边 290 / 456 / 559 / 560 / 559 / 556，全部 ≤ 槽底 560，`/cards/` 文字都在各自面板内
- [x] 5.8 浅色底断言：3D 文字全无 `color` 且 `dash` 面板仍 `rgba(8,14,24,0.86)`；2D 面板 `rgba(250,251,253,0.94)`、气候文字与时钟 `#22303F`、时速数字 `#2180FF`、卡片文字不传色
- [x] 5.9 3D 基线对比：本轮只复核了「当前 3D 产物的进度热区是 `44×685 @1760,120`」（由 `check-asset-variants.mjs` 断言）；与 `add-hmi-slot-assembly` 期基线（`.tmp-simcheck/base-*.json`）的逐字节差异**当时没有重跑复核**，那条「唯一差异只有 hot27 height 120→685」属于未验证结论，已在第 8 节登记
- [x] 5.10 `node demo/server/gen-example-hmi.ts` 重跑示例 42–46：发现旧示例里 HUD 卡标题/正文仍是写死字面量（上一轮改了 composer 没重跑示例），现在都是 `/cards/{i}/title|body` 绑定，进度热区也从 `36×120` 变 `44×685`；件数 59/48/41/38/13 不变。`manifest.json` 实测 **8,602 B / 51 条**（先前文档写的 8,072 B 是错的）；改前快照 `.bak-assetwork/examples-before/`
- [x] 5.11 五句原型话的实测件数：「导航中」56 / 「找附近的停车场」40 / 「播放音乐」36 / 「座舱温度 主驾 22」36 / 「即将到达」49（README 与 demo/README 的原型表已按实测更新）
- [x] 5.12 真机 2D 对照截图：`.shots/mumu-2d-glyphs.png`（改前）→ `.shots/mumu-2d-glyphs2.png`（改后），局部 `.shots/crop-dash-2d-after.png`、`.shots/crop-status-2d-after.png`

## 8. 验收之后才发现的偏差（改由 `fix-2d-3d-variant-authority` 处理）

- [x] 8.1 5.6 当时只验证了「2D 不报未知素材」，没有验证「2D 画面里不许出现 3D 素材」。实际 `resolveAssetKey` 有 `withVariantSuffix` 兜底 + `ASSET_ALIASES` 把中文控件名硬写到 `-3d`（状态栏 / 进度条 / 路线 / 放大 / 缩放 / 地图按钮 / 导航卡 / 时速表 / 路线条），`MAP 进度条`、`MAP 状态栏 100 60`、`CONTROL 除霜` 在 2D 屏都会画出 3D 素材且 `warnings` 为空。
- [x] 8.2 本变更 delta 里的要求名「某变体缺素材时 MUST 有显式替身表」与并进 live spec 后的名字「某变体缺**地图**素材时 MUST 有显式替身表」不一致，delta 标题已按 live 名修正。
- [x] 8.3 5.9 的基线 diff 结论未复核（见上）。
- [x] 8.4 本变更没有 `specs/hmi-archetypes/spec.md` 的 delta，但 live 的 `hmi-archetypes` 里已经写了 `mapOverlayKey` 要求；delta 已补齐。
- [x] 8.5 本变更没写「示例快照必须随 composer 改动重跑」这条要求，而 5.10 的教训正是它；已作为 live 要求写进 `generation-pipeline`，并在 8.1 的新变更里有 delta。

## 6. 文档

- [x] 6.1 `openspec/specs/hmi-asset-registry/spec.md`：规模 130、`glyph` 要求、`MAP_VARIANT_SUBSTITUTE` 要求、「2d 下找 3d-only 的 POI」场景改写、已知边界重写
- [x] 6.2 `openspec/specs/hmi-slot-assembly/spec.md`：HUD 新公式、进度条整槽热区、变体墨色，删掉已修的三条边界
- [x] 6.3 `openspec/specs/hmi-archetypes/spec.md`：`mapOverlayKey` 要求 + 场景
- [x] 6.4 `openspec/specs/car-screen-rendering/spec.md`：`HmiText.color` 与 2D 热区标签
- [x] 6.5 `openspec/README.md`、`openspec/project.md`、`README.md`、`demo/README.md`：数量 126 → 130、52 → 56
- [x] 6.6 `docs/hmi-features-and-sim.md`：素材侧现状与 2D 对照截图路径
- [x] 6.7 `add-hmi-slot-assembly/tasks.md` 的 6.1 / 6.2 / 6.3 关闭

## 7. 没做（记在 spec 的已知边界）

- [x] 7.1 `clock` 不需要新素材：状态栏时钟本来就是 `HmiText`（`hmi-composer.ts:154-172` 只借 `clock` 素材的框，字是活文字 `/status/text`，2D 用深色 `#22303F`），真机对照 `.shots/crop-status-2d-after.png`（2D 状态栏 `10:21` 在各图标右侧、深灰可读）与原稿 `.shots/original-2d.png` 位置一致。剩下的只是「框的坐标取自 3D 字形」这点耦合，已在 `hmi-asset-registry` 已知边界第 1 条写明
- [x] 7.2 `promptAssetText('2d')` 现在有第五行 `CONTROL 2D 控件：…`（`parts` 组 `slot=dash` 的 11 件 `2d-defrost` 这类名字，不含整条底板）；模型写 `2d-defrost` 在 3D 画面由 `resolveAssetKey` 换回 `3d-defrost`，自检第 0 节 5 条断言守着
- [x] 7.3 已被 2D 语义 POI 那轮解决（不是本轮）：`poi-parking-2d / poi-mall-2d / poi-garden-2d` 各有各的徽章，真机 `.shots/mumu-2d-poi.png` 上三个形状/颜色都不同；门禁 `== 2D 语义 POI 必须落到自己的 2D 徽章 ==` 与自检第 0 节都在守
