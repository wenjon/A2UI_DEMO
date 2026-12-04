export type ChatMessage = {role: 'system' | 'user' | 'assistant'; content: string};

export const llmConfig = {
  baseUrl: (process.env.A2UI_LLM_BASE ?? 'http://127.0.0.1:8090').replace(/\/+$/, ''),
  model: process.env.A2UI_LLM_MODEL ?? 'qwen3.8-flash-next',
  timeoutMs: Number(process.env.A2UI_LLM_TIMEOUT_MS ?? 180_000),
  maxTokens: Number(process.env.A2UI_LLM_MAX_TOKENS ?? 1200),
  /**
   * 本地 Qwen 服务（Strata 的 qwen3.8-flash-next）默认带思考链：
   * 不加控制时它能把 max_tokens 全花在 reasoning 上，正文为空、finish_reason=length。
   * 传 chat_template_kwargs.enable_thinking=false 后实测从 ~21s 降到 ~2.2s 且直接出块。
   * 关掉这个行为：设环境变量 A2UI_LLM_THINKING=1。远端服务不传该字段，避免被拒。
   */
  noThinking: (process.env.A2UI_LLM_THINKING ?? '0') !== '1',
};

function isLocalBase(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export type ChatResult = {
  content: string;
  usage?: Record<string, number>;
  ms: number;
};

/** App 本地模式的模型桥：WebView 里没有网络权限/Key，交给原生 OkHttp 去调 Ark。 */
export type LlmBridge = (
  messages: ChatMessage[],
  options: {temperature?: number; maxTokens?: number; jsonMode?: boolean},
) => Promise<ChatResult>;

function llmBridge(): LlmBridge | undefined {
  return (globalThis as Record<string, unknown>).__A2UI_LLM_BRIDGE__ as LlmBridge | undefined;
}

export async function chatCompletion(
  messages: ChatMessage[],
  options: {
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    jsonMode?: boolean;
  } = {},
): Promise<ChatResult> {
  // 浏览器里先看原生桥：有桥就完全不发 fetch（CORS/Key 都不存在）。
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

  const started = Date.now();
  const signals = [AbortSignal.timeout(llmConfig.timeoutMs)];
  if (options.signal) signals.push(options.signal);

  const response = await fetch(`${llmConfig.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      model: llmConfig.model,
      messages,
      temperature: options.temperature ?? 0,
      max_tokens: options.maxTokens ?? 2048,
      response_format:
        options.jsonMode === false ? undefined : {type: 'json_object'},
      stream: false,
      ...(llmConfig.noThinking && isLocalBase(llmConfig.baseUrl)
        ? {chat_template_kwargs: {enable_thinking: false}}
        : {}),
    }),
    signal: AbortSignal.any(signals),
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`模型服务返回 ${response.status}: ${detail}`);
  }

  const data = (await response.json()) as {
    choices?: {message?: {content?: string; reasoning_content?: string}; finish_reason?: string}[];
    usage?: Record<string, number>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  if (!content.trim()) {
    const reasoning = data.choices?.[0]?.message?.reasoning_content ?? '';
    const finish = data.choices?.[0]?.finish_reason ?? '';
    throw new Error(
      reasoning
        ? `模型只输出了 ${reasoning.length} 字思考、没有正文（finish_reason=${finish}）；本地 Qwen 服务可用 A2UI_LLM_THINKING=1 打开思考，或加大 A2UI_LLM_MAX_TOKENS`
        : '模型返回了空内容',
    );
  }

  return {content, usage: data.usage, ms: Date.now() - started};
}

export async function checkModel(): Promise<{
  ok: boolean;
  model: string;
  models?: string[];
  error?: string;
}> {
  try {
    const response = await fetch(`${llmConfig.baseUrl}/v1/models`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as {data?: {id: string}[]};
    const models = (data.data ?? []).map(item => item.id);
    return {ok: models.includes(llmConfig.model), model: llmConfig.model, models};
  } catch (error) {
    return {
      ok: false,
      model: llmConfig.model,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
