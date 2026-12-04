/** 用 raw() 精确统计某个区域（stats() 会忽略 extract，所以手动来）。 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');

async function region(file, left, top, width, height, label) {
  const buffer = file.endsWith('.svg') ? Buffer.from(fs.readFileSync(path.resolve(ROOT, file), 'utf8'), 'utf8') : fs.readFileSync(path.resolve(ROOT, file));
  const {data} = await sharp(buffer)
    .ensureAlpha()
    .extract({left, top, width, height})
    .raw()
    .toBuffer({resolveWithObject: true});
  const rgb = [0, 0, 0];
  let ink = 0;
  for (let i = 0; i < width * height; i += 1) {
    if (data[i * 4 + 3] > 8) {
      ink += 1;
      rgb[0] += data[i * 4];
      rgb[1] += data[i * 4 + 1];
      rgb[2] += data[i * 4 + 2];
    }
  }
  console.log(
    `${label ?? file}  [${left},${top} ${width}x${height}]  均值 ${rgb.map(v => (v / Math.max(1, ink)).toFixed(1)).join('/')}  墨迹 ${((ink / (width * height)) * 100).toFixed(1)}%`,
  );
}

(async () => {
  const files = process.argv.slice(2);
  const rects = [
    [0, 1080, 1920, 120, '底部车控条'],
    [119, 119, 444, 194, '导航卡'],
    [600, 400, 400, 300, '地图中部'],
  ];
  for (const file of files) {
    for (const [left, top, width, height, label] of rects) await region(file, left, top, width, height, `${label} <- ${path.basename(file)}`);
  }
})();
