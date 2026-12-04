# 车机 App 内置语音与本地解析（设计文档）

- 日期：2026-12-04
- 状态：已获用户批准（方案 A：App 内编排 + 远程 LLM；Vosk 离线识别；按住说话）
- 范围：`android-demo/`（新增本地 HMI Activity）、`demo/src`（本地渲染模式）、`demo/server/hmi-resolver.ts` / `llm.ts`（只加浏览器桥分支，不改 Node 行为）

## 1. 背景与问题

现状：`android-demo` 的 App 只是一个 95 行的 WebView 壳，加载 `http://127.0.0.1:5173/?fit=1&live=1`；语音、解析、生成全靠宿主的 `demo` 服务与 `8787` 控制台。用户要求把语音接收与推理逻辑搬进 App：在 MuMu 模拟器上装 APK 后，按住说话 → App 内识别 → App 内分析场景 → 就地渲染，不依赖网页服务。

实测事实（本轮已核）：

- MuMu 设备：Android 15、x86_64、无任何 Google 包、无 `RecognitionService` → Android `SpeechRecognizer` 不可用。
- 设备可正常出网（`ping ark.cn-beijing.volces.com` 27 ms）；`vosk-android:0.3.75` 的 AAR 自带 x86_64 原生库；中文小模型 zip 41.9 MB、解压 65.1 MB。
- 远程模型：`https://ark.cn-beijing.volces.com/api/coding/v3` 为 OpenAI 兼容接口，模型 `deepseek-v4.1-flash`（服务端回显 `deepseek-v4-1-flash`），1M 上下文，支持 `response_format: json_object`；默认输出 `reasoning_content`，加 `thinking: {type: "disabled"}` 后约 0.9–1.3 s 返回。
- CORS：该端点回 `Access-Control-Allow-Origin: *`，但预检允许的请求头只有 `Origin,Content-Length,Content-Type`，**不含 `Authorization`** → WebView 内 JS 直连会被预检拦下。因此 LLM 请求必须走 Kotlin 原生桥，Key 不进 JS。

## 2. 目标与边界

目标：

1. App 内完成「按住说话 → 本地识别 → 本地解析 → 就地渲染」全链路；
2. 解析优先命中本地参考库（`hmi-resolver.json` 同一份数据），未命中才调远程 LLM；
3. 最近 5 轮上下文（`hmi-context` 同一套实现）在 App 内维护，支持「我选第一个吧」「换一个」；
4. 不依赖 5173 / 8787 / 宿主 8090；断网时库命中与兜底屏仍可演示；
5. 不破坏现有 Node / Python 行为：`selftest-hmi`、`selftest-context`、`resolver-parity` 的 Node 路径逐字不变。

非目标：

- 不做内置端侧大模型（方案 A 边界；LLM 走远程）；
- 不做唤醒词/连续监听（用户选了按住说话）；
- 不做多设备会话共享、长期记忆；
- 不重写解析器为 Kotlin（沿用同一份 TS，经浏览器打包）。

## 3. 总体架构

```
┌─ LocalHmiActivity（Kotlin 原生层） ────────────────────────────┐
│  · 全屏 WebView（asset 渲染页 ?local=1）                       │
│  · 悬浮语音条：按住说话 / 状态文案 / 识别中部分结果            │
│  · VoiceController：AudioRecord 16k mono → Vosk 流式识别        │
│  · ArkClient：OkHttp POST /api/coding/v3/chat/completions      │
│  · @JavascriptInterface / evaluateJavascript 双向桥             │
└──────────────▲─────────────────────────────────────┬──────────┘
               │ 识别文本 → __a2uiLocal.say(text)      │ chat(rid, messages)
┌──────────────┴─────────────────────────────────────▼──────────┐
│ WebView（https://appassets.androidplatform.net/assets/renderer/index.html?local=1&fit=1）   │
│  ├─ 现有 React 渲染层 + @a2ui/react + HMI 素材（原样）          │
│  └─ 本地引擎（hmi-resolver + hmi-context，JSON 内联）           │
│      resolveIntent(text, {history, llm:true})                 │
│      → ingest(messages) → 直接上屏（不经过网络）                │
└───────────────────────────────────────────────────────────────┘
```

设计选择：

- **同页引擎**（而非隐形 WebView 或 Kotlin 移植）：解析器与渲染器同一 JS 上下文，少一层消息协议；`hmi-resolver.ts` 只改数据来源（内存 JSON），不改语义，parity 不变。
- **LLM 走 Kotlin 桥**：绕开 CORS，Key 只存在原生侧（`BuildConfig`），JS 只拿到返回文本。
- **Vosk 离线识别**：设备无系统识别服务，模型随 APK 分发，断网可用。

## 4. 本地渲染模式（demo/src）

### 4.1 入口与开关

