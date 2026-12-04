const paper = require("paper");
const scope = new paper.PaperScope();
scope.setup(new scope.Size(400, 200));
const t = new scope.PointText({ point: [200, 60], content: "268 米后 进入", justification: "center" });
t.fontFamily = "Microsoft YaHei";
t.fontSize = 40;
t.fillColor = new scope.Color(0.1, 0.8, 0.6, 1);
const svg = scope.project.exportSVG({ asString: true, precision: 2, pretty: true }).toString();
console.log(svg);
