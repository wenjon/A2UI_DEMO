const fs = require('fs');
const p = 'D:/Ai/A2UI/sketch-tools/node_modules/sketch-to-svg/dist/index.js';
let s = fs.readFileSync(p, 'utf8');
const needle = `    SketchFile.from = function (filepath) {
        if (!filepath) {
            return undefined;
        }
        return new SketchFile(filepath);
    };`;
const replacement = `    SketchFile.from = function (filepath) {
        if (!filepath) {
            return undefined;
        }
        if (!SketchFile._cache) {
            SketchFile._cache = new Map();
        }
        if (!SketchFile._cache.has(filepath)) {
            SketchFile._cache.set(filepath, new SketchFile(filepath));
        }
        return SketchFile._cache.get(filepath);
    };`;
if (!s.includes(needle)) { console.error('needle not found'); process.exit(1); }
fs.writeFileSync(p, s.replace(needle, replacement));
console.log('patched SketchFile.from cache');
