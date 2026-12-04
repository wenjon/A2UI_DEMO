import {ARCHETYPES, archetypeFromRequest} from './hmi-archetypes.ts';
import {chooseChannel} from './hmi-channel.ts';
import {chatCompletion, llmConfig, type ChatMessage} from './llm.ts';
import {
  compileHmiBlocks,
  fallbackHmiComponents,
  hmiSurfaceId,
  parseHmiBlocks,
  variantFromRequest,
} from './hmi-blocks.ts';
import {
  buildFreeRepairPrompt,
  buildFreeSystemPrompt,
  buildHmiRepairPrompt,
  buildHmiSystemPrompt,
  buildHmiUserPrompt,
} from './prompt.ts';
import {normalizeComponents, toMessages, validateGeometry} from './validate.ts';

export type GenerateMode = 'hmi';

export type GenerateResult = {
  ok: boolean;
  mode: GenerateMode;
  /** 车机模式最终走的通道（模板/自由）。 */
  channel?: 'template' | 'free';
  surfaceId: string;
  model: string;
  request: string;
  messages: unknown[];
  components: Record<string, unknown>[];
  data?: Record<string, unknown>;
  script: string;
  raw: string;
  attempts: {attempt: number; ms: number; ok: boolean; errors: string[]}[];
  warnings: string[];
  errors: string[];
  totalMs: number;
  usage?: Record<string, number>;
};

function uniqueWarnings(list: string[]): string[] {
  return [...new Set(list)];
}

/**
 * Car-screen mode. The model only writes the parts that change; compileHmiBlocks
 * always produces the full 1920x1200 landscape composition from the asset
 * registry, and the fallback is a real car screen too, never a web form.
 */
async function generateFromHmi(
  request: string,
  started: number,
  channel?: 'auto' | 'template' | 'free',
): Promise<GenerateResult> {
  const variant = variantFromRequest(request);
  const decision = chooseChannel(request, channel ?? 'auto');
  const freeChannel = decision.channel === 'free';
  const surfaceId = hmiSurfaceId();
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: freeChannel ? buildFreeSystemPrompt(variant) : buildHmiSystemPrompt(variant),
    },
    {role: 'user', content: buildHmiUserPrompt(request)},
  ];
  const attempts: GenerateResult['attempts'] = [];
  const warnings: string[] = [];
  let lastRaw = '';
  let lastErrors: string[] = [];
  let usage: Record<string, number> | undefined;

  // 两条通道都最多 2 次：首次 + 一次 repair。自由通道到 2 次仍失败就走模板兜底。
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let content = '';
    let ms = 0;
    try {
      const result = await chatCompletion(messages, {
        temperature: 0,
        maxTokens: 900,
        jsonMode: false,
      });
      content = result.content;
      ms = result.ms;
      usage = result.usage;
      lastRaw = content;

      const parsed = parseHmiBlocks(content);
      warnings.push(...parsed.warnings);
      if (parsed.blocks.length === 0) {
        lastErrors = [
          '没有解析到任何车机界面块。',
          ...parsed.warnings.slice(0, 5),
        ];
        attempts.push({attempt, ms, ok: false, errors: lastErrors});
      } else {
        const compiled = compileHmiBlocks(parsed.blocks, request);
        warnings.push(...compiled.warnings);
        // free 通道要求模型真的写出 FREE 行；只输出模板块也算这一轮失败，进 repair。
        const freeformPresent = parsed.blocks.some(block => block.kind === 'FREE');
        // 自由层只在 free 通道参与判定：模板通道即使模型自发写了坏 FREE，也不拖垮模板结果。
        const freeCodes = freeChannel ? (compiled.fallback?.codes ?? []) : [];
        const freeWarnings = freeChannel
          ? [...new Set([
              ...parsed.warnings.filter(warning => warning.includes('free_bad_json')),
              ...compiled.warnings.filter(warning => warning.includes('自由层校验') || warning.includes('free_bad_json')),
            ])]
          : [];
        const freeErrors = freeChannel
          ? [...new Set([
              ...(freeformPresent ? [] : ['自由通道没有输出 FREE 行，卡片区没有自由拼装内容。']),
              ...freeWarnings,
              ...freeCodes.map(code => `自由层校验失败：${code}（${decision.reason}）`),
            ])]
          : [];
        const normalized = normalizeComponents(compiled.components);
        warnings.push(...normalized.warnings);
        lastErrors = freeErrors.length ? [...freeErrors, ...normalized.errors] : normalized.errors;
        // 成功条件：free 通道必须「有 FREE 行 + 无自由层失败码 + 校验通过」。
        const freeOk = freeChannel
          ? normalized.ok && freeformPresent && !freeCodes.length
          : normalized.ok;
        attempts.push({
          attempt,
          ms,
          ok: freeOk,
          errors: lastErrors,
        });

        if (freeOk) {
          const resultMessages = toMessages(normalized.components, surfaceId);
          if (Object.keys(compiled.data).length) {
            resultMessages.push({
              version: 'v0.9',
              updateDataModel: {surfaceId, value: compiled.data},
            });
          }
          return {
            ok: true,
            mode: 'hmi',
            channel: decision.channel,
            surfaceId,
            model: llmConfig.model,
            request,
            messages: resultMessages,
            components: normalized.components,
            data: compiled.data,
            script: content,
            raw: content,
            attempts,
            warnings: uniqueWarnings(warnings),
            errors: [],
            totalMs: Date.now() - started,
            usage,
          };
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastErrors = [message];
      attempts.push({attempt, ms, ok: false, errors: [message]});
      if (!content) lastRaw = lastRaw || `<调用失败：${message}>`;
    }

    if (attempt === 1) {
      messages.push({role: 'assistant', content: content || '(无输出)'});
      messages.push({
        role: 'user',
        content: freeChannel
          ? buildFreeRepairPrompt(request, content, lastErrors.slice(0, 8))
          : buildHmiRepairPrompt(request, content, lastErrors.slice(0, 8)),
      });
    }
  }

  const name = archetypeFromRequest(request);
  // 自由通道两次都没通过校验：退回最接近的原型模板，文案逐字固定（不带时间戳）。
  const fallback = freeChannel
    ? fallbackHmiComponents(request, {
        text: `没识别出这个场景，已用最接近的模板（${ARCHETYPES[name]?.name ?? '导航中'}）`,
      })
    : fallbackHmiComponents(request);
  // 兜底画面单独一个 surfaceId，端上据此知道「这是没听懂的降级页」，不是模型成功产物。
  const fallbackSurfaceId = hmiSurfaceId('fallback');
  const fallbackMessages = toMessages(fallback.components, fallbackSurfaceId);
  fallbackMessages.push({
    version: 'v0.9',
    updateDataModel: {surfaceId: fallbackSurfaceId, value: fallback.data},
  });

  return {
    ok: false,
    mode: 'hmi',
    channel: decision.channel,
    surfaceId: fallbackSurfaceId,
    model: llmConfig.model,
    request,
    messages: fallbackMessages,
    components: fallback.components,
    data: fallback.data,
    script: lastRaw,
    raw: lastRaw,
    attempts,
    warnings: uniqueWarnings(warnings),
    errors: lastErrors,
    totalMs: Date.now() - started,
    usage,
  };
}

export type GenerateUiOptions = {channel?: 'auto' | 'template' | 'free'};

export async function generateUi(
  request: string,
  options: GenerateUiOptions = {},
): Promise<GenerateResult> {
  const started = Date.now();
  return generateFromHmi(request, started, options.channel);
}
