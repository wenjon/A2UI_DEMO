const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
const counts={},fillTypes={};
let textSample=null,imgLayer=null,multi=[];
function walk(l,depth){
  counts[l._class]=(counts[l._class]||0)+1;
  if(l.style&&l.style.fills) for(const f of l.style.fills){fillTypes[f.fillType]=(fillTypes[f.fillType]||0)+1; if(f.fillType===4&&!imgLayer){imgLayer={name:l.name,cls:l._class,frame:l.frame,fill:f};}}
  if(l._class==='text'&&!textSample) textSample=l;
  if(l._class==='shapeGroup'&&l.layers&&l.layers.length>1) multi.push({name:l.name,n:l.layers.length,ops:l.layers.map(c=>c.booleanOperation)});
  for(const c of l.layers||[]) walk(c,depth+1);
}
j.layers.forEach(l=>walk(l,0));
console.log('counts',counts);
console.log('fills',fillTypes);
console.log('multi shapeGroups',multi.length,multi.slice(0,10));
console.log('imageLayer',JSON.stringify(imgLayer,null,1).slice(0,1200));
console.log('textSample',JSON.stringify(textSample,null,1).slice(0,2500));
