const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
const out=[];
function walk(l,root,path,depth){
  const p2=path.concat([l.name]);
  out.push({root,path:p2,id:l.do_objectID,name:l.name,cls:l._class,w:l.frame.width,h:l.frame.height,x:l.frame.x,y:l.frame.y,depth});
  for(const c of l.layers||[]) walk(c,root,p2,depth+1);
}
j.layers.forEach(a=>walk(a,a.name,[],0));
fs.writeFileSync('D:/Ai/A2UI/sketch-tools/layer-index.json',JSON.stringify(out,null,1));
console.log('total',out.length);
for(const row of out.filter(r=>r.depth<=3)) console.log(`${'  '.repeat(row.depth)}${row.cls} | ${row.name} | ${row.w}x${row.h} @${row.x},${row.y} | ${row.id}`);
