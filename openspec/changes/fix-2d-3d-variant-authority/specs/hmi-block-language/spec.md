# 增量规格：hmi-block-language（fix-2d-3d-variant-authority）

## ADDED Requirements

### Requirement: 素材解析的结果 MUST 如实反映在告警里，MUST NOT 静默换形或静默跳过

`ICON` / `POI` / `MAP` / `CONTROL` 四个拿素材的块 MUST 先把 `resolveAssetKey` 的 `warning` 推进 `warnings`，再判 `key` 是否存在（`demo/server/hmi-blocks.ts:385`、`:444`、`:491-492`、`:548`）。两类告警各有固定措辞：
- 走替身：`“X”在 <变体> 画面没有同名素材，已改用变体替身 <key>`
- 无可画孪生：`“X”（<key>）只有 <另一变体> 素材，<当前变体> 画面没有可画的对应图层，已跳过`

块 MUST NOT 因为「至少画出了点什么」就丢掉这两类说明；`warnings` 只用于告知，MUST NOT 参与重试判定（重试只看 `compileHmiResult.ok === false` 或 `normalizeComponents(...).errors` 非空，`demo/server/generate.ts:320-333`）。

#### Scenario: 2D 屏写 MAP 停车场会得到替身告警
- **WHEN** 变体 `2d` + `POI 停车场 800 400`
- **THEN** `compiled.warnings` 含「变体替身 poi-pin-2d」，`root.mapAssets` 里有 `poi-pin-2d`，且画面与 `hiddenAssets` 里没有 `variant === '3d'` 的素材

#### Scenario: 只有 3D 版本的素材在 2D 屏被明说
- **WHEN** 变体 `2d`，块写 `MAP location-arrow-3d 900 400`
- **THEN** `resolveAssetKey` 返回 `{key: null, warning: '“location-arrow-3d”（location-arrow-3d）只有 3D 素材，2D 画面没有可画的对应图层，已跳过'}`，`compiled.warnings` 里有这条，画面其余部分照常产出

## MODIFIED Requirements

### Requirement: 块数量与行数的口径 MUST 在文档里统一说明

数字全部重新实测：提示词「最多 8 行」（`demo/server/prompt.ts:177`）、解析器 60 条（`demo/server/hmi-blocks.ts:190`，截断与告警见 `:216`、`:235`）、HUD 只画 6 张卡（`demo/server/hmi-composer.ts:414`、`:427`）、校验上限 120 个组件（`demo/server/validate.ts:377-378`）。

#### Scenario: 四道闸门的行号必须能查到
- **WHEN** 跑 `node sketch-tools/check-spec-refs.mjs`
- **THEN** 这四条引用都指得准；任何一侧改数字 MUST 同批改文档与自检
