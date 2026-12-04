import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';
import {normalizeComponents, validateGeometry} from './validate.ts';
import {generateUi} from './generate.ts';
import {getHmiRegistry, registryPath} from './hmi-registry.ts';
import {checkModel, llmConfig} from './llm.ts';
import {resolveIntent, type Envelope} from './hmi-resolver.ts';
import {createSessionStore, recordTurn, turnFromEnvelope} from './hmi-context.ts';

const MAX_BODY_BYTES = 64 * 1024;

/** /api/generate 的多轮窗口：进程内按 sessionId 存最近 5 轮（A2UI_CONTEXT_TURNS 可调）。 */
const resolverSessions = createSessionStore();

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function sendJson(response: ServerResponse, status: number, payload: unknown) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(payload));
}

type ComposeEnvironment = {
  gear: string;
  speed: number;
  mode: 'driving' | 'parked';
  time: string | null;
};

type ComposeResult = {status: number; payload: Record<string, unknown>};

/** 旧路径（intent.py 六族编排）的族 → 新版 genre 对照，只用于 compare 的 sameScreen 近似对账。 */
const LEGACY_FAMILY_GENRES: Record<string, string[]> = {
  seat: ['control'],
  space: ['control'],
  guard: ['camera'],
  voice: ['chat'],
  swap: ['list'],
  trip: ['timeline'],
  navigation: ['map'],
  parking: ['camera', 'map'],
  media: ['list'],
  music: ['picker', 'list'],
  climate: ['control'],
  rest: ['hero'],
  cluster: ['hud'],
  adas: ['map'],
  arrival: ['map'],
  stargaze: ['hero'],
};

/**
 * legacy 路径：intent.py 的六族确定性编排。
 * 与改造前逐字一致，只把 `sendJson(response, ...)` 换成 `return {status, payload}`，
 * 所以 engine="legacy" 仍然是老行为，engine="compare" 也能拿到老路径的结果。
 */
