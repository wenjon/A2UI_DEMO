# 设计：finish-asset-variant-coverage

## 1. 2D 字形从哪来：原稿里其实有，只是没被导出来

2D artboard 的车控图标只存在于 `parts`（`2d-defrost 314,1123 40×34`、`2d-heater 466,1123 36×32`、`2d-seat-driver 619,1121 29×37`、`2d-temp-driver 777,1119 67×37`、`2d-fan-level 931,1106 59×65`、`2d-temp-passenger 1075,1119 69×37`、`2d-seat-passenger 1272,1121 29×37`、`2d-music 1417,1118 32×42`、`2d-phone 1571,1119 26×40`、`2d-volume 1710,1118 48×42`、`2d-vehicle-model 161,1122 46×34`），这些 `decompose-artboard.js` 早就能拆出来。

状态栏没被拆：2D 的 `Group 29`（层 id `rClNxAfzbwlFwJXNBWzvz`，124,27 425×49）在 manifest 里只作为整块存在。本次直接给 `sketch-tools/export-assets.js` 的 `SPEC` 补四条图层，导出成独立组 `status-glyphs`：

| Sketch 层 id | key | 尺寸 |
| --- | --- | --- |
| `cDfWfxrQYVgawnE8NLTMi` | `wechat-2d` | 48×48 |
| `xJuJWsgFlGNW681T3wQz-` | `lock-2d` | 48×48 |
| `jEVzb7RAcu9G7LRU_r22f` | `bluetooth-2d` | 48×48 |
| `fNNGuwS0mvDiGvMJ2C6-m` | `cell-signal-2d` | 48×48 |

导出必须能局部跑，否则为 4 条字形要重跑 52 条（Sharp 全量 ≈ 数分钟，且会重排 manifest）。做法是位置参数 + `--merge`：

```js
const only = process.argv[2] && !process.argv[2].startsWith('--') ? new Set(process.argv[2].split(',')) : null;
const merge = process.argv.includes('--merge');
// …写 manifest 前：
let finalAssets = assets;
if (only && merge) {
  const prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const kept = (prev.assets ?? []).filter(a => !only.has(a.key));   // 只替换本次重跑的 key
  finalAssets = [...kept, ...assets];
}
```

实测 `node sketch-tools/export-assets.js wechat-2d,lock-2d,bluetooth-2d,cell-signal-2d --merge` → manifest `assetCount` 52 → **56**，其余 52 条原样。
不带 `--merge` 的局部跑会把 manifest 写成只有 4 条 —— 这是 `--merge` 存在的全部理由。

## 2. 字形怎么选：注册表里放映射，而不是在 composer 里猜名字

生成器给每条 `controls` / `status-icons` 素材写：

```js
const GLYPH_ALIAS = {'vehicle-model3': 'vehicle-model'};   // 2D 原稿这一层叫 model3-icon
const base = GLYPH_ALIAS[entry.key] ?? entry.key.replace(/-(2|3)d$/, '');
const glyph2d = [`${base}-2d`, `2d-${base}`].map(key => byKey.get(key)).find(Boolean);
entry.glyph = {'3d': entry.key, '2d': glyph2d ? glyph2d.key : entry.key};
```

实测映射（16 条）：`defrost→2d-defrost`、`heater→2d-heater`、`seat-driver→2d-seat-driver`、`seat-passenger→2d-seat-passenger`、`temp-driver→2d-temp-driver`、`temp-passenger→2d-temp-passenger`、`fan-level→2d-fan-level`、`music→2d-music`、`phone→2d-phone`、`volume→2d-volume`、`vehicle-model3→2d-vehicle-model`、`wechat→wechat-2d`、`lock→lock-2d`、`bluetooth→bluetooth-2d`、`cell-signal→cell-signal-2d`；**只有 `clock` 落到自己**（2D 原稿的时钟是文字 `10:21`，没有图标层）。