- 新增查询参数 `local=1`：`index.html?local=1`。
- `local=1` 时：不连接 SSE（`liveConfig.enabled=false`）、不自动加载示例、不请求 5173/8787；页面就绪后安装本地引擎。
- 页面暴露（仅 local 模式）：

```ts
window.__a2uiLocal = {
  ready: Promise<void>;
  say(text: string): Promise<{tier: string; screen: string | null; components: number; ms: number}>;
  reset(): void;          // 清空 5 轮窗口
  lastError: string | null;
};
```

- Kotlin 通过 `evaluateJavascript("window.__a2uiLocal.say(...)")` 触发；结果由引擎直接 `ingest(messages)`，并用 `window.__A2UI_NATIVE.status(tier, screen, ms)` 回传 tier/screen 供原生状态条显示。

### 4.2 子界面（childScenes）本地化

- `?local=1` 时 `fetchScene` 不再 `fetch(console/api/hmi/scene)`，改为调用引擎 `resolveChild(child.prompt)`（同一个 `resolveIntent`，`llm:true`），返回 messages 后沿用现有 `surfaceId` 改写与 `processor.processMessages`。
- 主界面渲染完成后本地串行预取子界面（与现有 `startPrefetch` 时机一致），失败不阻塞主界面、点热区时现场补解析。
- 深度仍限 2 层；二级子界面的 HUD 卡同现有逻辑。

### 4.3 引擎安装器（新文件）

`demo/src/local/engine.ts`：

1. 设置 `globalThis.__A2UI_LOCAL_DATA__ = {resolver: import ../../shared/hmi-resolver.json, taskcard: import ../../../inventory/taskcard-v3.0.json}`；
2. 设置 `globalThis.__A2UI_LLM_BRIDGE__ = async (messages, opts) => window.__A2UI_NATIVE.chat(messages, opts)`（Promise 由原生回调 resolve）；
3. 动态 `import('../server/hmi-resolver.ts')`（此时 shim 已就绪）；
4. 用 `createSessionStore()` 维护 5 轮窗口，`say(text)`：`resolveIntent(text, {history, llm:true})` → `recordTurn` → 返回 envelope 与 messages。

浏览器 shim（新文件）：

- `demo/src/local/shim/fsc.ts`：`readFileSync(path)` 按 basename 从 `__A2UI_LOCAL_DATA__` 取（`hmi-resolver.json` / `taskcard-v3.0.json`），其余抛错；
- `demo/src/local/shim/path.ts`：`dirname` / `resolve` / `join` 的最小实现（只用于拼路径，返回 basename 字符串）；
- `demo/src/local/shim/url.ts`：`fileURLToPath` 返回 `'file:///local/'`；
- `demo/src/local/shim/process.ts`：导出最小 `process.env`（`A2UI_CONTEXT_TURNS` 默认不设 → `hmi-context` 取默认 5 轮；不读宿主环境）；由 `engine.ts` 在动态 import 解析器前挂到 `globalThis.process`（浏览器里没有 Node 的 `process`）。

`demo/vite.config.ts` 加 `resolve.alias`：`node:fs` / `node:path` / `node:url` → 上述 shim（只影响客户端打包；服务端插件在 Node 里跑，不受影响）。

### 4.4 llm.ts 的桥分支（唯一改动解析链路的地方）

在 `chatCompletion()` 开头加：

```ts
const bridge = (globalThis as any).__A2UI_LLM_BRIDGE__;
if (typeof bridge === 'function') {
  const result = await bridge(messages, {temperature, maxTokens, jsonMode});
  return {content: result.content, usage: result.usage, ms: result.ms};
}
```

- Node 里 `__A2UI_LLM_BRIDGE__` 不存在 → 原逻辑逐字执行，parity 与 eval 不受影响；
- 浏览器里走原生桥，不触发 `fetch`/CORS。

## 5. 原生层（Kotlin）

### 5.1 组件与职责

| 文件 | 职责 |
|---|---|
| `LocalHmiActivity.kt` | 全屏 WebView + 悬浮语音条；权限请求；启动 `--es say` 调试入口；生命周期 |
| `VoiceController.kt` | `AudioRecord` 录音线程、`SpeechService` 流式识别、部分/最终结果回调、异常兜底 |
| `ArkClient.kt` | OkHttp 调 Ark；读取 BuildConfig Key；60 s 超时；错误分类（网络/HTTP/空内容） |
| `Bridge.kt` | `@JavascriptInterface` 方法 `chat(rid, messagesJson, optsJson)`、`status(tier, screen, ms)`、`log(level,msg)`；回调 `evaluateJavascript` |

### 5.2 语音交互

