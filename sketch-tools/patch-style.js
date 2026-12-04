const fs = require('fs');
const p = 'D:/Ai/A2UI/sketch-tools/export-assets.js';
let s = fs.readFileSync(p, 'utf8');
const needle = `  if (raw && raw.attributedString) {`;
const insert = `  if (raw) {
    out.blurs = [];
    out.subtreeFills = [];
    (function scan(node) {
      const st = node.style || {};
      if (st.blur && st.blur.isEnabled && st.blur.radius) {
        out.blurs.push({ layer: node.name, type: st.blur.type, radius: st.blur.radius });
      }
      for (const f of st.fills || []) {
        if (f.isEnabled === false) continue;
        const desc = f.color ? \`rgba(\${Math.round(f.color.red * 255)},\${Math.round(f.color.green * 255)},\${Math.round(f.color.blue * 255)},\${Number((f.color.alpha > 1 ? f.color.alpha / 255 : f.color.alpha).toFixed(3))})\` : null;
        const key = f.fillType + ':' + desc;
        if (desc && !out.subtreeFills.some(x => x.key === key)) out.subtreeFills.push({ key, layer: node.name, fillType: f.fillType, color: desc });
      }
      for (const c of node.layers || []) scan(c);
    })(raw);
    if (!out.blurs.length) delete out.blurs;
    if (!out.subtreeFills.length) delete out.subtreeFills;
    else if (out.subtreeFills.length > 8) out.subtreeFills = out.subtreeFills.slice(0, 8);
  }
  if (raw && raw.attributedString) {`;
if (!s.includes(needle)) { console.error('needle missing'); process.exit(1); }
s = s.replace(needle, insert);
fs.writeFileSync(p, s);
console.log('patched describeStyle');
