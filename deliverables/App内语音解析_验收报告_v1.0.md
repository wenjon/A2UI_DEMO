# App 内语音 + 本地解析 · 验收报告 v1.0

日期：2026-12-04 · 设备：MuMu 模拟器（`127.0.0.1:16384`，x86_64，Android 15，无 GMS）

## 1. 这次交付了什么

原来的链路是「网页控制台生成 → SSE 推送 → App 只当显示器」，离开宿主服务（5173/8787）就不能用。这次把**编排、解析、渲染都搬进 App**：

```
按住说话 ──► Vosk 离线识别（assets 内置中文模型）
          ──► window.__a2uiLocal.say(text)
              ├─ 第一层：参考库命中（Python 同口径，不联网，实测 1ms）
              ├─ 第二层：LLM 推理（JS → 原生桥 → Ark，关思考，实测 2.7–8 s）
              └─ 第三层：兜底模板（断网可用，实测 15ms）
          ──► A2UI v0.9 消息 → 同页 WebView 渲染 1920×1200
```

- 语音模型、解析器 JSON、渲染器全部打进 APK，模拟器断网也能语音/库命中/兜底。
- 远程 LLM 的 Key 只在 `android-demo/local.properties` → `BuildConfig` → Kotlin `ArkClient`，**不进 JS、assets、日志**；发布镜像跳过 `local.properties`、`*.jks`、`*.keystore`。
- 主入口 `LocalHmiActivity`；原 `HmiViewerActivity`（联网调试）保留。

## 2. 四个验收场景（截图）

| 场景 | 触发 | 结果 | 截图 |
|---|---|---|---|
| 库命中 | `--es say "搜索附近的餐厅"` | `tier=library`，`导航-语音搜索`，55 组件，1ms | ![场景1](../inventory/resolver/shots/app-local-1.png) |
| 两轮上下文 | 同进程再 `--es say "第一个"`（`onNewIntent`） | `tier=library`，`导航-主界面`，理由含「上下文选择：人民广场（上一屏「导航-语音搜索」）」 | ![场景2](../inventory/resolver/shots/app-local-2.png) |
| LLM 推理 | `--es say "车里有点闷，帮我弄舒服点"` | `tier=inference`，锚定 `座椅-调节`/control，2.7–3.4s，原生桥 `A2uiArk: chat ok` | ![场景3](../inventory/resolver/shots/app-local-3.png) |
| 断网兜底 | `--es arkBase "http://127.0.0.1:1" --es say "给我放个烟花看看"` | 推理 4ms 失败 → `tier=fallback`，`临时版面`，15ms | ![场景4](../inventory/resolver/shots/app-local-4.png) |

设备侧关键 logcat（节选）：

```
A2uiWeb: [a2ui local] 解析 library 导航-语音搜索 1ms
A2uiWeb: [a2ui local] 解析 library 导航-主界面 1ms 上下文选择：人民广场（上一屏「导航-语音搜索」）
A2uiArk: content={"type": "json_object", "genre": "control", "screen_guess": "空调-舒...
A2uiArk: chat ok 2756ms
A2uiWeb: [a2ui local] 解析 inference 座椅-调节 2762ms
A2uiAsr: wav header rate=16000 channels=1 bits=16 dataOffset=46
A2uiAsr: wav=搜索 附近 的 餐厅
A2uiArk: chat fail 4ms Failed to connect to /127.0.0.1:1
A2uiWeb: [a2ui local] 解析 fallback 临时版面 15ms 推理层不可用
```

语音链路另外验了：按住麦克风 → 状态胶囊「正在听…」、按钮变红、松手取最终结果（模拟器麦克风没接宿主输入，结果为「没听清」）；`--es testWav` 用 16k 中文 WAV 直接喂 Vosk，识别出「搜索 附近 的 餐厅」，证明模型/解码/时序正常，缺的只是模拟器麦克风输入。

## 3. 实现期修掉的通用问题（不是逐个 case 纠正）

