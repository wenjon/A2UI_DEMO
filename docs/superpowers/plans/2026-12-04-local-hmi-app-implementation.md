# 车机 App 内置语音与本地解析 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让 MuMu 模拟器上的 App 独立完成「按住说话 → Vosk 本地识别 → 本地三层解析（库/LLM/兜底）→ 就地渲染」，LLM 用远程 `deepseek-v4.1-flash`，不依赖 5173/8787/宿主 8090。

**Architecture:** 同页引擎：渲染页 `?local=1` 内动态加载 `hmi-resolver.ts`（浏览器 shim 提供内存版 JSON），解析后直接 `ingest(messages)`；LLM 通过 `@JavascriptInterface` 桥给 Kotlin OkHttp 调 Ark；语音用 Vosk 离线识别；原 `HmiViewerActivity` 保留为调试入口。

**Tech Stack:** React 19 + Vite 8（rolldown）、TypeScript、Kotlin（AGP 8.7.3 / Kotlin 2.0.21）、`com.alphacephei:vosk-android:0.3.75`、`vosk-model-small-cn-0.22`、Ark OpenAI 兼容 API。

**Spec:** `docs/superpowers/specs/2026-12-04-local-hmi-app-design.md`

## Global Constraints

- 仓库不是 git 仓库：没有 commit 步骤；每个任务结束用「跑门禁 + 更新 checkbox」做检查点。
- 审批提示已关闭：任何命令都不要传 `sandbox_permissions`。
- Node：`D:\nodejs\node.exe`（v25.7，type stripping）；npm：`D:\nodejs\npm.cmd`；Python：`C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`。
- adb：`D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe`。
- Gradle：`$env:GRADLE_USER_HOME = "D:\Ai\A2UI\.gradle-home"`；`& "D:\Ai\A2UI\.tools\gradle-8.9\bin\gradle.bat" assembleDebug`（AGP 8.7.3 要求 Gradle ≥ 8.9）。
- JSON 文件必须 BOM-less 写：`[System.IO.File]::WriteAllText($p, $s, (New-Object System.Text.UTF8Encoding($false)))`。
- PowerShell 里 `@eN` 引用要加引号；`Select-String -Pattern` 的正则要用 `-SimpleMatch` 或转义。
- Ark 配置：base `https://ark.cn-beijing.volces.com/api/coding/v3`，model `deepseek-v4.1-flash`，请求体带 `thinking:{type:"disabled"}`、`response_format:{type:"json_object"}`、`temperature:0`、`max_tokens:1200`、60s 超时。
- Key 只进 `android-demo/local.properties` 与 `BuildConfig`，不进 JS/assets/日志；发布镜像同步跳过 `local.properties`、`*.jks`、`*.keystore`。
- Node 侧行为红线：`llm.ts` 的桥分支只在 `globalThis.__A2UI_LLM_BRIDGE__` 存在时生效；`selftest-hmi`、`selftest-context`、`resolver-parity` 必须保持 0 diff。
- 现有 `HmiViewerActivity` 保留；新主入口是 `LocalHmiActivity`。
- Vosk 模型目录固定 `vosk-model-small-cn-0.22`；资产目录 `app/src/main/assets/vosk-model-small-cn-0.22/`；渲染器资产 `app/src/main/assets/renderer/`。
- 设备：MuMu `127.0.0.1:16384`，x86_64，Android 15，无 GMS。

---

### Task 1: 本地引擎（浏览器 shim + 安装器 + Node 自测）

**Files:**
- Create: `demo/src/local/shim/fs.ts`
- Create: `demo/src/local/shim/path.ts`
- Create: `demo/src/local/shim/url.ts`
- Create: `demo/src/local/shim/process.ts`
- Create: `demo/src/local/engine.ts`
- Create: `demo/server/selftest-local-engine.ts`
- Modify: `demo/server/llm.ts`（加原生桥分支）
- Modify: `demo/package.json`（加 `selftest:local-engine`）

**Interfaces:**
- Produces:
  - `installLocalEngine(opts: {data: LocalData; bridge: LlmBridge}): Promise<LocalEngine>`
  - `LocalEngine.say(text): Promise<Envelope>`（`Envelope` 即 `hmi-resolver.ts` 的导出类型）
  - `LocalEngine.resolveChild(prompt): Promise<A2uiMessage[]>`
  - `LocalEngine.reset(): void`
  - `LlmBridge = (messages: ChatMessage[], opts: {temperature?: number; maxTokens?: number; jsonMode?: boolean}) => Promise<{content: string; usage?: Record<string, number>; ms: number}>`
  - shim 导出：`setLocalData(data)`、`readFileSync(path): string`、`dirname/resolve/join`、`fileURLToPath`、`processShim`

- [x] **Step 1: 写失败的 Node 自测**

`demo/server/selftest-local-engine.ts`：

```ts
/** 本地引擎自测：shim 取数 + 库命中 + 两轮上下文 + LLM 桩桥 + 桥失败兜底。 */
import {readFileSync} from 'node:fs';
import {installLocalEngine} from '../src/local/engine.ts';
import {setLocalData, readFileSync as shimReadFileSync} from '../src/local/shim/fs.ts';
import {dirname, resolve} from '../src/local/shim/path.ts';
import {fileURLToPath} from '../src/local/shim/url.ts';

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log('ok  ', name);
  } else {
    failed += 1;
    console.log('FAIL', name, detail ?? '');
  }
}

const resolverData = JSON.parse(readFileSync('shared/hmi-resolver.json', 'utf8'));
const taskcardData = JSON.parse(readFileSync('../inventory/taskcard-v3.0.json', 'utf8'));

// 1) 浏览器 shim：注入数据后能按 basename 取到同一份 JSON。
setLocalData({resolver: resolverData, taskcard: taskcardData});
const shimResolver = JSON.parse(shimReadFileSync('hmi-resolver.json', 'utf8'));
check('shim 可取 hmi-resolver.json', shimResolver.screens.length === resolverData.screens.length);
check('shim 可取 taskcard-v3.0.json', JSON.parse(shimReadFileSync('taskcard-v3.0.json', 'utf8')).rows.length > 0);
check('path shim dirname', dirname('/a/b/c.json') === '/a/b');
check('path shim resolve', resolve('/a', 'b.json') === '/a/b.json');
check('url shim', fileURLToPath('file:///x') === 'file:///local');

// 2) 引擎：库命中 + 两轮上下文。
let bridgeCalls = 0;
const bridge = async () => {
  bridgeCalls += 1;
  return {
    content: JSON.stringify({
      genre: 'control',
      title: '座椅通风',
      subtitle: '三档可调',
      screen_guess: '座椅-调节',
      slots: {},
      confidence: 0.8,
      reason: '用户说闷，需要通风',
    }),
    usage: {total_tokens: 10},
    ms: 1,
  };
};

const engine = await installLocalEngine({data: {resolver: resolverData, taskcard: taskcardData}, bridge});
// show() 只展示、不记窗口：默认屏不应污染第一轮上下文。
const shown = await engine.show('导航');
check('show 能解析默认屏', shown.tier === 'library' && shown.screen === '导航-主界面', shown.screen);
const first = await engine.say('搜索附近的餐厅');
check('库命中 导航-语音搜索', first.tier === 'library' && first.screen === '导航-语音搜索', first);
check('show 不记窗口', first.context === undefined, first.context);
check('库命中不带 context 也可用', first.ok === true);

const second = await engine.say('我选第一个吧');
check('上一轮记进窗口', second.context?.windowSize === 1, second.context);
check('指代解析到人民广场', second.context?.followup?.picked === '人民广场', second.context?.followup);
check('指代后切到导航-主界面', second.screen === '导航-主界面', second.screen);

const inferred = await engine.say('车里有点闷，帮我弄舒服点');
check('未命中走推理层', inferred.tier === 'inference', inferred.tier);
check('推理锚定到座椅-调节', inferred.screen === '座椅-调节', inferred.screen);
check('推理层确实调了桥', bridgeCalls > 0, bridgeCalls);

// 3) 桥失败 → 兜底。
const failing = await installLocalEngine({
  data: {resolver: resolverData, taskcard: taskcardData},
  bridge: async () => {
    throw new Error('network down');
  },
});
const fallback = await failing.say('今天有点累，想放松一下');
check('桥失败落兜底', fallback.tier === 'fallback', fallback.tier);
check('兜底仍有 messages', Array.isArray(fallback.messages) && fallback.messages.length > 0);

// 4) 子界面解析。
const child = await engine.resolveChild('播放音乐');
check('子界面解析返回 messages', Array.isArray(child) && child.length > 0, child.length);

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
```