被否掉的方案：
- 在 composer 里写 `key + '-2d'` 字符串拼接 —— 会漏 `vehicle-model3 → 2d-vehicle-model` 与 `wechat → wechat-2d` 两种命名，且 3D 侧一旦有同名 `-2d` 素材就静默走偏。映射放注册表里可被 `/api/hmi/assets` 之外的人读到，也能被自检断言。
- 把 2D 字形塞进 `controls` 组 —— 会让 `promptAssetText('2d')` 突然给模型 11 个按钮名，块语言里 `CONTROL` 的素材校验口径跟着变，收益不值。单列 `status-glyphs` 组、`GROUP_SLOT` 指向 `status`，语义清楚。

服务端读法：

```ts
export function glyphAsset(key: string, variant: HmiVariant): HmiAssetEntry | undefined {
  const entry = hmiAsset(key);
  if (!entry) return undefined;
  const variantKey = entry.glyph?.[variant];
  return (variantKey ? hmiAsset(variantKey) : undefined) ?? entry;
}
```
`glyph['3d'] === entry.key` 恒成立 ⇒ 3D 路径取到的还是原条目，3D 输出恒等。

`composeDash` 里只有**可见字形**走 `glyphAsset`，热区仍然按 `assetBox(entry)`（3D 的 48×48 触控盒），避免 2D 部件的小 `hit` 盒（40×34）把触控缩到 56×56 以下。

## 3. 只有 map 槽会自己画组素材，所以换字形不会重画

`demo/src/hmi/hmi-catalog.tsx:89-93` 里，只有地图层会按 `hmiAssetsOfGroup('map', variant)` 铺全组，其余槽位画的都是 composer 点名的 key。因此 status / dash 换字形不需要新的 `hiddenAssets` 规则，也不存在「同一个字形被画两遍」的风险。

## 4. 2D 地图没有 POI 图层：加替身表，不加新素材

2D 原稿地图词汇只有 `poi-pin-2d 1058,295 74×74`、`location-halo-2d 542,685 199×199`、`route-path-2d 650,330 449×454`。

```ts
export const MAP_VARIANT_SUBSTITUTE: Record<string, Record<string, string>> = {
  '2d': {'poi-parking': 'poi-pin-2d', 'poi-mall': 'poi-pin-2d', 'poi-garden': 'poi-pin-2d'},
};
```

两个入口都吃这张表：
- `mapOverlayKey(key, variant)`（`hmi-archetypes.ts`）先试 `${base}-${variant}`，再试替身；`hmi-blocks.ts` 对原型默认覆盖物与块点名的覆盖物都过一遍（各自 `new Set` 去重）。
- `resolveAssetKey` 在「精确 key → 别名 → 组内前缀」都失败后、报错之前，试替身。

实测：`2D 导航中 / POI 停车场` → `root.mapAssets = ["poi-pin-2d"]`，无「未知素材」告警；`2D 找附近的停车场` → `["poi-pin-2d","location-halo-2d"]`；3D 侧仍是 `poi-parking-3d`（恒等）。

被否掉的方案：从 Sketch 里再造一套 2D POI 图层 —— 原稿没有这层，硬造出来的图钉跟原稿风格无关，而且 2D 只有一个通用图钉是设计意图。

## 5. HUD 高度按真实卡数均分

改前 `min(150, floor(420 / min(n,3)))`：n ≥ 4 时高度不缩，卡 4 顶到 y=630、底边 710，越过槽底 560。
改后 `min(150, floor((420 - (n-1)*16) / n))`，配套字号阶梯 `titleSize 34/28/26`、`bodySize 24/20`、`titleOffset 22/16`、`bodyOffset 68/52`、`showBody = height >= 80`。

实测（`hud` rect 600,140 1060×420，gap 16）：

| 卡数 | 高度 | 最后一张卡底边 |
| --- | --- | --- |
| 1 | 150 | 290 |
| 2 | 150 | 456 |
| 3 | 129 | 559 |
| 4 | 93 | 560 |
| 5 | 71 | 559 |
| 6 | 56 | 556 |

