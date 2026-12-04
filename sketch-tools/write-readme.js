const fs = require('fs');
const path = require('path');
const ROOT = 'D:/Ai/A2UI/inventory/hmi-demo';
const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const groups = [
  ['screens', '整屏', '可直接当参考图/合成底图，1920×1200'],
  ['backgrounds', '地图底图', '城市 3D 底图与 2D 平面地图'],
  ['components', 'HUD 组件', '导航卡、路线信息条、时速表、按钮组、缩放、进度条、状态栏、车控栏'],
  ['map', '地图覆盖物', '路线、POI、当前位置标记'],
  ['controls', '车控按钮', '底部车控栏内的单个控件'],
  ['status-icons', '状态栏图标', '锁、蓝牙、信号、微信、时间'],
];
let out = [];
out.push('# HMI 概念导航 Demo · UI 素材单元\n');
out.push('从 `HMI概念导航Demo.sketch` 拆出的可复用素材，每个单元同时提供 **自包含 SVG**（图片已内联 base64）与 **2x PNG**。\n');
out.push('## 来源\n');
out.push('- 文件：`D:\\BaiduNetdiskDownload\\HMI概念导航Demo.sketch`');
out.push('- 页面：`HMI概念导航Demo`');
out.push('- 画板：`HMI概念导航Demo_3D`（1920×1200）、`HMI概念导航Demo_2D`（1920×1200）');
out.push('- 导出：`sketch-to-svg` + `paper.js`，PNG 由 `sharp` 以 2 倍尺寸渲染\n');
out.push('## 目录\n');
out.push('```');
out.push('hmi-demo/');
out.push('├─ svg/<分组>/<素材>.svg     # 自包含矢量，图片已内联');
out.push('├─ png/<分组>/<素材>.png     # 2x 位图（screens 为 3840×2400）');
out.push('├─ manifest.json            # 机器可读清单');
out.push('└─ preview-sheet.png        # 全部素材总览');
out.push('```\n');
out.push('## 坐标约定\n');
out.push('- `frame`：Sketch 原始坐标，相对于父图层。');
out.push('- `canvasRect`：换算到画板内的绝对坐标（左上角原点），用它来还原布局。');
out.push('- 每个素材的 SVG 视口已归零到自身左上角，尺寸等于 `frame.width/height`。\n');
out.push('## 清单\n');
for (const [g, title, desc] of groups) {
  const items = m.assets.filter(a => a.group === g);
  if (!items.length) continue;
  out.push(`### ${title}（${g}）\n`);
  out.push(`${desc}\n`);
  out.push('| 素材 | 画板 | 尺寸 | 画板内位置 | 说明 |');
  out.push('| --- | --- | --- | --- | --- |');
  for (const a of items) {
    const r = a.canvasRect;
    out.push(`| \`${a.key}\` | ${a.artboard.replace('HMI概念导航Demo_', '')} | ${Math.round(r.width)}×${Math.round(r.height)} | ${Math.round(r.x)},${Math.round(r.y)} | ${a.name} |`);
  }
  out.push('');
}
out.push('## 使用注意\n');
out.push('- **半透明面板**（导航卡、路线信息条、缩放条、地图按钮）导出的是真实 alpha（3D 为 40% 深色，2D 为 80%），必须叠在地图上才有设计稿里的效果。');
out.push('- **背景模糊**：设计里这些面板带 `blur.type=3 (background)`、`radius=8`。SVG 无法表达背景模糊，`manifest.json` 的 `style.blurs` 记录了参数，落地时请用 CSS `backdrop-filter: blur(8px)` 或等效方式。');
out.push('- **3D 路线**（`route-path-3d`）只是彩色发光层，白色路面本身烘在地图底图里，所以单独看是一条细线，叠回底图才完整。');
out.push('- **2D 路线**（`route-path-2d`）是 39% 黑的 14px 描边（Sketch 里 alpha 写成 0–255，已换算）。');
out.push('- **3D 当前位置**由 `location-halo-3d` + `location-arrow-3d` + `location-arrow-outline-3d` 三层叠加而成。');
out.push('- 车控图标是深色（`#27313C`），状态栏图标是白色，二者都带透明底。');
out.push('- 素材按原始包围盒导出，未做 trim，方便直接按坐标落位。');
out.push('');
out.push('## 重新导出\n');
out.push('```powershell');
out.push('cd D:\\Ai\\A2UI\\sketch-tools');
out.push('& "D:\\node24\\node.exe" export-assets.js                 # 全部');
out.push('& "D:\\node24\\node.exe" export-assets.js "phone,music"   # 只导指定 key');
out.push('& "D:\\node24\\node.exe" contact-sheet.js                 # 重生成总览图');
out.push('```');
fs.writeFileSync(path.join(ROOT, 'README.md'), out.join('\n'), 'utf8');
console.log('README written', out.length, 'lines');