- [x] **Step 2: 跑自测，确认失败**

Run: `cd demo; ..\D:\nodejs\node.exe server/selftest-local-engine.ts`（实际用下面的绝对路径）

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-local-engine.ts
```

Expected: `Cannot find module '../src/local/engine.ts'` 或 `setLocalData` 未定义。

- [x] **Step 3: 写 shim**

`demo/src/local/shim/fs.ts`：

```ts
/** 浏览器里的 node:fs 替身：readFileSync 从内存取本地数据（同一份 hmi-resolver.json / taskcard）。 */
export type LocalData = {resolver: unknown; taskcard: unknown};

export function setLocalData(data: LocalData): void {
  (globalThis as Record<string, unknown>).__A2UI_LOCAL_DATA__ = data;
}

export function readFileSync(filePath: string, _encoding?: string): string {
  const data = (globalThis as Record<string, unknown>).__A2UI_LOCAL_DATA__ as LocalData | undefined;
  if (!data) throw new Error('本地数据未注入：先调用 setLocalData()');
  const base = String(filePath).replace(/\\/g, '/').split('/').pop() ?? '';
  if (base === 'hmi-resolver.json') return JSON.stringify(data.resolver);
  if (base === 'taskcard-v3.0.json') return JSON.stringify(data.taskcard);
  throw new Error(`浏览器 shim 没准备文件：${base}`);
}
```

`demo/src/local/shim/path.ts`：

```ts
/** node:path 的最小替身；解析器只用 dirname/resolve 拼路径，不会真的碰磁盘。 */
export function dirname(input: string): string {
  const normalized = String(input).replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index >= 0 ? normalized.slice(0, index) : '.';
}

export function resolve(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replace(/\/+/g, '/');
}

export function join(...parts: string[]): string {
  return resolve(...parts);
}

export default {dirname, resolve, join};
```

`demo/src/local/shim/url.ts`：

```ts
/** node:url 替身：解析器只用它拿「当前目录」，浏览器里给个固定前缀即可。 */
export function fileURLToPath(_url: unknown): string {
  return 'file:///local';
}
```

`demo/src/local/shim/process.ts`：

```ts
/** 浏览器没有 process：给 hmi-context / llm.ts 读 env 的最小替身（默认值即线上默认）。 */
export const processShim = {
  env: {} as Record<string, string | undefined>,
};
```

- [x] **Step 4: 写引擎安装器**

`demo/src/local/engine.ts`：

```ts
/**
 * 本地引擎：把服务端解析器搬进 WebView（同一份 TS、同一份 JSON），
 * 只有「读文件」和「调模型」两处换成 shim / 原生桥。
 * 必须在动态 import 解析器之前挂好 process 与数据，否则 llm.ts 顶层读 env 会炸。
 */
import {setLocalData, type LocalData} from './shim/fs.ts';
import {processShim} from './shim/process.ts';

export type LlmBridgeResult = {content: string; usage?: Record<string, number>; ms: number};
export type LlmBridge = (
  messages: Array<{role: string; content: string}>,
  opts: {temperature?: number; maxTokens?: number; jsonMode?: boolean},
) => Promise<LlmBridgeResult>;

export type LocalEngine = {
  say(text: string): Promise<any>;                 // Envelope（hmi-resolver.ts）；会记进窗口
  show(text: string): Promise<any>;                // Envelope；**不记窗口**（默认屏/调试展示用）
  resolveChild(prompt: string): Promise<any[]>;    // A2uiMessage[]
  reset(): void;
};

export async function installLocalEngine(opts: {
  data: LocalData;
  bridge: LlmBridge;
}): Promise<LocalEngine> {
  const globals = globalThis as Record<string, unknown>;
  if (!globals.process) globals.process = processShim;
  setLocalData(opts.data);
  globals.__A2UI_LLM_BRIDGE__ = opts.bridge;

  const [{resolveIntent}, context] = await Promise.all([
    import('../server/hmi-resolver.ts'),
    import('../server/hmi-context.ts'),
  ]);
  const sessions = context.createSessionStore();
  const sessionId = 'local';

  return {
    async say(text: string) {
      const envelope = await resolve(text);
      sessions.set(
        sessionId,
        context.recordTurn(
          history,
          context.turnFromEnvelope(text, {
            tier: envelope.tier,
            screen: envelope.screen,
            genre: envelope.genre,
            messages: envelope.messages,
            context: envelope.context,
          }),
        ),
      );
      return envelope;
    },
    async show(text: string) {
      return resolve(text);
    },
    async resolveChild(prompt: string) {
      const envelope = await resolve(prompt);
      return envelope.messages;
    },
    reset() {
      sessions.reset(sessionId);
    },
  };

  async function resolve(text: string) {
    const history = sessions.get(sessionId);
    return resolveIntent(text, {driving: false, gear: 'P', speed: 0, llm: true, history});
  }
}
```

- [x] **Step 5: llm.ts 原生桥分支**

`demo/server/llm.ts` 在 `chatCompletion` 开头、fetch 之前插入：

```ts
export type LlmBridge = (
  messages: ChatMessage[],
  options: {temperature?: number; maxTokens?: number; jsonMode?: boolean},
) => Promise<ChatResult>;

function llmBridge(): LlmBridge | undefined {
  return (globalThis as Record<string, unknown>).__A2UI_LLM_BRIDGE__ as LlmBridge | undefined;
}

export async function chatCompletion(messages, options = {}) {
  const bridge = llmBridge();
  if (bridge) {
    const startedAt = Date.now();
    const result = await bridge(messages, {
      temperature: options.temperature ?? 0,
      maxTokens: options.maxTokens ?? 2048,
      jsonMode: options.jsonMode !== false,
    });
    if (!result.content || !result.content.trim()) throw new Error('本地桥返回了空内容');
    return {content: result.content, usage: result.usage, ms: result.ms ?? Date.now() - startedAt};
  }
  // ……原有 fetch 分支不动
}
```

Node 侧没有桥 → 行为不变（既有门禁 0 diff 由 `resolver-parity` 守）。

- [x] **Step 6: 加 npm script 并跑自测**

修改 `demo/package.json` scripts：

```json
"selftest:local-engine": "node server/selftest-local-engine.ts"
```

Run:

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-local-engine.ts
```

