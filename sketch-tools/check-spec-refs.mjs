// 核对 openspec 文档里的 `file:line` 出处是否还指得准。
// 用法：node sketch-tools/check-spec-refs.mjs            只报越界 / 空行 / 找不到的引用
//       node sketch-tools/check-spec-refs.mjs --show     连每条引用的首行一起打印（人工复核用）
import {readFileSync, existsSync, statSync} from 'node:fs';
import {globSync} from 'node:fs';

const SHOW = process.argv.includes('--show');

function* mdFiles(dir, base = '') {
  for (const entry of globSync(`${dir}/**/*.md`)) {
    const rel = entry.slice(dir.length + 1);
    if (rel.includes('node_modules')) continue;
    yield {abs: entry, rel: `${base}${rel}`};
  }
}

const CITATION = /`([A-Za-z0-9_./-]+\.(?:ts|tsx|js|mjs|cjs|json|md|sketch))((?:[:：]\d+(?:[-–]\d+)?)(?:[,，]\d+(?:[-–]\d+)?)*)`/g;
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const lineCache = new Map();
function linesOf(path) {
  if (!lineCache.has(path)) lineCache.set(path, readFileSync(path, 'utf8').split(/\r?\n/));
  return lineCache.get(path);
}

const pathCache = new Map();
function resolvePath(raw) {
  if (pathCache.has(raw)) return pathCache.get(raw);
  const direct = new URL(`../${raw.replace(/\\/g, '/')}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  if (existsSync(direct) && statSync(direct).isFile()) {
    pathCache.set(raw, {path: direct});
    return pathCache.get(raw);
  }
  const base = raw.split(/[\\/]/).pop();
  const candidates = globSync(`**/${base}`)
    .map(entry => entry.replace(/\\/g, '/'))
    .filter(entry => !/node_modules|\.bak-|_publish|\.tmp-|\.baseline-/.test(entry));
  const found = candidates.length === 1 ? {path: candidates[0]} : {ambiguous: candidates};
  pathCache.set(raw, found);
  return found;
}

let checked = 0;
const problems = [];

for (const doc of mdFiles(new URL('../openspec', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const text = readFileSync(doc.abs, 'utf8');
  const docLines = text.split(/\r?\n/);
  docLines.forEach((line, index) => {
    for (const match of line.matchAll(CITATION)) {
      const [full, file, ranges] = match;
      const target = resolvePath(file);
      if (target.ambiguous) {
        problems.push(`${doc.rel}:${index + 1} 文件 ${file} 名字不唯一（${target.ambiguous.slice(0, 3).join(' / ')}），引用必须写全路径`);
        continue;
      }
      const src = linesOf(target.path);
      for (const chunk of ranges.split(/[,，]/)) {
        const m = chunk.match(/^[:：]?(\d+)(?:[-–](\d+))?$/);
        if (!m) {
          problems.push(`${doc.rel}:${index + 1} 引用 ${full} 的行号写法读不懂`);
          continue;
        }
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : start;
        checked += 1;
        const where = `${doc.rel}:${index + 1} → ${file}:${start}${end !== start ? `-${end}` : ''}`;
        if (start < 1 || end > src.length) {
          problems.push(`${where} 越界（文件只有 ${src.length} 行）`);
          continue;
        }
        const slice = src.slice(start - 1, end);
        if (!slice.some(l => l.trim())) {
          problems.push(`${where} 指的是一段空行`);
          continue;
        }
        // 只认紧贴引用前面的那段反引号内容里的标识符（跳过别的引用本身），避免把散文当代码断言。
        const before = line.slice(0, match.index);
        const spans = [...before.matchAll(/`([^`]*)`/g)].map(h => h[1]);
        const lastMatch = spans.length ? before.lastIndexOf(spans[spans.length - 1]) : -1;
        const lastSpan = lastMatch >= 0 ? spans[spans.length - 1] : '';
        const tail = lastMatch >= 0 ? before.slice(lastMatch + lastSpan.length) : before;
        const adjacent = lastMatch >= 0 && /^[\s（(，,、:：]*$/.test(tail);
        const hints = adjacent && !/[.:/]/.test(lastSpan)
          ? (lastSpan.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []).filter(name => IDENT.test(name) && name.length >= 4)
          : [];
        if (hints.length) {
          const blob = slice.join('\n');
          const hit = hints.some(h => blob.includes(h));
          if (!hit) {
            problems.push(`${where} 这段里没有 ${hints.slice(-3).join(' / ')}（引用漂了）`);
            continue;
          }
        }
        if (SHOW) console.log(`  ok  ${where}  ${slice[0].trim().slice(0, 90)}`);
      }
    }
  });
}

console.log(`核对 ${checked} 条 file:line 引用`);
for (const problem of problems) console.log(` FAIL ${problem}`);
console.log(problems.length ? `\n${problems.length} 条引用需要修` : '\n引用全部指得准');
process.exitCode = problems.length ? 1 : 0;