function composeLegacy(text: string, driving: boolean, envEcho: ComposeEnvironment): ComposeResult {
  const script = fileURLToPath(new URL('../../inventory/units/intent.py', import.meta.url));
  const python = process.env.A2UI_PYTHON ??
    'C:\\Users\\Administrator\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe';
  const slug = `api-${Date.now().toString(36)}`;
  const run = spawnSync(python, [script, text, '--preview', `--slug=${slug}`], {
    encoding: 'utf8',
    timeout: 45000,
    windowsHide: true,
    env: {...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1'},
  });
  if (run.error || run.status !== 0) {
    return {
      status: 502,
      payload: {
        error: run.error?.message ?? run.stderr?.slice(-400) ?? 'intent.py 执行失败',
        hint: '设置 A2UI_PYTHON 指向带 PIL 的 python',
      },
    };
  }
  let intent: Record<string, unknown>;
  try {
    intent = JSON.parse(run.stdout.trim().split('\\n').pop() ?? '{}');
  } catch {
    return {
      status: 502,
      payload: {error: 'intent.py 输出不是 JSON', stdout: run.stdout.slice(-400)},
    };
  }
  if (!intent.ok) {
    return {status: 422, payload: {...intent, environment: envEcho}};
  }

  const family = String(intent.family);
  // 行车安全闸：行车中只允许语音/行程，其余族降级拒绝（不硬拼界面）。
  const drivingFamilies = new Set(['voice', 'trip']);
  if (driving && !drivingFamilies.has(family)) {
    return {
      status: 409,
      payload: {
        ok: false,
        gated: true,
        reason: 'drive_policy',
        family,
        message: '行车中只允许语音与行程页；请驻车后再调座椅/空间/守卫/换电。',
        allowed: [...drivingFamilies],
        environment: envEcho,
      },
    };
  }

  const messages: Array<{updateComponents?: {components?: unknown[]}}> = intent.file
    ? JSON.parse(readFileSync(String(intent.file), 'utf8'))
    : [];
  const update = Array.isArray(messages)
    ? messages.find((m: {updateComponents?: unknown}) => m.updateComponents)?.updateComponents
    : null;
  const components = (update?.components ?? []) as never[];
  const normalized = normalizeComponents(components);
  const geometry = validateGeometry(normalized.components);
  const png = intent.png ? readFileSync(String(intent.png)).toString('base64') : null;

  return {
    status: 200,
    payload: {
      ok: true,
      environment: envEcho,
      family,
      page: intent.page,
      title: intent.title,
      score: intent.score,
      overrides: intent.overrides,
      messages,
      validation: {
        ok: normalized.ok && geometry.ok,
        errors: [...normalized.errors, ...geometry.errors],
        warnings: normalized.warnings,
        components: normalized.components.length,
      },
      preview: png ? `data:image/png;base64,${png}` : null,
    },
  };
}

/** 新版响应体：字段与老路径对齐（family/page/title/score/messages/validation），另加 engine + envelope。 */
function buildResolverPayload(
  envelope: Envelope,
  envEcho: ComposeEnvironment,
): Record<string, unknown> {
  const messages = envelope.messages ?? [];
  const update = messages.find(message => message?.updateComponents)?.updateComponents;
  const components = (update?.components ?? []) as never[];
  const normalized = normalizeComponents(components);
  const geometry = validateGeometry(normalized.components);
  const envelopeRest: Record<string, unknown> = {...envelope};
  delete envelopeRest.messages;
  return {
    ok: envelope.ok,
    engine: 'resolver',
    environment: envEcho,
    // 兼容老前端读的三个栏位：族 / 版面 / 得分（这里是 genre / 屏名 / 置信度）。
    family: envelope.genre,
    page: envelope.screen,
    title: envelope.screen,
    score: envelope.confidence,
    overrides: [],
    tier: envelope.tier,
    degraded: envelope.degraded,
    messages,
    envelope: envelopeRest,
    validation: {
      ok: normalized.ok && geometry.ok,
      errors: [...normalized.errors, ...geometry.errors],
      warnings: normalized.warnings,
      // demo/validate.ts 会把组件 id 归一成 ASCII（Python 的 id 含中文和「/」），
      // 归一化后子树会被判不可达而移除，所以两个数都给出：components 是校验后剩下的，
      // componentsRaw 是消息里真实的组件数（envelope.components 同值）。
      components: normalized.components.length,
      componentsRaw: components.length,
    },
    preview: null,
  };
}

/**
 * 生成面板的参考库优先：一句话先检索 Excel 真值屏（inventory/resolver 预编译版面），
 * 命中就直接返回库里的屏；没命中返回 null，调用方再走原来的模型写块通道。
 * 第二层推理与 8787 控制台保持一致：默认打开，模型不可用时 resolveIntent 自己降级。
 */
async function resolverGenerate(
  prompt: string,
  started: number,
  sessionId: string,
): Promise<Record<string, unknown> | null> {
  const history = resolverSessions.get(sessionId);
  let envelope: Envelope;
  try {
    envelope = await resolveIntent(prompt, {driving: false, gear: 'P', speed: 0, llm: true, history});
  } catch {
    return null;
  }
  if (!envelope.ok || envelope.tier === 'fallback') return null;
  const messages = envelope.messages ?? [];
  if (!messages.length) return null;
  const update = messages.find(
    message => (message as {updateComponents?: unknown})?.updateComponents,
  )?.updateComponents as {components?: unknown[]} | undefined;
  const components = (update?.components ?? []) as never[];
  // 库里的组件 id 是中文：normalizeComponents 只用于「结构是否可达」的统计，
  // 渲染用的是原始 messages，所以这里拿原始组件算几何，并把「中文 id 归一后子树不可达」这类
  // 校验器噪音从用户可见 warnings 里滤掉（parity 的 geometryRaw 也是这么算的）。
  const normalized = normalizeComponents(components);
  const geometry = validateGeometry(components);
  // 这一轮进窗口：屏名 + genre + 候选（下一句「第 N 个」就靠它）。
  const turn = turnFromEnvelope(prompt, {
    tier: envelope.tier,
    screen: envelope.screen,
    genre: envelope.genre,
    messages,
    context: envelope.context,
  });
  resolverSessions.set(sessionId, recordTurn(history, turn));
  const noise = normalized.warnings.filter(warning => warning.includes('不可达'));
  const envelopeRest: Record<string, unknown> = {...envelope};
  delete envelopeRest.messages;
  const create = messages.find(message => (message as {createSurface?: unknown})?.createSurface)?.createSurface;
  return {
    // 生成面板和推送共用一条消息形状：字段与 GenerateResult 对齐，另加 provider / resolver。
    ok: envelope.ok && normalized.ok && geometry.ok,
    mode: 'hmi',
    provider: 'resolver',
    sessionId,
    surfaceId: (create as {surfaceId?: string})?.surfaceId ?? 'hmi',
    model: '参考库（Excel 真值版面）',
    request: prompt,
    messages,
    components,
    data: {},
    script: '',
    raw: '',
    attempts: [],
    warnings: [...envelope.reasons, ...normalized.warnings.filter(warning => !noise.includes(warning))],
    errors: [...normalized.errors, ...geometry.errors],
    totalMs: Date.now() - started,
    resolver: envelopeRest,
    tier: envelope.tier,
  };
}

/**
 * 灰度对账的「同一屏」判定。
 * 老路径只出族版面（没有屏名），所以这里退一步按「族 ↔ genre」比；
 * 兜底屏和「无车机界面」一律算不一致。
 */
function sameScreenAsLegacy(legacy: Record<string, unknown>, envelope: Envelope): boolean {
  if (legacy?.ok === false) return false;
  if (envelope.tier === 'fallback' || envelope.genre === 'none') return false;
  const family = String(legacy?.family ?? '').replace(/-panel$/, '');
  const genres = LEGACY_FAMILY_GENRES[family];
  return Array.isArray(genres) ? genres.includes(envelope.genre) : false;
}

export function a2uiLlmPlugin(): Plugin {
  return {
    name: 'a2ui-llm',
    configureServer(server) {
      server.middlewares.use('/api/health', async (request, response) => {
        if (!request.url || request.url.startsWith('/')) {
          const status = await checkModel();
          sendJson(response, 200, {
            ...status,
            baseUrl: llmConfig.baseUrl,
            timeoutMs: llmConfig.timeoutMs,
          });
          return;
        }
        sendJson(response, 404, {error: 'not found'});
      });

      server.middlewares.use('/api/generate', async (request, response) => {
        if (request.method !== 'POST') {
          sendJson(response, 405, {error: '只支持 POST'});
          return;
        }
        try {
          const body = JSON.parse(await readBody(request)) as {prompt?: unknown; sessionId?: unknown};
          if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
            sendJson(response, 400, {error: 'prompt 不能为空'});
            return;
          }
          if (body.prompt.length > 2000) {
            sendJson(response, 400, {error: 'prompt 太长（最多 2000 字符）'});
            return;
          }
          // 只有车机一条通道：请求体里的旧 mode 字段不再解析，传什么都忽略。
          // 先查参考库（Excel 真值屏），没命中才走原来的模型写块通道。
          const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim()
            ? body.sessionId.trim().slice(0, 64)
            : randomUUID();
          const started = Date.now();
          const resolved = await resolverGenerate(body.prompt, started, sessionId);
          if (resolved) {
            sendJson(response, 200, resolved);
            return;
          }
          const result = await generateUi(body.prompt);
          sendJson(response, 200, {...result, sessionId});
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(response, 502, {
            error: message,
            hint: `确认 flm serve ${llmConfig.model} 正在 ${llmConfig.baseUrl} 运行`,
          });
        }
      });


      // ------------------------------------------------------------------
      // 意图编排：默认走 hmi-resolver.ts（Python 预编译版面 + TS 检索），
      // engine="legacy" 回滚旧的 intent.py 六族路径，engine="compare" 两边都算做灰度对账。
      // 布局 / 坐标 / 组件树仍然只在 Python 侧算一次，这里只做检索 + 查表 + 替换文字。
      // ------------------------------------------------------------------
      server.middlewares.use('/api/hmi/compose', async (request, response) => {
        if (request.method !== 'POST') {
          sendJson(response, 405, {error: '只支持 POST'});
          return;
        }
        let body: {text?: unknown; environment?: unknown; engine?: unknown; bind?: unknown};
        try {
          body = JSON.parse(await readBody(request)) as typeof body;
        } catch {
          sendJson(response, 400, {error: '请求体不是 JSON'});
          return;
        }
        if (typeof body.text !== 'string' || !body.text.trim()) {
          sendJson(response, 400, {error: 'text 不能为空'});
          return;
        }
        if (body.text.length > 400) {
          sendJson(response, 400, {error: 'text 太长（最多 400 字符）'});
          return;
        }

        const env = (body.environment ?? {}) as {
          gear?: unknown;
          speed?: unknown;
          mode?: unknown;
          time?: unknown;
        };
        const gear = typeof env.gear === 'string' ? env.gear.toUpperCase() : 'P';
        const speed = typeof env.speed === 'number' ? env.speed : 0;
        const driving =
          typeof env.mode === 'string' ? env.mode === 'driving' : gear !== 'P' || speed >= 3;
        const envEcho: ComposeEnvironment = {
          gear,
          speed,
          mode: driving ? 'driving' : 'parked',
          time: typeof env.time === 'string' ? env.time : null,
        };
        const engine: 'resolver' | 'legacy' | 'compare' =
          body.engine === 'legacy' ? 'legacy' : body.engine === 'compare' ? 'compare' : 'resolver';
        const bind = body.bind === true;

        if (engine === 'legacy') {
          const legacy = composeLegacy(body.text, driving, envEcho);
          sendJson(response, legacy.status, legacy.payload);
          return;
        }

        let envelope: Envelope;
        try {
          envelope = await resolveIntent(body.text, {driving, gear, speed, bind});
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(response, 502, {
            error: message,
            hint: '确认 demo/shared/hmi-resolver.json 存在（由 inventory/resolver/export.py 生成）',
          });
          return;
        }
        const resolverPayload = buildResolverPayload(envelope, envEcho);

        if (engine === 'compare') {
          const legacy = composeLegacy(body.text, driving, envEcho);
          sendJson(response, 200, {
            engine: 'compare',
            environment: envEcho,
            resolver: resolverPayload,
            resolverStatus: 200,
            legacy: legacy.payload,
            legacyStatus: legacy.status,
            sameScreen: sameScreenAsLegacy(legacy.payload, envelope),
          });
          return;
        }

        sendJson(response, 200, resolverPayload);
      });

      // The asset registry the generator and the renderer both read.
      server.middlewares.use('/api/hmi/assets', (request, response) => {
        const registry = getHmiRegistry();
        sendJson(response, 200, {
          registryPath,
          loaded: registry.loaded,
          catalogId: registry.catalogId,
          design: registry.design,
          groups: registry.groups,
          assets: registry.assets.map(asset => ({
            key: asset.key,
            name: asset.name,
            group: asset.group,
            kind: asset.kind,
            variant: asset.variant,
            src: asset.src,
            rect: asset.rect,
            bleed: asset.bleed,
            text: asset.text,
          })),
        });
      });
    },
  };
}