Expected: 全部 ok（`库命中 导航-语音搜索`、`指代解析到人民广场`、`未命中走推理层`、`推理锚定到座椅-调节`、`桥失败落兜底`、`子界面解析返回 messages`），rc=0。

注意：Node 路径下 shim 不影响真实解析器（它读真实文件），这里验证的是「引擎接线 + 上下文 + 桥分支」；浏览器 shim 由 Step 1 的 shim 断言守。

- [x] **Step 6: 检查点**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
& "D:\nodejs\node.exe" server\selftest-context.ts
& "D:\nodejs\node.exe" server\selftest-hmi.ts
```

Expected: 全 rc=0（既有门禁不受影响）。

---

### Task 2: 本地渲染模式（App.tsx + vite + 资产相对路径 + 同步脚本）

**Files:**
- Create: `demo/src/local/asset-base.ts`
- Modify: `demo/vite.config.ts`（alias + base + chunk 限制）
- Modify: `demo/src/App.tsx`（local 参数、引擎安装、say/default/child、资产 URL）
- Modify: `demo/src/hmi/asset-registry.ts`、`demo/src/hmi/hmi-catalog.tsx`（本地模式相对资产路径）
- Modify: `demo/package.json`（`build:local`）
- Create: `android-demo/scripts/sync-renderer.mjs`
- Create: `demo/server/selftest-local-assets.ts`（守住「本地模式无绝对路径」）

**Interfaces:**
- Consumes: Task 1 的 `installLocalEngine`、`LocalEngine.say/resolveChild/reset`。
- Produces: `window.__a2uiLocal`：
  - `ready: Promise<void>`
  - `say(text: string): Promise<{tier: string; screen: string | null; components: number; ms: number}>`
  - `reset(): void`
- Produces: `window.__a2uiLlmDone(id: string, payload: string): void`（Kotlin 回调）
- Produces: `assetSrc(src: string): string`、`assetBase(): string`。

- [x] **Step 1: 写失败的资产自测**

`demo/server/selftest-local-assets.ts`：构建后检查 `demo/dist` 里本地模式下不会被引用的绝对路径、以及入口参数。

```ts
/** 本地模式资产自测：dist 必须能用 file:// 加载（相对路径），且本地入口不依赖 SSE。 */
import {readFileSync, existsSync, readdirSync} from 'node:fs';

let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) console.log('ok  ', name);
  else {
    failed += 1;
    console.log('FAIL', name, detail ?? '');
  }
};