- 悬浮圆形按钮（右下角，96 dp），**按住说话**：`ACTION_DOWN` 启动录音，`ACTION_UP` 停止并取最终结果；中途取消（上滑）丢弃。
- 状态文案显示在按钮上方胶囊：`正在听…` / 识别到的部分结果 / `没听清，再说一次`。
- 录音参数：16 kHz、单声道、16 bit；`AudioRecord` 在后台线程读 buffer，喂 `Recognizer.acceptWaveForm`。
- Vosk 模型：assets 下 `vosk-model-small-cn-0.22/`（含 `uuid` 版本标记），首次启动用 `StorageService.unpack` 解到**外部 files 目录**（`getExternalFilesDir()/model/vosk-model-small-cn-0.22`，Vosk 的 sync 会多套一层源目录名；已存在则跳过），期间显示「准备语音模型…」。
- 权限：`RECORD_AUDIO` 运行时申请；拒绝时按钮禁用并提示去 MuMu 设置授权。
- 调试入口：`adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "搜索附近的餐厅"`，页面就绪后直接走文字解析，不依赖麦克风（用于验收/CI）。

### 5.3 LLM 桥协议

推理提示词补充（实现期发现并修）：`prompts/scene-spec.md` 里「各骨架的 slots」原本只存在于 user 模板段，运行时只会取 `## system` 段，模型看不到槽位结构，导致推理屏大量 `—`/占位符。`buildInferenceUser` 现在按 `fallbackTemplates[genre].patch` 自动推导并附上每个 genre 的 slots 结构（如 `tiles: 6×[名称, 主值, 单位]`），并要求用嵌套数组输出；这是通用规则，新增 genre 模板会自动带上。

JS → 原生：

```ts
window.__A2UI_NATIVE.chat(rid: string, messagesJson: string, optsJson: string): void
```

原生 → JS（成功）：

```js
window.__a2uiLlmDone(rid, JSON.stringify({ok:true, content, usage, ms}))
```

原生 → JS（失败）：

```js
window.__a2uiLlmDone(rid, JSON.stringify({ok:false, error}))
```

请求体（Kotlin 侧构造）：

```json
{
  "model": "deepseek-v4.1-flash",
  "messages": [...],
  "temperature": 0,
  "max_tokens": 1200,
  "response_format": {"type": "json_object"},
  "thinking": {"type": "disabled"},
  "stream": false
}
```

- Endpoint：`https://ark.cn-beijing.volces.com/api/coding/v3/chat/completions`；
- Key：`Authorization: Bearer <BuildConfig.ARK_API_KEY>`；
- 超时 60 s；HTTP 非 200 / 空 content / 网络异常都归一为 `ok:false`，引擎侧看到桥失败即走兜底降级。

## 6. 配置与安全

- `android-demo/local.properties`（不入发布镜像）：`arkApiKey=...`；gradle 读入 `BuildConfig.ARK_API_KEY`、`ARK_BASE_URL`。
- 运行时覆盖：`am start --es arkKey "..."`（仅调试）。
- Key 只存在原生内存与 `BuildConfig`；WebView 页面、assets、日志都不出现 Key；请求失败日志只打状态码。
- 发布镜像同步脚本增加跳过规则：`local.properties`、`*.jks`、`*.keystore`。

## 7. 构建与打包

1. `demo`：`npm run build:local` = 现有 `vite build`（`base:'./'`，local 入口随主包）+ 可选 engine chunk；产物 `demo/dist/`。
2. 新脚本 `android-demo/scripts/sync-renderer.mjs`：`demo/dist` → `android-demo/app/src/main/assets/renderer/`，并校验 `index.html`、JS、HMI 素材齐全。
3. gradle：`buildConfigField` + `com.alphacephei:vosk-android:0.3.75`；`assets/vosk-model-small-cn-0.22/` 由 `scripts/fetch-vosk-model.mjs` 下载解压（可缓存，避免每次重建）。
4. 体积预算：渲染素材约 13.6 MB + Vosk AAR 约 13.5 MB（可 abiFilters x86_64 后更小）+ 模型解压 65.1 MB ≈ **APK 70–85 MB**。

## 8. 运行流程（验收路径）

1. 启动 `LocalHmiActivity` → WebView 加载 `renderer/index.html?local=1` → 引擎就绪，先渲染默认主界面（本地库命中「导航-主界面」）。
2. 按住说话「搜索附近的餐厅」→ Vosk 最终文本 → `__a2uiLocal.say` → 库命中 `导航-语音搜索`（毫秒级）→ 上屏。
3. 再说「我选第一个吧」→ `hmi-context` 解析到候选 1 → 合成句 → 库命中 `导航-主界面`（上下文行显示 1 轮）。
4. 「把座椅调到 26 度」→ 库命中 `座椅-调节`。
5. 关网再说「车里有点闷，帮我弄舒服点」→ 库未命中 → 引擎调远程 LLM → 返回 JSON → 锚定 `座椅-调节`/control；LLM 不可用时落兜底屏并显示降级提示。
6. 点主界面热区 → 本地已预取的子界面即时切换（不经过网络）。

