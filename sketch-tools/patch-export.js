const fs = require('fs');
const p = 'D:/Ai/A2UI/sketch-tools/export-assets.js';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  "  { id: 'gP7IDBUnL1nS5Yz3bY6jJ', out: 'skip', group: 'map', kind: 'skip', skip: true },\n",
  ''
);

s = s.replace(
`    for (const artboard of page.layers) {
      walkRaw(artboard, (layer, abs) => {
        byId.set(layer.do_objectID, { layer, artboard: artboard.name, abs });
      }, pageAbs);
    }`,
`    for (const artboard of page.layers) {
      walkRaw(artboard, (layer, abs) => {
        byId.set(layer.do_objectID, { layer, artboard: artboard.name, abs });
      }, { x: -artboard.frame.x, y: -artboard.frame.y });
    }`
);

s = s.replace(
`function describeStyle(layer) {
  const out = { fills: [], borders: [], blur: null, opacity: null, text: null };
  const st = layer.style || {};`,
`function describeStyle(raw) {
  const out = { fills: [], borders: [], blur: null, opacity: null, text: null };
  const st = (raw && raw.style) || {};`
);

s = s.replace(
`  if (layer.attributedString) {
    out.text = {
      string: layer.attributedString.string,
      fontSize: layer.attributedString.attributes && layer.attributedString.attributes[0] ? layer.attributedString.attributes[0].attributes.MSAttributedStringFontAttribute.attributes.size : undefined,
    };
  }`,
`  if (raw && raw.attributedString) {
    const attrs = raw.attributedString.attributes || [];
    out.text = {
      string: raw.attributedString.string,
      runs: attrs.map(a => ({
        text: raw.attributedString.string.substr(a.location, a.length),
        font: a.attributes && a.attributes.MSAttributedStringFontAttribute ? a.attributes.MSAttributedStringFontAttribute.attributes.name : undefined,
        size: a.attributes && a.attributes.MSAttributedStringFontAttribute ? a.attributes.MSAttributedStringFontAttribute.attributes.size : undefined,
        color: a.attributes && a.attributes.MSAttributedStringColorAttribute ? \`rgba(\${Math.round(a.attributes.MSAttributedStringColorAttribute.red * 255)},\${Math.round(a.attributes.MSAttributedStringColorAttribute.green * 255)},\${Math.round(a.attributes.MSAttributedStringColorAttribute.blue * 255)},\${Number(a.attributes.MSAttributedStringColorAttribute.alpha.toFixed(3))})\` : undefined,
      })),
    };
  }`
);

s = s.replace(
`  const sketch = await Sketch.fromFile(SKETCH_PATH);
  const index = indexSketch(sketch);`,
`  const sketch = await Sketch.fromFile(SKETCH_PATH);
  const index = indexSketch(sketch);
  const rawPage = JSON.parse(fs.readFileSync(PAGE_JSON, 'utf8'));
  const rawById = new Map();
  for (const artboard of rawPage.layers) {
    walkRaw(artboard, (node) => rawById.set(node.do_objectID, node), { x: 0, y: 0 });
  }`
);

s = s.replace("    const meta = describeStyle(layer);", "    const meta = describeStyle(rawById.get(item.id));");

fs.writeFileSync(p, s);
console.log('patched export-assets.js');