1. **`file://` 装不了 module 脚本**：Chromium 在 `file://` 下拒绝 `<script type="module">`（实测页面标题出来、body 为空、`window.__a2uiLocal` 不存在）。改用 `WebViewAssetLoader` + `https://appassets.androidplatform.net/assets/renderer/index.html?local=1&fit=1`，模块和相对素材都正常。
2. **兜底模板占位符漏到端上**：组合文案 `⟪tiles.0.0⟫减` 不匹配整串哨兵，整串「《tiles.0.0》减」直接上屏；`grid` 模板里还有孤立 `⟪`。`replaceSentinels` 支持内嵌替换并清残括号，热区 `label` 在 `applyTemplate` 阶段去掉占位符；新增 `selftest-fallback-templates.ts` 对 12 个 genre 空槽位跑一遍，0 残留。
3. **推理层看不到槽位结构**：`prompts/scene-spec.md` 的 slots 说明在 `## user（模板）` 段，运行时只取 `## system`，模型只能瞎猜键名 → 推理屏大面积 `—`。`buildInferenceUser` 现在从 `fallbackTemplates[genre].patch` 自动推导并附上结构（`tiles: 6×[名称, 主值, 单位]` …），要求嵌套数组、缺值 `—`、`hero_icon` 用符号/emoji。新增 genre 自动覆盖，不用手写映射。
4. **Vosk 解压路径**：`StorageService.unpack` 解到**外部 files 目录**并多套一层源目录名，assets 必须有 `uuid` 版本标记；脚本解压后自动补 `uuid`，`VoiceController` 与 WAV 自检统一用该路径。
5. **Ark 自检 400**：`response_format=json_object` 要求提示词含 json 字样，自检关闭 JSON 模式；真实推理 prompt 本身带 JSON。

## 4. 门禁（全部现跑）

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run selftest:hmi` | 全部通过 |
| `npm run selftest:context` | 全部通过 |
| `npm run selftest:templates` | 全部通过（新增） |
| `npm run selftest:local-engine` | 全部通过（21 项） |
| `build:local` + `selftest:local-assets` | 通过 |
| `resolver-parity` | eval 43/43 screen+tier；batch `249/249`、`249/249`；diffs 0；推理 3/3 锚定、violations 0 |
| `check-spec-refs` | 315 条引用全部指得准 |
| `node --check console/app.js` | 通过 |
| `py_compile`（`a2ui_console_server.py`、`inventory/resolver/resolve.py`） | 通过 |
| `gradle assembleDebug` | BUILD SUCCESSFUL |
| APK | 93.8 MB（渲染器 15.2 MB + Vosk 模型 65.1 MB + 代码） |
| 发布镜像 `_publish/A2UI_DEMO` | 已同步；无 `local.properties`、无模型/渲染器产物、无 Key 字符串 |

## 5. 已知限制 / 后续项

- **模拟器麦克风**：MuMu 需要把宿主麦克风接进来才能真说话；宿主放音不会自动进模拟器麦克风。真机或打开 MuMu 麦克风后按「按住说话」即可，识别模型本身已用 WAV 验证。
- **推理耗时**：关思考后 2.7–8 s（网络波动），断网/超时直接落兜底，不阻塞库命中路径。
- **Key 时效**：`local.properties` 里是用户提供的 Key；正式交付建议换短时效 Key 或加宿主代理。
- **包体**：93.8 MB；若要更小，可做首次启动下载模型（本轮未做）。

## 6. 运行方式

```powershell
# 渲染器
cd D:\Ai\A2UI\demo; npm run build:local
# 同步进 App
cd D:\Ai\A2UI\android-demo; node scripts\sync-renderer.mjs
# 模型（首次）
node scripts\fetch-vosk-model.mjs
# Key 写 local.properties：arkApiKey=...
# 编译
$env:GRADLE_USER_HOME="D:\Ai\A2UI\.gradle-home"
D:\Ai\A2UI\.tools\gradle-8.9\bin\gradle.bat assembleDebug
# 安装 / 调试入口见 android-demo/README.md「App 内语音 + 本地解析」一节
```