## 9. 离线与降级

| 情形 | 行为 |
|---|---|
| 无网 / LLM 超时 / HTTP 错误 | 该轮 `tier=fallback`，用兜底模板屏；状态条显示「推理不可用，已用兜底」 |
| LLM 返回空 content（只有 reasoning） | 视为失败，同上 |
| Vosk 未就绪 / 模型解压失败 | 语音按钮禁用、提示；文字调试入口仍可用 |
| 麦克风无输入 / 权限拒绝 | 提示「未听到声音 / 请授权麦克风」 |
| Key 缺失 | 引擎跳过 LLM 层，库命中仍正常；状态条提示「未配置模型 Key」 |

## 10. 验收与测试

自动化（随实现新增）：

1. `demo/server/selftest-local-engine.ts`：用 esbuild 把 `src/local/engine.ts` 打成 Node 可跑的 ESM 临时产物（同一份 shim + JSON 数据），再加载验证：库命中（`导航-语音搜索`）、上下文两轮（`我选第一个吧`）、LLM 桩桥被调用且返回 JSON 后锚定、桩桥失败时兜底。
2. 现有门禁全绿：`selftest-hmi`、`selftest-context`、`resolver-parity`（0 diff）、`tsc --noEmit`、`node --check app.js`、`py_compile`、`check-spec-refs`。
3. 模板体检 `selftest-fallback-templates.ts`：每个 genre 用空槽位跑 `applyTemplate`，输出不允许残留 `⟪…⟫` 占位符（组合文案 `⟪tiles.0.0⟫减` 曾经整串漏到端上）。
4. 设备验收：4 张截图（语音/文字四场景）+ logcat 无异常；命令：`adb shell am start ... --es say "..."`，`adb exec-out screencap -p`。

手工抽查（不要求用户压 corner case）：MuMu 麦克风设置开启后按住说话一次成功率；断网一次降级提示。

## 11. 风险与取舍

- **Vosk 小模型精度**：短指令够用，长句/口音会掉字；设计上用「没听清就再说一次 + 调试文字入口」兜底，不在本轮换大模型。
- **MuMu 麦克风**：需模拟器设置里打开麦克风并允许宿主访问；无法从 adb 侧保证，验收时明确提示。
- **APK 体积**：模型 65 MB 解压 + 素材；若要求小包，可改首次启动下载模型（后续项，不在本轮）。
- **WebView 加载方式**：`file://` 下 Chromium 会拒绝 `<script type="module">`（本地老版本实测页面空壳、`window.__a2uiLocal` 缺失），所以改用 `androidx.webkit` 的 `WebViewAssetLoader`，以 `https://appassets.androidplatform.net/assets/...` 提供 assets；页面仍不发网络请求（图片相对路径、消息由 JS 注入），无需 CORS；若要直连 Ark，仍必须走原生桥。
- **Key 泄露**：仅存在于 `BuildConfig` 与本地 `local.properties`（后者不入镜像）；正式交付前应换用短时效 Key 或加宿主代理。
- **首启慢**：模型解压约数秒，显示进度文案，不阻塞默认屏。

## 12. 回滚

- 原 `HmiViewerActivity` 保留，作为「连 5173 调试入口」；新功能只在新 Activity，删掉新 Activity 即回到现状。
- 引擎内 `A2UI_CONTEXT_TURNS=0` 等既有开关照旧可用；本地模式不引入新的全局开关。

## 13. 文件清单（预计新增/修改）

新增：

- `demo/src/local/engine.ts`、`demo/src/local/shim/{fs,path,url,process}.ts`、`demo/src/local/mode.ts`（local 参数与窗口暴露）
- `android-demo/app/src/main/java/com/example/a2uidemo/{LocalHmiActivity,VoiceController,ArkClient,Bridge}.kt`
- `android-demo/scripts/sync-renderer.mjs`、`android-demo/scripts/fetch-vosk-model.mjs`
- `demo/server/selftest-local-engine.ts`

修改：

- `demo/src/App.tsx`（local 模式：禁 SSE、暴露 `__a2uiLocal`、子界面本地解析）
- `demo/server/llm.ts`（桥分支，默认不生效）
- `demo/vite.config.ts`（shim 别名、`base:'./'`）
- `demo/package.json`（`build:local`、`selftest:local-engine`）
- `android-demo/app/build.gradle.kts`、`AndroidManifest.xml`（新 Activity、权限、Vosk、BuildConfig）
- `android-demo/local.properties`（本地 Key，不入镜像）
- `docs/superpowers/plans/2026-12-04-local-hmi-app-implementation.md`（实现计划）
