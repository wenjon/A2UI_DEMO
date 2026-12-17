/**
 * 探一下模型端点到底返回了什么（content 空 / reasoning 满 / finish_reason），用真实的车机提示词。
 * 用法：node sketch-tools/probe-model-raw.mjs "场景描述"
 */
import {buildHmiSystemPrompt, buildHmiUserPrompt} from '../demo/server/prompt.ts';
import {variantFromRequest} from '../demo/server/hmi-blocks.ts';
import {llmConfig} from '../demo/server/llm.ts';

const base = llmConfig.baseUrl;
const model = llmConfig.model;
const request = process.argv[2] ?? '空调调到 26 度，风量 1 档，隐藏时速表';
const maxTokens = Number(process.argv[3] ?? 600);
if (!base || !model) {
  console.error('未配置 llm.baseUrl / llm.model（请检查 config/a2ui.properties）');
  process.exit(1);
}
const headers = {'content-type': 'application/json'};
if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`;

const started = Date.now();
const response = await fetch(`${base}/v1/chat/completions`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    model,
    messages: [
      {role: 'system', content: buildHmiSystemPrompt(variantFromRequest(request))},
      {role: 'user', content: buildHmiUserPrompt(request)},
    ],
    temperature: 0,
    max_tokens: maxTokens,
    stream: false,
  }),
});
const raw = await response.text();
let data = null;
try {
  data = JSON.parse(raw);
} catch {
  console.log(`HTTP ${response.status} 非 JSON：${raw.slice(0, 400)}`);
  process.exit(1);
}

const message = data.choices?.[0]?.message ?? {};
const content = message.content ?? '';
const reasoning = message.reasoning_content ?? data.choices?.[0]?.delta?.reasoning_content ?? '';
const clip = (text, n) => (text ?? '').replace(/\r?\n/g, ' ⏎ ').slice(0, n);

console.log(`HTTP ${response.status}  用时 ${Date.now() - started} ms  model=${model}  max_tokens=${maxTokens}`);
console.log(`finish_reason=${data.choices?.[0]?.finish_reason}`);
console.log(`usage=${JSON.stringify(data.usage ?? null)}`);
console.log(`content 长度=${content.length}  reasoning 长度=${reasoning.length}`);
if (content) console.log(`content: ${clip(content, 500)}`);
if (reasoning) console.log(`reasoning: ${clip(reasoning, 500)}`);
console.log(`其它字段: ${Object.keys(message).join(', ')}`);
