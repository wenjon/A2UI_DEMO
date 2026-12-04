/**
 * 批量跑 demo 侧原型路由（20 个原型 + 兜底），给 verify.py 调用。
 * 读：命令行参数里的 JSON 文件（[{id, text}]）
 * 写：stdout JSON [{id, archetype, matched, evidence}]
 */
import { readFileSync } from 'node:fs';
import { matchArchetype, archetypeFromRequest } from './hmi-archetypes.ts';

const file = process.argv[2];
const items = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { id: number | string; text: string }[];
const out = items.map((item) => {
  const m = matchArchetype(item.text);
  return {
    id: item.id,
    archetype: m.key,
    matched: m.matched,
    evidence: m.evidence,
    fallback: archetypeFromRequest(item.text),
  };
});
process.stdout.write(JSON.stringify(out));
