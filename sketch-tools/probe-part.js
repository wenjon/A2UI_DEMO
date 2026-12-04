/** 单独渲染某个拆解部件，看它的墨迹覆盖率和实际 alpha 包围盒，判断是不是裁切/引用坏了。 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');

async function probe(file) {
  const text = fs.readFileSync(path.resolve(ROOT, file), 'utf8');
  const svg = text.match(/<svg[^>]*>/)?.[0] ?? '';
  const vb = svg.match(/viewBox="([^"]+)"/)?.[1];
  const size = svg.match(/width="([\d.]+)"\s+height="([\d.]+)"/);
  const w = Math.round(Number(size?.[1] ?? 0));
  const h = Math.round(Number(size?.[2] ?? 0));
  const {data} = await sharp(Buffer.from(text, 'utf8'))
    .resize(w, h, {fit: 'fill', position: 'left top'})
    .ensureAlpha()
    .raw()
    .toBuffer({resolveWithObject: true});

  let ink = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let rgbSum = [0, 0, 0];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 8) {
        ink += 1;
        rgbSum[0] += data[i];
        rgbSum[1] += data[i + 1];
        rgbSum[2] += data[i + 2];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const counts = {
    image: (text.match(/<image/g) ?? []).length,
    pattern: (text.match(/<pattern/g) ?? []).length,
    gradient: (text.match(/<linearGradient|<radialGradient/g) ?? []).length,
    mask: (text.match(/<mask/g) ?? []).length,
    clipPath: (text.match(/<clipPath/g) ?? []).length,
    filter: (text.match(/<filter/g) ?? []).length,
    hrefRefs: (text.match(/href="#/g) ?? []).length,
    urlRefs: (text.match(/url\(#/g) ?? []).length,
  };
  console.log(
    `${path.basename(file)}  viewBox=[${vb}] ${w}x${h}  墨迹 ${((ink / (w * h)) * 100).toFixed(1)}%  ` +
      `实际包围盒 ${minX},${minY}→${maxX},${maxY}  平均色 ${rgbSum.map(v => (v / Math.max(1, ink)).toFixed(0)).join('/')}` +
      `  ${Object.entries(counts).map(([k, v]) => `${k}:${v}`).join(' ')}`,
  );
}

(async () => {
  for (const file of process.argv.slice(2)) await probe(file);
})();
