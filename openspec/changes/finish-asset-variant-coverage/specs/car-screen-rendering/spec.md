# 增量规格：car-screen-rendering（finish-asset-variant-coverage）

## ADDED Requirements

### Requirement: 端上 MUST 尊重服务端给的墨色，并 MUST 按变体换热区标签颜色

`HmiText` 的 `color` MUST 落进内联样式（`hmi-catalog.tsx:398-421`，缺省 `#ffffff`）；composer 不传 `color` 时产物里就没有这个字段，渲染结果与改前一致。
`HmiHotspot` 的标签在变体 `2d` 时 MUST 带 `.hmi-hotspot-label--2d`（`color #22303F`、浅投影），`3d` 时仍是 `rgba(255,255,255,0.82)`（`hmi.css:132-146`）。
变体取自 `VariantContext`（`HmiScreen` 把子组件包进 Provider，`hmi-catalog.tsx:74,163-167`），组件自己的 `variant` prop 只是兜底。

#### Scenario: 2D 白色控制栏上的标签仍然可读
- **WHEN** 变体 `2d` 的 `dash` 槽（面板 `rgba(250,251,253,0.94)`）
- **THEN** `车辆 / 除霜 / 加热 / 主驾座椅 / 主驾温度 / 风量 / 副驾温度 / 副驾座椅 / 媒体 / 电话` 十个标签是深色，图标是原稿的深灰线条；真机对照 `.shots/crop-dash-2d-after.png`

#### Scenario: 3D 画面不受影响
- **WHEN** 变体 `3d`
- **THEN** 标签类名不含 `--2d`，颜色仍是半透明白；深底 `rgba(8,14,24,0.86)` 保持

## MODIFIED Requirements

### Requirement: 素材 MUST 走 HTTP，MUST NOT 依赖 APK 内置文件

新增的 4 个 2D 状态字形与其他素材一样由 Vite 伺服：`GET http://127.0.0.1:5173/hmi/status-glyphs/lock-2d.svg` → 200（800 B），`/hmi/parts/2d/2d-defrost.svg` → 200（1,947 B），`/hmi/map/poi-pin-2d.svg` → 200（1,069 B）。`demo/public/hmi` 共 204 个 SVG。
