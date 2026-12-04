const fs = require('fs');
const lp = 'D:/Ai/A2UI/sketch-tools/node_modules/sketch-to-svg/dist/layerBuilders.js';
let lb = fs.readFileSync(lp, 'utf8');
lb = lb.replace(
`var colorFromSketch = function (scope, color) {
    if (!color) {
        return new scope.Color(0, 0, 0, 1);
    }
    return new scope.Color(color.red, color.green, color.blue, color.alpha);
};`,
`var normAlpha = function (a) {
    if (a === undefined || a === null) return 1;
    return a > 1 ? a / 255 : a;
};
var colorFromSketch = function (scope, color) {
    if (!color) {
        return new scope.Color(0, 0, 0, 1);
    }
    return new scope.Color(color.red, color.green, color.blue, normAlpha(color.alpha));
};`);
fs.writeFileSync(lp, lb);

const ip = 'D:/Ai/A2UI/sketch-tools/node_modules/sketch-to-svg/dist/index.js';
let s = fs.readFileSync(ip, 'utf8');
s = s.replace(
`        item.strokeColor = new scope.Color(border.color.red, border.color.green, border.color.blue, border.color.alpha);`,
`        item.strokeColor = new scope.Color(border.color.red, border.color.green, border.color.blue, border.color.alpha > 1 ? border.color.alpha / 255 : border.color.alpha);`);
s = s.replace(
`            item.fillColor = new scope.Color(fill.color.red, fill.color.green, fill.color.blue, fill.color.alpha);`,
`            item.fillColor = new scope.Color(fill.color.red, fill.color.green, fill.color.blue, fill.color.alpha > 1 ? fill.color.alpha / 255 : fill.color.alpha);`);
s = s.replace(
`        var color = new paper_1.default.Color(stop.color.red, stop.color.green, stop.color.blue, stop.color.alpha);`,
`        var stopAlpha = stop.color.alpha > 1 ? stop.color.alpha / 255 : stop.color.alpha;
        var color = new paper_1.default.Color(stop.color.red, stop.color.green, stop.color.blue, stopAlpha);`);
fs.writeFileSync(ip, s);
console.log('patched alpha normalization');
