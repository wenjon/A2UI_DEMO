/**
 * 兜底模板体检：每个 genre 用空槽位跑一遍 applyTemplate，输出里不允许残留 ⟪…⟫ 占位符。
 * 组合文案（「⟪tiles.0.0⟫减」）以前会整串漏到端上，这条检查兜住同类问题。
 */
import {applyTemplate, getResolverIndex} from './hmi-resolver.ts';

let failures = 0;
function check(label: string, condition: unknown, detail?: unknown) {
  if (condition) {
    console.log(`ok   ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}`, detail ?? '');
  }
}

const index = getResolverIndex();
const genres = Object.keys(index.fallbackTemplates);
check('兜底模板 genres 数量 ≥ 10', genres.length >= 10, genres.length);

for (const genre of genres) {
  const messages = applyTemplate(index.fallbackTemplates[genre], {
    title: '测试',
    subtitle: '测试副标题',
    tag: '驻车',
  });
  const raw = JSON.stringify(messages);
  const leftover = (raw.match(/⟪|⟫/g) ?? []).length;
  check(`模板 ${genre} 没有残留占位符`, leftover === 0 && messages.length > 0, {
    leftover,
    messages: messages.length,
  });
}

console.log(failures ? `\n${failures} 项失败` : '\n全部通过');
process.exit(failures ? 1 : 0);
