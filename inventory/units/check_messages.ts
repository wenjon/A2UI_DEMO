/**
 * 用 demo 自己的两道闸校验六族产物：
 *  1) normalizeComponents —— 组件形状 / 目录名 / 引用完整性
 *  2) validateGeometry —— 画布越界、热区最小尺寸、文本溢出
 * 另外统计单元件引用命中数。
 *
 * 运行：node inventory/units/check_messages.ts
 */
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {normalizeComponents, validateGeometry} from '../../demo/server/validate.ts';

const dir = join(import.meta.dirname, '../../demo/shared/families');
const files = readdirSync(dir).filter(name => name.endsWith('.json'));
let ok = 0;
const problems: string[] = [];

for (const file of files) {
  const messages = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const update = messages.find((m: any) => m.updateComponents)?.updateComponents;
  if (!update) {
    problems.push(`${file}: 缺 updateComponents`);
    continue;
  }
  const normalized = normalizeComponents(update.components);
  const geometry = validateGeometry(normalized.components);
  const units = normalized.components.filter((c: any) => c.component === 'HmiAsset').length;
  const texts = normalized.components.filter((c: any) => c.component === 'HmiText').length;
  const hots = normalized.components.filter((c: any) => c.component === 'HmiHotspot').length;
  const bound = normalized.components.filter(
    (c: any) => c.component === 'HmiText' && c.text && typeof c.text === 'object',
  ).length;
  if (normalized.ok && geometry.ok) {
    ok += 1;
    console.log(
      `${file.padEnd(12)} ok  comps=${normalized.components.length} units=${units} text=${texts} ` +
        `bound=${bound} hotspots=${hots} warnings=${normalized.warnings.length}`,
    );
  } else {
    problems.push(`${file}: ${[...normalized.errors, ...geometry.errors].join(' | ')}`);
  }
}

console.log(`\n${ok}/${files.length} 通过`);
if (problems.length) {
  console.log(problems.join('\n'));
  process.exitCode = 1;
}
