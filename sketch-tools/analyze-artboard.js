// Survey a full artboard export: print the group tree with geometry counts and text.
// Usage: node analyze-artboard.js <svg path> [maxDepth]
const fs = require('fs');
const path = require('path');
const {JSDOM} = require('jsdom');

const target = process.argv[2] ?? 'inventory/hmi-demo/svg-v2/HMI概念导航Demo_3D.svg';
const maxDepth = Number(process.argv[3] ?? 3);

const xml = fs.readFileSync(path.resolve(target), 'utf8');
const dom = new JSDOM(xml);
const doc = dom.window.document;
const root = doc.querySelector('svg');

const info = `viewBox="${root.getAttribute('viewBox')}" width=${root.getAttribute('width')} height=${root.getAttribute('height')}`;
console.log(`file: ${target}\nroot: ${info}`);

function count(node, tag) {
  return node.querySelectorAll(tag).length;
}

function walk(node, depth) {
  for (const child of Array.from(node.children)) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'defs' || tag === 'style') continue;
    if (tag === 'g') {
      const id = child.getAttribute('id') ?? '(no id)';
      const paths = count(child, 'path');
      const rects = count(child, 'rect');
      const texts = Array.from(child.querySelectorAll(':scope > g > text, :scope > text'))
        .map(t => (t.textContent ?? '').trim())
        .filter(Boolean);
      const ownTexts = Array.from(child.children)
        .filter(c => c.tagName.toLowerCase() === 'text')
        .map(t => (t.textContent ?? '').trim());
      const directChildren = Array.from(child.children).filter(
        c => c.tagName.toLowerCase() === 'g',
      ).length;
      console.log(
        `${'  '.repeat(depth)}[${depth}] ${id}  g:${directChildren} path:${paths} rect:${rects} allText:${texts.length}` +
          (ownTexts.length ? `  text:"${ownTexts.join(' | ')}"` : ''),
      );
      if (depth < maxDepth && directChildren > 0) walk(child, depth + 1);
      continue;
    }
    if (depth <= maxDepth) {
      const id = child.getAttribute('id') ?? child.tagName;
      console.log(`${'  '.repeat(depth)}<${tag}> ${id}`);
    }
  }
}

walk(root, 0);

const allTexts = Array.from(root.querySelectorAll('text')).map(t => ({
  text: (t.textContent ?? '').trim(),
  x: t.getAttribute('x'),
  y: t.getAttribute('y'),
  size: t.getAttribute('font-size'),
}));
console.log('\n=== 所有文字 ===');
for (const t of allTexts) {
  console.log(`  "${t.text}" @ ${t.x},${t.y} size=${t.size}`);
}
