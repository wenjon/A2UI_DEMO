const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
const out=[];
function walk(l){ if(l._class==='polygon') out.push({name:l.name,keys:Object.keys(l),points:l.points,frame:l.frame,fills:l.style.fills}); for(const c of l.layers||[]) walk(c); }
j.layers.forEach(walk);
console.log(JSON.stringify(out,null,1));
