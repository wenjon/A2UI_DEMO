const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
const out=[];
function walk(l,p){ if(l.name==='button'){ out.push({p,frame:l.frame,fills:(l.style.fills||[]).map(f=>({t:f.fillType,en:f.isEnabled,c:f.color,stops:f.gradient&&f.gradient.stops.map(s=>({p:s.position,c:s.color}))})),borders:(l.style.borders||[]).map(b=>({en:b.isEnabled,ft:b.fillType,th:b.thickness,c:b.color,stops:b.gradient&&b.gradient.stops.map(s=>({p:s.position,c:s.color}))})),blur:l.style.blur,shadows:l.style.shadows}); } for(const c of l.layers||[]) walk(c,p+'/'+l.name); }
j.layers.forEach(l=>walk(l,''));
console.log(JSON.stringify(out,null,1));
