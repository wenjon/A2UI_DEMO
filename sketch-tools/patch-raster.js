const fs = require('fs');
const p = 'D:/Ai/A2UI/sketch-tools/node_modules/sketch-to-svg/dist/layerBuilders.js';
let s = fs.readFileSync(p, 'utf8');
const needle = `                            var apply = function () {
                                raster.size = new scope.Size(bounds.width, bounds.height);
                                raster.position = new scope.Point(bounds.width / 2, bounds.height / 2);
                                resolve(raster);
                            };`;
const repl = `                            var apply = function () {
                                // paper-jsdom cannot resample raster data reliably in this
                                // environment (it yields a blank canvas). Scale the item instead
                                // so the original pixel data is preserved in the SVG output.
                                var sx = bounds.width / raster.width;
                                var sy = bounds.height / raster.height;
                                if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) {
                                    raster.scale(sx, sy);
                                }
                                raster.position = new scope.Point(bounds.width / 2, bounds.height / 2);
                                resolve(raster);
                            };`;
if (!s.includes(needle)) { console.error('needle missing'); process.exit(1); }
fs.writeFileSync(p, s.replace(needle, repl));
console.log('patched rectangleBuilder image fill');