自检脚本逐条核对「卡底边 ≤ 560」和「`/cards/` 文字落在自己的面板里」，6 档全过。

## 6. 进度条热区铺满整槽

`composeProgress` 的热区从 `height: 120` 改成 `height: rect.height`（本轮 36×685 @1764,120；后续按最小可点宽度 44 放宽为 1760,120,44×685），两个变体都改：整条都是「查看全程」的热区。3D 基线里这一处是唯一允许的新差异（`hot27 height 120 → 685`）。

## 7. 浅色底要用原稿的墨色

2D 原稿是浅色：控制栏白底深字（`control-bar-2d` 里 `#ffffff` + `#27313c`）、速度表白盘蓝字（`#2180FF`）、状态栏深灰字形（`#4d5b70`）；但 2D 的导航卡 / 剩余条 / HUD 卡仍是深底白字（`#0f1d31` + `#ffffff`）。所以配色必须按**落点**决定，不能按变体一刀切：

- `textComponent` 新增可选 `color`，只有显式传值才落到产物里（3D 全不传，逐字节不变）。
- 状态栏时钟、车控栏温度/风量：2D 用 `INK_2D = #22303F`。
- 速度表数字与 `KM/H`：2D 用 `GAUGE_INK_2D = #2180FF`（和渲染器 `HmiSpeedometer` 自己的取色一致，`demo/src/hmi/hmi-catalog.tsx:274-295`）。
- HUD 卡 / 导航卡 / 剩余条文字：不动（深底白字）。
- 车控栏面板 fill：2D `rgba(250,251,253,0.94)`，3D 仍 `rgba(8,14,24,0.86)`。
- 渲染端 `.hmi-hotspot-label` 在 2D 下加 `--2d` 修饰类（`#22303F` + 浅色投影）。

真机对照（MuMu `127.0.0.1:7555`，Vite 5173 + 后台 8787，`console_push.py --hmi --prompt "2D 找附近的停车场，时速 45"`）：
- 改前 [.shots/mumu-2d-glyphs.png](../../../.shots/mumu-2d-glyphs.png)：字形已经换成 2D，但白底字形落在深色栏上，10 个图标几乎看不见。
- 改后 [.shots/mumu-2d-glyphs2.png](../../../.shots/mumu-2d-glyphs2.png)（局部放大 [.shots/crop-dash-2d-after.png](../../../.shots/crop-dash-2d-after.png) / [.shots/crop-status-2d-after.png](../../../.shots/crop-status-2d-after.png)）：白色控制栏 + 深色字形/标签，状态栏四个深灰字形与 `10:21`，地图上是 `poi-pin-2d` 图钉与 `location-halo-2d` 光晕 —— 与 [.shots/original-2d.png](../../../.shots/original-2d.png) 同族。

## 8. 风险与留下的口子

| 风险 | 现状 | 处置 |
| --- | --- | --- |
| `clock` 没有 2D 字形 | `glyph['2d'] === glyph['3d']`，2D 状态栏仍取 3D 时钟素材（但文字已是深色） | 记为已知边界；2D 原稿的时钟是文字层，不是图标 |
| 2D 没有 POI 图层 | 三类语义 POI 全落到同一个 `poi-pin-2d`，地图上区分不了停车场 / 商场 / 公园 | 记为已知边界；靠卡正文与 `LABEL` 补语义 |
| `promptAssetText('2d')` 看不到 2D 字形名 | `controls` / `status-icons` 两组素材仍全为 3d，json 路线的模型写不出 `2d-defrost` | 记为已知边界；composed 路线由 composer 决定，不依赖模型 |
| 局部重跑素材会覆盖 manifest | 只有 `--merge` 才会保留其余条目 | 写进命令表；改前快照在 `.bak-assetwork/manifest.json.before` |
