# 增量规格：hmi-validation（fix-2d-3d-variant-authority）

## ADDED Requirements

### Requirement: 变体正确性与文档引用 MUST 有独立门禁，MUST NOT 只靠自检顺带覆盖

三条门各自管一件事，都必须能在无模型、无设备环境下跑完：
- `node demo/server/selftest-hmi.ts`（534 行，18 节 0..17、167 条断言）：编译器产物的合法性与原型行为。
- `node sketch-tools/check-asset-variants.mjs`（180 行、9 段、37 条断言）：跨变体不串画、字形表落盘、替身必须告警、部件名不跨变体、热区几何、HUD 正文、墨色。
- `node sketch-tools/check-spec-refs.mjs`（100 行）：`openspec/**/*.md` 里每条 `file:line` 引用都必须在真文件里指到非空行；文件名不唯一时 MUST 报错要求写全路径。

#### Scenario: 文档里的行号漂了就会被抓出来
- **WHEN** 代码改完、spec 里的 `file:line` 没跟上
- **THEN** `check-spec-refs.mjs` 逐条列出「这段里没有 X」并以退出码 1 结束（本轮实测：修前 18 条 FAIL，修后「核对 169 条 file:line 引用 / 引用全部指得准」）

## MODIFIED Requirements

### Requirement: 车机改动 MUST NOT 改变通用路线的校验结果

补一条实测：本轮变体修复重跑示例后，`.bak-examples/` 与 `demo/public/examples/` 逐文件哈希完全一致，3D 与通用路线产物逐字节不变。

#### Scenario: 变体修复不动 3D
- **WHEN** 修完 `resolveAssetKey` / `toVariant` 后重跑 `gen-example-hmi.ts` 并哈希比对
- **THEN** 7 份示例文件（件数 9 / 9 / 59 / 48 / 41 / 38 / 13）没有任何一个字节变化