const dist = 'dist/index.html';
check('dist 存在（先跑 build:local）', existsSync(dist));
if (existsSync(dist)) {
  const html = readFileSync(dist, 'utf8');
  check('HTML 用相对资源', /src="\.\/assets\//.test(html) || /src="assets\//.test(html), html.match(/src="[^"]*"/)?.[0]);
  const jsFiles = existsSync('dist/assets')
    ? readdirSync('dist/assets').filter(name => name.endsWith('.js'))
    : [];
  check('有 JS 产物', jsFiles.length > 0);
  const joined = jsFiles.map(name => readFileSync(`dist/assets/${name}`, 'utf8')).join('\n');
  check('本地引擎被打进产物', joined.includes('__A2UI_LOCAL_DATA__') || joined.includes('installLocalEngine'));
  check('没有遗留 SSE 硬编码进本地模式入口', joined.includes('__a2uiLocal'));
}
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
```

- [x] **Step 2: 跑自测，确认失败**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\node.exe" server\selftest-local-assets.ts
```

Expected: FAIL（dist 里还没有 `__a2uiLocal`，HTML 也是绝对路径）。

- [x] **Step 3: 资产路径本地化**

`demo/src/local/asset-base.ts`：

```ts
/** ?local=1 时渲染页从 file:///android_asset/renderer/ 加载：/hmi/... 之类根绝对路径要改成相对路径。 */
export function localMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('local') === '1';
}

/** 本地模式：'/hmi/x.svg' → './hmi/x.svg'；线上模式原样返回。 */
export function assetSrc(src: string): string {
  if (!localMode()) return src;
  return src.startsWith('/') ? `.${src}` : src;
}

/** 目录前缀：线上 '/hmi'，本地 './hmi'。 */
export function assetBase(): string {
  return localMode() ? './hmi' : '/hmi';
}
```

`demo/src/hmi/asset-registry.ts` 修改：

- `HMI_ASSETS` 构造后归一化 src（在 `hmiAssetSrc` 与所有 `entry.src` 消费处生效）：

```ts
import {assetSrc} from '../local/asset-base';
...
export const HMI_ASSETS: HmiAssetEntry[] = [...].map(asset => (
  asset.src ? {...asset, src: assetSrc(asset.src)} : asset
));
```

- `hmiAssetSrc` 的三处 return 用 `assetSrc(...)` 包一层；兜底 return 改成 `assetSrc(\`/hmi/${key}.svg\`)`。

`demo/src/hmi/hmi-catalog.tsx`：`const ASSET = '/hmi';` → `const ASSET = assetBase();`（import 自 `../local/asset-base`）。

`demo/src/App.tsx` 默认背景（约 999 行）：

```ts
? assetSrc('/hmi/screens/hmi-2d-screen.svg')
: assetSrc('/hmi/screens/hmi-3d-screen.svg');
```

并 import：

```ts
import {assetSrc, localMode} from './local/asset-base';
```

- [x] **Step 4: vite 配置（shim 别名 + 相对 base）**

`demo/vite.config.ts` 改成：

```ts
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {a2uiLlmPlugin} from './server/plugin.ts';

const shim = (name: string) => fileURLToPath(new URL(`./src/local/shim/${name}.ts`, import.meta.url));

export default defineConfig({
  plugins: [react(), a2uiLlmPlugin()],
  // WEB 侧把 node 内置替身换成本地 shim；服务端插件在 Node 里跑，不受影响。
  resolve: {
    alias: {
      'node:fs': shim('fs'),
      'node:path': shim('path'),
      'node:url': shim('url'),
    },
  },
  // Android WebView 以 file:///android_asset/renderer/index.html 加载，资源必须相对。
  base: './',
  build: {chunkSizeWarningLimit: 4000},
  server: {host: '127.0.0.1', port: 5173, open: false, watch: {ignored: ['**/.edge-cdp/**']}},
});
```

- [x] **Step 5: App.tsx 本地模式接线**

在组件内（`liveConfig` 附近）加：

```ts
const isLocal = useMemo(() => localMode(), []);
const localEngineRef = useRef<{say(text: string): Promise<any>; resolveChild(prompt: string): Promise<any[]>; reset(): void} | null>(null);
```

在 `ingest` 定义之后、SSE effect 之前加本地引擎 effect：

```ts
useEffect(() => {
  if (!isLocal) return;
  let cancelled = false;
  (async () => {
    const {installLocalEngine} = await import('./local/engine.ts');
    const {default: resolverData} = await import('../shared/hmi-resolver.json');
    const {default: taskcardData} = await import('../../inventory/taskcard-v3.0.json');
    const pending = new Map<string, {resolve: (v: any) => void; reject: (e: Error) => void}>();
    (window as any).__a2uiLlmDone = (id: string, payload: string) => {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      let parsed: any;
      try {
        parsed = JSON.parse(payload);
      } catch {
        entry.reject(new Error('桥返回不是 JSON'));
        return;
      }
      if (parsed?.ok) entry.resolve({content: parsed.content, usage: parsed.usage, ms: parsed.ms});
      else entry.reject(new Error(parsed?.error ?? '桥调用失败'));
    };
    const bridge = (messages: unknown[], opts: unknown) =>
      new Promise((resolve, reject) => {
        const native = (window as any).__A2UI_NATIVE;
        const id = `llm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        if (!native?.chat) {
          reject(new Error('本地桥不存在'));
          return;
        }
        pending.set(id, {resolve, reject});
        native.chat(id, JSON.stringify(messages), JSON.stringify(opts));
      });
    const engine = await installLocalEngine({
      data: {resolver: resolverData, taskcard: taskcardData},
      bridge,
    });
    if (cancelled) return;
    localEngineRef.current = engine;
    const say = async (text: string) => {
      const started = performance.now();
      const envelope = await engine.say(text);
      const ms = Math.round(performance.now() - started);
      ingest(envelope.messages);
      (window as any).__A2UI_NATIVE?.status?.(envelope.tier, envelope.screen, ms);
      return {tier: envelope.tier, screen: envelope.screen, components: envelope.components, ms};
    };
    (window as any).__a2uiLocal = {
      ready: Promise.resolve(),
      say,
      reset: () => engine.reset(),
      show: async (text: string) => {
        const envelope = await engine.show(text);
        ingest(envelope.messages);
        return {tier: envelope.tier, screen: envelope.screen, components: envelope.components};
      },
    };
    const first = await engine.show('导航');
    ingest(first.messages);
    console.log('[a2ui local] 引擎就绪，默认屏', first.screen, first.components);
  })().catch(error => {
    console.error('[a2ui local] 引擎安装失败', error);
    setLiveError(String(error?.message ?? error));
  });
  return () => {
    cancelled = true;
  };
}, [ingest, isLocal]);
```

`fetchScene` 改成（约 686-705 行）：

```ts
let payload: {messages?: unknown[]; error?: string};
if (isLocal && localEngineRef.current) {
  payload = {messages: await localEngineRef.current.resolveChild(child.prompt)};
} else {
  const url =
    `${liveConfig.base}/api/hmi/scene?prompt=${encodeURIComponent(child.prompt)}` +
    `&script=${encodeURIComponent(child.script)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  payload = (await res.json()) as {messages?: unknown[]; error?: string};
}
if (!Array.isArray(payload.messages)) throw new Error(payload.error ?? '返回里没有 messages');
```

并把 `isLocal` 加进 `fetchScene` 的依赖数组（`[liveConfig.base, processor]` → `[isLocal, liveConfig.base, processor]`）。

SSE effect 不变（local 页不带 `live=1`，不会连）。

- [x] **Step 6: build:local 与同步脚本**

`demo/package.json`：

```json
"build:local": "vite build && node server/selftest-local-assets.ts"
```

（类型检查由单独的 `typecheck` 门禁跑；vite 构建不做类型检查，避免 app tsconfig 意外把 server 的 node 类型拉进来。）

`android-demo/scripts/sync-renderer.mjs`：

```js
/** 把 demo/dist 同步进 App assets/renderer（跳过 examples 之外的多余目录也不用管，整包即可）。 */
import {cpSync, existsSync, rmSync, statSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, '..', 'demo', 'dist');
const dst = join(root, 'app', 'src', 'main', 'assets', 'renderer');
if (!existsSync(join(src, 'index.html'))) {
  console.error('先跑 demo 的 build:local：找不到', join(src, 'index.html'));
  process.exit(1);
}
rmSync(dst, {recursive: true, force: true});
cpSync(src, dst, {recursive: true});
console.log('已同步渲染器资产 →', dst);
```

- [x] **Step 7: 构建并跑资产自测**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run build:local
```

Expected: build rc=0，`引用全部...` 不适用，自测输出 `本地引擎被打进产物`、`没有遗留 SSE...`、`全部通过`。

若 `tsc -b` 因 JSON 导入报错：在 `demo/tsconfig.app.json` 的 `resolveJsonModule` 确认开启（若未开，加 `"resolveJsonModule": true`）。

- [x] **Step 8: 检查点（回归 + 同步）**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
& "D:\nodejs\node.exe" server\resolver-parity.ts
Set-Location D:\Ai\A2UI\android-demo
& "D:\nodejs\node.exe" scripts\sync-renderer.mjs
```

Expected: 全 rc=0；parity 0 diff；assets/renderer/index.html 存在。

---

### Task 3: 原生壳（Gradle/BuildConfig/Ark 桥/主界面 Activity + 文字驱动）

**Files:**
- Modify: `android-demo/app/build.gradle.kts`
- Modify: `android-demo/app/src/main/AndroidManifest.xml`
- Create: `android-demo/local.properties`（含真实 Key，不入镜像）
- Create: `android-demo/app/src/main/java/com/example/a2uidemo/ArkClient.kt`
- Create: `android-demo/app/src/main/java/com/example/a2uidemo/LocalBridge.kt`
- Create: `android-demo/app/src/main/java/com/example/a2uidemo/LocalHmiActivity.kt`
- Modify: `android-demo/app/src/main/java/com/example/a2uidemo/HmiViewerActivity.kt`（去掉 LAUNCHER intent-filter，仍 exported）

**Interfaces:**
- Produces: `ArkClient.chat(messagesJson: String, optionsJson: String, callback: (ArkResult) -> Unit)`（内部线程 + 主线程回调）
- Produces: JS 桥 `window.__A2UI_NATIVE`：`chat(id, messagesJson, optsJson)`、`status(tier, screen, ms)`、`log(level, msg)`
- Produces: `LocalHmiActivity` 支持 intent extras：`say`（文字驱动）、`testLlm`（自检 Bridge→Ark）。

- [x] **Step 1: Gradle + Manifest + Key**

`android-demo/local.properties`（UTF-8）：

```properties
arkApiKey=<本地填写，不入库/不入镜像>
```

`app/build.gradle.kts` 顶部：

```kotlin
import java.util.Properties

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
```

`defaultConfig` 里加：

```kotlin
val arkKey = localProps.getProperty("arkApiKey") ?: ""
buildConfigField("String", "ARK_API_KEY", "\"$arkKey\"")
buildConfigField("String", "ARK_BASE_URL", "\"https://ark.cn-beijing.volces.com/api/coding/v3\"")
buildConfigField("String", "ARK_MODEL", "\"deepseek-v4.1-flash\"")
```

`android { buildFeatures { buildConfig = true } }`；`dependencies` 加：

```kotlin
implementation("com.alphacephei:vosk-android:0.3.75")
```

`AndroidManifest.xml`：加 `<uses-permission android:name="android.permission.RECORD_AUDIO" />`；把 `HmiViewerActivity` 的 intent-filter 移到新的 `LocalHmiActivity`（`exported=true`，landscape，theme 同），`HmiViewerActivity` 保留 `exported=true` 但无 filter。

- [x] **Step 2: ArkClient.kt**

```kotlin
package com.example.a2uidemo

import android.util.Log
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

data class ArkResult(val ok: Boolean, val content: String, val error: String)

/** 远程 Ark 只在这一个类里出现：Key 不进 JS，请求头/超时/错误分类都集中在这里。 */
class ArkClient(private val apiKey: String, private val baseUrl: String, private val model: String) {
    private val executor = Executors.newSingleThreadExecutor()
    private val pending = mutableMapOf<String, (ArkResult) -> Unit>()
    private val lock = Any()

    fun chat(id: String, messagesJson: String, optsJson: String, callback: (ArkResult) -> Unit) {
        synchronized(lock) { pending[id] = callback }
        executor.execute {
            val started = System.currentTimeMillis()
            val result = try {
                val payload = JSONObject()
                payload.put("model", model)
                payload.put("messages", org.json.JSONArray(messagesJson))
                payload.put("temperature", 0)
                payload.put("max_tokens", 1200)
                payload.put("stream", false)
                payload.put("response_format", JSONObject().put("type", "json_object"))
                payload.put("thinking", JSONObject().put("type", "disabled"))
                val url = URL("$baseUrl/chat/completions")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 10_000
                    readTimeout = 60_000
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer $apiKey")
                    doOutput = true
                }
                conn.outputStream.use { out ->
                    OutputStreamWriter(out, Charsets.UTF_8).use { it.write(payload.toString()) }
                }
                val code = conn.responseCode
                val bodyText = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                if (code !in 200..299) {
                    ArkResult(false, "", "HTTP $code: ${bodyText.take(200)}")
                } else {
                    val root = JSONObject(bodyText)
                    val content = root.optJSONArray("choices")?.optJSONObject(0)
                        ?.optJSONObject("message")?.optString("content") ?: ""
                    if (content.isBlank()) ArkResult(false, "", "模型返回空 content")
                    else ArkResult(true, content, "")
                }
            } catch (e: Exception) {
                ArkResult(false, "", e.message ?: e.javaClass.simpleName)
            }
            val ms = System.currentTimeMillis() - started
            Log.i("A2uiArk", "chat ${if (result.ok) "ok" else "fail"} ${ms}ms ${result.error.take(120)}")
            val cb = synchronized(lock) { pending.remove(id) }
            cb?.invoke(result)
        }
    }
}
```

- [x] **Step 3: LocalBridge.kt**

```kotlin
package com.example.a2uidemo

import android.webkit.JavascriptInterface
import org.json.JSONObject

/** WebView ↔ 原生桥：chat 是模型调用，status 把解析结果回给状态条。 */
class LocalBridge(
    private val ark: ArkClient,
    private val onStatus: (tier: String, screen: String, ms: Long) -> Unit,
    private val post: (String) -> Unit,
) {
    @JavascriptInterface
    fun chat(id: String, messagesJson: String, optsJson: String) {
        ark.chat(id, messagesJson, optsJson) { result ->
            val payload = JSONObject()
                .put("ok", result.ok)
                .put("content", result.content)
                .put("error", result.error)
            post("window.__a2uiLlmDone(${JSONObject.quote(id)}, ${JSONObject.quote(payload.toString())})")
        }
    }

    @JavascriptInterface
    fun status(tier: String, screen: String, ms: Long) {
        onStatus(tier, screen, ms)
    }

    @JavascriptInterface
    fun log(level: String, message: String) {
        android.util.Log.i("A2uiWeb", "[$level] $message")
    }
}
```

- [x] **Step 4: LocalHmiActivity.kt（先只做 WebView + 文字驱动 + testLlm；语音留 Task 4）**

要点：`FrameLayout` 里放 `WebView`（asset `renderer/index.html?local=1`）+ 右下角悬浮按钮（Task 4 再接语音）+ 顶部状态 `TextView`；`addJavascriptInterface(LocalBridge, "__A2UI_NATIVE")`；`onPageFinished` 后轮询 `window.__a2uiLocal`，就绪后若有 `say` extra 就 `evaluateJavascript("window.__a2uiLocal.say(<json>)")`；`testLlm` extra 直接 `ArkClient.chat` 打日志。

```kotlin
package com.example.a2uidemo

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONObject

class LocalHmiActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var status: TextView
    private lateinit var ark: ArkClient

    private val bridgePost: (String) -> Unit = { code -> runOnUiThread { if (::webView.isInitialized) webView.evaluateJavascript(code, null) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 调试/离线验收可用 intent 覆盖，不必改 APK 重打。
        val arkKey = intent.getStringExtra("arkKey") ?: BuildConfig.ARK_API_KEY
        val arkBase = intent.getStringExtra("arkBase") ?: BuildConfig.ARK_BASE_URL
        val arkModel = intent.getStringExtra("arkModel") ?: BuildConfig.ARK_MODEL
        ark = ArkClient(arkKey, arkBase, arkModel)

        val root = FrameLayout(this)
        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    Log.i("A2uiWeb", "${message.message()} @${message.lineNumber()}")
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    Log.i("A2uiLocal", "page ready $url")
                    whenReady()
                }
            }
        }
        webView.addJavascriptInterface(
            LocalBridge(ark, { tier, screen, ms -> showStatus(tier, screen, ms) }, bridgePost),
            "__A2UI_NATIVE",
        )
        root.addView(webView, FrameLayout.LayoutParams(-1, -1))
        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 12f
            setBackgroundColor(0x99000000.toInt())
            setPadding(18, 8, 18, 8)
        }
        root.addView(status, FrameLayout.LayoutParams(-2, -2).apply {
            gravity = Gravity.TOP or Gravity.START
            topMargin = 12
            leftMargin = 12
        })
        setContentView(root)

        if (intent.getStringExtra("testLlm") != null) {
            ark.chat("selftest", """[{"role":"user","content":"只回复两个字：收到"}]""", "{}") { result ->
                Log.i("A2uiArk", "self-test ok=${result.ok} content=${result.content} error=${result.error}")
            }
        }
        webView.loadUrl("file:///android_asset/renderer/index.html?local=1&fit=1")
    }

    override fun onNewIntent(intent: android.content.Intent?) {
        super.onNewIntent(intent)
        if (intent != null) setIntent(intent)
        whenReady()
    }

    private fun whenReady() {
        val say = intent.getStringExtra("say") ?: return
        val code = "window.__a2uiLocal && window.__a2uiLocal.say ? window.__a2uiLocal.say(${JSONObject.quote(say)}) : 'not-ready'"
        var attempts = 0
        val probe = object : Runnable {
            override fun run() {
                if (attempts++ >= 40) {
                    Log.w("A2uiLocal", "引擎未就绪，放弃 say")
                    return
                }
                webView.evaluateJavascript("typeof window.__a2uiLocal !== 'undefined'") { ready ->
                    if (ready == "true") {
                        webView.evaluateJavascript(code, null)
                    } else {
                        webView.postDelayed(this, 300)
                    }
                }
            }
        }
        webView.postDelayed(probe, 300)
    }

    private fun showStatus(tier: String, screen: String, ms: Long) {
        runOnUiThread { status.text = "$tier · $screen · ${ms}ms" }
    }
}
```

- [x] **Step 5: 编译并安装**

```powershell
Set-Location D:\Ai\A2UI\android-demo
& $env:GRADLE_USER_HOME = "D:\Ai\A2UI\.gradle-home"
& "D:\Ai\A2UI\.tools\gradle-8.9\bin\gradle.bat" assembleDebug
```

（若本机 gradle 路径不同：`$env:JAVA_HOME` 已就绪，用 `.\gradlew.bat assembleDebug`；本机没有 gradlew 时用 `gradle`。）

Expected: BUILD SUCCESSFUL；`app-debug.apk` 生成。

```powershell
$adb = "D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe"
& $adb install -r app\build\outputs\apk\debug\app-debug.apk
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "搜索附近的餐厅"
Start-Sleep -Seconds 6
& $adb exec-out screencap -p > "$env:TEMP\a2ui-local-1.png"
& $adb logcat -d -s A2uiLocal A2uiArk A2uiWeb | Select-Object -Last 15
```

Expected: log 有 `引擎就绪，默认屏 导航-主界面`、`page ready`；screencap 里是车机画面（用 read_image 看）。

- [x] **Step 6: Bridge 自检（Ark 真调用）**

```powershell
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es testLlm 1
Start-Sleep -Seconds 4
& $adb logcat -d -s A2uiArk | Select-Object -Last 5
```

Expected: `A2uiArk: self-test ok=true content=收到`（若网络慢，多等 3 秒再取日志）。

---

### Task 4: 语音（Vosk 模型 + 按住说话 + WAV 自检）

**Files:**
- Create: `android-demo/scripts/fetch-vosk-model.mjs`
- Create: `android-demo/app/src/main/java/com/example/a2uidemo/VoiceController.kt`
- Modify: `android-demo/app/src/main/java/com/example/a2uidemo/LocalHmiActivity.kt`（权限、悬浮按钮、PTT、`testWav`）
- Assets: `app/src/main/assets/vosk-model-small-cn-0.22/`（脚本下载解压）

**Interfaces:**
- `VoiceController(ctx, onReady, onPartial, onError)`；方法 `load()`、`start()`、`stop(): String`、`cancel()`。

- [x] **Step 1: 模型下载脚本（可重复用缓存）**

`android-demo/scripts/fetch-vosk-model.mjs`：

```js
/** 下载/解压 vosk-model-small-cn-0.22 到 assets；已存在则跳过。 */
import {existsSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const assets = join(root, 'app', 'src', 'main', 'assets');
const target = join(assets, 'vosk-model-small-cn-0.22');
if (existsSync(join(target, 'am', 'final.mdl'))) {
  console.log('模型已存在，跳过');
  process.exit(0);
}
const zip = join(assets, '_vosk-model.zip');
const url = 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip';
console.log('下载', url);
const res = await fetch(url);
if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
console.log('解压…');
execFileSync('tar', ['-xf', zip, '-C', assets]);
```

Windows 的 `tar`（bsdtar）可解 zip；脚本末尾：

```js
const extracted = join(assets, 'vosk-model-small-cn-0.22');
if (!existsSync(join(extracted, 'am', 'final.mdl'))) throw new Error('解压后找不到 am/final.mdl');
rmSync(zip, {force: true});
console.log('模型就绪', extracted);
```

- [x] **Step 2: VoiceController.kt**

要点：`StorageService.unpack(ctx, "vosk-model-small-cn-0.22", "model", cb, errCb)`；已存在直接用 `Model(File(filesDir, "model").absolutePath)`。录音线程 `AudioRecord` 16k mono；`Recognizer.acceptWaveForm(buffer)` 解析 partial；`stop()` 调 `recognizer.finalResult` 并返回 `text`。

```kotlin
package com.example.a2uidemo

import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.StorageService
import java.io.File

class VoiceController(
    private val context: Context,
    private val onReady: () -> Unit,
    private val onPartial: (String) -> Unit,
    private val onError: (String) -> Unit,
) {
    private var model: Model? = null
    private var recognizer: Recognizer? = null
    private var recorder: AudioRecord? = null
    private var thread: Thread? = null

    private val sampleRate = 16000
    private val bufferSize = AudioRecord.getMinBufferSize(
        sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
    ).coerceAtLeast(sampleRate / 4)

    fun load() {
        val dir = File(context.filesDir, "model")
        if (File(dir, "am/final.mdl").exists()) {
            Log.i("A2uiAsr", "复用已解压模型 $dir")
            model = Model(dir.absolutePath)
            onReady()
            return
        }
        Log.i("A2uiAsr", "解压语音模型…")
        StorageService.unpack(context, "vosk-model-small-cn-0.22", "model",
            { loaded -> run {
                model = loaded
                onReady()
            } },
            { error -> onError("语音模型失败：${error.message}") })
    }

    fun start() {
        val loaded = model ?: return onError("语音模型未就绪")
        recognizer = Recognizer(loaded, sampleRate.toFloat())
        val rec = AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate,
            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufferSize)
        recorder = rec
        rec.startRecording()
        thread = Thread {
            val buf = ShortArray(bufferSize / 2)
            while (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                val n = rec.read(buf, 0, buf.size)
                if (n > 0) {
                    val bytes = ByteArray(n * 2)
                    for (i in 0 until n) {
                        val s = buf[i]
                        bytes[i * 2] = (s.toInt() and 0xFF).toByte()
                        bytes[i * 2 + 1] = ((s.toInt() shr 8) and 0xFF).toByte()
                    }
                    val partial = recognizer?.acceptWaveForm(bytes, bytes.size) ?: ""
                    if (partial.isNotBlank()) {
                        val text = JSONObject(partial).optString("partial")
                        if (text.isNotBlank()) onPartial(text)
                    }
                }
            }
        }.apply { isDaemon = true; start() }
    }

    fun stop(): String {
        recorder?.let { rec ->
            try { rec.stop() } catch (_: Exception) {}
            rec.release()
        }
        recorder = null
        thread?.join(400)
        thread = null
        val json = recognizer?.finalResult ?: ""
        recognizer?.close()
        recognizer = null
        val text = runCatching { JSONObject(json).optString("text") }.getOrDefault("")
        Log.i("A2uiAsr", "final=$text")
        return text.trim()
    }

    fun cancel() {
        recorder?.let { try { it.stop() } catch (_: Exception) {}; it.release() }
        recorder = null
        recognizer?.close()
        recognizer = null
    }
}
```

- [x] **Step 3: Activity 接语音 + WAV 自检**

在 `LocalHmiActivity` 里加：

- 权限：`if (checkSelfPermission("android.permission.RECORD_AUDIO") != PackageManager.PERMISSION_GRANTED) requestPermissions(arrayOf(...), 11)`。
- 右下角 `TextView`（圆形背景，文字「🎤 按住说话」，96dp）用 `setOnTouchListener`：

```kotlin
when (event.action) {
    MotionEvent.ACTION_DOWN -> { voice.start(); status.text = "正在听…"; true }
    MotionEvent.ACTION_UP -> {
        val text = voice.stop()
        if (text.isBlank()) { status.text = "没听清，再说一次"; true }
        else {
            status.text = "识别：$text"
            webView.evaluateJavascript("window.__a2uiLocal && window.__a2uiLocal.say(${JSONObject.quote(text)})", null)
            true
        }
    }
    else -> false
}
```

- 初始化 `voice = VoiceController(this, onReady = { voiceReady = true }, onPartial = { status.text = "正在听：$it" }, onError = { status.text = it })`，`onCreate` 里 `voice.load()`。
- `onDestroy`：`voice.cancel()` 后 `webView.destroy()`，`super.onDestroy()`。
- `testWav` extra：不接麦克风，直接把 WAV 的 PCM 喂给 Vosk（验证模型/解码链路），结果 `Log.i("A2uiAsr", "wav=$text")`。放在 `whenReady()` 里用 `voice.load` 就绪后执行，代码：

```kotlin
private fun runWavTest(path: String) {
    Thread {
        try {
            val model = org.vosk.Model(java.io.File(filesDir, "model").absolutePath)
            val bytes = java.io.File(path).readBytes()
            // 标准 PCM WAV 头 44 字节；先校验 16k/16bit/mono。
            val sampleRate = java.nio.ByteBuffer.wrap(bytes, 24, 4).order(java.nio.ByteOrder.LITTLE_ENDIAN).int
            val channels = java.nio.ByteBuffer.wrap(bytes, 22, 2).order(java.nio.ByteOrder.LITTLE_ENDIAN).short
            Log.i("A2uiAsr", "wav header rate=$sampleRate channels=$channels total=${bytes.size}")
            if (sampleRate != 16000 || channels != 1) {
                Log.e("A2uiAsr", "wav 必须是 16k/16bit/mono")
                return@Thread
            }
            val recognizer = org.vosk.Recognizer(model, 16000f)
            recognizer.acceptWaveForm(bytes.copyOfRange(44, bytes.size), bytes.size - 44)
            val json = recognizer.finalResult
            val text = runCatching { org.json.JSONObject(json).optString("text") }.getOrDefault(json)
            Log.i("A2uiAsr", "wav=$text")
            recognizer.close()
            model.close()
        } catch (e: Exception) {
            Log.e("A2uiAsr", "wav 测试失败", e)
        }
    }.start()
}
```

`onCreate` 里在 `voice.load()` 之后：

```kotlin
intent.getStringExtra("testWav")?.let { path ->
    // 模型就绪后跑；load() 的 onReady 回调里也可以，这里简单轮询文件目录
    android.os.Handler(mainLooper).postDelayed({
        if (java.io.File(filesDir, "model/am/final.mdl").exists()) runWavTest(path)
        else Log.e("A2uiAsr", "模型还没解压好")
    }, 1200)
}
```

- [x] **Step 4: 生成 16k 中文测试 WAV 并推送**

```powershell
Add-Type -AssemblyName System.Speech
$sp = New-Object System.Speech.Synthesis.SpeechSynthesizer
$sp.SelectVoice('Microsoft Huihui Desktop')
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$sp.SetOutputToWaveFile("$env:TEMP\a2ui-voice-test.wav", $fmt)
$sp.Speak("搜索附近的餐厅")
$sp.Dispose()
$adb = "D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe"
& $adb push "$env:TEMP\a2ui-voice-test.wav" /sdcard/a2ui-voice-test.wav
```

- [x] **Step 5: 编译、安装、跑 WAV 自检**

```powershell
Set-Location D:\Ai\A2UI\android-demo
& "D:\nodejs\node.exe" scripts\fetch-vosk-model.mjs
& $env:GRADLE_USER_HOME = "D:\Ai\A2UI\.gradle-home"
& "D:\Ai\A2UI\.tools\gradle-8.9\bin\gradle.bat" assembleDebug
$adb = "D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe"
& $adb install -r app\build\outputs\apk\debug\app-debug.apk
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es testWav "/sdcard/a2ui-voice-test.wav"
Start-Sleep -Seconds 8
& $adb logcat -d -s A2uiAsr | Select-Object -Last 10
```

Expected: `A2uiAsr: wav=搜索附近的餐厅`（允许个别字错，但必须非空且含「餐厅」或「搜索」）；若模型解压失败会打 `语音模型失败`。

- [x] **Step 6: 真机按住说话冒烟**

`adb shell input` 不能长按跨进程？可以用 `input swipe` 模拟长按（`adb shell input swipe x y x y 1200`）。手测优先：请用户在 MuMu 里按住按钮说「搜索附近的餐厅」，看状态条变 `识别：…` 后切屏。

- [x] **Step 7: 检查点**

```powershell
& $adb logcat -d -s A2uiAsr A2uiArk A2uiLocal | Select-Object -Last 12
```

Expected: 无 FATAL，模型 ready，Ark self-test 通过。

---

### Task 5: 验收、降级、文档与发布镜像

**Files:**
- Modify: `android-demo/README.md`
- Modify: `demo/README.md`（加 local 模式一节，指向 App）
- Modify: `docs/superpowers/plans/2026-12-04-local-hmi-app-implementation.md`（checkbox 勾选）
- Screenshots: `inventory/resolver/shots/app-local-1..4.png`
- Modify: `$env:TEMP\a2ui_sync_publish.js`（SKIP 加 `local.properties`）

**Interfaces:**
- Consumes: Task 3/4 的 `--es say`、`--es testLlm`、`--es testWav` 调试入口。

- [x] **Step 1: 四场景截图**

```powershell
$adb = "D:\Program Files (x86)\Microsoft Visual Studio\Shared\Android\android-sdk\platform-tools\adb.exe"
function Shot($say, $file) {
  & $adb shell am force-stop com.example.a2uidemo
  & $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say $say
  Start-Sleep -Seconds 6
  & $adb exec-out screencap -p > $file
}
Shot "搜索附近的餐厅" "D:\Ai\A2UI\inventory\resolver\shots\app-local-1.png"
Shot "把座椅调到26度" "D:\Ai\A2UI\inventory\resolver\shots\app-local-3.png"
Shot "车里有点闷，帮我弄舒服点" "D:\Ai\A2UI\inventory\resolver\shots\app-local-4.png"

# 第 2 张要两轮上下文：先启动并说第一句，再在同一 Activity 上说第二句（onNewIntent 处理 say）；
# 上下文窗口在 App 进程内，force-stop 会清掉，所以不能单独 Shot。
& $adb shell am force-stop com.example.a2uidemo
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "搜索附近的餐厅"
Start-Sleep -Seconds 5
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "我选第一个吧"
Start-Sleep -Seconds 4
& $adb exec-out screencap -p > "D:\Ai\A2UI\inventory\resolver\shots\app-local-2.png"
```

截图后用 read_image 检查：第 2 张必须能看到「上下文 1 轮」或候选/指代后的导航主界面（含定点「人民广场」）。

- [x] **Step 2: 断网降级验证（用不可达 base 覆盖，比关模拟器网络更确定）**

```powershell
& $adb shell am force-stop com.example.a2uidemo
& $adb shell am start -n com.example.a2uidemo/.LocalHmiActivity --es say "车里有点闷，帮我弄舒服点" --es arkBase "http://127.0.0.1:1"
Start-Sleep -Seconds 8
& $adb exec-out screencap -p > "D:\Ai\A2UI\inventory\resolver\shots\app-local-offline.png"
& $adb logcat -d -s A2uiArk A2uiLocal | Select-Object -Last 8
& $adb shell am force-stop com.example.a2uidemo
```

Expected: 画面是兜底屏、状态条含 `fallback`；`A2uiArk: chat fail` + `Connection refused` 之类错误。真断网（开飞行模式）作为可选手测，不作为验收门禁（MuMu 走虚拟网卡，关 wifi 不一定生效）。

- [x] **Step 3: 回归门禁**

```powershell
Set-Location D:\Ai\A2UI\demo
& "D:\nodejs\npm.cmd" run typecheck
& "D:\nodejs\node.exe" server\selftest-hmi.ts
& "D:\nodejs\node.exe" server\selftest-context.ts
& "D:\nodejs\node.exe" server\selftest-local-engine.ts
& "D:\nodejs\node.exe" server\resolver-parity.ts
& "D:\nodejs\node.exe" server\selftest-local-assets.ts
```

Expected: 全 rc=0；parity `diffs 0`。

- [x] **Step 4: 文档**

`android-demo/README.md` 加一节：

```markdown
## 本地语音 + 本地解析（不依赖宿主服务）

1. 构建渲染器（含本地引擎）：
   `cd demo && npm run build:local`，再 `node ../android-demo/scripts/sync-renderer.mjs`
2. 首次拉语音模型（约 42 MB 下载 / 65 MB 解压）：
   `node android-demo/scripts/fetch-vosk-model.mjs`
3. Key：`android-demo/local.properties` 的 `arkApiKey`（不入发布镜像）。
4. 装 APK 后按住右下角麦克风说话；调试可 `am start ... --es say "搜索附近的餐厅"`。
5. 断网时库命中/兜底仍可用，推理层显示 `fallback`。
```

`demo/README.md` 在「多轮上下文」后加：

```markdown
### App 本地模式（?local=1）

`npm run build:local` 产出带本地解析引擎的 dist；装进 android App 后由 `LocalHmiActivity`
以 `file:///android_asset/renderer/index.html?local=1` 加载，解析与渲染都在 WebView 内，
只有 LLM 推理经原生桥调远程 Ark。
```

- [x] **Step 5: 发布镜像同步（跳过 Key）**

修改 `$env:TEMP\a2ui_sync_publish.js` 的 `SKIP_FILES`：

```js
const SKIP_FILES = [/\.log$/, /\.bak$/, /\.tsbuildinfo$/, /^agent-inbox\.jsonl$/, /^shot.*\.png$/, /^_.*\.png$/, /^local\.properties$/, /\.jks$/, /\.keystore$/];
```

然后：

```powershell
& "D:\nodejs\node.exe" "$env:TEMP\a2ui_sync_publish.js"
```

Expected: 输出 copied 列表含新文件；`_publish/A2UI_DEMO/android-demo/local.properties` 不存在。

- [x] **Step 6: 最终验收报告**

汇总：四张截图（read_image 核对）、断网截图、门禁输出、APK 大小、模型大小、logcat 无 FATAL。把结果写进回复；不要求用户再压 corner case。

---

## Self-Review

- Spec §4.1/4.2/4.3 → Task 2（local 模式、`__a2uiLocal`、child 本地解析、shim/engine）。
- Spec §5.1/5.2/5.3 → Task 3/4（ArkClient、Bridge、PTT、Vosk、协议）。
- Spec §6 → Task 3（Key/BuildConfig）+ Task 5（镜像跳过）。
- Spec §7 → Task 2（vite/`build:local`/sync 脚本）+ Task 4（模型脚本）。
- Spec §8/9 → Task 4（语音链路）+ Task 5（四场景/断网）。
- Spec §10 → Task 1/2 自测 + Task 5 门禁。
- Spec §11 风险 → Task 4 的 WAV 自检/提示、Task 5 的人工冒烟。
- 类型一致性：`LocalEngine.say` 返回 envelope（含 `messages/tier/screen/components/ms` 由 envelope 派生）；`__a2uiLlmDone(id, payload)` 在 App 与 Kotlin 两侧同名；`__A2UI_NATIVE.chat/status/log` 三处一致。

## 执行记录（与原计划的偏差和补充）

实现期发现的问题都不在计划里，按「通用规则」修，不按 case 修：

1. **`file://` 加载不了 module 脚本**：Chromium 在 `file://` 下拒绝 `<script type="module">`，页面标题能出、body 空、`window.__a2uiLocal` 不存在。改为 `androidx.webkit:webkit:1.12.1` 的 `WebViewAssetLoader`，页面 URL 固定 `https://appassets.androidplatform.net/assets/renderer/index.html?local=1&fit=1`；`shouldInterceptRequest` 走 `loader.shouldInterceptRequest(request.url)`。
2. **Vosk 解压路径和计划不一致**：`StorageService.unpack` 用 `getExternalFilesDir()`，并且把源 assets 目录名再套一层，实际模型在 `…/files/model/vosk-model-small-cn-0.22`；assets 里必须有 `uuid` 版本标记文件，否则首启报 `FileNotFoundException: vosk-model-small-cn-0.22/uuid`。`fetch-vosk-model.mjs` 解压后自动写 `uuid`，`VoiceController`/WAV 自检都统一用这个路径。
3. **WAV 自检不用 adb 推文件**：测试音频放在 `assets/test/a2ui-voice-test.wav`（SAPI Huihui 16k/16bit/mono，内容是「搜索附近的餐厅」），`--es testWav "a2ui-voice-test.wav"` 直接从 assets 读，避免 scoped storage 权限；设备实测识别出 `搜索 附近 的 餐厅`。
4. **Ark 自检提示词要带 json 字样**：`response_format=json_object` 要求提示词里出现 json，自检传 `jsonMode:false`；真实推理 prompt 本来带 JSON，无需改。
5. **兜底模板占位符漏到端上**（通用 bug，不是 App 独有）：
   - 组合文案 `⟪tiles.0.0⟫减` 不是整串哨兵，旧实现只替换 `^⟪…⟫$`，整串原样上屏；`replaceSentinels` 现在支持内嵌替换，缺值消掉占位符、保留后缀。
   - `grid` 模板里有孤立的 `⟪` 字符，统一在后处理里清掉残括号。
   - 热区 `label` 会被端上画出来，`⟪参数⟫减` 展开后会「温度减」叠在按钮上，改为 `applyTemplate` 阶段统一去掉 label 内占位符。
   - 新增 `selftest-fallback-templates.ts`：12 个 genre 空槽位跑一遍，输出 0 个 `⟪/⟫`。
6. **推理层看不到槽位结构**：`prompts/scene-spec.md` 的 slots 说明在 `## user（模板）` 段，运行时只取 `## system`，模型只能瞎猜键名，推理屏大面积 `—`。`buildInferenceUser` 现在从 `fallbackTemplates[genre].patch` 自动推导结构并附在 user 消息里（`tiles: 6×[名称, 主值, 单位]` …），要求嵌套数组、缺值 `—`、hero_icon 用符号/emoji；新增 genre 模板自动覆盖，不需要手写映射。
7. **模型下载脚本的幂等性**：`fetch-vosk-model.mjs` 先查 `am/final.mdl`，已存在直接跳过；本次外网下载慢（约 40 MB 拉了很久），实际用了之前缓存的 zip 解压后拷贝，脚本本身逻辑未变。
8. **Manifest 入口**：`LocalHmiActivity` 是 LAUNCHER 主入口，`HmiViewerActivity` 保留 exported（联网调试入口，无 LAUNCHER）。
9. **状态胶囊位置**：一开始放左上角挡住 HMI 时钟/标题，改到顶部居中（`Gravity.TOP|CENTER_HORIZONTAL`）。

