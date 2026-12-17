/**
 * 同一个提示词试几种参数，看哪种能让本地模型真的输出块（而不是把 token 全花在思考上）。
 * 用法：node sketch-tools/probe-model-opts.mjs "场景描述"
 */
import {buildHmiSystemPrompt, buildHmiUserPrompt} from '../demo/server/prompt.ts';
import {variantFromRequest} from '../demo/server/hmi-blocks.ts';
import {llmConfig} from '../demo/server/llm.ts';

const base = llmConfig.baseUrl;
const model = llmConfig.model;
const request = process.argv[2] ?? '空调调到 26 度，风量 1 档，隐藏时速表';
if (!base || !model) {
  console.error('未配置 llm.baseUrl / llm.model（请检查 config/a2ui.properties）');
  process.exit(1);
}
const headers = {'content-type': 'application/json'};
if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`;
const messages = [
  {role: 'system', content: buildHmiSystemPrompt(variantFromRequest(request))},
  {role: 'user', content: buildHmiUserPrompt(request)},
];

const variants = [
  {label: 'A 只加预算 max_tokens=2000', extra: {max_tokens: 2000}},
  {label: 'B chat_template_kwargs.thinking=false', extra: {max_tokens: 900, chat_template_kwargs: {thinking: false}}},
  {label: 'C chat_template_kwargs.enable_thinking=false', extra: {max_tokens: 900, chat_template_kwargs: {enable_thinking: false}}},
  {label: 'D 顶层 enable_thinking=false', extra: {max_tokens: 900, enable_thinking: false}},
  {label: 'E thinking={type:disabled}', extra: {max_tokens: 900, thinking: {type: 'disabled'}}},
];

const clip = (text, n) => (text ?? '').replace(/\r?\n/g, ' ⏎ ').slice(0, n);

for (const variant of variants) {
  const started = Date.now();
  let outcome;
  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({model, messages, temperature: 0, stream: false, ...variant.extra}),
    });
    const data = await response.json();
    const message = data.choices?.[0]?.message ?? {};
    outcome = {
      status: response.status,
      finish: data.choices?.[0]?.finish_reason,
      content: message.content ?? '',
      reasoning: message.reasoning_content ?? '',
      usage: data.usage?.completion_tokens,
    };
  } catch (error) {
    outcome = {error: error instanceof Error ? error.message : String(error)};
  }
  console.log(`\n${variant.label}  ——  ${Date.now() - started} ms`);
  if (outcome.error) {
    console.log(`  调用失败：${outcome.error}`);
    continue;
  }
  console.log(`  finish=${outcome.finish} completion_tokens=${outcome.usage} content=${outcome.content.length} reasoning=${outcome.reasoning.length}`);
  console.log(`  content: ${clip(outcome.content, 260) || '（空）'}`);
}
