const fs = require('fs');
const paper = require('paper-jsdom');
const p = 'C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/images/699318eced02a42b43b2f5d8199df564119196b7.png';
const buf = fs.readFileSync(p);
function run(label, mutate) {
  return new Promise((resolve) => {
    const scope = new paper.PaperScope();
    scope.setup(new scope.Size(400, 300));
    const r = new scope.Raster('data:image/png;base64,' + buf.toString('base64'));
    r.onLoad = () => {
      mutate(r, scope);
      const svg = scope.project.exportSVG({ asString: true });
      const m = svg.match(/base64,([^"]+)/);
      const len = m ? m[1].length : 0;
      console.log(label, 'b64len', len, 'natural', r.width, r.height);
      if (m && len > 1000) fs.writeFileSync('D:/Ai/A2UI/inventory/hmi-demo/_raster-' + label + '.png', Buffer.from(m[1], 'base64'));
      resolve();
    };
  });
}
(async () => {
  await run('nomutate', () => {});
  await run('samesize', (r) => { r.size = new r.size.constructor(1920, 1200); });
  await run('resize', (r) => { r.size = new r.size.constructor(2302, 1592); });
})();
